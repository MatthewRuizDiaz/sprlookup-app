import { beforeEach, describe, expect, it } from 'vitest';
import { mockAnswer } from '../src/data/mock-treg';
import { addRemoval, saveBackground, upsertUser } from '../src/data/store';
import type { Treg } from '../src/data/treg';
import { findPeople, getContact } from '../src/lookup';
import { ENDPOINTS, USER_DAILY_PEOPLE, type Endpoint } from '../src/rules';
import type { FindPeopleResult, GetContactResult } from '../src/shared/types';
import { testEnv as env } from './setup';

/** The mock provider with a call log, and per-endpoint answers to override. */
function fake(overrides: Partial<Record<keyof typeof ENDPOINTS, (params: Record<string, string>) => unknown>> = {}) {
  const calls: { id: string; params: Record<string, string> }[] = [];
  const treg: Treg = {
    async call(endpoint: Endpoint, params) {
      calls.push({ id: endpoint.id, params });
      const name = (Object.keys(ENDPOINTS) as (keyof typeof ENDPOINTS)[]).find((k) => ENDPOINTS[k].id === endpoint.id)!;
      const data = overrides[name] ? overrides[name]!(params) : mockAnswer(endpoint, params);
      return { data, costMicro: endpoint.capUsd * 1_000_000 };
    },
  };
  return { treg, calls, count: (name: keyof typeof ENDPOINTS) => calls.filter((c) => c.id === ENDPOINTS[name].id).length };
}

function people(result: FindPeopleResult) {
  if (result.status === 'ok') return [...result.top, ...result.people];
  if (result.status === 'confirm_person') return result.matches;
  throw new Error(`expected people, got ${result.status}`);
}

function contact(result: GetContactResult) {
  if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
  return result;
}

// Each test uses its own company, so cached and removed records never carry over.
let n = 0;
let company = '';
let u1 = '';
beforeEach(async () => {
  // The daily total would otherwise run out partway through the file.
  await env.DB.prepare("DELETE FROM lookups WHERE kind LIKE '%spend'").run();
  company = `Testco${++n}`;
  u1 = `user${n}`;
});

const search = (services: { treg: Treg }, extra: object = {}, user = u1) =>
  findPeople(env, user, { input: company, ...extra }, services);

function listed(result: FindPeopleResult) {
  if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
  return result;
}
const names = (list: { name: string }[]) => list.map((p) => p.name);

/** Picks a person by name, which looks nothing up until they are opened. */
const pick = async (services: { treg: Treg }, user = u1) =>
  people(await findPeople(env, user, { input: `Jordan Rivera at ${company}` }, services))[0];

const withBackground = async (background: { universities: string[]; pastCompanies: string[] }) => {
  const user = await upsertUser(env, `${company}@example.com`.toLowerCase());
  await saveBackground(env, user.id, background);
  return user.id;
};

describe('find_people', () => {
  it('lists a company without opening anyone, and pays once for a repeat', async () => {
    const f = fake();
    const first = listed(await search(f));
    expect(first).toMatchObject({ top: [], role: '', page: 1, more: true });
    expect(names(first.people)).toEqual(['Jordan Rivera', 'Sam Okafor', 'Priya Nair', 'Chen Wei', 'Dana Kowalski']);
    expect(f.count('profile') + f.count('findEmail')).toBe(0);
    expect(f.count('peopleSearch')).toBe(1);
    expect(JSON.stringify(first)).not.toContain('@');
    const paid = f.calls.length;
    expect(await search(f, {}, 'u2')).toEqual(first);
    expect(f.calls).toHaveLength(paid);
  });

  it('gives the next page', async () => {
    const second = listed(await search(fake(), { page: 2 }));
    expect(names(second.people)).toEqual(['Luis Moreno', 'Maya Haddad']);
    expect(second.more).toBe(false);
  });

  it('puts an exact title match on top and keeps everyone else below', async () => {
    const result = listed(await search(fake(), { role: 'software engineers' }));
    expect(result.role).toBe('software engineer');
    expect(names(result.top)).toEqual(['Dana Kowalski']);
    expect(names(result.people)).toEqual(['Jordan Rivera', 'Sam Okafor', 'Priya Nair', 'Chen Wei']);
  });

  it('shows the list as it is when nothing matches', async () => {
    const result = listed(await search(fake(), { role: 'astronaut' }));
    expect(result.top).toEqual([]);
    expect(result.people).toHaveLength(5);
  });

  it('puts people who share a school or past employer on top, saying what is shared', async () => {
    const user = await withBackground({ universities: ['Example University'], pastCompanies: ['Initech'] });
    const result = listed(await search(fake(), {}, user));
    expect(result.top.map((p) => [p.name, p.highlights])).toEqual([
      ['Dana Kowalski', ['You both attended Example University']],
      ['Maya Haddad', ['You have both worked at Initech']],
    ]);
    expect(names(result.people)).toEqual(['Jordan Rivera', 'Sam Okafor', 'Priya Nair', 'Chen Wei']);
    // The matches are not repeated on a later page.
    expect(names(listed(await search(fake(), { page: 2 }, user)).people)).toEqual(['Luis Moreno']);
  });

  it('still lists the company when looking for matches fails', async () => {
    const user = await withBackground({ universities: ['Example University'], pastCompanies: [] });
    const f = fake({
      peopleSearch: (params) => {
        if (params.keywordsSchool) throw new Error('timeout');
        return mockAnswer(ENDPOINTS.peopleSearch, params);
      },
    });
    const result = listed(await search(f, {}, user));
    expect(result.people).toHaveLength(5);
    expect(result.note).toContain('could not be checked');
  });

  it('drops people whose headline names another employer, and hidden entries', async () => {
    const f = fake({
      peopleSearch: () => ({
        elements: [
          { name: 'Gone Person', position: 'Recruiter at Elsewhere', publicIdentifier: 'gone' },
          { name: 'Here Person', position: `Recruiter at ${company}`, publicIdentifier: `here-person-at-${company}` },
          { name: 'LinkedIn Member', hidden: true },
        ],
      }),
    });
    expect(names(listed(await search(f)).people)).toEqual(['Here Person']);
  });

  it('says so when the company or anyone is missing', async () => {
    const f = fake({ peopleSearch: () => ({ elements: [] }) });
    expect((await search(f)).status).toBe('no_one_found');
    expect((await findPeople(env, u1, { input: 'Nowhere Ltd' }, f)).status).toBe('company_not_found');
  });

  it('asks for pasted text when a job page cannot be read, then uses it', async () => {
    const f = fake();
    const pasted = `Company: ${company}\nTitle: Data Engineer\nWe are hiring.`;
    expect((await findPeople(env, u1, { input: 'Join us\nwe are great' }, f)).status).toBe('need_job_text');
    expect((await findPeople(env, u1, { input: pasted }, f)).status).toBe('ok');
  });

  it('gives matches to confirm for a person, and a no-profile match when none exists', async () => {
    const found = await findPeople(env, u1, { input: `Jamie Fox, ${company}` }, fake());
    expect(found).toMatchObject({ status: 'confirm_person', profileFound: true });
    const missing = await findPeople(env, u1, { input: `Nobody Here at ${company}` }, fake());
    expect(missing).toMatchObject({ status: 'confirm_person', profileFound: false });
    const opened = contact(await getContact(env, u1, people(missing)[0].id, fake()));
    expect(opened.email.status).toBe('verified');
  });
});

describe('get_contact', () => {
  it('returns a verified email and a sourced report', async () => {
    const f = fake();
    const first = await pick(f);
    expect(f.count('findEmail')).toBe(0);
    const user = await upsertUser(env, `${company}@example.com`.toLowerCase());
    await saveBackground(env, user.id, { universities: ['Example University'], pastCompanies: ['Initech'] });
    const result = contact(await getContact(env, user.id, first.id, f));
    expect(result.email).toMatchObject({ state: 'ok', status: 'verified' });
    expect(result.email.address).toContain(`@${company.toLowerCase()}.example`);
    expect(result.report.posts.items).toHaveLength(1);
    expect(result.report.inCommon.items.map((i) => i.text)).toEqual([
      'You both attended Example University',
      'You have both worked at Initech',
    ]);
    expect(result.report.university.items[0].sourceUrl).toBe(first.profileUrl ?? '');
    const paid = f.calls.length;
    await getContact(env, user.id, first.id, f);
    expect(f.calls).toHaveLength(paid);
  });

  it.each([
    ['valid', 'ok', 'verified', true],
    ['valid', 'catch_all', 'unconfirmed', true],
    ['valid', 'unknown', 'unconfirmed', true],
    ['valid', 'invalid', 'not_found', false],
    ['risky', 'ok', 'unconfirmed', true],
    ['not_found', 'ok', 'not_found', false],
    ['blacklisted', 'ok', 'not_found', false],
  ])('maps finder %s and check %s to %s', async (finder, check, status, shown) => {
    const f = fake({
      findEmail: () => ({ email: finder === 'not_found' ? null : 'x@y.example', email_status: finder }),
      verifyEmail: () => ({ result: check }),
    });
    const first = await pick(f);
    const { email } = contact(await getContact(env, u1, first.id, f));
    expect(email.status).toBe(status);
    expect(Boolean(email.address)).toBe(shown);
  });

  it.each([
    ['valid', 'ok', 'verified'],
    ['accept_all', 'catch_all', 'unconfirmed'],
  ])('asks the backup finder when the first has nothing (%s)', async (backup, check, status) => {
    const f = fake({
      findEmail: () => ({ email: null, email_status: 'not_found' }),
      findEmailBackup: (params) => ({ data: { email: { value: `sam@${params.domain}`, status: backup } } }),
      verifyEmail: () => ({ result: check }),
    });
    expect(contact(await getContact(env, u1, (await pick(f)).id, f)).email.status).toBe(status);
  });

  it('refuses a backup address at another domain', async () => {
    const f = fake({
      findEmail: () => ({ email: null, email_status: 'not_found' }),
      findEmailBackup: () => ({ data: { email: { value: 'sam@other.example', status: 'valid' } } }),
    });
    expect(contact(await getContact(env, u1, (await pick(f)).id, f)).email.status).toBe('not_found');
    expect(f.count('verifyEmail')).toBe(0);
  });

  it('stops opening new people at the daily limit, but not ones already opened', async () => {
    const f = fake();
    const [first, second] = people(await search(f));
    await env.DB.prepare('INSERT INTO limits (key, window, count, expires_at) VALUES (?, ?, ?, ?)')
      .bind(`open:${u1}`, Math.floor(Date.now() / 86_400_000), USER_DAILY_PEOPLE - 1, Date.now() + 86_400_000)
      .run();
    expect((await getContact(env, u1, first.id, f)).status).toBe('ok');
    expect((await getContact(env, u1, second.id, f)).status).toBe('error');
    expect((await getContact(env, u1, first.id, f)).status).toBe('ok');
  });

  it('says when someone has left since the list was made, without looking up their email', async () => {
    let left = false;
    const f = fake({
      profile: (params) =>
        left
          ? { element: { firstName: 'Jo', lastName: 'Lee', currentPosition: [{ position: 'CTO', companyName: 'Elsewhere' }] } }
          : mockAnswer(ENDPOINTS.profile, params),
    });
    const [first] = people(await search(f));
    left = true;
    await env.DB.prepare("DELETE FROM lookups WHERE kind LIKE '%spend'").run();
    await env.DB.prepare("DELETE FROM lookups WHERE kind LIKE '%profile'").run();
    const emails = f.count('findEmail');
    expect((await getContact(env, u1, first.id, f)).status).toBe('left');
    expect(f.count('findEmail')).toBe(emails);
  });

  it('gives each person opened their own spending limit', async () => {
    let spent = 0;
    const f = fake();
    const treg: Treg = {
      async call(endpoint, params) {
        const answer = await f.treg.call(endpoint, params);
        spent += answer.costMicro;
        return answer;
      },
    };
    const results = [];
    for (const person of people(await search({ treg }, {}, 'budget'))) {
      results.push(contact(await getContact(env, 'budget', person.id, { treg })));
    }
    expect(results.map((r) => r.email.status)).toEqual(Array(5).fill('verified'));
    expect(spent).toBeLessThanOrEqual(5 * 200_000);
  });

  it('keeps what it has when a provider fails', async () => {
    const f = fake({
      posts: () => {
        throw new Error('timeout');
      },
    });
    const result = contact(await getContact(env, u1, (await pick(f)).id, f));
    expect(result.report.posts.state).toBe('failed');
    expect(result.email.status).toBe('verified');
  });
});

describe('removals', () => {
  it('hides a removed person everywhere, including from saved results', async () => {
    const f = fake();
    const [first] = people(await search(f));
    await getContact(env, u1, first.id, f);
    const slug = `${first.name.toLowerCase().replace(/ /g, '-')}-at-${company.toLowerCase()}`;
    await addRemoval(env, { profileUrl: `https://www.linkedin.com/in/${slug}` });
    expect((await getContact(env, u1, first.id, f)).status).toBe('unavailable');
    await env.DB.prepare("DELETE FROM lookups WHERE kind LIKE '%spend'").run();
    expect(people(await search(f)).map((p) => p.id)).not.toContain(first.id);
    const saved = await env.DB.prepare('SELECT COUNT(*) AS n FROM lookups WHERE instr(data, ?) > 0')
      .bind(slug)
      .first<{ n: number }>();
    expect(saved!.n).toBe(0);
  });

  it('hides someone removed by email before showing the address, and saves none of it', async () => {
    const f = fake({ findEmail: () => ({ email: `gone@${company}.example`, email_status: 'valid' }) });
    const first = await pick(f);
    await addRemoval(env, { email: `Gone@${company}.example` });
    expect((await getContact(env, u1, first.id, f)).status).toBe('unavailable');
    expect(f.count('verifyEmail')).toBe(0);
  });

});

describe('switching to live data', () => {
  it('does not serve made-up results saved earlier', async () => {
    await search(fake());
    const live = fake();
    await findPeople({ ...env, DATA_MODE: 'live', HASH_KEY: 'mock-only-key' }, 'u1', { input: company }, live);
    expect(live.count('peopleSearch')).toBe(1);
  });
});

describe('job links', () => {
  it('puts people with the job\'s title on top, and lets the title be cleared', async () => {
    const f = fake();
    const pasted = `Company: ${company}\nTitle: Senior Software Engineer , Perception\nWe are hiring.`;
    const result = listed(await findPeople(env, u1, { input: pasted }, f));
    expect(result.role).toBe('Software Engineer');
    expect(names(result.top)).toEqual(['Dana Kowalski']);
    expect(listed(await findPeople(env, u1, { input: pasted, role: '' }, f)).top).toEqual([]);
  });

  it('puts the hiring team first', async () => {
    const f = fake({
      job: () => ({
        element: {
          title: 'Software Engineer',
          company: { name: company, universalName: company.toLowerCase() },
          hiringTeam: [{ name: 'Hana Sato', publicIdentifier: 'hana-sato', headline: `Manager at ${company}` }],
        },
      }),
    });
    const result = listed(await findPeople(env, u1, { input: 'https://www.linkedin.com/jobs/view/eng-4465308031' }, f));
    expect(result.top.map((p) => [p.name, p.highlights])[0]).toEqual(['Hana Sato', ['On the hiring team for this job']]);
    expect(f.calls[0]).toEqual({ id: ENDPOINTS.job.id, params: { jobId: '4465308031' } });
  });

  it('gives made-up people no profile link', async () => {
    expect(people(await search(fake())).every((p) => p.profileUrl === null)).toBe(true);
  });
});
