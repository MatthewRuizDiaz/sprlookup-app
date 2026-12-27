/** The job a posting's title names, without seniority or team, used to filter a company's people. */

const SENIORITY = /\b(senior|sr\.?|(?<!of )staff|principal|junior|jr\.?|lead|entry[- ]level|intern(ship)?|i{1,3}|iv)(?=\s|$)/gi;

export const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

export function titleRole(title: string): string {
  const [first = '', ...rest] = tidy(title).split(/\s*(?:,|\||\(|\)|:| [-–—] )\s*/).filter(Boolean);
  const role = tidy(first.replace(SENIORITY, ' '));
  // "Manager, Software Engineering" names the job across both parts.
  return /^(manager|director|head|vp)$/i.test(role) && rest.length ? `${rest[0]} ${role}` : role;
}
