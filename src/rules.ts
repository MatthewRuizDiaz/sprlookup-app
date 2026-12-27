/** Every tunable lookup rule, in one place. */
const DAY = 24 * 60 * 60 * 1000;

/** At most this many exact matches go above a company's list of people. */
export const MAX_TOP_MATCHES = 10;
/** Of the user's schools, and of their past employers, how many are looked for at a company. */
export const MAX_SHARED_CHECKS = 2;
export const MAX_PERSON_MATCHES = 3;
/** This many users reporting an address as bounced stops it being offered to anyone. */
export const BOUNCES_TO_BLOCK = 2;
/** The user's note on someone they contacted. */
export const MAX_NOTE_CHARS = 500;
/** Companies shown for a name or a description. */
export const MAX_COMPANY_RESULTS = 25;
/** A description lists fewer: more results cost more. */
export const DESCRIBED_COMPANIES = 10;
/** Of same-named companies, how many are opened to find the one with a given website. */
export const MAX_SITE_CHECKS = 3;
export const MAX_POSTS = 3;
export const POST_MAX_AGE_MS = 365 * DAY;
export const POST_MAX_CHARS = 280;

/** Treg data only, for one search, or for opening one person. */
export const LOOKUP_BUDGET_USD = 0.2;
/**
 * The next four are not in the rules doc. Anyone with an email address can sign up and every
 * lookup spends the owner's Treg balance.
 */
export const USER_DAILY_SEARCHES = 100;
export const USER_DAILY_PEOPLE = 30;
export const USER_DAILY_BUDGET_USD = 2;
export const TOTAL_DAILY_BUDGET_USD = 5;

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
  /** A found email, whatever its status. A user's own contacted list keeps a copy for longer. */
  email: 1 * DAY,
  /** Scrambled records of addresses reported as bounced. */
  bounce: 5 * 365 * DAY,
  /** The user's own note that they wrote to someone. */
  contacted: 5 * 365 * DAY,
  /** The longest any usage record is kept. */
  usage: 30 * DAY,
};

/** Treg endpoint and the price cap sent with every call. Providers are always named. */
export const ENDPOINTS = {
  job: { id: 'harvestapi.linkedin.job.get', method: 'GET', capUsd: 0.002 },
  companySearch: { id: 'harvestapi.linkedin.company.search', method: 'GET', capUsd: 0.005 },
  company: { id: 'harvestapi.linkedin.company.profile', method: 'GET', capUsd: 0.005 },
  // Companies from a description. About $0.007 for ten.
  describedCompanies: { id: 'exa.companies.search', method: 'POST', capUsd: 0.01 },
  peopleSearch: { id: 'harvestapi.linkedin.profile.search', method: 'GET', capUsd: 0.005 },
  profile: { id: 'harvestapi.linkedin.user.profile.main', method: 'GET', capUsd: 0.005 },
  posts: { id: 'harvestapi.linkedin.user.posts', method: 'GET', capUsd: 0.005 },
  findEmail: { id: 'anymailfinder.people.email.find', method: 'POST', capUsd: 0.02 },
  // Asked only when the first finder has no address. It answers 404 for "no one found".
  findEmailBackup: { id: 'crawl4ai.people.email.find', method: 'GET', capUsd: 0.002, missIs404: true },
  verifyEmail: { id: 'millionverifier.people.email.verify', method: 'GET', capUsd: 0.002 },
} as const;
export type Endpoint = (typeof ENDPOINTS)[keyof typeof ENDPOINTS];

export const EMAIL_TIPS = [
  'Send one at a time, from your own inbox.',
  'Plain text, no attachments, at most one link.',
  'Make it easy to say no.',
] as const;
