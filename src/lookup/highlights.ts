/** The short lines shown for a person in the list, what you share with them first. */
import type { Background } from '../shared/types';
import { sameName, type Profile } from './records';

export const shared = (mine: string[], theirs: string[]) => theirs.filter((t) => mine.some((m) => sameName(m, t)));

export function highlights(profile: Profile, company: string, background: Background): string[] {
  const past = profile.companies.filter((c) => !sameName(c, company));
  const attended = shared(background.universities, profile.universities);
  const workedAt = shared(background.pastCompanies, past);
  const otherPast = past.filter((c) => !workedAt.includes(c)).slice(0, 2);
  const otherSchools = profile.universities.filter((u) => !attended.includes(u));
  return [
    ...attended.map((u) => `You both attended ${u}`),
    ...workedAt.map((c) => `You have both worked at ${c}`),
    ...(otherPast.length ? [`Previously at ${otherPast.join(', ')}`] : []),
    ...otherSchools.slice(0, 1),
  ].slice(0, 3);
}
