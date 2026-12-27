/** Works out what was typed in the one box. */
import { profileSlug } from '../data/store';

export type ParsedInput =
  | { kind: 'job_link'; url: string; linkedinJobId: string | null }
  | { kind: 'job_link'; text: string }
  | { kind: 'company'; name: string; linkedinUrl: string | null; website: string | null }
  | { kind: 'person'; slug: string }
  /** A guess is a reading of words that may not name a person at all. */
  | { kind: 'person'; name: string; company: string; guess?: boolean };

const JOB_HOSTS = /(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|smartrecruiters\.com|workable\.com|indeed\.com)$/i;
const COMPANY_SUFFIX = /^(inc|llc|ltd|co|corp|gmbh|plc|sa|ag)\.?$/i;

export function parseInput(raw: string): ParsedInput {
  const input = raw.trim();
  if (input.includes('\n') || input.length > 200 && !/^https?:\/\/\S+$/i.test(input)) return { kind: 'job_link', text: input };

  const slug = profileSlug(input);
  if (slug) return { kind: 'person', slug };

  if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(input)) {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    const host = url.hostname.replace(/^www\./, '');
    if (/(^|\.)linkedin\.com$/i.test(host)) {
      const company = /\/company\/([^/]+)/.exec(url.pathname)?.[1];
      if (company) {
        return { kind: 'company', name: company, linkedinUrl: `https://www.linkedin.com/company/${company}/`, website: null };
      }
      const id = url.searchParams.get('currentJobId') ?? /\/jobs\/view\/(?:[^/]*-)?(\d+)/.exec(url.pathname)?.[1] ?? null;
      return { kind: 'job_link', url: url.href, linkedinJobId: id };
    }
    const isJob = JOB_HOSTS.test(host) || /^(jobs|careers)\./i.test(host) || /\/(jobs?|careers|positions|openings)\//i.test(url.pathname) || url.searchParams.has('gh_jid');
    if (isJob) return { kind: 'job_link', url: url.href, linkedinJobId: null };
    return { kind: 'company', name: host.split('.')[0], linkedinUrl: null, website: `https://${host}` };
  }

  const person = /^(.+?)(?:\s+at\s+|\s+@\s+|\s*,\s*)(.+)$/i.exec(input);
  if (person) {
    const [, name, company] = person;
    const words = name.split(/\s+/);
    const looksLikeName = words.length >= 2 && words.length <= 4 && words.every((w) => /^\p{L}[\p{L}'’.-]*$/u.test(w));
    if (looksLikeName && !COMPANY_SUFFIX.test(company)) return { kind: 'person', name, company };
  }
  return { kind: 'company', name: input, linkedinUrl: null, website: null };
}
