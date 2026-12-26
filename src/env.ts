export interface Env {
  DB: D1Database;
  /** Website sign-in sessions. The name is from when the namespace also held OAuth grants. */
  OAUTH_KV: KVNamespace;
  AI?: Ai;
  PUBLIC_URL: string;
  DATA_MODE: 'mock' | 'live';
  AI_MODEL: string;
  TREG_TOKEN?: string;
  EMAIL?: SendEmail;
  EMAIL_FROM: string;
  /** Where manual removal requests are sent. A secret, so it stays out of the repository. */
  ADMIN_EMAIL?: string;
  HASH_KEY?: string;
}
