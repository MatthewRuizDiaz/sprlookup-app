/** Works out what a search written in plain words asks for. */
import type { Asked, Model } from '../data/ai';

export type Query =
  | { kind: 'person'; name: string; company: string }
  | { kind: 'company'; name: string; role: string }
  | { kind: 'description'; description: string; role: string };

const KINDS_OF_COMPANY = /\b(compan(y|ies)|startups|firms|funds|banks|agencies|studios|labs|brands|businesses|organi[sz]ations|nonprofits)\b/i;
const KINDS_OF_WORKER =
  /(\b(designer|engineer|developer|manager|recruiter|scientist|analyst|director|founder|marketer|researcher|consultant|associate|partner|intern|editor|writer|producer|counsel|accountant|president|lead|pm)s?|\bpeople|\b(head|vp) of [\p{L} ]+|\b(design|engineering|sales|marketing|recruiting|finance|legal|operations))$/iu;
const NAME = /^\p{Lu}[\p{L}'’.-]*( \p{Lu}[\p{L}'’.-]*){1,3}$/u;
const SUFFIX = /^(inc|llc|ltd|co|corp|gmbh|plc|sa|ag)\.?$/i;

/** Words for a job, a team or a kind of business. Words with one of these are not taken for a name. */
const NOT_A_NAME =
  /\b(design(er)?|engineer(ing)?|develop(er|ment)|manag(er|ement)|recruit(er|ing|ment)|scien(ce|tist)|analy(st|tics)|director|founder|market(er|ing)|research(er)?|consult(ant|ing)|associate|partner(ship)?|intern|editor|writer|producer|counsel|accountant|accounting|president|officer|chief|head of|vp|pm|hr|sales|finance|legal|operations|ops|product|data|software|hardware|security|support|success|talent|acquisition|learning|content|brand|growth|business|people|team|staff|someone|anyone|who|the|an?|tech|health|climate|energy|robotics|group|capital|ventures)s?\b/i;
const NAME_WORDS = /^\p{L}[\p{L}'’.-]*( \p{L}[\p{L}'’.-]*){1,3}$/u;

/** "Name at Company" or "Name, Company", plain enough that nothing needs working out. */
function clearPerson(text: string): Query | null {
  const [, name, company] = /^(.+?)\s+(?:at|@|from)\s+(.+)$/i.exec(text) ?? /^(.+?)\s*,\s*(.+)$/.exec(text) ?? [];
  if (!name || !looksLikeName(name) || SUFFIX.test(company)) return null;
  return { kind: 'person', name, company };
}

const looksLikeName = (words: string) => NAME_WORDS.test(words) && !NOT_A_NAME.test(words) && !KINDS_OF_COMPANY.test(words);

/**
 * "Name Company" with nothing between them, taken as two words of name and the rest a company.
 * Only worth trying when no company has the whole of it as its name, and only real profiles count.
 */
export function nameThenCompany(text: string): { name: string; company: string } | null {
  const words = squeeze(text).split(' ');
  const name = words.slice(0, 2).join(' ');
  // "solar firms in Austin" and the like say outright that they describe something.
  const describes = /\b(in|near|for|with|that)\b/i.test(text);
  return words.length >= 3 && words.length <= 5 && !describes && looksLikeName(name) ? { name, company: words.slice(2).join(' ') } : null;
}

/** The reading used without a model answer. */
export function plainReading(text: string): Query {
  const at = /^(.+?)\s+(?:at|@|from)\s+(.+)$/i.exec(text) ?? /^(.+?)\s*,\s*(.+)$/.exec(text);
  if (at && !SUFFIX.test(at[2])) {
    const [, left, right] = at;
    if (KINDS_OF_WORKER.test(left)) {
      return KINDS_OF_COMPANY.test(right)
        ? { kind: 'description', description: right, role: left }
        : { kind: 'company', name: right, role: left };
    }
    if (NAME.test(left) || /^[\p{L}'’.-]+( [\p{L}'’.-]+){1,3}$/u.test(left)) return { kind: 'person', name: left, company: right };
  }
  return KINDS_OF_COMPANY.test(text)
    ? { kind: 'description', description: text, role: '' }
    : { kind: 'company', name: text, role: '' };
}

/** Only words the user typed are used, so the model cannot make up a name. */
function fromModel(text: string, asked: Asked): Query | null {
  const typed = (part: unknown) =>
    typeof part === 'string' && text.toLowerCase().includes(part.trim().toLowerCase()) ? part.trim() : '';
  const [person, company, role, companies] = [asked.person, asked.company, asked.role, asked.companies].map(typed);
  if (person && company) return { kind: 'person', name: person, company };
  if (companies) return { kind: 'description', description: companies, role };
  if (company) return { kind: 'company', name: company, role };
  return null;
}

export async function readQuery(model: Model, input: string): Promise<Query> {
  const text = squeeze(input);
  // One word is a name. There is nothing to work out.
  if (!text.includes(' ')) return { kind: 'company', name: text, role: '' };
  // The model sometimes picks out only the company here, so it is not asked.
  const person = clearPerson(text);
  if (person) return person;
  const asked = await model.readQuery(text);
  return (asked && fromModel(text, asked)) || plainReading(text);
}

const squeeze = (input: string) => input.replace(/\s+/g, ' ').trim();

/** A reading kept as positions in the search, so saving it saves no name. */
export type SavedReading = { kind: Query['kind']; spans: Record<string, [number, number]> };

export function saveReading(input: string, { kind, ...parts }: Query): SavedReading {
  const text = squeeze(input).toLowerCase();
  const spans = Object.entries(parts as Record<string, string>).map(
    ([part, words]): [string, [number, number]] => [part, [Math.max(0, text.indexOf(words.toLowerCase())), words.length]],
  );
  return { kind, spans: Object.fromEntries(spans) };
}

export function openReading(input: string, { kind, spans }: SavedReading): Query {
  const text = squeeze(input);
  const parts = Object.entries(spans).map(([part, [from, length]]) => [part, text.slice(from, from + length)]);
  return { kind, ...Object.fromEntries(parts) } as Query;
}
