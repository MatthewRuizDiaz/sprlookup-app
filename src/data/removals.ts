/**
 * Removing yourself. It takes effect only after proof: a code sent to your work email, or the
 * owner approving a manual request. The public website calls the three functions here.
 */
import { clientIp, issueCode, normalizeEmail, redeemCode, type Outcome } from '../auth/codes';
import { sendEmail } from '../auth/email';
import type { Env } from '../env';
import { EMAIL_LIMITS } from '../rules';
import type { RemovalRequest } from '../shared/types';
import { addRemoval, allow, profileSlug, scramble } from './store';

export type RemovalOutcome = Outcome & { needsManual?: boolean };

const PERSONAL_DOMAINS = /^(gmail|googlemail|yahoo|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|gmx|mail)\./;

const letters = (value: string) => value.normalize('NFKD').toLowerCase().replace(/[^a-z]/g, '');

/** True when a work address plainly carries this name, such as jane.doe@ or jdoe@ for Jane Doe. */
export function emailCarriesName(email: string, nameParts: string[]): boolean {
  const [local, domain] = email.toLowerCase().split('@');
  const parts = nameParts.map(letters).filter(Boolean);
  if (parts.length < 2 || PERSONAL_DOMAINS.test(domain)) return false;
  const first = parts[0];
  const last = parts[parts.length - 1];
  return [first + last, last + first, first[0] + last, first + last[0], last + first[0]].includes(letters(local));
}

const cannotTell: RemovalOutcome = {
  ok: false,
  needsManual: true,
  message: 'We cannot tell from that email address that this is you. Send a manual request instead.',
};

/** Step 1: checks that the email can stand for what is being removed, then emails a code. */
export async function requestRemoval(env: Env, removal: RemovalRequest, ip: string): Promise<RemovalOutcome> {
  const email = removal.email ? normalizeEmail(removal.email) : null;
  if (!email) return { ok: false, needsManual: true, message: 'Enter your work email, or send a manual request.' };
  if (removal.profileUrl) {
    const slug = profileSlug(removal.profileUrl);
    if (!slug) return { ok: false, message: 'Paste a LinkedIn profile link (linkedin.com/in/…).' };
    // LinkedIn adds digits to make a slug unique, like jane-doe-4a1b2c.
    if (!emailCarriesName(email, slug.split('-').filter((part) => !/\d/.test(part)))) return cannotTell;
  }
  if (removal.name || removal.company) {
    const domain = letters(email.split('@')[1].split('.')[0]);
    const company = letters(removal.company ?? '');
    if (!emailCarriesName(email, (removal.name ?? '').split(/\s+/)) || !domain || !company.startsWith(domain)) {
      return cannotTell;
    }
  }
  return issueCode(env, 'removal', email, ip, JSON.stringify({ ...removal, email }));
}

/** Step 2: the code from that email. */
export async function confirmRemoval(env: Env, email: string, code: string, ip: string): Promise<Outcome> {
  const address = normalizeEmail(email);
  const redeemed = address ? await redeemCode(env, 'removal', address, code, ip) : null;
  if (!redeemed) return { ok: false, message: 'That code is wrong or has expired.' };
  return addRemoval(env, JSON.parse(redeemed.payload) as RemovalRequest);
}

export const MANUAL_PATH = '/admin/removal';
const MANUAL_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** For people with no work email that matches. The owner gets a link to approve it. */
export async function requestManualRemoval(env: Env, removal: RemovalRequest, ip: string): Promise<Outcome> {
  if (!removal.email && !removal.profileUrl && !(removal.name && removal.company)) {
    return { ok: false, message: 'Give a profile link, a work email, or your name and company.' };
  }
  if (removal.profileUrl && !profileSlug(removal.profileUrl)) {
    return { ok: false, message: 'Paste a LinkedIn profile link (linkedin.com/in/…).' };
  }
  const allowed =
    (await allow(env, `manual-ip:${await scramble(env, `ip:${ip}`)}`, EMAIL_LIMITS.manualPerIp)) &&
    (await allow(env, 'manual-total', EMAIL_LIMITS.manualTotal));
  if (!allowed) return { ok: false, message: 'Too many requests. Please try again tomorrow.' };

  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, '');
  const now = Date.now();
  await env.DB.prepare('INSERT INTO manual_removals (token_hash, payload, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await scramble(env, `manual:${token}`), JSON.stringify(removal), now, now + MANUAL_KEEP_MS)
    .run();
  if (env.ADMIN_EMAIL) {
    try {
      await sendEmail(
        env,
        env.ADMIN_EMAIL,
        'sprlookup removal request',
        `Someone asked to be removed. Check it, then approve here:\n${env.PUBLIC_URL}${MANUAL_PATH}?token=${token}`,
      );
    } catch (error) {
      console.error('could not email a removal request', (error as Error).message);
      return { ok: false, message: 'We could not send your request. Please try again later.' };
    }
  } else {
    console.error('ADMIN_EMAIL is not set, so a manual removal request has no one to approve it');
    return { ok: false, message: 'Manual requests are not available yet. Please try again later.' };
  }
  return { ok: true, message: 'Your request was sent. It takes effect once it has been checked.' };
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The approval page behind the emailed link. Opening it changes nothing; the button does. */
export async function handleManualApproval(request: Request, env: Env): Promise<Response> {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const hash = await scramble(env, `manual:${token}`);
  const row = await env.DB.prepare('SELECT payload FROM manual_removals WHERE token_hash = ? AND expires_at > ?')
    .bind(hash, Date.now())
    .first<{ payload: string }>();
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY',
  };
  const page = (body: string, status = 200) =>
    new Response(`<!doctype html><meta charset="utf-8"><title>removal request · sprlookup</title>${body}`, { status, headers });
  if (!row) return page('<p>This request is already handled or has expired.</p>', 404);
  const removal = JSON.parse(row.payload) as RemovalRequest;
  if (request.method === 'POST') {
    const outcome = await addRemoval(env, removal);
    if (outcome.ok) await env.DB.prepare('DELETE FROM manual_removals WHERE token_hash = ?').bind(hash).run();
    return page(`<p>${escape(outcome.ok ? 'Removed.' : outcome.message)}</p>`, outcome.ok ? 200 : 400);
  }
  const details = Object.entries(removal)
    .map(([key, value]) => `<li>${escape(key)}: ${escape(String(value))}</li>`)
    .join('');
  return page(`<h1>Remove this person?</h1><ul>${details}</ul><form method="post"><button>Remove</button></form>`);
}

export { clientIp };
