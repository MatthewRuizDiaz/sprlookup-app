/** Sign-in by emailed code for the website. */
import { upsertUser } from '../data/store';
import type { Env } from '../env';
import type { User } from '../shared/types';
import { issueCode, normalizeEmail, redeemCode, type Outcome } from './codes';

export async function requestSignInCode(env: Env, email: string, ip: string): Promise<Outcome> {
  const address = normalizeEmail(email);
  return address ? issueCode(env, 'signin', address, ip) : { ok: false, message: 'Enter a valid email address.' };
}

/** Returns the user, creating them on first sign-in, or null if the code is wrong or expired. */
export async function verifySignInCode(env: Env, email: string, code: string, ip: string): Promise<User | null> {
  const address = normalizeEmail(email);
  if (!address || !(await redeemCode(env, 'signin', address, code, ip))) return null;
  return upsertUser(env, address);
}
