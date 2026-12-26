import { beforeEach, describe, expect, it } from 'vitest';
import { requestSignInCode, verifySignInCode } from '../src/auth/signin';
import { confirmRemoval, emailCarriesName, handleManualApproval, requestManualRemoval, requestRemoval } from '../src/data/removals';
import { isRemoved } from '../src/data/store';
import { findPeople } from '../src/lookup';
import { USER_DAILY_LOOKUPS } from '../src/rules';
import { testEnv } from './setup';

let sent: { to: string; subject: string; text: string; html?: string }[] = [];
const env = { ...testEnv, ADMIN_EMAIL: 'owner@sprlookup.test', EMAIL: { send: async (m: { to: string; subject: string; text: string; html?: string }) => (sent.push(m), { messageId: '1' }) } as never };
beforeEach(() => (sent = []));
const codeIn = (i = sent.length - 1) => /\d{6}/.exec(sent[i].text)![0];
const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

describe('sign-in codes', () => {
  it('puts the code in the subject, the text and the HTML', async () => {
    await requestSignInCode(env, 'code@acme.test', '9.9.9.9');
    const code = codeIn();
    const { subject, html } = sent[sent.length - 1];
    expect(subject).toBe(`${code} is your sprlookup sign-in code`);
    expect(html).toContain(`>${code}</td>`);
    // The banner art is a background, so it has no link and no download button.
    expect(html).toContain('background="https://sprlookup.test/email/signin-art.jpg"');
    expect(html).not.toContain('<a href="https://sprlookup.test" style="display:block');
  });

  it('limits how often one address is emailed', async () => {
    expect((await requestSignInCode(env, 'a@work.test', '1.1.1.1')).ok).toBe(true);
    expect((await requestSignInCode(env, 'a@work.test', '1.1.1.1')).ok).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('limits how many emails one visitor can cause', async () => {
    const results = [];
    for (let i = 0; i < 12; i++) results.push((await requestSignInCode(env, `p${i}@work.test`, '2.2.2.2')).ok);
    expect(results.filter(Boolean)).toHaveLength(10);
  });

  it('stops a code after five wrong guesses', async () => {
    await requestSignInCode(env, 'b@work.test', '3.3.3.3');
    const code = codeIn();
    for (let i = 0; i < 5; i++) expect(await verifySignInCode(env, 'b@work.test', wrong(code), '3.3.3.3')).toBeNull();
    expect(await verifySignInCode(env, 'b@work.test', code, '3.3.3.3')).toBeNull();
  });
});

describe('removal by work email', () => {
  it('takes effect only after the code', async () => {
    const request = { email: 'jane.doe@acme.test', profileUrl: 'https://linkedin.com/in/jane-doe-4a1b2c' };
    expect((await requestRemoval(env, request, '4.4.4.4')).ok).toBe(true);
    expect(await isRemoved(env, { slug: 'jane-doe-4a1b2c' })).toBe(false);
    expect((await confirmRemoval(env, request.email, wrong(codeIn()), '4.4.4.4')).ok).toBe(false);
    expect((await confirmRemoval(env, request.email, codeIn(), '4.4.4.4')).ok).toBe(true);
    expect(await isRemoved(env, { slug: 'jane-doe-4a1b2c' })).toBe(true);
    expect(await isRemoved(env, { email: request.email })).toBe(true);
  });

  it('will not let someone remove another person', async () => {
    const outcome = await requestRemoval(env, { email: 'sam@other.test', profileUrl: 'https://linkedin.com/in/john-roe' }, '5.5.5.5');
    expect(outcome).toMatchObject({ ok: false, needsManual: true });
    expect(sent).toHaveLength(0);
  });

  it.each([
    ['jdoe@acme.test', true],
    ['doe.jane@acme.test', true],
    ['jane@acme.test', false],
    ['jane.doe@gmail.com', false],
  ])('%s carries the name Jane Doe: %s', (email, expected) => {
    expect(emailCarriesName(email, ['Jane', 'Doe'])).toBe(expected);
  });

  it('applies a manual request only when the owner presses the button', async () => {
    await requestManualRemoval(env, { profileUrl: 'https://linkedin.com/in/no-work-email' }, '6.6.6.6');
    expect(sent[0].to).toBe('owner@sprlookup.test');
    const link = /https:\S+/.exec(sent[0].text)![0];
    await handleManualApproval(new Request(link), env);
    expect(await isRemoved(env, { slug: 'no-work-email' })).toBe(false);
    expect((await handleManualApproval(new Request(link, { method: 'POST' }), env)).status).toBe(200);
    expect(await isRemoved(env, { slug: 'no-work-email' })).toBe(true);
  });
});

describe('daily limit', () => {
  it('caps lookups per account', async () => {
    let last;
    for (let i = 0; i <= USER_DAILY_LOOKUPS; i++) last = await findPeople(env, 'heavy', { input: 'Capco', reason: 'sales' });
    expect(last).toMatchObject({ status: 'error' });
  });
});
