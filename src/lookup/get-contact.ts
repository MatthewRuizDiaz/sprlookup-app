import { getBackground, getCached, isRemoved, putCached, scramble, subjectsOf } from '../data/store';
import type { Env } from '../env';
import { EMAIL_TIPS, ENDPOINTS, KEEP_MS } from '../rules';
import type {
  ContactPerson,
  Email,
  Fact,
  GetContactResult,
  Post,
  Reason,
  Report,
  Section,
} from '../shared/types';
import { identityOf, loadCompany, loadProfile, profileUrlOf, type PersonRecord } from './find-people';
import { hasLeft, roleAt } from './employment';
import { shared } from './highlights';
import { sameName, toPosts, type CompanyRecord, type Profile } from './records';
import { OverBudget, Session, type Services } from './session';

const unavailable: GetContactResult = {
  status: 'unavailable',
  message: 'This person is not available. Run the search again.',
};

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

/** The main finder first, then the backup. `finder` is the status in the main finder's words. */
async function askFinders(session: Session, record: PersonRecord, company: CompanyRecord | null) {
  const domain = domainOf(company?.website);
  const profile = record.slug ? `https://www.linkedin.com/in/${encodeURIComponent(record.slug)}` : null;
  const where: Record<string, string> | null = domain ? { domain } : company ? { company_name: company.name } : null;
  if (where) {
    const params = { full_name: record.name, ...(profile && { linkedin_url: profile }), ...where };
    const found = await session.call(ENDPOINTS.findEmail, params);
    const finder: string = found?.email_status ?? '';
    if (found?.email && (finder === 'valid' || finder === 'risky')) return { address: found.email as string, finder };
  }
  const by: Record<string, string> | null = domain ? { name: record.name, domain } : profile ? { linkedin: profile } : null;
  if (!by) return { address: null, finder: '' };
  const email = (await session.call(ENDPOINTS.findEmailBackup, by))?.data?.email;
  // Its "accept_all" addresses still go through the second check, which marks them unconfirmed.
  const usable = ['valid', 'accept_all'].includes(email?.status) && atDomain(String(email.value ?? ''), domain);
  return usable && email.value ? { address: String(email.value), finder: 'valid' } : { address: null, finder: '' };
}

/** The mapping from the finder's and the second check's answers to what the user sees. */
async function findEmail(
  session: Session,
  record: PersonRecord,
  company: CompanyRecord | null,
): Promise<Email> {
  const { address, finder } = await askFinders(session, record, company);
  const none: Email = { state: 'ok', status: 'not_found', address: null };
  if (!address || (finder !== 'valid' && finder !== 'risky')) return none;
  if (await isRemoved(session.env, { email: address })) throw new Removed();
  if (finder === 'risky') return { state: 'ok', status: 'unconfirmed', address };

  // No answer from the second check, for any reason, leaves the address unconfirmed.
  const check = await part(
    async () => (await session.call(ENDPOINTS.verifyEmail, { email: address }))?.result as string | undefined,
    () => undefined,
  );
  if (check === 'invalid') return none;
  return { state: 'ok', status: check === 'ok' ? 'verified' : 'unconfirmed', address };
}

export async function loadEmail(session: Session, record: PersonRecord, company: CompanyRecord | null): Promise<Email> {
  const hit = await getCached<Email>(session.env, 'email3', record.id);
  if (hit) {
    if (hit.address && (await isRemoved(session.env, { email: hit.address }))) throw new Removed();
    return hit;
  }
  const email = await findEmail(session, record, company);
  await putCached(
    session.env,
    'email3',
    record.id,
    email,
    email.status === 'verified' ? KEEP_MS.emailVerified : KEEP_MS.emailOther,
    await subjectsOf(session.env, { ...identityOf(record), email: email.address }),
  );
  return email;
}

function facts(env: Env, profile: Profile | null, names: string[]): Fact[] {
  return profile ? names.map((text) => ({ text, sourceUrl: profileUrlOf(env, profile.slug) ?? '' })) : [];
}

export async function getContact(
  env: Env,
  userId: string,
  personId: string,
  _reason: Reason | undefined,
  services?: Services,
): Promise<GetContactResult> {
  const record = await getCached<PersonRecord>(env, 'person', personId);
  if (!record || (await isRemoved(env, identityOf(record)))) return unavailable;

  const person: ContactPerson = {
    id: record.id,
    name: record.name,
    title: record.title,
    profileUrl: profileUrlOf(env, record.slug),
  };

  try {
    const session = new Session(env, userId, record.lookupKey, services);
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
        email: { state: profileState, status: null, address: null },
        report: { university: skipped, companies: skipped, posts: skipped, inCommon: skipped },
        tips: EMAIL_TIPS,
      };
    }

    const wanted = record.company;
    const role = profile && wanted ? roleAt(profile, wanted) : profile?.current[0];
    if (profile && wanted && hasLeft(profile, wanted)) {
      const now = profile.current[0]?.company;
      return { status: 'left', person, message: now ? `Now at another company: ${now}.` : `No longer at ${wanted.name}.` };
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
    return { status: 'ok', person, email, report, tips: EMAIL_TIPS };
  } catch (error) {
    if (error instanceof Removed) return unavailable;
    console.error('get_contact failed', error instanceof Error ? error.message : error);
    return { status: 'error', message: 'Something could not be loaded. Please try again.' };
  }
}
