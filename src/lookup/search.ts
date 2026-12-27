/** The one box: a link goes straight to what it names, words become companies or a person. */
import { allow, getCached, putCached, scramble } from '../data/store';
import type { Env } from '../env';
import { DESCRIBED_COMPANIES, ENDPOINTS, KEEP_MS, MAX_COMPANY_RESULTS, USER_DAILY_SEARCHES } from '../rules';
import type { CompanyHit, FindPeopleRequest, FindPeopleResult } from '../shared/types';
import { findPeople } from './find-people';
import { parseInput } from './input';
import { nameThenCompany, openReading, readQuery, saveReading, type SavedReading } from './query';
import { sameCompany } from './records';
import { singularRole } from './role';
import { OverBudget, Session, type Services } from './session';

const DAY = 24 * 60 * 60 * 1000;

/** Counts a search towards the day's limit. Asking the same thing again that day is not counted. */
export async function countSearch(env: Env, userId: string, request: FindPeopleRequest): Promise<boolean> {
  const asked = [request.input.trim().toLowerCase(), request.role, request.page ?? 1, request.site];
  const key = await scramble(env, `searched:${userId}|${JSON.stringify(asked)}`);
  if (await getCached(env, 'searched', key)) return true;
  if (!(await allow(env, `lookup:${userId}`, [USER_DAILY_SEARCHES, DAY]))) return false;
  await putCached(env, 'searched', key, true, DAY);
  return true;
}

export const overSearches: FindPeopleResult = {
  status: 'error',
  message: `You have used today's ${USER_DAILY_SEARCHES} searches. Try again tomorrow.`,
};

export function failure(error: unknown): FindPeopleResult {
  if (error instanceof OverBudget) {
    return { status: 'error', message: 'You have reached the spending limit for now. Try again tomorrow.' };
  }
  console.error('search failed', error instanceof Error ? error.message : error);
  return { status: 'error', message: 'Something could not be loaded. Please try again.' };
}

const host = (domain: string) => domain.toLowerCase().replace(/^www\./, '');

/** Companies by name: those with exactly that name first, then the rest as LinkedIn orders them. */
export async function companiesNamed(session: Session, name: string): Promise<CompanyHit[]> {
  const hits = await session.cached(
    'named',
    await scramble(session.env, `named:${name.toLowerCase()}`),
    KEEP_MS.list,
    async () => {
      let found: any[] = (await session.call(ENDPOINTS.companySearch, { search: name }))?.elements ?? [];
      found = found.filter((c) => c.name && (c.universalName || c.linkedinUrl));
      const exact: any[] = [];
      for (let rest = found, next; (next = sameCompany(name, rest)); rest = rest.filter((c) => c !== next)) exact.push(next);
      return [...exact, ...found.filter((c) => !exact.includes(c))].slice(0, MAX_COMPANY_RESULTS).map(
        (c): CompanyHit => ({
          name: String(c.name),
          detail: [c.industry, c.location?.linkedinText].filter(Boolean).join(' · '),
          input: c.universalName ? `https://www.linkedin.com/company/${c.universalName}/` : String(c.linkedinUrl),
        }),
      );
    },
  );
  return hits ?? [];
}

/** Companies that fit a description, best fit first, each with its website and city. */
async function companiesLike(session: Session, description: string) {
  return session.cached(
    'described',
    // Kept for the person who asked, not shared between users.
    await scramble(session.env, `described2:${session.userId}|${description.toLowerCase()}`),
    KEEP_MS.list,
    async () => {
      const answer = await session.call(ENDPOINTS.describedCompanies, {
        query: description,
        category: 'company',
        numResults: DESCRIBED_COMPANIES,
      });
      const bySite = new Map<string, CompanyHit>();
      for (const result of answer?.results ?? []) {
        const facts = result.entities?.[0]?.properties;
        const name = String(facts?.name ?? result.title ?? '').trim();
        const url = URL.canParse(result.url) ? new URL(result.url) : null;
        if (!name || !url) continue;
        const city = facts?.headquarters?.city;
        const site = host(url.hostname);
        // A page on LinkedIn is not the company's website. It does say which company this is.
        const linkedin = /(^|\.)linkedin\.com$/.test(site);
        const slug = linkedin ? /^\/company\/([^/]+)/.exec(url.pathname)?.[1] : undefined;
        const key = linkedin ? (slug ?? name.toLowerCase()) : site;
        if (bySite.has(key)) continue;
        bySite.set(
          key,
          linkedin
            ? { name, detail: city ?? '', input: slug ? `https://www.linkedin.com/company/${slug}/` : name }
            : { name, detail: [city, site].filter(Boolean).join(' · '), input: name, site },
        );
      }
      return [...bySite.values()];
    },
  );
}

/** The first reading of a search is kept, so going back to it shows the same page. */
async function reading(session: Session, input: string) {
  const saved = await session.cached<SavedReading>(
    'read',
    // Readings saved under "read:" could have lost the person's name.
    await scramble(session.env, `read2:${input.trim().toLowerCase()}`),
    KEEP_MS.list,
    async () => saveReading(input, await readQuery(session.model, input)),
  );
  return openReading(input, saved!);
}

export async function search(
  env: Env,
  userId: string,
  request: FindPeopleRequest,
  services?: Services,
): Promise<FindPeopleResult> {
  const parsed = parseInput(request.input);
  // Links, websites and pasted text say what they are. So does a company picked from the results.
  const words = (parsed.kind === 'company' && !parsed.linkedinUrl && !parsed.website) || (parsed.kind === 'person' && 'name' in parsed);
  if (!words) return findPeople(env, userId, request, services);
  if (!(await countSearch(env, userId, request))) return overSearches;

  try {
    const key = await scramble(env, `lookup:${request.input.trim().toLowerCase()}`);
    const session = new Session(env, userId, key, services);
    if (request.site) {
      const result = await findPeople(env, userId, request, services);
      if (result.status !== 'company_not_found') return result;
      return {
        status: 'companies',
        companies: await companiesNamed(session, request.input),
        role: request.role ?? '',
        note: `We could not tell which of these has the website ${request.site}. Pick it below.`,
      };
    }
    const query = await reading(session, request.input);
    if (query.kind === 'person') {
      return findPeople(env, userId, request, services, { kind: 'person', name: query.name, company: query.company });
    }
    const role = singularRole(request.role ?? query.role);
    // The model may keep only the company from "Name Company", as a name or as a description.
    // So the words as typed are tried as a person, unless a company has all of them as its name.
    const split = !role && nameThenCompany(request.input);
    if (split && !sameCompany(request.input, await companiesNamed(session, request.input))) {
      const found = await findPeople(env, userId, request, services, { kind: 'person', ...split, guess: true });
      if (found.status === 'confirm_person') return found;
    }
    if (query.kind === 'company') {
      const companies = await companiesNamed(session, query.name);
      return companies.length
        ? { status: 'companies', companies, role }
        : { status: 'company_not_found', message: 'Company not found. Give its website or LinkedIn page.' };
    }
    const found = await companiesLike(session, query.description);
    return found?.length
      ? { status: 'companies', companies: found, role }
      : { status: 'no_one_found', message: 'We found no companies like that. Try other words.', company: null, jobClosed: false };
  } catch (error) {
    return failure(error);
  }
}
