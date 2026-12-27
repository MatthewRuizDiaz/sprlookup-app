/** D1 access: cache, usage, removals and users. */
import type { Env } from '../env';
import { KEEP_MS, LOOKUP_BUDGET_USD, TOTAL_DAILY_BUDGET_USD, USER_DAILY_BUDGET_USD } from '../rules';
import type { Background, RemovalRequest, User } from '../shared/types';

const normalize = (value: string) =>
  value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function profileSlug(url: string): string | null {
  const match = /linkedin\.com\/(?:in|pub)\/([^/?#\s]+)/i.exec(url);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]).toLowerCase();
  } catch {
    return match[1].toLowerCase();
  }
}

/** Keyed hash, so the removal list does not hold names or addresses. */
export async function scramble(env: Env, value: string): Promise<string> {
  const secret = env.HASH_KEY ?? (env.DATA_MODE === 'mock' ? 'mock-only-key' : undefined);
  if (!secret) throw new Error('HASH_KEY is not set');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return [...new Uint8Array(mac)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Identity {
  slug?: string | null;
  email?: string | null;
  name?: string;
  company?: string;
}

async function removalKeys(env: Env, who: Identity): Promise<{ kind: string; hash: string }[]> {
  const keys: [string, string][] = [];
  if (who.slug) keys.push(['profile', who.slug.toLowerCase()]);
  if (who.email) keys.push(['email', who.email.trim().toLowerCase()]);
  if (who.name && who.company) keys.push(['name_company', `${normalize(who.name)}|${normalize(who.company)}`]);
  return Promise.all(keys.map(async ([kind, value]) => ({ kind, hash: await scramble(env, `${kind}:${value}`) })));
}

export async function subjectsOf(env: Env, who: Identity): Promise<string[]> {
  return (await removalKeys(env, who)).map((k) => k.hash);
}

export async function isRemoved(env: Env, who: Identity): Promise<boolean> {
  const keys = await removalKeys(env, who);
  if (!keys.length) return false;
  const where = keys.map(() => '(kind = ? AND hash = ?)').join(' OR ');
  const row = await env.DB.prepare(`SELECT 1 FROM removals WHERE ${where} LIMIT 1`)
    .bind(...keys.flatMap((k) => [k.kind, k.hash]))
    .first();
  return row !== null;
}

/** For the public removal page. Also deletes what is already saved about the person. */
export async function addRemoval(env: Env, request: RemovalRequest): Promise<{ ok: boolean; message: string }> {
  const slug = request.profileUrl ? profileSlug(request.profileUrl) : null;
  if (request.profileUrl && !slug) return { ok: false, message: 'Paste a LinkedIn profile link (linkedin.com/in/…).' };
  const keys = await removalKeys(env, { slug, email: request.email, name: request.name, company: request.company });
  if (!keys.length) return { ok: false, message: 'Give a profile link, a work email, or your name and company.' };
  await env.DB.batch(
    keys.flatMap((k) => [
      env.DB.prepare('INSERT OR IGNORE INTO removals (kind, hash, created_at) VALUES (?, ?, ?)').bind(
        k.kind,
        k.hash,
        Date.now(),
      ),
      env.DB.prepare('UPDATE lookups SET data = NULL, subjects = \'\' WHERE instr(subjects, ?) > 0').bind(k.hash),
    ]),
  );
  return { ok: true, message: 'You have been removed.' };
}

/** Made-up rows are kept apart, so none of them show up after switching to live data. */
const cacheKind = (env: Env, kind: string) => (env.DATA_MODE === 'mock' ? `mock:${kind}` : kind);

export async function getCached<T>(env: Env, kind: string, key: string): Promise<T | null> {
  const row = await env.DB.prepare(
    'SELECT data FROM lookups WHERE kind = ? AND key = ? AND expires_at > ? ORDER BY id DESC LIMIT 1',
  )
    .bind(cacheKind(env, kind), key, Date.now())
    .first<{ data: string | null }>();
  return row?.data ? (JSON.parse(row.data) as T) : null;
}

export async function putCached(
  env: Env,
  kind: string,
  key: string,
  data: unknown,
  keepMs: number,
  subjects: string[] = [],
): Promise<void> {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM lookups WHERE kind = ? AND key = ? AND user_id IS NULL').bind(cacheKind(env, kind), key),
    env.DB.prepare(
      'INSERT INTO lookups (kind, key, data, subjects, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(cacheKind(env, kind), key, JSON.stringify(data), subjects.join(' '), now, now + keepMs),
  ]);
}

/** Every saved answer of a kind whose key starts with `prefix`. */
export async function listCached<T>(env: Env, kind: string, prefix: string): Promise<T[]> {
  const { results } = await env.DB.prepare(
    'SELECT data FROM lookups WHERE kind = ?1 AND key >= ?2 AND key < ?3 AND expires_at > ?4 AND data IS NOT NULL',
  )
    .bind(cacheKind(env, kind), prefix, `${prefix}\uffff`, Date.now())
    .all<{ data: string }>();
  return results.map((row) => JSON.parse(row.data) as T);
}

export async function deleteCached(env: Env, kind: string, key: string): Promise<void> {
  await env.DB.prepare('DELETE FROM lookups WHERE kind = ? AND key = ?').bind(cacheKind(env, kind), key).run();
}

/**
 * Sets money aside before a paid call. One statement, so calls running at the same time cannot
 * both slip under a limit. Returns null if the call could take the lookup or the user past one.
 */
export async function reserveSpend(
  env: Env,
  userId: string,
  lookupKey: string,
  capMicro: number,
): Promise<number | null> {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO lookups (kind, key, user_id, cost_micro, created_at, expires_at)
     SELECT 'spend', ?1, ?2, ?3, ?4, ?5
     WHERE (SELECT COALESCE(SUM(cost_micro), 0) FROM lookups
            WHERE user_id = ?2 AND kind = 'spend' AND key = ?1 AND created_at > ?6) + ?3 <= ?7
       AND (SELECT COALESCE(SUM(cost_micro), 0) FROM lookups
            WHERE user_id = ?2 AND kind = 'spend' AND created_at > ?8) + ?3 <= ?9
       AND (SELECT COALESCE(SUM(cost_micro), 0) FROM lookups
            WHERE kind = 'spend' AND created_at > ?8) + ?3 <= ?10
     RETURNING id`,
  )
    .bind(
      lookupKey,
      userId,
      capMicro,
      now,
      now + KEEP_MS.usage,
      now - KEEP_MS.list,
      LOOKUP_BUDGET_USD * 1_000_000,
      now - 24 * 60 * 60 * 1000,
      USER_DAILY_BUDGET_USD * 1_000_000,
      TOTAL_DAILY_BUDGET_USD * 1_000_000,
    )
    .first<{ id: number }>();
  return row?.id ?? null;
}

/** Replaces the reserved cap with what was charged. */
export async function settleSpend(env: Env, id: number, costMicro: number): Promise<void> {
  await env.DB.prepare('UPDATE lookups SET cost_micro = ? WHERE id = ?').bind(costMicro, id).run();
}

/** Run hourly, so that an email kept for a day is gone soon after. */
export async function purgeExpired(env: Env): Promise<void> {
  const now = Date.now();
  await env.DB.batch([
    ...['lookups', 'codes', 'limits', 'manual_removals'].map((table) =>
      env.DB.prepare(`DELETE FROM ${table} WHERE expires_at <= ?`).bind(now),
    ),
    // Emails saved when they were kept for longer.
    env.DB.prepare("DELETE FROM lookups WHERE kind IN ('email3', 'mock:email3')"),
  ]);
}

/** Counts one use and says whether it is still within `max` for the current window. */
export async function allow(env: Env, key: string, [max, windowMs]: readonly [number, number]): Promise<boolean> {
  const window = Math.floor(Date.now() / windowMs);
  const row = await env.DB.prepare(
    `INSERT INTO limits (key, window, count, expires_at) VALUES (?, ?, 1, ?)
     ON CONFLICT (key, window) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(key, window, (window + 1) * windowMs)
    .first<{ count: number }>();
  return row!.count <= max;
}

/** `email` must already be proven to belong to the person signing in. */
export async function upsertUser(env: Env, email: string): Promise<User> {
  const row = await env.DB.prepare(
    `INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (email) DO UPDATE SET email = excluded.email
     RETURNING id, email, name`,
  )
    .bind(crypto.randomUUID(), email, email.split('@')[0], Date.now())
    .first<User>();
  return row!;
}

export async function getUser(env: Env, userId: string): Promise<User | null> {
  return env.DB.prepare('SELECT id, email, name FROM users WHERE id = ?').bind(userId).first<User>();
}

export async function getBackground(env: Env, userId: string): Promise<Background> {
  const row = await env.DB.prepare('SELECT universities, past_companies FROM users WHERE id = ?')
    .bind(userId)
    .first<{ universities: string; past_companies: string }>();
  return {
    universities: row ? (JSON.parse(row.universities) as string[]) : [],
    pastCompanies: row ? (JSON.parse(row.past_companies) as string[]) : [],
  };
}

export async function saveBackground(env: Env, userId: string, background: Background): Promise<void> {
  const clean = (list: string[]) => [...new Set(list.map((s) => s.trim().slice(0, 100)).filter(Boolean))].slice(0, 20);
  await env.DB.prepare('UPDATE users SET universities = ?, past_companies = ? WHERE id = ?')
    .bind(JSON.stringify(clean(background.universities)), JSON.stringify(clean(background.pastCompanies)), userId)
    .run();
}
