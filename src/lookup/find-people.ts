import { rankByTitle } from '../data/ai';
import { fetchJobPage } from '../data/job-page';
import { fetchWorkdayJob } from '../data/workday';
import { allow, getCached, isRemoved, putCached, scramble, subjectsOf } from '../data/store';
import type { Env } from '../env';
import {
  ENDPOINTS,
  jobTitles,
  KEEP_MS,
  POOL_LENGTH,
  MAX_PERSON_MATCHES,
  MAX_SEARCH_TITLES,
  MIN_GOOD_PEOPLE,
  REASON_RULES,
  USER_DAILY_LOOKUPS,
} from '../rules';
import {
  REASONS,
  type FindPeopleRequest,
  type FindPeopleResult,
  type InputKind,
  type Person,
  type Reason,
} from '../shared/types';
import { checkCandidates, type Candidate } from './check';
import { parseInput, type ParsedInput } from './input';
import { jobFocus, tidy, type JobFocus } from './job-focus';
import { namesAnotherEmployer, redact, sameName, toCompany, toProfile, type CompanyRecord, type Profile, sameCompany, writtenIn } from './records';
import { OverBudget, Session, type Services } from './session';

/** What get_contact needs to know about a person find_people returned. */
export interface PersonRecord {
  id: string;
  slug: string | null;
  name: string;
  title: string;
  company: CompanyRecord | null;
  lookupKey: string;
}

/** None for made-up people: their links could land on a real person's profile. */
export const profileUrlOf = (env: Env, slug: string | null) =>
  slug && env.DATA_MODE !== 'mock' ? `https://www.linkedin.com/in/${encodeURIComponent(slug)}` : null;

export async function loadProfile(session: Session, slug: string): Promise<Profile | null> {
  return session.cached(
    'profile',
    await scramble(session.env, `profile:${slug}`),
    KEEP_MS.profile,
    async () => {
      const data = await session.call(ENDPOINTS.profile, { publicIdentifier: slug, main: 'true' });
      return toProfile(slug, data?.element);
    },
    async () => subjectsOf(session.env, { slug }),
  );
}

const host = (website: string | null) =>
  website?.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0] ?? null;

export async function loadCompany(
  session: Session,
  wanted: { slug?: string | null; linkedinUrl?: string | null; name?: string; website?: string | null },
): Promise<CompanyRecord | null> {
  const key = (wanted.slug ?? wanted.linkedinUrl ?? wanted.website ?? wanted.name ?? '').toLowerCase();
  // "2": answers saved while near matches were accepted are not reused.
  return session.cached('company2', key, KEEP_MS.company, async () => {
    let params: Record<string, string> | null = null;
    if (wanted.slug) params = { universalName: wanted.slug };
    else if (wanted.linkedinUrl) params = { url: wanted.linkedinUrl };
    else if (wanted.name) {
      const found: any[] = (await session.call(ENDPOINTS.companySearch, { search: wanted.name }))?.elements ?? [];
      const profileOf = (c: any): Record<string, string> => (c.universalName ? { universalName: c.universalName } : { url: c.linkedinUrl });
      const match = sameCompany(wanted.name, found);
      if (match) params = profileOf(match);
      else if (wanted.website) {
        // A similar name is accepted only when its website is the one that was typed.
        const near = found.find((c) => sameName(c.name ?? '', wanted.name!));
        const company = near ? toCompany((await session.call(ENDPOINTS.company, profileOf(near)))?.element) : null;
        return company && host(company.website) === host(wanted.website) ? company : null;
      }
    }
    if (!params) return null;
    return toCompany((await session.call(ENDPOINTS.company, params))?.element);
  });
}

async function savePerson(env: Env, record: Omit<PersonRecord, 'id'>): Promise<PersonRecord> {
  const identity = record.slug ?? `${record.name}|${record.company?.name ?? ''}`.toLowerCase();
  const id = `p_${await scramble(env, `person:${identity}`)}`;
  const saved = { ...record, id };
  await putCached(env, 'person', id, saved, KEEP_MS.list, await subjectsOf(env, identityOf(saved)));
  return saved;
}

export const identityOf = (record: Pick<PersonRecord, 'slug' | 'name' | 'company'>) => ({
  slug: record.slug,
  name: record.name,
  company: record.company?.name,
});

const toPerson = (env: Env, record: PersonRecord, why: string): Person => ({
  id: record.id,
  name: record.name,
  title: record.title,
  why,
  profileUrl: profileUrlOf(env, record.slug),
  highlights: [],
  email: null,
});

interface Job {
  company: { name: string; slug: string | null; linkedinUrl: string | null };
  title: string;
  team: string | null;
  country: string | null;
  closed: boolean;
  hiringTeam: { slug: string; name: string; headline: string }[];
}

async function loadJob(session: Session, parsed: Extract<ParsedInput, { kind: 'job_link' }>): Promise<Job | null> {
  const source = 'text' in parsed ? parsed.text : parsed.url;
  return session.cached(
    'job2',
    await scramble(session.env, `job:${source}`),
    KEEP_MS.job,
    async (): Promise<Job | null> => {
      if (!('text' in parsed) && parsed.linkedinJobId) {
        // The numeric ID works; the full address does not.
        const job = (await session.call(ENDPOINTS.job, { jobId: parsed.linkedinJobId }))?.element;
        if (!job?.company?.name) return null;
        // The description is only read by the model when the title does not name the team.
        const title = tidy(job.title ?? '');
        const team =
          !jobFocus(title)?.team && job.descriptionText
            ? (await session.model.readJob(job.descriptionText))?.team || null
            : null;
        return {
          team,
          company: {
            name: job.company.name,
            slug: job.company.universalName ?? null,
            linkedinUrl: job.company.linkedinUrl ?? null,
          },
          title,
          country: job.location?.countryCode ?? null,
          closed: Boolean(job.closedAt) || /closed|suspended/i.test(job.jobState ?? ''),
          hiringTeam: (job.hiringTeam ?? []).flatMap((member: any) => {
            const slug = member.publicIdentifier ?? /\/in\/([^/?#]+)/.exec(member.linkedinUrl ?? '')?.[1];
            return slug && member.name
              ? [{ slug: slug.toLowerCase(), name: member.name, headline: redact(member.headline ?? member.position ?? '') }]
              : [];
          }),
        };
      }
      let facts;
      // A company the model names must be written in what it read.
      const readWritten = async (text: string) => {
        const read = await session.model.readJob(text);
        const company = read && writtenIn(read.company, text);
        return company ? { ...read, company } : null;
      };
      const workday = 'text' in parsed ? null : await fetchWorkdayJob(parsed.url);
      if (workday) {
        const read = await session.model.readJob(workday.text);
        // Employers often leave the name field blank, so it then comes from the description.
        const name = workday.company || writtenIn(read?.company ?? '', workday.text);
        if (name) {
          return {
            company: { name, slug: null, linkedinUrl: null },
            title: tidy(workday.title),
            team: read?.team || null,
            country: workday.country,
            closed: false,
            hiringTeam: [],
          };
        }
      }
      if ('text' in parsed) facts = await readWritten(parsed.text);
      else {
        const page = await fetchJobPage(parsed.url);
        facts = page ? (page.facts ?? (await readWritten(page.text))) : null;
        // A page's own job data rarely names the team, so ask the model for that alone.
        if (page?.facts && !jobFocus(page.facts.title)?.team) {
          facts = { ...page.facts, team: (await session.model.readJob(page.text))?.team };
        }
      }
      return facts
        ? {
            company: { name: facts.company, slug: null, linkedinUrl: null },
            title: tidy(facts.title),
            team: facts.team || null,
            country: null,
            closed: false,
            hiringTeam: [],
          }
        : null;
    },
    async (job) =>
      (await Promise.all(job.hiringTeam.map((m) => subjectsOf(session.env, { slug: m.slug })))).flat(),
  );
}

interface Found {
  slug: string;
  name: string;
  headline: string;
  location: string;
  onHiringTeam?: boolean;
}

const toFound = (element: any): Found[] =>
  // Hidden "LinkedIn Member" entries have no link and are no use.
  element.publicIdentifier && element.name && !element.hidden
    ? [
        {
          slug: String(element.publicIdentifier).toLowerCase(),
          name: String(element.name),
          headline: redact(String(element.position ?? element.headline ?? '')),
          location: String(element.location?.linkedinText ?? ''),
        },
      ]
    : [];

async function searchPeople(session: Session, params: Record<string, string>): Promise<Found[]> {
  return ((await session.call(ENDPOINTS.peopleSearch, params))?.elements ?? []).flatMap(toFound);
}

/** Current staff, not removed, one entry per person. */
async function goodPeople(env: Env, company: string, found: Found[]): Promise<Found[]> {
  const byName = new Map<string, Found>();
  for (const person of found) {
    if (namesAnotherEmployer(person.headline, company)) continue;
    if (await isRemoved(env, { slug: person.slug, name: person.name, company })) continue;
    const key = person.name.toLowerCase();
    const other = byName.get(key);
    if (!other || person.headline.length > other.headline.length) {
      byName.set(key, { ...person, onHiringTeam: person.onHiringTeam || other?.onHiringTeam });
    }
  }
  return [...byName.values()];
}

interface Ranked {
  people: (Found & { why: string })[];
}

interface Pool extends Ranked {
  /** The spending limit stopped the search, so only people checked earlier are here. */
  limited: boolean;
}

async function rankedPeople(
  session: Session,
  company: CompanyRecord,
  reason: Reason,
  topic: string | undefined,
  job: Job | null,
  focus: JobFocus | null,
  prior: Found[],
): Promise<Pool> {
  const context = {
    reason,
    topic,
    company: company.name,
    staffCount: company.staffCount,
    country: job?.country ?? undefined,
    job: focus ?? undefined,
  };
  // People already checked on this link cost nothing to show again, whatever the reason.
  const withPrior = async (people: Ranked['people']) => {
    const missing = (await goodPeople(session.env, company.name, prior)).filter(
      (p) => !people.some((q) => q.slug === p.slug),
    );
    return [...people, ...rankByTitle(context, missing).map(({ index, why }) => ({ ...missing[index], why }))];
  };
  const key = await scramble(
    session.env,
    `pool:${company.slug ?? company.name}|${reason}|${topic ?? ''}|${job?.country ?? ''}|${job?.title ?? ''}|${focus?.team ?? ''}`,
  );
  const hit = await getCached<Ranked>(session.env, 'list', key);
  if (hit) {
    const kept = await goodPeople(session.env, company.name, hit.people);
    return { people: await withPrior(hit.people.filter((p) => kept.some((k) => k.slug === p.slug))), limited: false };
  }

  const where: Record<string, string> = company.linkedinUrl
    ? { currentCompany: company.linkedinUrl }
    : { keywordsCompany: company.name };
  const forJob = focus && ['referral', 'career_advice', 'hiring'].includes(reason);
  const titles = (forJob ? jobTitles(focus) : REASON_RULES[reason].titles(topic)).slice(0, MAX_SEARCH_TITLES);
  const team: Found[] = (job?.hiringTeam ?? []).map((m) => ({ ...m, location: '', onHiringTeam: true }));
  const found = [...team, ...prior];
  let limited = false;
  let people: Found[];
  try {
    found.push(...(await searchPeople(session, { ...where, title: titles.join(' OR ') })));
    people = await goodPeople(session.env, company.name, found);
    if (people.length < MIN_GOOD_PEOPLE) {
      people = await goodPeople(session.env, company.name, [...found, ...(await searchPeople(session, where))]);
    }
  } catch (error) {
    if (!(error instanceof OverBudget) || !prior.length) throw error;
    limited = true;
    people = await goodPeople(session.env, company.name, found);
  }
  if (!people.length) return { people: [], limited };

  const order = await session.model.rank(
    context,
    people.map(({ name, headline, location, onHiringTeam }) => ({ name, headline, location, onHiringTeam })),
  );
  const ranked = order.slice(0, POOL_LENGTH).map(({ index, why }) => ({ ...people[index], why }));
  const subjects = (await Promise.all(ranked.map((p) => subjectsOf(session.env, { slug: p.slug })))).flat();
  if (!limited) await putCached(session.env, 'list', key, { people: ranked }, KEEP_MS.list, subjects);
  return { people: await withPrior(ranked), limited };
}

/** Keeps who passed the checks on this link, to offer again under another reason. */
async function rememberChecked(env: Env, key: string, prior: Found[], ready: Found[]): Promise<void> {
  const people = [...new Map([...prior, ...ready].map(({ slug, name, headline, location }) => [slug, { slug, name, headline, location }])).values()];
  const subjects = (await Promise.all(people.map((p) => subjectsOf(env, { slug: p.slug })))).flat();
  await putCached(env, 'checked', key, { people }, KEEP_MS.list, subjects);
}

async function companyLookup(
  session: Session,
  parsed: Extract<ParsedInput, { kind: 'job_link' | 'company' }>,
  reason: Reason,
  topic: string | undefined,
): Promise<FindPeopleResult> {
  let job: Job | null = null;
  if (parsed.kind === 'job_link') {
    job = await loadJob(session, parsed);
    if (!job) {
      return {
        status: 'need_job_text',
        message: 'text' in parsed ? 'We could not tell which company this is.' : 'We could not read that job page.',
      };
    }
  }
  const company = job
    ? await loadCompany(session, job.company)
    : parsed.kind === 'company'
      ? await loadCompany(
          session,
          parsed.linkedinUrl ? { linkedinUrl: parsed.linkedinUrl } : { name: parsed.name, website: parsed.website },
        )
      : null;
  if (!company) {
    return { status: 'company_not_found', message: "Company not found. Give its website or LinkedIn page." };
  }
  const { slug: _slug, ...shown } = company;
  const jobClosed = job?.closed ?? false;

  // A job link assumes referral, so teammates come first, unless the user picks another reason.
  // A topic the user typed replaces what the posting says.
  const focus = job && !topic ? jobFocus(job.title, job.team) : null;
  const checkedKey = await scramble(session.env, `checked:${session.lookupKey}|${company.slug ?? company.name}`);
  const prior = (await getCached<{ people: Found[] }>(session.env, 'checked', checkedKey))?.people ?? [];
  const { people: ranked, limited } = await rankedPeople(
    session,
    company,
    reason,
    topic ?? (job?.title || undefined),
    job,
    focus,
    prior,
  );
  if (!ranked.length) {
    return { status: 'no_one_found', message: 'We found no one to suggest.', company: shown, jobClosed };
  }
  const candidates: (Candidate & { found: Found })[] = [];
  for (const person of ranked) {
    const record = await savePerson(session.env, {
      slug: person.slug,
      name: person.name,
      title: person.headline,
      company,
      lookupKey: session.lookupKey,
    });
    candidates.push({ record, why: person.why, found: person });
  }
  const { ready, shortfall } = await checkCandidates(session, candidates, limited);
  if (!ready.length) {
    const message = `We found no one to suggest with a confirmed job and work email. ${shortfall ?? ''}`.trim();
    return { status: 'no_one_found', message, company: shown, jobClosed };
  }
  await rememberChecked(session.env, checkedKey, prior, ready.map((c) => c.found));
  const people = ready.map((c) => ({
    ...toPerson(session.env, c.record, c.why),
    highlights: c.highlights ?? [],
    email: c.email ?? null,
  }));
  return {
    status: 'ok',
    inputKind: parsed.kind,
    reason,
    company: shown,
    people,
    jobClosed,
    ...(shortfall && { note: shortfall }),
  };
}

const nobody: FindPeopleResult = {
  status: 'no_one_found',
  message: 'We found no one to suggest.',
  company: null,
  jobClosed: false,
};

async function personLookup(
  session: Session,
  parsed: Extract<ParsedInput, { kind: 'person' }>,
  reason: Reason,
): Promise<FindPeopleResult> {
  const { env, lookupKey } = session;
  const confirm = (matches: Person[], profileFound = true): FindPeopleResult => ({
    status: 'confirm_person',
    inputKind: 'person',
    reason,
    matches,
    profileFound,
  });

  if ('slug' in parsed) {
    if (await isRemoved(env, { slug: parsed.slug })) return nobody;
    const profile = await loadProfile(session, parsed.slug);
    if (!profile || (await isRemoved(env, { name: profile.name, company: profile.current[0]?.company }))) return nobody;
    const record = await savePerson(env, {
      slug: parsed.slug,
      name: profile.name,
      title: profile.headline,
      // Whoever they work for now; get_contact fills in the website.
      company: null,
      lookupKey,
    });
    return confirm([toPerson(env, record, 'The profile you linked.')]);
  }

  if (await isRemoved(env, { name: parsed.name, company: parsed.company })) return nobody;
  const matching = (found: Found[]) => found.filter((p) => sameName(p.name, parsed.name));
  let found = matching(await searchPeople(session, { search: parsed.name, keywordsCompany: parsed.company }));
  if (!found.length) {
    found = matching(await searchPeople(session, { search: parsed.name })).filter((p) =>
      p.headline.toLowerCase().includes(parsed.company.toLowerCase()),
    );
  }
  const company: CompanyRecord = {
    name: parsed.company,
    slug: null,
    website: null,
    staffCount: null,
    linkedinUrl: null,
  };
  const matches: Person[] = [];
  for (const person of found) {
    if (matches.length === MAX_PERSON_MATCHES) break;
    if (await isRemoved(env, { slug: person.slug, name: person.name, company: parsed.company })) continue;
    const record = await savePerson(env, {
      slug: person.slug,
      name: person.name,
      title: person.headline,
      company,
      lookupKey,
    });
    matches.push(toPerson(env, record, `Matches the name and company you gave.`));
  }
  if (matches.length) return confirm(matches);
  // Removed people were found: do not fall through to an email lookup under their name.
  if (found.length) return nobody;
  const record = await savePerson(env, { slug: null, name: parsed.name, title: parsed.company, company, lookupKey });
  return confirm([toPerson(env, record, 'No profile was found. We can still look for the email.')], false);
}

export async function findPeople(
  env: Env,
  userId: string,
  request: FindPeopleRequest,
  services?: Services,
): Promise<FindPeopleResult> {
  const parsed = parseInput(request.input);
  const inputKind: InputKind = parsed.kind;
  const reason = request.reason ?? (inputKind === 'job_link' ? 'referral' : undefined);
  if (!reason) return { status: 'need_reason', inputKind, reasons: REASONS };
  const topic = request.topic?.trim() || undefined;

  if (!(await allow(env, `lookup:${userId}`, [USER_DAILY_LOOKUPS, 24 * 60 * 60 * 1000]))) {
    return { status: 'error', message: `You have used today's ${USER_DAILY_LOOKUPS} lookups. Try again tomorrow.` };
  }

  try {
    const lookupKey = await scramble(env, `lookup:${request.input.trim().toLowerCase()}|${topic ?? ''}`);
    const session = new Session(env, userId, lookupKey, services);
    return parsed.kind === 'person'
      ? await personLookup(session, parsed, reason)
      : await companyLookup(session, parsed, reason, topic);
  } catch (error) {
    if (error instanceof OverBudget) {
      return { status: 'error', message: 'You have reached the spending limit for now. Try again tomorrow.' };
    }
    console.error('find_people failed', error instanceof Error ? error.message : error);
    return { status: 'error', message: 'Something could not be loaded. Please try again.' };
  }
}
