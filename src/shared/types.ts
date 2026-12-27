/** The contract between the lookup engine and the website. */

export type InputKind = 'job_link' | 'company' | 'person';

export interface FindPeopleRequest {
  /** What was typed in the one box: a job link, pasted job text, a company, or a person. */
  input: string;
  /** A job title to put first. Unset lets a job link use the job's own title. */
  role?: string;
  /** Which page of the company's people, from 1. */
  page?: number;
  /** The website of the company meant, when picked from a description's results. */
  site?: string;
}

export interface CompanyHit {
  name: string;
  /** Industry and place, or the website, as the source gives them. */
  detail: string;
  /** What the box would hold to open this company. */
  input: string;
  site?: string;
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
  location: string;
  profileUrl: string | null;
  /** Why they are among the matches: what you share with them, or the job's hiring team. */
  highlights: string[];
  /** The day this user marked them as contacted, or null. */
  contacted: string | null;
}

export type FindPeopleResult =
  | {
      status: 'ok';
      inputKind: InputKind;
      company: Company;
      /** The job title matches were made against, or empty. */
      role: string;
      /** Exact matches, shown above the list on the first page. */
      top: Person[];
      /** Everyone else, in the order the search returns them. */
      people: Person[];
      page: number;
      more: boolean;
      jobClosed: boolean;
      note?: string;
    }
  /** A person input. The user picks one of up to 3 matches, then getContact is called. */
  | { status: 'confirm_person'; inputKind: 'person'; matches: Person[]; profileFound: boolean; company: string | null }
  /** A company name or a description. The user picks a company, then sees its people. */
  | { status: 'companies'; companies: CompanyHit[]; role: string; note?: string }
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
  /** 'yours' when this user reported an address for them, 'theirs' when another user reported this one. */
  bounced?: 'yours' | 'theirs';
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
  | { status: 'ok'; person: ContactPerson; contacted: string | null; note: string; employer: Employer | null; email: Email; report: Report; tips: readonly string[] }
  /** They now work somewhere else, so no email is looked up. */
  | { status: 'left'; person: ContactPerson; employer: Employer | null; message: string }
  /** Unknown, expired or removed person. The three are deliberately indistinguishable. */
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string };

/** What the short profile on the contacted page shows, as last loaded. */
export interface ContactCard {
  profileUrl: string | null;
  employer: Employer | null;
  email: Email;
  report: Report;
}

/** A row on the page of people the user has written to, as saved when they were marked. */
export interface ContactedPerson {
  id: string;
  name: string;
  title: string;
  company: string | null;
  email: string | null;
  on: string;
  note: string;
  /** Null when their profile could not be loaded at the time. */
  card: ContactCard | null;
}

/** Where the person works now, to go on to their colleagues. */
export interface Employer {
  name: string;
  /** What the box would hold to open the company. */
  input: string;
}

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
