/**
 * Turns provider answers into the few work facts Sprlookup keeps. Anything not copied here,
 * including personal email, phone, address and family details, is never saved.
 */
import { MAX_POSTS, POST_MAX_AGE_MS, POST_MAX_CHARS } from '../rules';
import type { Company, Post } from '../shared/types';

export interface Profile {
  slug: string;
  name: string;
  headline: string;
  profileUrl: string;
  current: { title: string; company: string; companySlug: string | null }[];
  companies: string[];
  universities: string[];
}

export interface CompanyRecord extends Company {
  slug: string | null;
}

/** Removes addresses and phone numbers people put in headlines and posts. */
export const redact = (text: string) =>
  text.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[removed]').replace(/\+?\d[\d\s().-]{8,}\d/g, '[removed]');

export const normalizeName = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|co|gmbh|plc)\b\.?/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Whole-word containment either way, so "Acme" matches "Acme Robotics". */
export function sameName(a: string, b: string): boolean {
  const [x, y] = [` ${normalizeName(a)} `, ` ${normalizeName(b)} `];
  return x.trim() !== '' && y.trim() !== '' && (x.includes(y) || y.includes(x));
}

const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

export function toProfile(slug: string, element: any): Profile | null {
  const name = [element?.firstName, element?.lastName].filter(Boolean).join(' ');
  if (!name) return null;
  const experience: any[] = element.experience ?? [];
  const roles: any[] = element.currentPosition?.length
    ? element.currentPosition
    : experience.filter((role) => !role.endDate?.text || /present/i.test(role.endDate.text));
  return {
    slug,
    name,
    headline: redact(String(element.headline ?? '')),
    profileUrl: `https://www.linkedin.com/in/${encodeURIComponent(slug)}`,
    current: roles
      .filter((role) => role.companyName)
      .map((role) => ({
        title: redact(String(role.position ?? '')),
        company: String(role.companyName),
        companySlug: role.companyUniversalName ?? null,
      })),
    companies: unique(experience.map((role) => String(role.companyName ?? ''))),
    universities: unique(
      [...(element.education ?? []), ...(element.profileTopEducation ?? [])].map((e) => String(e.schoolName ?? '')),
    ),
  };
}

export function toCompany(element: any): CompanyRecord | null {
  if (!element?.name) return null;
  return {
    name: String(element.name),
    slug: element.universalName ?? null,
    website: element.website ?? null,
    staffCount: typeof element.employeeCount === 'number' ? element.employeeCount : null,
    linkedinUrl: element.linkedinUrl ?? null,
  };
}

/** The person's own recent posts. Reposts do not count. */
export function toPosts(slug: string, elements: any[]): Post[] {
  const oldest = Date.now() - POST_MAX_AGE_MS;
  return elements
    .filter((post) => post.author?.publicIdentifier?.toLowerCase() === slug && !post.repostedBy && !post.repost)
    .map((post) => ({
      text: redact(String(post.content ?? '')).trim(),
      date: String(post.postedAt?.date ?? ''),
      url: String(post.linkedinUrl ?? ''),
    }))
    .filter((post) => post.text && post.url && Date.parse(post.date) >= oldest)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, MAX_POSTS)
    .map((post) => ({
      ...post,
      date: post.date.slice(0, 10),
      text: post.text.length > POST_MAX_CHARS ? `${post.text.slice(0, POST_MAX_CHARS - 1)}…` : post.text,
    }));
}

const unmarked = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '');

/** The name as the text writes it, or null when the text never says it. */
export function writtenIn(name: string, text: string): string | null {
  const words = normalizeName(name).split(' ').filter(Boolean);
  if (!words.length) return null;
  const pattern = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^\\p{L}\\p{N}]+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'iu').exec(unmarked(text))?.[0] ?? null;
}

// Words a legal name carries that the everyday name often drops.
const EXTRA_WORDS = /\b(the|incorporated|company|limited|holdings?|group|technologies|technology|platforms|com)\b/g;
const whole = (name: string) => normalizeName(name.replace(/\(.*?\)/g, ' ')).replace(/ /g, '');
const everyday = (name: string) =>
  normalizeName(name.replace(/\(.*?\)/g, ' '))
    .replace(EXTRA_WORDS, '')
    .replace(/ /g, '');

/**
 * The search result that is the named company, not one with a similar name: the same name,
 * else the same once legal extras are dropped, else the same address name.
 */
export function sameCompany<C extends { name?: string; universalName?: string }>(name: string, found: C[]): C | undefined {
  const is = (read: (value: string) => string) => found.find((c) => read(name) !== '' && read(c.name ?? '') === read(name));
  return (
    is(whole) ?? is(everyday) ?? found.find((c) => whole(name) !== '' && c.universalName?.replace(/-/g, '') === whole(name))
  );
}

/** True when the headline says they work somewhere else, like "Founder @ OtherCo". */
export function namesAnotherEmployer(headline: string, company: string): boolean {
  const employers = [...headline.matchAll(/(?:\s@\s*|\bat\s+(?=\p{Lu}))([^|,·•/]+)/gu)].map((m) => m[1].trim());
  return employers.length > 0 && !employers.some((employer) => sameName(employer, company));
}
