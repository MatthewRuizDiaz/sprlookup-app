import { beforeEach, describe, expect, it } from 'vitest';
import { mockAnswer } from '../src/data/mock-treg';
import type { Treg } from '../src/data/treg';
import { findPeople, getContact, listContacted, reportBounce, search, setContacted } from '../src/lookup';
import { addRemoval, purgeExpired } from '../src/data/store';
import { plainReading } from '../src/lookup/query';
import { ENDPOINTS, type Endpoint } from '../src/rules';
import type { FindPeopleResult } from '../src/shared/types';
import { testEnv as env } from './setup';

function fake(override: (endpoint: Endpoint, params: Record<string, string>) => unknown = () => undefined) {
  const calls: string[] = [];
  const treg: Treg = {
    async call(endpoint, params) {
      calls.push(endpoint.id);
      return { data: override(endpoint, params) ?? mockAnswer(endpoint, params), costMicro: 0 };
    },
  };
  return { treg, calls };
}

function companies(result: FindPeopleResult) {
  if (result.status !== 'companies') throw new Error(`expected companies, got ${result.status}`);
  return result;
}

beforeEach(() => env.DB.prepare('DELETE FROM lookups').run());

describe('reading a search', () => {
  it.each([
    ['Stripe', { kind: 'company', name: 'Stripe', role: '' }],
    ['Jane Doe at Acme', { kind: 'person', name: 'Jane Doe', company: 'Acme' }],
    ['product designers at Linear', { kind: 'company', name: 'Linear', role: 'product designers' }],
    ['designers at climate startups in Boston', { kind: 'description', description: 'climate startups in Boston', role: 'designers' }],
    ['humanoid robot companies', { kind: 'description', description: 'humanoid robot companies', role: '' }],
  ])('%s', (input, read) => expect(plainReading(input)).toEqual(read));
});

describe('search', () => {
  it('lists companies of a name, the exact one first', async () => {
    const f = fake((endpoint) =>
      endpoint.id === ENDPOINTS.companySearch.id
        ? {
            elements: [
              { name: 'Linear Labs', universalName: 'linear-labs' },
              { name: 'Linear', universalName: 'linearapp', industry: 'Software', location: { linkedinText: 'San Francisco' } },
            ],
          }
        : undefined,
    );
    const result = companies(await search(env, 'a', { input: 'Linear' }, f));
    expect(result.companies.map((c) => c.name)).toEqual(['Linear', 'Linear Labs']);
    expect(result.companies[0]).toMatchObject({ detail: 'Software · San Francisco', input: 'https://www.linkedin.com/company/linearapp/' });
    const people = await search(env, 'a', { input: result.companies[0].input }, f);
    expect(people.status).toBe('ok');
  });

  it('shows the same page when a search is asked again, without reading it again', async () => {
    let reads = 0;
    const model = {
      readJob: async () => null,
      // A model that reads the same words differently the second time.
      readQuery: async () =>
        ++reads === 1
          ? { person: '', company: '', role: 'designers', companies: 'climate startups' }
          : { person: '', company: 'Acme', role: '', companies: '' },
    };
    const f = fake();
    const first = await search(env, 'back', { input: 'designers at climate startups' }, { ...f, model });
    const again = await search(env, 'back', { input: 'designers at climate startups' }, { ...f, model });
    expect(first.status).toBe('companies');
    expect(again).toEqual(first);
    expect(reads).toBe(1);
    const saved = await env.DB.prepare("SELECT data FROM lookups WHERE kind LIKE '%read'").first<{ data: string }>();
    expect(saved?.data).not.toMatch(/designers|climate/);
  });

  /** The mistake seen on the live site: only the company is picked out. */
  const companyOnly = {
    readJob: async () => null,
    readQuery: async (text: string) => ({ person: '', company: text.split(/ at |, | /).at(-1)!, role: '', companies: '' }),
  };

  it.each([
    'Jane Doe at Acme',
    'jane doe at acme',
    'Jane Doe, Acme',
    'Jane Doe @ Acme',
    'Jane Doe from Acme Labs',
    'Mary Ann van Dyke at Acme',
  ])('takes "%s" for a person whatever the model says', async (input) => {
    const result = await search(env, 'names', { input }, { ...fake(), model: companyOnly });
    expect(result.status).toBe('confirm_person');
  });

  it.each([
    'designers at Linear',
    'product designers at Linear',
    'data science at Linear',
    'head of design, Linear',
    'customer success at Linear',
    'someone at Linear',
    'climate tech, Boston',
    'Acme Widgets, Inc',
  ])('does not take "%s" for a person', async (input) => {
    const result = await search(env, 'roles', { input }, { ...fake(), model: companyOnly });
    expect(result.status).not.toBe('confirm_person');
  });

  it('finds a person typed with their company and nothing between', async () => {
    const f = fake((endpoint, params) =>
      endpoint.id === ENDPOINTS.companySearch.id
        ? { elements: [{ name: 'Linear', universalName: 'linear' }] }
        : endpoint.id === ENDPOINTS.peopleSearch.id && params.keywordsCompany === 'Linear'
          ? { elements: [{ publicIdentifier: 'jane-doe', name: 'Jane Doe', position: 'Engineer at Linear' }] }
          : undefined,
    );
    const model = { readJob: async () => null, readQuery: async () => null };
    const result = await search(env, 'bare', { input: 'Jane Doe Linear' }, { ...f, model });
    expect(result).toMatchObject({ status: 'confirm_person', profileFound: true });
  });

  /** A model answering as the live one did for names typed with nothing before the company. */
  const answers = (answer: Partial<Record<'person' | 'company' | 'role' | 'companies', string>>) => ({
    readJob: async () => null,
    readQuery: async () => ({ person: '', company: '', role: '', companies: '', ...answer }),
  });
  /** Real company search knows no company by a whole "Name Company" phrase. */
  const directory = (name: string, company: string) =>
    fake((endpoint, params) =>
      endpoint.id === ENDPOINTS.companySearch.id
        ? { elements: params.search === company ? [{ name: company, universalName: 'it' }] : [] }
        : endpoint.id === ENDPOINTS.peopleSearch.id
          ? { elements: params.keywordsCompany === company ? [{ publicIdentifier: 'it', name, position: 'Designer' }] : [] }
          : undefined,
    );

  it.each([
    ['Jane Doe Contoso', 'Jane Doe', 'Contoso', { company: 'Contoso' }],
    ['John Roe Northwind Labs', 'John Roe', 'Northwind Labs', { companies: 'Northwind Labs' }],
    ['Mary Major Initech', 'Mary Major', 'Initech', { company: 'Initech' }],
  ])('finds the person in "%s" when the model names only the company', async (input, name, company, answer) => {
    const result = await search(env, 'live', { input }, { ...directory(name, company), model: answers(answer) });
    expect(result).toMatchObject({ status: 'confirm_person', profileFound: true, matches: [{ name }] });
  });

  it.each([
    ['electric boat builders', { companies: 'electric boat builders' }],
    ['Gecko Robotics Pittsburgh', { company: 'Gecko Robotics' }],
    ['New York architects', { companies: 'New York architects' }],
    ['solar companies in Austin', { companies: 'solar companies in Austin' }],
  ])('leaves "%s" as a company search when nobody has that name', async (input, answer) => {
    // A profile that only shares one word must not count.
    const f = fake((endpoint) =>
      endpoint.id === ENDPOINTS.peopleSearch.id
        ? { elements: [{ publicIdentifier: 'york', name: 'York', position: 'Architect' }] }
        : undefined,
    );
    const people = () => env.DB.prepare("SELECT COUNT(*) AS n FROM lookups WHERE kind LIKE '%person'").first();
    const result = await search(env, 'kept', { input }, { ...f, model: answers(answer) });
    expect(result.status).toBe('companies');
    expect(await people()).toEqual({ n: 0 });
  });

  it('keeps a whole company name even when a person could be read out of it', async () => {
    const f = directory('Goldman Sachs', 'Goldman Sachs Asset Management');
    const result = await search(env, 'whole', { input: 'Goldman Sachs Asset Management' }, { ...f, model: answers({ company: 'Goldman Sachs Asset Management' }) });
    expect(result.status).toBe('companies');
    expect(f.calls).not.toContain(ENDPOINTS.peopleSearch.id);
  });

  it('lists a company found on LinkedIn without calling that its website', async () => {
    const f = fake((endpoint) =>
      endpoint.id === ENDPOINTS.describedCompanies.id
        ? { results: [{ title: 'Omni', url: 'https://www.linkedin.com/company/omni-h2', entities: [] }] }
        : undefined,
    );
    const result = companies(await search(env, 'li', { input: 'hydrogen startups' }, f));
    expect(result.companies).toEqual([{ name: 'Omni', detail: '', input: 'https://www.linkedin.com/company/omni-h2/' }]);
  });

  it('lists companies from a description and opens the one with that website', async () => {
    const f = fake();
    const result = companies(await search(env, 'b', { input: 'designers at climate startups in Boston' }, f));
    expect(result).toMatchObject({ role: 'designer' });
    expect(result.companies[0].detail).toBe('Boston · northwind-labs.example');
    const [first] = result.companies;
    expect(first).toMatchObject({ name: 'Northwind Labs', site: 'northwind-labs.example' });
    const people = await search(env, 'b', { input: first.input, site: first.site, role: result.role }, f);
    expect(people).toMatchObject({ status: 'ok', company: { name: 'Northwind Labs' }, role: 'designer' });
  });

  it('asks which company when none has the website', async () => {
    const result = companies(await search(env, 'c', { input: 'Contoso', site: 'other.example' }, fake()));
    expect(result.note).toContain('other.example');
  });

  it('goes from a person to their company', async () => {
    const f = fake();
    const found = await search(env, 'd', { input: 'Jordan Rivera at Acme' }, f);
    if (found.status !== 'confirm_person') throw new Error(found.status);
    expect(found.company).toBe('Acme');
    const opened = await getContact(env, 'd', found.matches[0].id, f);
    if (opened.status !== 'ok') throw new Error(opened.status);
    expect(opened.employer).toEqual({ name: 'Acme', input: 'https://www.linkedin.com/company/acme/' });
  });

  it('counts the same search once a day', async () => {
    const f = fake();
    for (let i = 0; i < 70; i++) await search(env, 'e', { input: 'Stripe' }, f);
    expect((await search(env, 'e', { input: 'Figma' }, f)).status).toBe('companies');
    expect(f.calls).toHaveLength(2);
  });

  it('shows a contacted mark to its owner only, and drops it when the person is removed', async () => {
    const f = fake();
    const input = 'https://www.linkedin.com/company/markco/';
    const listed = async (user: string) => {
      const result = await search(env, user, { input }, f);
      if (result.status !== 'ok') throw new Error(result.status);
      return result.people;
    };
    const [first] = await listed('f');
    await setContacted(env, 'f', first.id, true);
    expect((await listed('f'))[0].contacted).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((await listed('g'))[0].contacted).toBeNull();
    await addRemoval(env, { name: first.name, company: 'Markco' });
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM lookups WHERE kind LIKE '%contacted' AND data IS NOT NULL")
      .first<{ n: number }>();
    expect(left!.n).toBe(0);
  });

  it('stops offering a bounced address to its reporter at once, and to all after a second report', async () => {
    const good = (address: string) => ({ email: address, email_status: 'valid' });
    const f = fake((endpoint) => {
      if (endpoint.id === ENDPOINTS.findEmail.id) return good('old@bounceco.example');
      if (endpoint.id === ENDPOINTS.findEmailBackup.id) return { data: { email: { value: 'new@bounceco.example', status: 'valid' } } };
    });
    // Bounceco is made by the company mock, with the website the addresses are at.
    const found = await findPeople(env, 'h', { input: 'Jo Bounce at Bounceco' }, f);
    if (found.status !== 'confirm_person') throw new Error(found.status);
    const id = found.matches[0].id;
    const emailFor = async (user: string) => {
      const opened = await getContact(env, user, id, f);
      if (opened.status !== 'ok') throw new Error(opened.status);
      return opened.email;
    };
    expect(await emailFor('h')).toMatchObject({ address: 'old@bounceco.example' });
    await setContacted(env, 'h', id, true, f);
    expect(await reportBounce(env, 'h', id)).toBeNull();
    expect((await listContacted(env, 'h'))[0].email).toBeNull();
    expect(await emailFor('h')).toMatchObject({ address: 'new@bounceco.example', bounced: 'yours' });
    // One report: others still get it, checked again and no longer called verified.
    expect(await emailFor('i')).toMatchObject({ address: 'old@bounceco.example', status: 'unconfirmed', bounced: 'theirs' });
    expect(await reportBounce(env, 'i', id)).toBeNull();
    expect(await emailFor('j')).toMatchObject({ address: 'new@bounceco.example' });
    const kept = await env.DB.prepare("SELECT data FROM lookups WHERE kind LIKE '%bounce'").first<{ data: string }>();
    expect(kept!.data).not.toContain('@');
  });

  it('keeps a found email for a day, and clears ones saved for longer', async () => {
    const f = fake();
    const found = await findPeople(env, 'k', { input: 'Di Day at Dayco' }, f);
    if (found.status !== 'confirm_person') throw new Error(found.status);
    await getContact(env, 'k', found.matches[0].id, f);
    const row = await env.DB.prepare("SELECT expires_at - created_at AS kept FROM lookups WHERE kind LIKE '%email4'").first<{ kept: number }>();
    expect(row!.kept).toBe(24 * 60 * 60 * 1000);
    await env.DB.prepare("INSERT INTO lookups (kind, key, data, created_at, expires_at) VALUES ('email3', 'x', '{}', 0, ?)")
      .bind(Date.now() + 1e9)
      .run();
    await purgeExpired(env);
    expect(await env.DB.prepare("SELECT 1 FROM lookups WHERE kind = 'email3'").first()).toBeNull();
  });
});
