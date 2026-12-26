/** The website's sign-in session: a random token in a cookie, pointing at the user in KV. */
import type { Env } from '../env';
import { getUser } from '../data/store';
import type { User } from '../shared/types';

const COOKIE = '__Host-session';
const TTL_SECONDS = 30 * 24 * 60 * 60;
const key = (token: string) => `session:${token}`;

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

function tokenFrom(request: Request): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE && value) return value;
  }
  return null;
}

/** Returns the Set-Cookie header value. */
export async function createSession(env: Env, userId: string): Promise<string> {
  const token = crypto.randomUUID();
  await env.OAUTH_KV.put(key(token), userId, { expirationTtl: TTL_SECONDS });
  return cookie(token, TTL_SECONDS);
}

export async function sessionUser(env: Env, request: Request): Promise<User | null> {
  const token = tokenFrom(request);
  const userId = token ? await env.OAUTH_KV.get(key(token)) : null;
  return userId ? getUser(env, userId) : null;
}

/** Returns the Set-Cookie header value that signs the browser out. */
export async function endSession(env: Env, request: Request): Promise<string> {
  const token = tokenFrom(request);
  if (token) await env.OAUTH_KV.delete(key(token));
  return cookie('', 0);
}
