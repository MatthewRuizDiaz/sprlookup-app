import { allow, getBackground, getCached, isRemoved, putCached, scramble, subjectsOf } from '../data/store';
import type { Env } from '../env';
import { EMAIL_TIPS, ENDPOINTS, KEEP_MS, USER_DAILY_PEOPLE } from '../rules';
import type {
  ContactPerson,
  Email,
  Employer,
  Fact,
  GetContactResult,
  Post,
  Report,
  Section,
} from '../shared/types';
import { hasReported, recordBounce, reportsFor, standing, type Reports } from './bounces';
import { saveContact, savedContact } from './contacted';
import { identityOf, loadCompany, loadProfile, profileUrlOf, type PersonRecord } from './find-people';
import { hasLeft, roleAt } from './employment';
import { shared } from './highlights';
import { sameName, toPosts, type CompanyRecord, type Profile } from './records';
import { OverBudget, Session, type Services } from './session';

const NOT_AVAILABLE = 'This person is not available. Run the search again.';
const unavailable: GetContactResult = { status: 'unavailable', message: NOT_AVAILABLE };

/** An email lookup stopped because the address is on the removal list. */
export class Removed extends Error {}

const partState = (error: unknown) => (error instanceof OverBudget ? 'not_checked' : 'failed') as 'not_checked' | 'failed';

async function part<T>(load: () => Promise<T>, fallback: (state: 'not_checked' | 'failed') => T): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof Removed) throw error;
    if (!(error instanceof OverBudget)) console.warn('lookup part failed', error instanceof Error ? error.message : error);
    return fallback(partState(error));
  }
}

async function loadPosts(session: Session, slug: string): Promise<Section<Post>> {
  const posts = await session.cached(
    'posts',
    await scramble(session.env, `posts:${slug}`),
    KEEP_MS.posts,
    async () => toPosts(slug, (await session.call(ENDPOINTS.posts, { profilePublicIdentifier: slug }))?.elements ?? []),
    async () => subjectsOf(session.env, { slug }),
  );
  return { state: 'ok', items: posts ?? [] };
}

const domainOf = (website: string | null | undefined) => {
  if (!website) return null;
  try {
    return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

/** An address at the company's own domain or one under it. Anything goes when the domain is unknown. */
const atDomain = (address: string, domain: string | null) =>
  !domain || address.toLowerCase().endsWith(`@${domain.toLowerCase()}`) || address.toLowerCase().endsWith(`.${domain.toLowerCase()}`);

/**
 * The main finder first, then the backup. `finder` is the status in the main finder's words.
 * For someone who reported a bounce the backup goes first: the main one would most likely repeat itself.
 */
async function askFinders(session: Session, record: PersonRecord, company: CompanyRecord | null, reports: Reports) {
  const domain = domainOf(company?.website);
  const profile = record.slug ? `https://www.linkedin.com/in/${encodeURIComponent(record.slug)}` : null;

  const main = async () => {
    const where: Record<string, string> | null = domain ? { domain } : company ? { company_name: company.name } : null;
    if (!where) return null;
    const params = { full_name: record.name, ...(profile && { linkedin_url: profile }), ...where };
    const found = await session.call(ENDPOINTS.findEmail, params);
    const finder: string = found?.email_status ?? '';
    return found?.email && (finder === 'valid' || finder === 'risky') ? { address: found.email as string, finder } : null;
  };
  const backup = async () => {
    const by: Record<string, string> | null = domain ? { name: record.name, domain } : profile ? { linkedin: profile } : null;
    if (!by) return null;
    const email = (await session.call(ENDPOINTS.findEmailBackup, by))?.data?.email;
    // Its "accept_all" addresses still go through the second check, which marks them unconfirmed.
    const usable = ['valid', 'accept_all'].includes(email?.status) && atDomain(String(email.value ?? ''), domain);
    return usable && email.value ? { address: String(email.value), finder: 'valid' } : null;
  };

  // Only the reporter's order changes, so that one report does not move everyone to another address.
  for (const ask of (await hasReported(session.env, session.userId, reports)) ? [backup, main] : [main, backup]) {
    const found = await ask();
    if (!found) continue;
    const stands = await standing(session.env, session.userId, reports, found.address);
    if (stands !== 'blocked') return { ...found, doubted: stands === 'doubted' };
  }
  return { address: null, finder: '', doubted: false };
}

/** The mapping from the finder's and the second check's answers to what the user sees. */
async function findEmail(
  session: Session,
  record: PersonRecord,
  company: CompanyRecord | null,
  reports: Reports,
): Promise<Email> {
  const { address, finder, doubted } = await askFinders(session, record, company, reports);
  const none: Email = { state: 'ok', status: 'not_found', address: null };
  if (!address || (finder !== 'valid' && finder !== 'risky')) return none;
  if (await isRemoved(session.env, { email: address })) throw new Removed();
  if (finder === 'risky' && !doubted) return { state: 'ok', status: 'unconfirmed', address };

  // No answer from the second check, for any reason, leaves the address unconfirmed.
  const check = await part(
    async () => (await session.call(ENDPOINTS.verifyEmail, { email: address }))?.result as string | undefined,
    () => undefined,
  );
  if (check === 'invalid') return none;
  // Someone says it bounced, so it is not called verified, whatever the check says.
  if (doubted) return { state: 'ok', status: 'unconfirmed', address, bounced: 'theirs' };
  return { state: 'ok', status: check === 'ok' ? 'verified' : 'unconfirmed', address };
}

/** Once an address has been reported for someone, each user's answer is kept apart. */
export const emailKey = (userId: string, personId: string, reports: Reports) =>
  Object.keys(reports).length ? `${personId}|${userId}|${Object.values(reports).flat().length}` : personId;

async function loadEmail(session: Session, record: PersonRecord, company: CompanyRecord | null): Promise<Email> {
  const reports = await reportsFor(session.env, record.id);
  const key = emailKey(session.userId, record.id, reports);
  const hit = await getCached<Email>(session.env, 'email4', key);
  if (hit) {
    if (hit.address && (await isRemoved(session.env, { email: hit.address }))) throw new Removed();
    return hit;
  }
  const found = await findEmail(session, record, company, reports);
  const email: Email = (await hasReported(session.env, session.userId, reports)) ? { ...found, bounced: 'yours' } : found;
  await putCached(
    session.env,
    'email4',
    key,
    email,
    KEEP_MS.email,
    await subjectsOf(session.env, { ...identityOf(record), email: email.address }),
  );
  return email;
}

/**
 * "This email bounced." The address is the one the server gave this user, never one sent in by the
 * browser. Looking again costs money, so it counts as opening a person. Returns why not, or null.
 */
export async function reportBounce(env: Env, userId: string, personId: string): Promise<string | null> {
  const saved = await savedContact(env, userId, personId);
  const record = (await getCached<PersonRecord>(env, 'person', personId)) ?? saved?.record;
  if (!record || (await isRemoved(env, identityOf(record)))) return NOT_AVAILABLE;
  const reports = await reportsFor(env, personId);
  const address = (await getCached<Email>(env, 'email4', emailKey(userId, personId, reports)))?.address ?? saved?.email;
  if (!address) return null;
  if (!(await allow(env, `open:${userId}`, [USER_DAILY_PEOPLE, 24 * 60 * 60 * 1000]))) {
    return `You have opened today's ${USER_DAILY_PEOPLE} people. Try again tomorrow.`;
  }
  await recordBounce(env, userId, record, address);
  // The reporter's own list must not keep offering it either.
  if (saved) await saveContact(env, userId, { ...saved, email: null, card: undefined });
  return null;
}

function employerOf(name: string | undefined, slug: string | null | undefined, url?: string | null): Employer | null {
  if (!name) return null;
  return { name, input: url ?? (slug ? `https://www.linkedin.com/company/${encodeURIComponent(slug)}/` : name) };
}

function facts(env: Env, profile: Profile | null, names: string[]): Fact[] {
  return profile ? names.map((text) => ({ text, sourceUrl: profileUrlOf(env, profile.slug) ?? '' })) : [];
}

export async function getContact(
  env: Env,
  userId: string,
  personId: string,
  services?: Services,
): Promise<GetContactResult> {
  const saved = await savedContact(env, userId, personId);
  // Someone on the contacted list can still be opened after the search that found them has expired.
  const record = (await getCached<PersonRecord>(env, 'person', personId)) ?? saved?.record;
  if (!record || (await isRemoved(env, identityOf(record)))) return unavailable;

  const person: ContactPerson = {
    id: record.id,
    name: record.name,
    title: record.title,
    profileUrl: profileUrlOf(env, record.slug),
  };

  // Each new person opened counts towards the day's limit. Coming back to one does not.
  const openedKey = `${userId}|${record.id}`;
  if (!(await getCached(env, 'opened', openedKey))) {
    if (!(await allow(env, `open:${userId}`, [USER_DAILY_PEOPLE, 24 * 60 * 60 * 1000]))) {
      return { status: 'error', message: `You have opened today's ${USER_DAILY_PEOPLE} people. Try again tomorrow.` };
    }
    await putCached(env, 'opened', openedKey, true, KEEP_MS.list);
  }

  try {
    const session = new Session(env, userId, await scramble(env, `person-spend:${record.id}`), services);
    const none = <T>(state: 'ok' | 'not_checked' | 'failed'): Section<T> => ({ state, items: [] });

    // The profile comes first: if they have left, there is no email to look up.
    let profileState: 'ok' | 'not_checked' | 'failed' = 'ok';
    const profile = record.slug
      ? await part(
          () => loadProfile(session, record.slug!),
          (state) => ((profileState = state), null),
        )
      : null;
    if (profileState !== 'ok') {
      const skipped = none<never>(profileState);
      return {
        status: 'ok',
        person,
        contacted: saved?.on ?? null,
        note: saved?.note ?? '',
        employer: employerOf(record.company?.name, record.company?.slug, record.company?.linkedinUrl),
        email: { state: profileState, status: null, address: null },
        report: { university: skipped, companies: skipped, posts: skipped, inCommon: skipped },
        tips: EMAIL_TIPS,
      };
    }

    const wanted = record.company;
    const role = profile && wanted ? roleAt(profile, wanted) : profile?.current[0];
    if (profile && wanted && hasLeft(profile, wanted)) {
      const now = profile.current[0]?.company;
      const employer = employerOf(now, profile.current[0]?.companySlug);
      return { status: 'left', person, employer, message: now ? `Now at another company: ${now}.` : `No longer at ${wanted.name}.` };
    }
    if (role?.title) person.title = `${role.title} at ${role.company}`;

    // A person given by link or name has no company website yet.
    let company = wanted;
    const employer = wanted?.name ?? role?.company;
    if (employer && !company?.website) {
      const slug = wanted?.slug ?? role?.companySlug ?? null;
      company =
        (await part(
          () => loadCompany(session, slug ? { slug } : { name: employer }),
          () => null,
        )) ?? wanted ?? { name: employer, slug: null, website: null, staffCount: null, linkedinUrl: null };
    }

    const [posts, email, background] = await Promise.all([
      record.slug ? part(() => loadPosts(session, record.slug!), (state) => none<Post>(state)) : none<Post>('ok'),
      part<Email>(
        () => loadEmail(session, record, company),
        (state) => ({ state, status: null, address: null }),
      ),
      getBackground(env, userId),
    ]);

    const report: Report = {
      university: { state: 'ok', items: facts(env, profile, profile?.universities ?? []) },
      companies: { state: 'ok', items: facts(env, profile, profile?.companies ?? []) },
      posts,
      inCommon: {
        state: 'ok',
        items: facts(env, profile, [
          ...shared(background.universities, profile?.universities ?? []).map((u) => `You both attended ${u}`),
          ...shared(background.pastCompanies, profile?.companies ?? []).map((c) => `You have both worked at ${c}`),
        ]),
      },
    };
    const worksAt = role
      ? employerOf(role.company, role.companySlug, company?.linkedinUrl)
      : employerOf(company?.name, company?.slug, company?.linkedinUrl);
    // Opening them brings the contacted page's copy up to date.
    if (saved) {
      await saveContact(env, userId, {
        ...saved,
        record: { ...record, title: person.title, company },
        email: email.state === 'ok' ? email.address : saved.email,
        card: { profileUrl: person.profileUrl, employer: worksAt, email, report },
      });
    }
    return { status: 'ok', person, contacted: saved?.on ?? null, note: saved?.note ?? '', employer: worksAt, email, report, tips: EMAIL_TIPS };
  } catch (error) {
    if (error instanceof Removed) return unavailable;
    console.error('get_contact failed', error instanceof Error ? error.message : error);
    return { status: 'error', message: 'Something could not be loaded. Please try again.' };
  }
}
