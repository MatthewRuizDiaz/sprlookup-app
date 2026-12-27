import { fetchJobPage } from '../data/job-page';
import { fetchWorkdayJob } from '../data/workday';
import { getBackground, getCached, isRemoved, putCached, scramble, subjectsOf } from '../data/store';
import type { Env } from '../env';
import {
  ENDPOINTS,
  KEEP_MS,
  MAX_PERSON_MATCHES,
  MAX_SHARED_CHECKS,
  MAX_SITE_CHECKS,
  MAX_TOP_MATCHES,
} from '../rules';
import type { FindPeopleRequest, FindPeopleResult, InputKind, Person } from '../shared/types';
import { savedContact } from './contacted';
import { parseInput, type ParsedInput } from './input';
import { tidy, titleRole } from './job-title';
import { mentionsRole, singularRole } from './role';
import { countSearch, failure, overSearches } from './search';
import { namesAnotherEmployer, normalizeName, redact, sameName, toCompany, toProfile, type CompanyRecord, type Profile, sameCompany, writtenIn } from './records';
import { OverBudget, Session, type Services } from './session';

/** What get_contact needs to know about a person find_people returned. */
export interface PersonRecord {
  id: string;
  slug: string | null;
  name: string;
  title: string;
  company: CompanyRecord | null;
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

/** The company of this name whose website is the one given, or none: never a same-named other. */
async function loadCompanyBySite(session: Session, name: string, site: string): Promise<CompanyRecord | null> {
  return session.cached('site', `${name}|${site}`.toLowerCase(), KEEP_MS.company, async () => {
    let found: any[] = (await session.call(ENDPOINTS.companySearch, { search: name }))?.elements ?? [];
    for (let checked = 0; checked < MAX_SITE_CHECKS; checked++) {
      const next = sameCompany(name, found) ?? found.find((c) => sameName(c.name ?? '', name));
      if (!next) return null;
      found = found.filter((c) => c !== next);
      const params: Record<string, string> = next.universalName ? { universalName: next.universalName } : { url: next.linkedinUrl };
      const company = toCompany((await session.call(ENDPOINTS.company, params))?.element);
      const own = host(company?.website ?? null);
      if (own && (own === site || own.endsWith(`.${site}`) || site.endsWith(`.${own}`))) return company;
    }
    return null;
  });
}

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

const toPerson = (env: Env, record: PersonRecord, location: string, highlights: string[] = []): Person => ({
  id: record.id,
  name: record.name,
  title: record.title,
  location,
  profileUrl: profileUrlOf(env, record.slug),
  highlights,
  contacted: null,
});

/** Added last, so that what one user has marked never reaches a shared cache. */
async function withContacted(env: Env, userId: string, result: FindPeopleResult): Promise<FindPeopleResult> {
  const people =
    result.status === 'ok' ? [...result.top, ...result.people] : result.status === 'confirm_person' ? result.matches : [];
  await Promise.all(people.map(async (p) => (p.contacted = (await savedContact(env, userId, p.id))?.on ?? null)));
  return result;
}

interface Job {
  company: { name: string; slug: string | null; linkedinUrl: string | null };
  title: string;
  closed: boolean;
  hiringTeam: { slug: string; name: string; headline: string }[];
}

async function loadJob(session: Session, parsed: Extract<ParsedInput, { kind: 'job_link' }>): Promise<Job | null> {
  const source = 'text' in parsed ? parsed.text : parsed.url;
  const unlisted = (name: string, title: string): Job => ({
    company: { name, slug: null, linkedinUrl: null },
    title: tidy(title),
    closed: false,
    hiringTeam: [],
  });
  return session.cached(
    'job3',
    await scramble(session.env, `job:${source}`),
    KEEP_MS.job,
    async (): Promise<Job | null> => {
      if (!('text' in parsed) && parsed.linkedinJobId) {
        // The numeric ID works; the full address does not.
        const job = (await session.call(ENDPOINTS.job, { jobId: parsed.linkedinJobId }))?.element;
        if (!job?.company?.name) return null;
        return {
          company: {
            name: job.company.name,
            slug: job.company.universalName ?? null,
            linkedinUrl: job.company.linkedinUrl ?? null,
          },
          title: tidy(job.title ?? ''),
          closed: Boolean(job.closedAt) || /closed|suspended/i.test(job.jobState ?? ''),
          hiringTeam: (job.hiringTeam ?? []).flatMap((member: any) => {
            const slug = member.publicIdentifier ?? /\/in\/([^/?#]+)/.exec(member.linkedinUrl ?? '')?.[1];
            return slug && member.name
              ? [{ slug: slug.toLowerCase(), name: member.name, headline: redact(member.headline ?? member.position ?? '') }]
              : [];
          }),
        };
      }
      // A company the model names must be written in what it read.
      const readWritten = async (text: string) => {
        const read = await session.model.readJob(text);
        const company = read && writtenIn(read.company, text);
        return company ? { ...read, company } : null;
      };
      const workday = 'text' in parsed ? null : await fetchWorkdayJob(parsed.url);
      if (workday) {
        // Employers often leave the name field blank, so it then comes from the description.
        const name = workday.company || (await readWritten(workday.text))?.company;
        if (name) return unlisted(name, workday.title);
      }
      let facts;
      if ('text' in parsed) facts = await readWritten(parsed.text);
      else {
        const page = await fetchJobPage(parsed.url);
        facts = page ? (page.facts ?? (await readWritten(page.text))) : null;
      }
      return facts ? unlisted(facts.company, facts.title) : null;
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
    if (!other || person.headline.length > other.headline.length) byName.set(key, person);
  }
  return [...byName.values()];
}

interface Staff {
  people: Found[];
  pages: number;
}

/** One page of a people search at one company, saved for everyone who asks the same. */
async function staffPage(
  session: Session,
  company: CompanyRecord,
  filter: Record<string, string>,
  page: number,
): Promise<Staff> {
  const where: Record<string, string> = company.linkedinUrl
    ? { currentCompany: company.linkedinUrl }
    : { keywordsCompany: company.name };
  const params = { ...where, ...filter, ...(page > 1 && { page: String(page) }) };
  const answer = await session.cached(
    'staff',
    await scramble(session.env, `staff:${JSON.stringify(params).toLowerCase()}`),
    KEEP_MS.list,
    async (): Promise<Staff> => {
      const data = await session.call(ENDPOINTS.peopleSearch, params);
      // Filtered before saving too, so that nothing about a removed person is kept.
      const people = await goodPeople(session.env, company.name, (data?.elements ?? []).flatMap(toFound));
      return { people, pages: Number(data?.pagination?.totalPages) || 1 };
    },
    async (staff) => (await Promise.all(staff.people.map((p) => subjectsOf(session.env, { slug: p.slug })))).flat(),
  );
  return { people: await goodPeople(session.env, company.name, answer!.people), pages: answer!.pages };
}

interface Match {
  person: Found;
  notes: string[];
  /** Higher goes first. */
  weight: number;
}

/**
 * The people to put above the list: the job's hiring team, those whose title says the role asked
 * for, and those who share a school or past employer with the user. A search that fails here only
 * means fewer matches, never no list.
 */
async function exactMatches(
  session: Session,
  company: CompanyRecord,
  role: string,
  team: Found[],
  listed: Found[],
): Promise<{ matches: Match[]; failed: boolean }> {
  const matches = new Map<string, Match>();
  const add = (person: Found, weight: number, note?: string) => {
    const match = matches.get(person.slug) ?? { person, notes: [], weight: 0 };
    match.weight += weight;
    if (note) match.notes.push(note);
    matches.set(person.slug, match);
  };
  let failed = false;
  const attempt = async (load: () => Promise<void>) => {
    try {
      await load();
    } catch (error) {
      failed = true;
      if (!(error instanceof OverBudget)) console.warn('match search failed', error instanceof Error ? error.message : error);
    }
  };

  for (const person of await goodPeople(session.env, company.name, team)) {
    add(person, 8, 'On the hiring team for this job');
  }
  if (role) {
    let titled: Found[] = [];
    await attempt(async () => {
      titled = (await staffPage(session, company, { title: role }, 1)).people;
    });
    const seen = new Set<string>();
    for (const person of [...titled, ...listed]) {
      if (seen.has(person.slug) || !mentionsRole(person.headline, role)) continue;
      seen.add(person.slug);
      add(person, 4);
    }
  }

  const background = await getBackground(session.env, session.userId);
  for (const school of background.universities.slice(0, MAX_SHARED_CHECKS)) {
    await attempt(async () => {
      for (const person of (await staffPage(session, company, { keywordsSchool: school }, 1)).people) {
        add(person, 2, `You both attended ${school}`);
      }
    });
  }
  const past = background.pastCompanies.filter((c) => !sameName(c, company.name)).slice(0, MAX_SHARED_CHECKS);
  for (const name of past) {
    await attempt(async () => {
      // This filter takes a company page, not a name.
      const employer = await loadCompany(session, { name });
      if (!employer?.linkedinUrl) return;
      for (const person of (await staffPage(session, company, { pastCompany: employer.linkedinUrl }, 1)).people) {
        add(person, 1, `You have both worked at ${name}`);
      }
    });
  }
  const sorted = [...matches.values()].sort((a, b) => b.weight - a.weight).slice(0, MAX_TOP_MATCHES);
  return { matches: sorted, failed };
}

async function companyLookup(
  session: Session,
  parsed: Extract<ParsedInput, { kind: 'job_link' | 'company' }>,
  asked: string | undefined,
  page: number,
  site: string | undefined,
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
    : site && parsed.kind === 'company'
      ? await loadCompanyBySite(session, parsed.name, site)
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
  // A job link starts filtered to the job's own title. An emptied filter stays empty.
  const role = singularRole(asked ?? (job ? titleRole(job.title) : ''));

  const staff = await staffPage(session, company, {}, page);
  const team: Found[] = (job?.hiringTeam ?? []).map((m) => ({ ...m, location: '' }));
  const { matches, failed } = await exactMatches(session, company, role, team, staff.people);
  const onTop = new Set(matches.map((m) => m.person.slug));

  const show = async (person: Found, notes: string[] = []) => {
    const record = await savePerson(session.env, {
      slug: person.slug,
      name: person.name,
      title: person.headline,
      company,
    });
    return toPerson(session.env, record, person.location, notes);
  };
  const top = page === 1 ? await Promise.all(matches.map((m) => show(m.person, m.notes))) : [];
  const people = await Promise.all(staff.people.filter((p) => !onTop.has(p.slug)).map((p) => show(p)));
  if (!top.length && !people.length && page >= staff.pages) {
    return { status: 'no_one_found', message: 'We found no one to suggest.', company: shown, jobClosed };
  }
  return {
    status: 'ok',
    inputKind: parsed.kind,
    company: shown,
    role,
    top,
    people,
    page,
    more: page < staff.pages,
    jobClosed,
    ...(failed && page === 1 && { note: 'Some matches could not be checked just now.' }),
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
): Promise<FindPeopleResult> {
  const { env } = session;
  const confirm = (matches: Person[], profileFound = true): FindPeopleResult => ({
    status: 'confirm_person',
    inputKind: 'person',
    matches,
    profileFound,
    company: 'company' in parsed ? parsed.company : null,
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
    });
    return confirm([toPerson(env, record, '')]);
  }

  if (await isRemoved(env, { name: parsed.name, company: parsed.company })) return nobody;
  // For a guess, sharing one word of a name is not enough.
  const everyWord = (name: string) => {
    const has = ` ${normalizeName(name)} `;
    return normalizeName(parsed.name).split(' ').every((word) => has.includes(` ${word} `));
  };
  const matching = (found: Found[]) => found.filter((p) => (parsed.guess ? everyWord(p.name) : sameName(p.name, parsed.name)));
  let found = matching(await searchPeople(session, { search: parsed.name, keywordsCompany: parsed.company }));
  if (!found.length && !parsed.guess) {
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
    });
    matches.push(toPerson(env, record, person.location));
  }
  if (matches.length) return confirm(matches);
  // Removed people were found: do not fall through to an email lookup under their name.
  // A guess that no profile bears out saves nothing.
  if (found.length || parsed.guess) return nobody;
  const record = await savePerson(env, { slug: null, name: parsed.name, title: parsed.company, company });
  return confirm([toPerson(env, record, '')], false);
}

export async function findPeople(
  env: Env,
  userId: string,
  request: FindPeopleRequest,
  services?: Services,
  /** How the input was read, when words were worked out before it got here. */
  read?: ParsedInput,
): Promise<FindPeopleResult> {
  const parsed = read ?? parseInput(request.input);
  const role = request.role?.trim().slice(0, 80);
  const page = Math.min(Math.max(Math.trunc(request.page ?? 1) || 1, 1), 100);

  if (!(await countSearch(env, userId, request))) return overSearches;

  try {
    const lookupKey = await scramble(env, `lookup:${request.input.trim().toLowerCase()}`);
    const session = new Session(env, userId, lookupKey, services);
    const result =
      parsed.kind === 'person'
        ? await personLookup(session, parsed)
        : await companyLookup(session, parsed, role, page, request.site);
    return await withContacted(env, userId, result);
  } catch (error) {
    return failure(error);
  }
}
