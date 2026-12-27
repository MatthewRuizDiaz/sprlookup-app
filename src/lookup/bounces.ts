/**
 * Addresses users say bounced. Only scrambled forms are kept. The user who reports one is never
 * offered it again. One report is not enough to take it from everyone: others get a fresh check and
 * are told of the report. A second user's report blocks it.
 */
import { getCached, putCached, scramble, subjectsOf } from '../data/store';
import type { Env } from '../env';
import { BOUNCES_TO_BLOCK, KEEP_MS } from '../rules';
import { identityOf, type PersonRecord } from './find-people';

/** For one person: each reported address, and who reported it. */
export type Reports = Record<string, string[]>;

const addressKey = (env: Env, address: string) => scramble(env, `bounced:${address.trim().toLowerCase()}`);
const userKey = (env: Env, userId: string) => scramble(env, `reporter:${userId}`);

export const reportsFor = async (env: Env, personId: string): Promise<Reports> =>
  (await getCached<Reports>(env, 'bounce', personId)) ?? {};

export async function recordBounce(env: Env, userId: string, record: PersonRecord, address: string): Promise<void> {
  const reports = await reportsFor(env, record.id);
  const [at, by] = [await addressKey(env, address), await userKey(env, userId)];
  reports[at] = [...new Set([...(reports[at] ?? []), by])];
  await putCached(env, 'bounce', record.id, reports, KEEP_MS.bounce, await subjectsOf(env, identityOf(record)));
}

/** How an address stands for this user: fine, reported by someone else, or not to be offered. */
export async function standing(env: Env, userId: string, reports: Reports, address: string) {
  const by = reports[await addressKey(env, address)];
  if (!by) return 'fine';
  return by.length >= BOUNCES_TO_BLOCK || by.includes(await userKey(env, userId)) ? 'blocked' : 'doubted';
}

export const hasReported = async (env: Env, userId: string, reports: Reports) => {
  const by = await userKey(env, userId);
  return Object.values(reports).some((users) => users.includes(by));
};
