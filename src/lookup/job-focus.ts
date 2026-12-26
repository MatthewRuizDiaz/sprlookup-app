/** What a job opening is about, used to search for and rank the people closest to it. */

export interface JobFocus {
  /** The opening's title, without seniority or team: "Software Engineer". */
  role: string;
  /** The team the job is on, when the posting says. */
  team: string | null;
  /** Its job function, as used in "engineering manager". */
  field: string | null;
}

/** [function name, what a headline in that function says] */
const FIELDS: [string, RegExp][] = [
  ['data', /\b(data (scien|analy|engineer)\w*|machine learning|analytics)/i],
  ['product', /\bproduct (manag|own|lead)\w*/i],
  ['design', /\b(design(er)?|ux|ui)\b/i],
  ['engineering', /\b(engineer(ing)?|developer|software|swe|sre)\b/i],
  ['marketing', /\b(marketing|marketer|growth|brand)\b/i],
  ['sales', /\b(sales|account executive)\b/i],
  ['finance', /\b(finance|financial|accounting|accountant)\b/i],
  ['legal', /\b(legal|counsel|attorney)\b/i],
  ['operations', /\b(operations|logistics|supply chain)\b/i],
  ['communications', /\b(communications|public relations)\b/i],
];

export const fieldPattern = (field: string) => FIELDS.find(([name]) => name === field)![1];

const NOT_A_TEAM =
  /\b(remote|hybrid|on-?site|intern(ship)?|new grad|graduate|university|contract|temporary|full[- ]?time|part[- ]?time|united states|usa?|emea|apac|20\d\d)\b|^(i{1,3}|iv|v|l\d|[fmdx/]+)$/i;

const SENIORITY = /\b(senior|sr\.?|(?<!of )staff|principal|junior|jr\.?|lead|entry[- ]level|intern(ship)?|i{1,3}|iv)(?=\s|$)/gi;

export const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

export function jobFocus(title: string, team?: string | null): JobFocus | null {
  const [first = '', ...rest] = tidy(title).split(/\s*(?:,|\||\(|\)|:| [-–—] )\s*/).filter(Boolean);
  let role = tidy(first.replace(SENIORITY, ' '));
  // "Manager, Software Engineering" names the job across both parts.
  if (/^(manager|director|head|vp)$/i.test(role) && rest.length) role = `${rest.shift()} ${role}`;
  if (!role) return null;
  return {
    role,
    team: tidy(team ?? '') || rest.find((part) => !NOT_A_TEAM.test(part)) || null,
    field: FIELDS.find(([, pattern]) => pattern.test(role))?.[0] ?? null,
  };
}
