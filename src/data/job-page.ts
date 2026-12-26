/** Reads a job page that is not on LinkedIn. Returns null when the user should paste the text. */
import type { JobFacts } from './ai';

const MAX_BYTES = 1_500_000;

const strip = (html: string) =>
  html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** Most job boards describe the posting in a JSON-LD block. */
export function jobFromJsonLd(html: string): JobFacts | null {
  for (const [, body] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(body);
      const nodes = [parsed].flat().flatMap((node) => node?.['@graph'] ?? node);
      for (const node of nodes) {
        if (node?.['@type'] === 'JobPosting' && node.hiringOrganization?.name) {
          return { company: String(node.hiringOrganization.name), title: String(node.title ?? '') };
        }
      }
    } catch {
      // A broken block is common; try the next one.
    }
  }
  return null;
}

export async function fetchJobPage(url: string): Promise<{ facts: JobFacts | null; text: string } | null> {
  try {
    const target = new URL(url);
    // The global_fetch_strictly_public flag also keeps this away from private addresses.
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return null;
    const response = await fetch(target, {
      headers: { 'User-Agent': 'Sprlookup/0.1', Accept: 'text/html' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html') || !response.body) return null;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = '';
    while (html.length < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
    }
    await reader.cancel();
    const facts = jobFromJsonLd(html);
    const text = strip(html);
    return facts || text.length > 500 ? { facts, text } : null;
  } catch {
    return null;
  }
}
