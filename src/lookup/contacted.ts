/**
 * The people a user says they have written to, with their note on each. Only the user marks it:
 * opening a draft does not show that anything was sent. Enough is saved to list them again without
 * paying for anything, and a removal empties these records like any other about the person.
 */
import { deleteCached, getCached, isRemoved, listCached, putCached, subjectsOf } from '../data/store';
import type { Env } from '../env';
import { KEEP_MS, MAX_NOTE_CHARS } from '../rules';
import type { ContactCard, ContactedPerson, Email } from '../shared/types';
import { reportsFor } from './bounces';
import { identityOf, type PersonRecord } from './find-people';
import { emailKey, getContact } from './get-contact';
import type { Services } from './session';

export interface Saved {
  /** When they were marked, or null once unmarked with a note still to keep. */
  on: string | null;
  note: string;
  record: PersonRecord;
  email: string | null;
  card?: ContactCard;
}

const keyOf = (userId: string, personId: string) => `${userId}|${personId}`;

export const savedContact = (env: Env, userId: string, personId: string) =>
  getCached<Saved>(env, 'contacted', keyOf(userId, personId));

export async function saveContact(env: Env, userId: string, saved: Saved): Promise<void> {
  // The address is also kept as a hash, so that removal by email reaches this record.
  const subjects = await subjectsOf(env, { ...identityOf(saved.record), email: saved.email });
  await putCached(env, 'contacted', keyOf(userId, saved.record.id), saved, KEEP_MS.contacted, subjects);
}

export async function setContacted(
  env: Env,
  userId: string,
  personId: string,
  on: boolean,
  services?: Services,
): Promise<void> {
  const before = await savedContact(env, userId, personId);
  if (!on) {
    // The address goes with the mark. Only the note is kept.
    if (before?.note) return saveContact(env, userId, { on: null, note: before.note, record: before.record, email: null });
    return deleteCached(env, 'contacted', keyOf(userId, personId));
  }
  const record = (await getCached<PersonRecord>(env, 'person', personId)) ?? before?.record;
  if (!record || (await isRemoved(env, identityOf(record)))) return;
  const key = emailKey(userId, personId, await reportsFor(env, personId));
  const email = (await getCached<Email>(env, 'email4', key))?.address ?? before?.email ?? null;
  await saveContact(env, userId, { ...before, on: new Date().toISOString(), note: before?.note ?? '', record, email });
  // Opening them keeps a copy for the contacted page. It was just loaded, so this costs nothing.
  await getContact(env, userId, personId, services);
}

export async function setNote(env: Env, userId: string, personId: string, note: string): Promise<void> {
  const before = await savedContact(env, userId, personId);
  if (before) await saveContact(env, userId, { ...before, note: note.trim().slice(0, MAX_NOTE_CHARS) });
}

/** Newest first. */
export async function listContacted(env: Env, userId: string): Promise<ContactedPerson[]> {
  const people: ContactedPerson[] = [];
  for (const { on, note, record, email, card } of await listCached<Saved>(env, 'contacted', `${userId}|`)) {
    if (!on || (await isRemoved(env, { ...identityOf(record), email }))) continue;
    const { id, name, title, company } = record;
    people.push({ id, name, title, company: company?.name ?? null, email, on, note, card: card ?? null });
  }
  return people.sort((a, b) => b.on.localeCompare(a.on));
}
