import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { getBackground, upsertUser } from '../src/data/store';
import { finishSignIn, handleWeb } from '../src/web';
import { results } from '../src/web/pages';
import { testEnv } from './setup';

const worker = (exports as unknown as { default: Fetcher }).default;
const ORIGIN = 'https://sprlookup.test';

const get = (path: string, headers: Record<string, string> = {}) =>
  worker.fetch(ORIGIN + path, { headers, redirect: 'manual' });
const post = (path: string, body: Record<string, string>, headers: Record<string, string> = {}) =>
  worker.fetch(ORIGIN + path, {
    method: 'POST',
    headers: { Origin: ORIGIN, ...headers },
    body: new URLSearchParams(body),
    redirect: 'manual',
  });

async function signIn(name: string) {
  const user = await upsertUser(testEnv, `${name}@example.com`);
  const response = await finishSignIn(testEnv, user, '/');
  return { user, Cookie: response.headers.get('Set-Cookie')!.split(';')[0], location: response.headers.get('Location') };
}

/** Calls the website directly, so that the emails it sends can be read. */
function mailbox() {
  const sent: string[] = [];
  const env = {
    ...testEnv,
    EMAIL: { send: async (m: { text: string }) => (sent.push(m.text), { messageId: '1' }) } as never,
  };
  const send = (path: string, body: Record<string, string>) =>
    handleWeb(
      new Request(ORIGIN + path, { method: 'POST', headers: { Origin: ORIGIN }, body: new URLSearchParams(body) }),
      env,
      {} as ExecutionContext,
    );
  return { send, code: () => /\d{6}/.exec(sent.at(-1)!)![0] };
}

describe('website', () => {
  it('notes a search cut short, but not that others were passed over', () => {
    const shown = (note: string) =>
      results({ status: 'ok', company: { name: 'Acme' }, people: [], note } as never, { input: 'Acme' }).value;
    expect(shown('The others we looked at have left, or we found no work email for them.')).not.toContain('The others');
    expect(shown('Some people could not be checked just now.')).toContain('could not be checked');
  });

  it('shows the sign-in page to visitors, without searching', async () => {
    const body = await (await get('/people?q=Acme&reason=sales')).text();
    expect(body).toContain('Email me a sign-in code');
    expect(body).not.toContain('Alex Example');
  });

  it('signs in with an emailed code and returns only to this site', async () => {
    const { send, code } = mailbox();
    const email = 'new@work.example';
    expect(await (await send('/signin', { email })).text()).toContain('6-digit code');
    const wrong = code() === '000000' ? '111111' : '000000';
    expect((await send('/signin/code', { email, code: wrong })).status).toBe(400);
    const done = await send('/signin/code', { email, code: code(), returnTo: '//evil.example' });
    expect(done.headers.get('Location')).toBe('/background');
    expect(done.headers.get('Set-Cookie')).toContain('__Host-session=');
  });

  it('offers the background step first, saves it and escapes what was typed', async () => {
    const { user, Cookie, location } = await signIn('background');
    expect(location).toBe('/background');
    await post('/background', { university: '<b>University</b>', company: 'Acme' }, { Cookie });
    expect(await getBackground(testEnv, user.id)).toEqual({ universities: ['<b>University</b>'], pastCompanies: ['Acme'] });
    const body = await (await get('/background', { Cookie })).text();
    expect(body).toContain('&#60;b&#62;University');
    expect(body).not.toContain('<b>University');
  });

  it('goes from search to the email', async () => {
    const { Cookie } = await signIn('search');
    expect(await (await get('/people?q=Acme', { Cookie })).text()).toContain('Why are you reaching out?');
    const list = await (await get('/people?q=Acme&reason=sales', { Cookie })).text();
    const link = /href="(\/person\?[^"]+)"/.exec(list)![1].replaceAll('&#38;', '&');
    const person = await (await get(link, { Cookie })).text();
    expect(person).toContain('Before you send');
    expect(person).toMatch(/class="badge (verified|unconfirmed|not_found)"/);
    expect(person).toContain('Back to the list');
  });

  it('does not let another website start a lookup or change anything', async () => {
    const { Cookie } = await signIn('cross-site');
    const crossSite = { Cookie, 'Sec-Fetch-Site': 'cross-site' };
    expect(await (await get('/people?q=Acme&reason=sales', crossSite)).text()).not.toContain('class="people"');
    expect((await get('/person?id=p_example&reason=sales', crossSite)).status).toBe(302);
    const forged = await post('/remove', { email: 'a@b.example' }, { Origin: 'https://evil.example' });
    expect(forged.status).toBe(403);
  });

  it('signs out', async () => {
    const { Cookie } = await signIn('signout');
    await post('/signout', {}, { Cookie });
    expect(await (await get('/', { Cookie })).text()).toContain('Email me a sign-in code');
  });

  it('removes someone only after the emailed code', async () => {
    const { send, code } = mailbox();
    const details = { email: 'sam.okafor@acme.example', name: 'Sam Okafor', company: 'Acme' };
    expect(await (await send('/remove', details)).text()).toContain('Enter the code');
    const done = await send('/remove/confirm', { email: details.email, code: code() });
    expect(await done.text()).toContain('You have been removed');
    const { Cookie } = await signIn('after-removal');
    const list = await (await get('/people?q=Acme&reason=sales', { Cookie })).text();
    expect(list).toContain('<ol class="people">');
    expect(list).not.toContain('Sam Okafor');
  });

  it('offers a manual request when the email does not match the profile', async () => {
    const { send } = mailbox();
    const response = await send('/remove', { email: 'sam@other.example', profileUrl: 'linkedin.com/in/john-roe' });
    const body = await response.text();
    expect(body).toContain('Send a manual request');
    expect(body).toContain('value="linkedin.com/in/john-roe"');
  });
});
