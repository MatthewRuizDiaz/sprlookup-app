/** Every tunable lookup rule, in one place. */
import type { JobFocus } from './lookup/job-focus';
import type { Reason } from './shared/types';

const DAY = 24 * 60 * 60 * 1000;

export const LIST_LENGTH = 5;
/** Ranked candidates to draw from when people are checked before a company list is shown. */
export const POOL_LENGTH = 10;
/**
 * People shown for a company or job, each confirmed as current staff with a work email.
 * 5 goes with LOOKUP_BUDGET_USD = 0.2, and 3 with 0.1. Change the two together.
 */
export const CHECKED_LIST_LENGTH = 5;
export const MAX_PERSON_MATCHES = 3;
/** Fewer good people than this triggers one broader search. */
export const MIN_GOOD_PEOPLE = 3;
export const MAX_SEARCH_TITLES = 5;
/** At or below this many staff, founders come first. */
export const SMALL_COMPANY_STAFF = 50;
export const MAX_POSTS = 3;
export const POST_MAX_AGE_MS = 365 * DAY;
export const POST_MAX_CHARS = 280;

/** Treg data only, for one input and the people opened from it. */
export const LOOKUP_BUDGET_USD = 0.2;
/**
 * The next three are not in the rules doc. Anyone with an email address can sign up and every
 * lookup spends the owner's Treg balance.
 */
export const USER_DAILY_LOOKUPS = 20;
export const USER_DAILY_BUDGET_USD = 2;
export const TOTAL_DAILY_BUDGET_USD = 3;

export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
/** [how many, per how long] */
export const EMAIL_LIMITS = {
  sendPerEmailShort: [1, 60 * 1000],
  sendPerEmail: [5, 60 * 60 * 1000],
  sendPerIp: [10, 60 * 60 * 1000],
  sendTotal: [200, DAY],
  guessPerEmail: [20, DAY],
  guessPerIp: [30, 60 * 60 * 1000],
  manualPerIp: [3, DAY],
  manualTotal: [20, DAY],
} as const;

export const KEEP_MS = {
  job: 1 * DAY,
  company: 30 * DAY,
  list: 7 * DAY,
  profile: 7 * DAY,
  posts: 7 * DAY,
  emailVerified: 30 * DAY,
  emailOther: 7 * DAY,
  /** The longest any usage record is kept. */
  usage: 30 * DAY,
};

/** Treg endpoint and the price cap sent with every call. Providers are always named. */
export const ENDPOINTS = {
  job: { id: 'harvestapi.linkedin.job.get', method: 'GET', capUsd: 0.002 },
  companySearch: { id: 'harvestapi.linkedin.company.search', method: 'GET', capUsd: 0.005 },
  company: { id: 'harvestapi.linkedin.company.profile', method: 'GET', capUsd: 0.005 },
  peopleSearch: { id: 'harvestapi.linkedin.profile.search', method: 'GET', capUsd: 0.005 },
  profile: { id: 'harvestapi.linkedin.user.profile.main', method: 'GET', capUsd: 0.005 },
  posts: { id: 'harvestapi.linkedin.user.posts', method: 'GET', capUsd: 0.005 },
  findEmail: { id: 'anymailfinder.people.email.find', method: 'POST', capUsd: 0.02 },
  // Asked only when the first finder has no address. It answers 404 for "no one found".
  findEmailBackup: { id: 'crawl4ai.people.email.find', method: 'GET', capUsd: 0.002, missIs404: true },
  verifyEmail: { id: 'millionverifier.people.email.verify', method: 'GET', capUsd: 0.002 },
} as const;
export type Endpoint = (typeof ENDPOINTS)[keyof typeof ENDPOINTS];

export interface ReasonRule {
  first: string;
  then: string;
  /** Search titles to start from. `topic` is the team, job title or topic, when known. */
  titles: (topic?: string) => string[];
}

/** For a job opening: people doing that job or on its team, that function's managers, then recruiters. */
export const jobTitles = (job: JobFocus) =>
  some(job.role, job.team ?? undefined, job.field ? `${job.field} manager` : 'manager', 'recruiter', 'talent');

const some = (...titles: (string | undefined)[]) => titles.filter((t): t is string => Boolean(t));

export const REASON_RULES: Record<Reason, ReasonRule> = {
  referral: {
    first: 'People on the target team, at the same level or one up',
    then: 'Recruiters',
    titles: (t) => (t ? some(t, 'manager', 'recruiter', 'talent') : ['recruiter', 'talent', 'team lead', 'manager']),
  },
  career_advice: {
    first: 'People a few years ahead in the target role',
    then: 'Managers of that team',
    titles: (t) => (t ? some(t, 'senior', 'lead', 'manager') : ['recruiter', 'talent', 'team lead', 'manager']),
  },
  sales: {
    first: 'Head of the team that would use what you sell',
    then: 'Operations or procurement; founder if small',
    titles: (t) =>
      t ? [`head of ${t}`, `director ${t}`, `VP ${t}`, 'procurement'] : ['operations', 'procurement', 'founder'],
  },
  partnership: {
    first: 'Partnerships or business development lead',
    then: 'Founder or head of the related product',
    titles: () => ['partnerships', 'business development', 'alliances', 'founder'],
  },
  fundraising: {
    first: 'Partners and investment team at a fund; program officers at a foundation',
    then: 'Associates',
    titles: () => ['partner', 'principal', 'investment', 'program officer'],
  },
  hiring: {
    first: 'Likely hiring manager',
    then: 'Recruiter, then someone on the team',
    titles: (t) => some(t ? `${t} manager` : 'manager', 'head of', 'recruiter', 'talent acquisition'),
  },
  question: {
    first: 'Person closest to the topic',
    then: 'Community or support lead; founder if small',
    titles: (t) => some(t, 'community', 'support', 'communications'),
  },
  press: {
    first: 'Reporters and editors at a publication; otherwise communications and PR',
    then: 'Head of marketing',
    titles: () => ['reporter', 'editor', 'communications', 'media relations', 'PR'],
  },
};

export const EMAIL_TIPS = [
  'Send one at a time, from your own inbox.',
  'Plain text, no attachments, at most one link.',
  'Make it easy to say no.',
] as const;
