import { beforeEach, describe, expect, it } from 'vitest';
import { mockAnswer } from '../src/data/mock-treg';
import { addRemoval, saveBackground, upsertUser } from '../src/data/store';
import type { Treg } from '../src/data/treg';
import { findPeople, getContact } from '../src/lookup';
import { ENDPOINTS, type Endpoint } from '../src/rules';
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
  if (result.status === 'ok') return result.people;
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
  findPeople(env, user, { input: company, reason: 'sales', ...extra }, services);

/** Picks a person by name, which looks nothing up until they are opened. */
const pick = async (services: { treg: Treg }, user = u1) =>
  people(await findPeople(env, user, { input: `Jordan Rivera at ${company}`, reason: 'sales' }, services))[0];

describe('find_people', () => {
  it('asks for the reason before spending anything, except for a job link', async () => {
    const f = fake();
    expect((await findPeople(env, u1, { input: company }, f)).status).toBe('need_reason');
    expect(f.calls).toHaveLength(0);
    const job = await findPeople(env, u1, { input: 'https://www.linkedin.com/jobs/view/eng-4465308031' }, f);
    expect(job).toMatchObject({ status: 'ok', inputKind: 'job_link', reason: 'referral' });
    expect(f.calls[0]).toEqual({ id: ENDPOINTS.job.id, params: { jobId: '4465308031' } });
  });

  it('returns five checked people and pays once for a repeat', async () => {
    const f = fake();
    const first = await search(f);
    expect(people(first)).toHaveLength(5);
    expect(f.count('profile')).toBe(5);
    expect(f.count('findEmail')).toBe(5);
    expect(people(first)[0].why).toBeTruthy();
    expect(people(first)[0]).toMatchObject({ email: 'verified', highlights: ['Previously at Initech', 'Example University'] });
    expect(JSON.stringify(first)).not.toContain('@');
    const paid = f.calls.length;
    expect(await search(f, {}, 'u2')).toEqual(first);
    expect(f.calls).toHaveLength(paid);
  });

  it('drops people whose headline names another employer', async () => {
    const f = fake({
      peopleSearch: () => ({
        elements: [
          { name: 'Gone Person', position: 'Recruiter at Elsewhere', publicIdentifier: 'gone' },
          { name: 'Here Person', position: `Recruiter at ${company}`, publicIdentifier: `here-person-at-${company}` },
          { name: 'LinkedIn Member', hidden: true },
        ],
      }),
    });
    expect(people(await search(f)).map((p) => p.name)).toEqual(['Here Person']);
    expect(f.count('peopleSearch')).toBe(2);
  });

  it('passes over people who have left or have no work email', async () => {
    const f = fake({
      profile: (params) =>
        params.publicIdentifier.startsWith('priya')
          ? { element: { firstName: 'Priya', lastName: 'Nair', currentPosition: [{ companyName: 'Elsewhere' }] } }
          : mockAnswer(ENDPOINTS.profile, params),
      findEmail: (params) =>
        params.full_name === 'Jordan Rivera' ? { email: null, email_status: 'not_found' } : mockAnswer(ENDPOINTS.findEmail, params),
    });
    const names = people(await search(f)).map((p) => p.name);
    expect(names).toHaveLength(5);
    expect(names).not.toContain('Priya Nair');
    expect(names).not.toContain('Jordan Rivera');
    expect(f.calls.some((c) => c.params.full_name === 'Priya Nair')).toBe(false);
    const asked = f.calls.find((c) => c.id === ENDPOINTS.findEmail.id)!;
    expect(asked.params.linkedin_url).toContain('https://www.linkedin.com/in/');
  });

  it('under another reason shows only checked people, and says why there are fewer', async () => {
    // Each reason finds different people, and earlier lists use up the limit.
    const f = fake({
      peopleSearch: (params) => {
        const kind = params.title?.includes('reporter') ? 'Press' : params.title?.includes('partnerships') ? 'Partner' : 'Sales';
        return {
          elements: ['Ann', 'Bo', 'Cy', 'Di', 'Ed'].map((first) => ({
            name: `${first} ${kind}`,
            position: `Lead at ${company}`,
            publicIdentifier: `${first}-${kind}-at-${company}`.toLowerCase(),
          })),
        };
      },
    });
    await search(f);
    const emailsBefore = f.count('findEmail');
    for (const reason of ['press', 'partnership', 'fundraising']) {
      const result = await search(f, { reason });
      if (result.status !== 'ok') throw new Error(result.status);
      expect(result.people).toHaveLength(5);
      // Everyone shown had their email looked up, now or for an earlier reason.
      const looked = f.calls.filter((c) => c.id === ENDPOINTS.findEmail.id).map((c) => c.params.full_name);
      expect(result.people.every((p) => looked.includes(p.name))).toBe(true);
    }
    expect(f.count('findEmail')).toBeLessThan(emailsBefore + 10);
  });

  it('shows fewer people with a reason when the others have no work email', async () => {
    const f = fake({
      findEmail: (params) =>
        ['Jordan Rivera', 'Sam Okafor'].includes(params.full_name)
          ? mockAnswer(ENDPOINTS.findEmail, params)
          : { email: null, email_status: 'not_found' },
    });
    // A miss is free, as with the real finder.
    const treg: Treg = {
      async call(endpoint, params) {
        const answer = await f.treg.call(endpoint, params);
        const data = answer.data as { email_status?: string } | null;
        return !data || data.email_status === 'not_found' ? { ...answer, costMicro: 0 } : answer;
      },
    };
    const result = await search({ treg });
    expect(people(result).map((p) => p.name).sort()).toEqual(['Jordan Rivera', 'Sam Okafor']);
    expect(result).toMatchObject({ note: expect.stringContaining('no work email') });
  });

  it('says so when the company or anyone is missing', async () => {
    const f = fake({ peopleSearch: () => ({ elements: [] }) });
    expect((await search(f)).status).toBe('no_one_found');
    expect((await findPeople(env, u1, { input: 'Nowhere Ltd', reason: 'sales' }, f)).status).toBe('company_not_found');
  });

  it('asks for pasted text when a job page cannot be read, then uses it', async () => {
    const f = fake();
    const pasted = `Company: ${company}\nTitle: Data Engineer\nWe are hiring.`;
    expect((await findPeople(env, u1, { input: 'Join us\nwe are great' }, f)).status).toBe('need_job_text');
    expect((await findPeople(env, u1, { input: pasted }, f)).status).toBe('ok');
  });

  it('gives matches to confirm for a person, and a no-profile match when none exists', async () => {
    const found = await findPeople(env, u1, { input: `Jamie Fox, ${company}`, reason: 'question' }, fake());
    expect(found).toMatchObject({ status: 'confirm_person', profileFound: true });
    const missing = await findPeople(env, u1, { input: `Nobody Here at ${company}`, reason: 'question' }, fake());
    expect(missing).toMatchObject({ status: 'confirm_person', profileFound: false });
    const opened = contact(await getContact(env, u1, people(missing)[0].id, 'question', fake()));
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
    const result = contact(await getContact(env, user.id, first.id, 'sales', f));
    expect(result.email).toMatchObject({ state: 'ok', status: 'verified' });
    expect(result.email.address).toContain(`@${company.toLowerCase()}.example`);
    expect(result.report.posts.items).toHaveLength(1);
    expect(result.report.inCommon.items.map((i) => i.text)).toEqual([
      'You both attended Example University',
      'You have both worked at Initech',
    ]);
    expect(result.report.university.items[0].sourceUrl).toBe(first.profileUrl ?? '');
    const paid = f.calls.length;
    await getContact(env, user.id, first.id, 'sales', f);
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
    const { email } = contact(await getContact(env, u1, first.id, 'sales', f));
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
    expect(people(await search(f))[0]).toMatchObject({ email: status });
  });

  it('refuses a backup address at another domain', async () => {
    const f = fake({
      findEmail: () => ({ email: null, email_status: 'not_found' }),
      findEmailBackup: () => ({ data: { email: { value: 'sam@other.example', status: 'valid' } } }),
    });
    expect((await search(f)).status).toBe('no_one_found');
    expect(f.count('verifyEmail')).toBe(0);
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
    expect((await getContact(env, u1, first.id, 'sales', f)).status).toBe('left');
    expect(f.count('findEmail')).toBe(emails);
  });

  it('never spends more than the limit on one lookup', async () => {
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
      results.push(contact(await getContact(env, 'budget', person.id, 'sales', { treg })));
    }
    expect(spent).toBeLessThanOrEqual(200_000);
    expect(results.map((r) => r.email.status)).toEqual(Array(5).fill('verified'));
  });

  it('keeps what it has when a provider fails', async () => {
    const f = fake({
      posts: () => {
        throw new Error('timeout');
      },
    });
    const result = contact(await getContact(env, u1, (await pick(f)).id, 'sales', f));
    expect(result.report.posts.state).toBe('failed');
    expect(result.email.status).toBe('verified');
  });
});

describe('removals', () => {
  it('hides a removed person everywhere, including from saved results', async () => {
    const f = fake();
    const [first] = people(await search(f));
    await getContact(env, u1, first.id, 'sales', f);
    const slug = `${first.name.toLowerCase().replace(/ /g, '-')}-at-${company.toLowerCase()}`;
    await addRemoval(env, { profileUrl: `https://www.linkedin.com/in/${slug}` });
    expect((await getContact(env, u1, first.id, 'sales', f)).status).toBe('unavailable');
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
    expect((await getContact(env, u1, first.id, 'sales', f)).status).toBe('unavailable');
    expect(f.count('verifyEmail')).toBe(0);
  });

  it('leaves someone removed by email out of the list', async () => {
    const f = fake({
      findEmail: (params) =>
        params.full_name === 'Jordan Rivera'
          ? { email: `gone@${company}.example`, email_status: 'valid' }
          : mockAnswer(ENDPOINTS.findEmail, params),
    });
    await addRemoval(env, { email: `gone@${company}.example` });
    const names = people(await search(f)).map((p) => p.name);
    expect(names).toHaveLength(5);
    expect(names).not.toContain('Jordan Rivera');
  });
});

describe('switching to live data', () => {
  it('does not serve made-up results saved earlier', async () => {
    await search(fake());
    const live = fake();
    await findPeople({ ...env, DATA_MODE: 'live', HASH_KEY: 'mock-only-key' }, 'u1', { input: company, reason: 'sales' }, live);
    expect(live.count('peopleSearch')).toBe(1);
  });
});

describe('job links', () => {
  it('ranks people close to the job first and says why', async () => {
    const f = fake();
    const pasted = `Company: ${company}\nTitle: Senior Software Engineer , Perception\nWe are hiring.`;
    const list = people(await findPeople(env, u1, { input: pasted }, f));
    expect(list.slice(0, 3).map((p) => p.title.split(' at ')[0])).toEqual([
      'Software Engineer',
      'Engineering Manager',
      'Technical Recruiter',
    ]);
    expect(list[0].why).toBe('Does the same job as this opening (Software Engineer).');
    expect(list[1].why).toContain('engineering');
    expect(list.slice(3).every((p) => p.why.includes('no link to this job'))).toBe(true);
    const search = f.calls.find((c) => c.id === ENDPOINTS.peopleSearch.id)!;
    expect(search.params.title).toBe('Software Engineer OR Perception OR engineering manager OR recruiter OR talent');
  });

  it('gives made-up people no profile link', async () => {
    const f = fake();
    expect(people(await search(f)).every((p) => p.profileUrl === null)).toBe(true);
  });
});
