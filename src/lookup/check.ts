/**
 * Before a company list is shown: is each person still there, and can we find their work email?
 * What is fetched here is saved, so opening the person does not pay for it again.
 */
import { getBackground } from '../data/store';
import { CHECKED_LIST_LENGTH } from '../rules';
import type { Background, EmailStatus } from '../shared/types';
import { hasLeft, roleAt } from './employment';
import { highlights } from './highlights';
import { loadProfile, type PersonRecord } from './find-people';
import { loadEmail, Removed } from './get-contact';
import { OverBudget, type Session } from './session';

export interface Candidate {
  record: PersonRecord;
  why: string;
  /** Both filled in when the person passes. */
  email?: EmailStatus;
  highlights?: string[];
}

type Outcome = 'ready' | 'gone' | 'no_email' | 'over_budget' | 'failed';

async function check(session: Session, candidate: Candidate, background: Background): Promise<Outcome> {
  const { record } = candidate;
  const company = record.company!;
  try {
    const profile = record.slug ? await loadProfile(session, record.slug) : null;
    // An empty answer says nothing about where they work now.
    if (record.slug && !profile) return 'failed';
    if (!profile || hasLeft(profile, company)) return 'gone';
    const role = roleAt(profile, company);
    // Nothing on the profile says they are there now.
    if (!role) return 'gone';
    if (role.title) record.title = `${role.title} at ${role.company}`;
    const email = await loadEmail(session, record, company);
    if (!email.address || !email.status || email.status === 'not_found') return 'no_email';
    candidate.email = email.status;
    candidate.highlights = highlights(profile, company.name, background);
    return 'ready';
  } catch (error) {
    if (error instanceof Removed) return 'gone';
    if (error instanceof OverBudget) return 'over_budget';
    console.warn('check failed', error instanceof Error ? error.message : error);
    return 'failed';
  }
}

export interface Checked<C extends Candidate> {
  /** Only people confirmed as current staff with a work email, in rank order. */
  ready: C[];
  /** Why there are fewer than the usual number, for the user. Null when nothing was passed over. */
  shortfall: string | null;
}

/** Takes candidates best first. `limited` means the spending limit already stopped the search. */
export async function checkCandidates<C extends Candidate>(
  session: Session,
  candidates: C[],
  limited: boolean,
): Promise<Checked<C>> {
  const queue = [...candidates];
  const background = await getBackground(session.env, session.userId);
  const by: Record<Outcome, C[]> = { ready: [], gone: [], no_email: [], over_budget: [], failed: [] };

  // Over the limit, keep going: people already checked on this link cost nothing.
  while (queue.length && by.ready.length < CHECKED_LIST_LENGTH) {
    // Never more at once than are still wanted, so no email is paid for that will not be shown.
    const batch = queue.splice(0, CHECKED_LIST_LENGTH - by.ready.length);
    const outcomes = await Promise.all(batch.map((c) => check(session, c, background)));
    batch.forEach((c, i) => by[outcomes[i]].push(c));
  }

  let shortfall: string | null = null;
  if (by.ready.length < CHECKED_LIST_LENGTH) {
    if (limited || by.over_budget.length) {
      shortfall = 'This search reached its spending limit before more people could be checked.';
    } else if (by.failed.length) {
      shortfall = 'Some people could not be checked just now.';
    } else if (by.gone.length || by.no_email.length) {
      shortfall = 'The others we looked at have left, or we found no work email for them.';
    }
  }
  return { ready: by.ready, shortfall };
}
