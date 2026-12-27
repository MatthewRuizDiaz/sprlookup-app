/** HTML escaping and small shared pieces. */

export class Html {
  constructor(readonly value: string) {}
}

export type Child = Html | string | number | false | null | undefined | Child[];

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function render(child: Child): string {
  if (child === null || child === undefined || child === false) return '';
  if (child instanceof Html) return child.value;
  if (Array.isArray(child)) return child.map(render).join('');
  return escape(String(child));
}

/** Everything interpolated is escaped unless it is itself `html`. */
export function html(strings: TemplateStringsArray, ...values: Child[]): Html {
  return new Html(strings.reduce((out, part, i) => out + part + (i < values.length ? render(values[i]) : ''), ''));
}

/** A link to data from a provider: only web addresses are ever turned into links. */
export function externalLink(url: string | null, label: string, className = ''): Html | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return html`<a class="${className}" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'none'; img-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
    // Cloudflare adds its visitor-analytics script to the pages, which then reports back.
    "script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; " +
    "form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

export const respond = (document: Html, status = 200) => new Response(document.value, { status, headers: HEADERS });
