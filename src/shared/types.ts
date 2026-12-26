/** The contract between the lookup engine and the website. */

export const REASONS = [
  'referral',
  'career_advice',
  'sales',
  'partnership',
  'fundraising',
  'hiring',
  'question',
  'press',
] as const;
export type Reason = (typeof REASONS)[number];

export const REASON_LABELS: Record<Reason, string> = {
  referral: 'Referral',
  career_advice: 'Career advice',
  sales: 'Sales',
  partnership: 'Partnership',
  fundraising: 'Fundraising',
  hiring: 'Hiring',
  question: 'Question',
  press: 'Press',
};

export type InputKind = 'job_link' | 'company' | 'person';

export interface FindPeopleRequest {
  /** What was typed in the one box: a job link, pasted job text, a company, or a person. */
  input: string;
  reason?: Reason;
  /** Optional team or topic, which sharpens referral, career advice, sales and question. */
  topic?: string;
}

export interface Company {
  name: string;
  website: string | null;
  staffCount: number | null;
  linkedinUrl: string | null;
}

export interface Person {
  id: string;
  name: string;
  title: string;
  /** One line on why this person. */
  why: string;
  profileUrl: string | null;
  /** Up to 3 short lines from what the checks already found. Empty when not checked. */
  highlights: string[];
  /** Status only, never the address. Null when not checked. */
  email: EmailStatus | null;
}

export type FindPeopleResult =
  | { status: 'ok'; inputKind: InputKind; reason: Reason; company: Company; people: Person[]; jobClosed: boolean; note?: string }
  /** A person input. The user picks one of up to 3 matches, then getContact is called. */
  | { status: 'confirm_person'; inputKind: 'person'; reason: Reason; matches: Person[]; profileFound: boolean }
  | { status: 'need_reason'; inputKind: InputKind; reasons: readonly Reason[] }
  | { status: 'need_job_text'; message: string }
  | { status: 'company_not_found'; message: string }
  | { status: 'no_one_found'; message: string; company: Company | null; jobClosed: boolean }
  | { status: 'error'; message: string };

export type EmailStatus = 'verified' | 'unconfirmed' | 'not_found';

/** `not_checked` means the spending limit was reached. `failed` means the provider did not answer. */
export type PartState = 'ok' | 'not_checked' | 'failed';

export interface Email {
  state: PartState;
  /** null unless state is ok. */
  status: EmailStatus | null;
  address: string | null;
}

export interface Fact {
  text: string;
  sourceUrl: string;
}

export interface Post {
  text: string;
  date: string;
  url: string;
}

export interface Section<T> {
  state: PartState;
  items: T[];
}

/** Omit a section that is ok and empty, except posts, which shows "No recent posts". */
export interface Report {
  university: Section<Fact>;
  companies: Section<Fact>;
  posts: Section<Post>;
  inCommon: Section<Fact>;
}

export interface ContactPerson {
  id: string;
  name: string;
  title: string;
  profileUrl: string | null;
}

export type GetContactResult =
  | { status: 'ok'; person: ContactPerson; email: Email; report: Report; tips: readonly string[] }
  /** They now work somewhere else, so no email is looked up. */
  | { status: 'left'; person: ContactPerson; message: string }
  /** Unknown, expired or removed person. The three are deliberately indistinguishable. */
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string };

export interface Background {
  universities: string[];
  pastCompanies: string[];
}

export interface RemovalRequest {
  profileUrl?: string;
  email?: string;
  /** Used together, for people who have no profile link. */
  name?: string;
  company?: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
}
