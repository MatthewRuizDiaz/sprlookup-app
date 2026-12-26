/** Six-digit codes that prove someone reads an inbox. */
import { allow, scramble } from '../data/store';
import type { Env } from '../env';
import { CODE_MAX_ATTEMPTS, CODE_TTL_MS, EMAIL_LIMITS } from '../rules';
import { codeEmail, type Purpose } from './code-email';
import { sendEmail } from './email';

export type { Purpose };
export type Outcome = { ok: boolean; message: string };

export function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email) ? email : null;
}

export const clientIp = (request: Request) => request.headers.get('CF-Connecting-IP') ?? 'unknown';

function randomCode(): string {
  // Reject the uneven tail so every code is equally likely.
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value);
  while (value[0] >= limit);
  return String(value[0] % 1_000_000).padStart(6, '0');
}

export async function issueCode(env: Env, purpose: Purpose, email: string, ip: string, payload = ''): Promise<Outcome> {
  const emailHash = await scramble(env, `code:${email}`);
  const allowed =
    (await allow(env, `send-ip:${await scramble(env, `ip:${ip}`)}`, EMAIL_LIMITS.sendPerIp)) &&
    (await allow(env, `send-short:${emailHash}`, EMAIL_LIMITS.sendPerEmailShort)) &&
    (await allow(env, `send:${emailHash}`, EMAIL_LIMITS.sendPerEmail)) &&
    (await allow(env, 'send-total', EMAIL_LIMITS.sendTotal));
  if (!allowed) return { ok: false, message: 'Too many codes were requested. Wait a while and try again.' };

  const code = randomCode();
  await env.DB.prepare(
    `INSERT OR REPLACE INTO codes (purpose, email_hash, code_hash, payload, attempts, expires_at)
     VALUES (?, ?, ?, ?, 0, ?)`,
  )
    .bind(purpose, emailHash, await scramble(env, `${purpose}:${email}:${code}`), payload, Date.now() + CODE_TTL_MS)
    .run();
  const { subject, text, html } = codeEmail(purpose, code, env.PUBLIC_URL);
  try {
    await sendEmail(env, email, subject, text, html);
  } catch (error) {
    console.error('sending a code failed', (error as { code?: string }).code ?? (error as Error).message);
    return { ok: false, message: 'We could not send the email. Please try again later.' };
  }
  return { ok: true, message: 'Check your email for a 6-digit code.' };
}

/** Returns the stored payload if the code is right. A right code works once. */
export async function redeemCode(
  env: Env,
  purpose: Purpose,
  email: string,
  code: string,
  ip: string,
): Promise<{ payload: string } | null> {
  const emailHash = await scramble(env, `code:${email}`);
  const allowed =
    (await allow(env, `guess-ip:${await scramble(env, `ip:${ip}`)}`, EMAIL_LIMITS.guessPerIp)) &&
    (await allow(env, `guess:${emailHash}`, EMAIL_LIMITS.guessPerEmail));
  if (!allowed) return null;
  // Count the attempt first, so parallel guesses cannot share one.
  const pending = await env.DB.prepare(
    `UPDATE codes SET attempts = attempts + 1
     WHERE purpose = ? AND email_hash = ? AND attempts < ? AND expires_at > ?
     RETURNING code_hash`,
  )
    .bind(purpose, emailHash, CODE_MAX_ATTEMPTS, Date.now())
    .first<{ code_hash: string }>();
  const given = await scramble(env, `${purpose}:${email}:${code.replace(/\s/g, '')}`);
  if (pending?.code_hash !== given) return null;
  return env.DB.prepare('DELETE FROM codes WHERE purpose = ? AND email_hash = ? AND code_hash = ? RETURNING payload')
    .bind(purpose, emailHash, given)
    .first<{ payload: string }>();
}
