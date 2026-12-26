/**
 * Workday career sites fill their pages in the browser, so this reads the same public job
 * data the page itself loads. Returns null for anything that is not a Workday job.
 */
import { redact } from '../lookup/records';

export interface WorkdayJob {
  /** Blank when the employer leaves it out. */
  company: string;
  title: string;
  country: string | null;
  text: string;
}

export function workdayDataUrl(link: string): string | null {
  const url = new URL(link);
  const tenant = /^([\w-]+)\.wd\d+\.myworkdayjobs\.com$/i.exec(url.hostname)?.[1];
  if (!tenant) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (/^[a-z]{2}-[a-z]{2}$/i.test(parts[0] ?? '')) parts.shift();
  const [site, kind, ...job] = parts;
  if (kind !== 'job' || !job.length) return null;
  return `https://${url.hostname}/wday/cxs/${tenant}/${site}/job/${job.join('/')}`;
}

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#xa0;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

export async function fetchWorkdayJob(link: string): Promise<WorkdayJob | null> {
  const data = workdayDataUrl(link);
  if (!data) return null;
  try {
    const response = await fetch(data, {
      headers: { 'User-Agent': 'Sprlookup/0.1', Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as any;
    const posting = body?.jobPostingInfo;
    if (!posting?.title) return null;
    return {
      company: String(body.hiringOrganization?.name ?? '').trim(),
      title: String(posting.title),
      country: posting.jobRequisitionLocation?.country?.alpha2Code ?? null,
      text: redact(plain(String(posting.jobDescription ?? ''))),
    };
  } catch {
    return null;
  }
}
