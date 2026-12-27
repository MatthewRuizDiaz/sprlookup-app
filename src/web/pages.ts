/** What each screen looks like. No data access here. */
import {
  type Background,
  type Company,
  type CompanyHit,
  type ContactCard,
  type ContactedPerson,
  type Email,
  type EmailStatus,
  type Employer,
  type Fact,
  type FindPeopleResult,
  type GetContactResult,
  type Person,
  type RemovalRequest,
  type Section,
} from '../shared/types';
import { externalLink, html, type Child, type Html } from './html';

export interface Query {
  input: string;
  role?: string;
  page?: number;
  site?: string;
  /** Set by the forms on the contacted page. */
  from?: 'contacted';
}

const params = (values: Record<string, string | undefined>) =>
  // An empty value is kept: an emptied title filter differs from none given.
  new URLSearchParams(Object.entries(values).filter((e): e is [string, string] => e[1] !== undefined)).toString();

const isPasted = (input: string) => input.length > 500 || input.includes('\n');

import type { Notice } from './home';

const noticeCard = (notice?: Notice) =>
  notice && html`<div class="card ${notice.ok ? '' : 'notice'}" role="status"><p>${notice.message}</p></div>`;

/**
 * The six boxes for a code. It is one real field underneath, so that typing, pasting and the code
 * Safari offers from Mail all work, and it is still a plain field without JavaScript.
 */
export const codeField = (error?: string) => html`<div class="otp ${error && 'wrong'}">
  <input type="text" id="code" name="code" required autofocus inputmode="numeric" autocomplete="one-time-code" maxlength="20"
    aria-label="6-digit code" ${error && html`aria-invalid="true" aria-describedby="code-error"`}>
  ${[1, 2, 3, 4, 5, 6].map(() => html`<span class="digit" aria-hidden="true"></span>`)}
</div>
${error && html`<p class="otp-error" id="code-error" role="alert">${error}</p>`}`;

const hidden = (fields: Record<string, string | undefined>) =>
  Object.entries(fields).map(([name, value]) => value && html`<input type="hidden" name="${name}" value="${value}">`);

interface CodeStep {
  email: string;
  /** Where the code is checked, and where another one is asked for. */
  check: string;
  send: string;
  /** What both forms carry along. */
  fields: Record<string, string | undefined>;
  other: string;
  button: string;
  notice: Notice;
  resent?: boolean;
}

function codeStep({ email, check, send, fields, other, button, notice, resent }: CodeStep): Html {
  return html`<div class="code-step">
  <h1>Enter the code</h1>
  <p class="muted">${resent && notice.ok ? 'We sent a new code to' : 'We sent a 6-digit code to'} <strong>${email}</strong></p>
  <form method="post" action="${check}" class="code-form">
    ${codeField(notice.ok ? undefined : notice.message)}
    ${hidden(fields)}
    <p class="otp-status" role="status"></p>
    <div class="code-send"><button>${button}</button></div>
  </form>
  <div class="code-links">
    <form method="post" action="${send}">${hidden({ ...fields, resend: '1' })}<button class="quiet" data-wait="60">Resend code</button></form>
    <a href="${other}">Use a different email</a>
  </div>
  </div>`;
}

/** Step 2 of sign-in: the code from the email. */
export function signInCode(returnTo: string, email: string, notice: Notice, resent?: boolean): Html {
  return codeStep({
    email,
    check: '/signin/code',
    send: '/signin',
    fields: { email, returnTo },
    other: `/signin?returnTo=${encodeURIComponent(returnTo)}`,
    button: 'Sign in',
    notice,
    resent,
  });
}

export function backgroundForm(background: Background): Html {
  const list = (name: string, label: string, placeholder: string, items: string[]) => html`<div class="card">
    <div class="field"><label for="${name}">${label}</label>
    <input type="text" id="${name}" name="${name}" placeholder="${placeholder}" maxlength="100" data-tags="${name}-list"></div>
    <div class="chips" id="${name}-list">${items.map(
      (item) => html`<span class="tag">${item}<input type="hidden" name="${name}" value="${item}"><button type="button" class="x" aria-label="Remove ${item}">×</button></span>`,
    )}</div>
  </div>`;
  return html`<h1>Where have you been?</h1>
  <p class="muted">We use this to show what you have in common with the people you find. You can skip it and add it later.</p>
  <form method="post" action="/background" class="field">
    ${list('university', 'Universities', 'Add a university, then press Enter', background.universities)}
    ${list('company', 'Past companies', 'Add a company, then press Enter', background.pastCompanies)}
    <div class="row"><button>Save and continue</button><a class="button secondary" href="/">Skip for now</a></div>
  </form>`;
}

export function searchForm(query: Query = { input: '' }, notice?: string): Html {
  return html`<div class="ask-step">
  <h1 class="center">Who do you want to reach?</h1>
  ${notice && html`<p class="ask-note" role="status">${notice}</p>`}
  <form method="get" action="/people" class="ask">
    <input type="text" name="q" required minlength="2" maxlength="500" autofocus autocomplete="off" value="${query.input}" aria-label="Company, person or description" placeholder="Company, person or description">
    <button aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>
  </form>
  </div>`;
}

/** Pasted job text is too long for an address, so it is sent as a form. */
function jobTextForm(message: string): Html {
  return html`<h1>Paste the job text</h1>
  <p>${message}</p>
  <form method="post" action="/people" class="field">
    <textarea name="q" rows="12" required maxlength="20000" aria-label="Job text" placeholder="Paste the job description here"></textarea>
    <div><button>Find people</button></div>
  </form>`;
}

/** Puts people with a title on top. Everyone else stays listed below. */
function titleFilter(query: Query, role: string): Html {
  const pasted = isPasted(query.input);
  return html`<form method="${pasted ? 'post' : 'get'}" action="/people" class="filter">
    ${hidden({ q: query.input, site: query.site })}
    <input type="text" name="role" value="${role}" maxlength="80" aria-label="Job title" placeholder="Job title, such as designer">
    <button class="secondary">Show first</button>
  </form>`;
}

function pager(query: Query, role: string, page: number, more: boolean): Html | null {
  if (page === 1 && !more) return null;
  const step = (to: number, label: string) =>
    isPasted(query.input)
      ? html`<form method="post" action="/people">${hidden({ q: query.input, page: String(to) })}
          <input type="hidden" name="role" value="${role}"><button class="secondary">${label}</button></form>`
      : html`<a class="button secondary" href="/people?${params({ q: query.input, site: query.site, role: query.role, page: to > 1 ? String(to) : undefined })}">${label}</a>`;
  return html`<nav class="pager" aria-label="Pages">
    ${page > 1 && step(page - 1, 'Previous')}
    ${more && step(page + 1, 'More people')}
  </nav>`;
}

function companyLine(company: Company, query: Query): Html {
  const facts = [company.website?.replace(/^https?:\/\/|\/$/g, ''), company.staffCount && `${company.staffCount} staff`]
    .filter(Boolean)
    .join(' · ');
  return html`<div><h1>${company.name}</h1>
    <p class="muted">${facts}${facts ? ' · ' : ''}<a href="/people?${params({ q: company.name })}">Not this company?</a></p></div>`;
}

const CLOSED = html`<div class="card notice" role="status"><p><strong>This job looks closed.</strong> Here are people at the company anyway.</p></div>`;

/** One box for each person, all of it a link: the rest is on their page. */
function personRow(href: string, name: string, title: string, facts: Child): Html {
  return html`<li><a href="${href}">
      <span class="who"><strong>${name}</strong><span class="muted">${title}</span></span>
      <span class="facts">${facts}</span>
      <span class="go" aria-hidden="true"></span>
    </a></li>`;
}

const contactedLine = (on: string) => html`<span class="contacted">Contacted ${formatDate(on)}</span>`;

function peopleList(people: Person[], query: Query): Html {
  const back = isPasted(query.input)
    ? {}
    : { q: query.input, site: query.site, role: query.role, page: query.page && query.page > 1 ? String(query.page) : undefined };
  return html`<ol class="people">${people.map((p) =>
    personRow(`/person?${params({ id: p.id, ...back })}`, p.name, p.title, [
      p.contacted && contactedLine(p.contacted),
      p.highlights.map((line) => html`<span>${line}</span>`),
      p.location && html`<span class="muted">${p.location}</span>`,
    ]),
  )}</ol>`;
}

const preview = (note: string) => (note.length > 90 ? `${note.slice(0, 89)}…` : note);

/** The email part of the short profile: what you do first, then how sure we are. */
function shortMail(email: Email, id: string): Html {
  const query: Query = { input: '', from: 'contacted' };
  if (email.state !== 'ok' || !email.address || !email.status || email.status === 'not_found') return emailBlock(email, id, query);
  return html`<div class="send"><a class="button" href="${mailto(email.address)}">Write email</a>
      <button type="button" class="secondary" data-copy="${email.address}">Copy</button></div>
    ${webmail(email.address)}
    <div class="state"><span class="badge ${email.status}">${STATUS_LABEL[email.status]}</span>${bounceForm(id, query)}</div>
    ${email.bounced && html`<p class="small muted">${BOUNCE_NOTE[email.bounced]}</p>`}`;
}

/** The short profile a row opens into: the person page's facts, without leaving the list. */
function shortProfile(p: ContactedPerson): Html {
  const note = noteForm(p.id, p.note, { input: '', from: 'contacted' }, 'Add a private note');
  const remove = html`<form method="post" action="/contacted" class="end">${hidden({ id: p.id, from: 'contacted' })}
    <button class="quiet" name="do" value="unmark">Remove from contacted</button></form>`;
  if (!p.card) {
    return html`<div class="short"><div class="mail"><a href="/person?${params({ id: p.id })}">Open the full profile</a></div>
      <div class="yours">${note}</div>${remove}</div>`;
  }
  const { email, report, employer, profileUrl } = p.card;
  return html`<div class="short">
    <div class="mail">${shortMail(email, p.id)}</div>
    <div class="yours">
      ${note}
      ${report.inCommon.items.length > 0 &&
      html`<div class="card common"><h2>What you have in common</h2>${report.inCommon.items.map(fact)}</div>`}
    </div>
    <div class="about">
      <div class="links">${colleagues(employer)}${externalLink(profileUrl, 'View profile', 'button secondary')}</div>
      <div class="report" tabindex="0" role="group" aria-label="Background of ${p.name}">${reportSections(report)}</div>
    </div>
    ${remove}
  </div>`;
}

export function contactedList(people: ContactedPerson[]): Html {
  if (!people.length) {
    return html`<h1>Contacted</h1>
      <p>Nobody is marked as contacted.</p>
      <div><a class="button secondary" href="/">New search</a></div>`;
  }
  return html`<h1>Contacted</h1>
    <ol class="people opens">${people.map(
      (p) => html`<li><details name="contacted" id="${p.id}">
        <summary>
          <span class="who"><strong>${p.name}</strong><span class="muted">${
            !p.company || p.title.toLowerCase().includes(p.company.toLowerCase()) ? p.title : `${p.title} · ${p.company}`
          }</span></span>
          <span class="facts">${contactedLine(p.on)}${p.email && html`<span>${p.email}</span>`}</span>
          <span class="muted preview">${preview(p.note)}</span>
          <span class="go" aria-hidden="true"></span>
        </summary>
        ${shortProfile(p)}
      </details></li>`,
    )}</ol>`;
}

function companyList(companies: CompanyHit[], role: string): Html {
  return html`<ul class="companies">${companies.map(
    (c) => html`<li><a href="/people?${params({ q: c.input, site: c.site, role: role || undefined })}">
      <strong>${c.name}</strong>${c.detail && html`<span class="muted">${c.detail}</span>`}
      <span class="go" aria-hidden="true"></span>
    </a></li>`,
  )}</ul>`;
}

/** The way from a person to their colleagues. */
const colleagues = (employer: Employer | null) =>
  employer && html`<a class="button secondary" href="/people?${params({ q: employer.input })}">Others at ${employer.name}</a>`;

const message = (title: string, text: string, query: Query) => html`<h1>${title}</h1>
  <p>${text}</p>
  <div><a class="button secondary" href="/?${params({ q: isPasted(query.input) ? undefined : query.input })}">Try another search</a></div>`;

export function results(result: FindPeopleResult, query: Query): Html {
  switch (result.status) {
    case 'ok': {
      const { top, people, role, page, more } = result;
      return html`${companyLine(result.company, query)}
        ${result.jobClosed && CLOSED}
        ${result.note && html`<div class="card notice" role="status"><p>${result.note}</p></div>`}
        ${titleFilter(query, role)}
        ${top.length > 0 && html`<h2>Matches</h2>${peopleList(top, query)}${people.length > 0 && html`<h2>Everyone else</h2>`}`}
        ${people.length > 0 && peopleList(people, query)}
        ${pager(query, role, page, more)}`;
    }
    case 'confirm_person':
      return html`<h1>${result.matches.length === 1 ? 'Is this who you mean?' : 'Which one do you mean?'}</h1>
        ${!result.profileFound && html`<div class="card notice" role="status"><p>We found no profile. We can still try the email from the name and company.</p></div>`}
        ${peopleList(result.matches, query)}
        <div class="row">${result.company && html`<a class="button secondary" href="/people?${params({ q: result.company })}">Others at ${result.company}</a>`}<a class="button secondary" href="/?${params({ q: query.input })}">${result.matches.length === 1 ? 'Not them, search again' : 'None of these, search again'}</a></div>`;
    case 'companies': {
            return html`<div class="row between"><h1>Which company?</h1><a href="/?${params({ q: query.input })}">Change the search</a></div>
        ${result.note && html`<div class="card notice" role="status"><p>${result.note}</p></div>`}
        ${result.role && html`<p class="muted small">Job title to show first: ${result.role}</p>`}
        ${companyList(result.companies, result.role)}`;
    }
    case 'need_job_text':
      return jobTextForm(result.message);
    case 'company_not_found':
      return searchForm(query, result.message);
    case 'no_one_found':
      return html`${result.company && companyLine(result.company, query)}
        ${result.jobClosed && html`<div class="card notice"><p>This job looks closed.</p></div>`}
        ${message('No one to suggest', result.message, query)}`;
    case 'error':
      return message('We could not search', result.message, query);
  }
}

const STATUS_LABEL: Record<EmailStatus, string> = {
  verified: 'Verified',
  unconfirmed: 'Unconfirmed',
  not_found: 'Not found',
};
const STATUS_MEANING: Record<EmailStatus, string> = {
  verified: 'Two checks agreed.',
  unconfirmed: 'Could not be confirmed, often because the company accepts mail to any address.',
  not_found: 'No address we can stand behind.',
};

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date);
};

function section<T>(title: string, data: Section<T>, item: (value: T) => Html, empty?: string): Html | null {
  const body =
    data.state === 'not_checked'
      ? html`<p class="muted">Not checked, because this lookup reached its spending limit.</p>`
      : data.state === 'failed'
        ? html`<p class="muted">We could not load this.</p>`
        : data.items.length
          ? html`${data.items.map(item)}`
          : empty
            ? html`<p class="muted">${empty}</p>`
            : null;
  return body && html`<section><h2>${title}</h2>${body}</section>`;
}

const fact = (f: Fact) => html`<p>${f.text} ${externalLink(f.sourceUrl, 'Source', 'source')}</p>`;

/** Opens a draft to them in the visitor's own mail app. Only the address is filled in. */
const mailto = (address: string) => `mailto:${encodeURIComponent(address).replace('%40', '@')}`;

/** The same draft on a mail website, for those whose computer opens the wrong app. */
const GMAIL = 'https://mail.google.com/mail/?view=cm&fs=1&to=';
/** Made for work and school accounts. A personal Outlook.com account may not get the draft. */
const OUTLOOK = 'https://outlook.live.com/mail/0/deeplink/compose?to=';

const webmail = (address: string) => {
  const to = encodeURIComponent(address);
  return html`<div class="webmail"><span class="muted">Or write it in</span>
    ${externalLink(GMAIL + to, 'Gmail', 'button secondary')}
    ${externalLink(OUTLOOK + to, 'Outlook', 'button secondary')}</div>`;
};

/** Saves itself as it is typed (site.js). The button is for a browser without the script. */
function noteForm(id: string, note: string, query: Query, prompt = 'Add a note, only you can see it'): Html {
  return html`<form method="post" action="/contacted" class="note">${carried(id, query)}
    <input type="hidden" name="do" value="note">
    <textarea name="note" rows="2" maxlength="500" aria-label="Your note" placeholder="${prompt}">${note}</textarea>
    <button class="secondary">Save note</button><span class="small muted saved" role="status"></span></form>`;
}

const carried = (id: string, query: Query) =>
  html`${hidden({ id, from: query.from, q: isPasted(query.input) ? undefined : query.input || undefined, site: query.site, page: query.page ? String(query.page) : undefined })}
  ${query.role !== undefined && html`<input type="hidden" name="role" value="${query.role}">`}`;

/** Only the user knows whether it was sent, so only they mark it. The note comes with the mark. */
function contactedForm(id: string, contacted: string | null, note: string, query: Query): Html {
  if (!contacted) {
    return html`<form method="post" action="/contacted" class="row contact-mark">${carried(id, query)}
      <button class="secondary" name="do" value="mark">Mark as contacted</button></form>`;
  }
  return html`<div class="contact-mark">
    <form method="post" action="/contacted" class="row">${carried(id, query)}
      ${contactedLine(contacted)}<button class="quiet" name="do" value="unmark">Undo</button></form>
    ${noteForm(id, note, query)}
  </div>`;
}

/** Behind a second press, so that one slip does not throw a good address away. */
const bounceForm = (id: string, query: Query) => html`<details class="bounce"><summary>This email bounced?</summary>
  <form method="post" action="/bounced">${carried(id, query)}<button class="secondary">Yes, find another</button></form></details>`;

const BOUNCE_NOTE = {
  yours: 'You reported an address as bounced, so it is not offered to you again.',
  theirs: 'Another user reported that this address bounced.',
} as const;

function emailBlock(email: Email, id: string, query: Query): Html {
  if (email.state !== 'ok') {
    return html`<p>${email.state === 'not_checked' ? 'Email not checked, because this lookup reached its spending limit.' : 'We could not check the email. Try again in a moment.'}</p>`;
  }
  return email.address && email.status && email.status !== 'not_found'
    ? html`<div class="row between"><span class="address">${email.address}</span><div class="row">
          <a class="button" href="${mailto(email.address)}">Write email</a>
          <button type="button" class="secondary" data-copy="${email.address}">Copy</button></div></div>
        ${webmail(email.address)}
        <span class="badge ${email.status}">${STATUS_LABEL[email.status]}</span>
        <p class="small muted meaning">${STATUS_MEANING[email.status]}</p>
        ${email.bounced && html`<p class="small muted">${BOUNCE_NOTE[email.bounced]}</p>`}
        ${bounceForm(id, query)}`
    : html`<span class="address">Email not found</span><span class="badge not_found">Not found</span>
        <p class="small muted">We never guess an address.</p>
        ${email.bounced && html`<p class="small muted">${BOUNCE_NOTE[email.bounced]}</p>`}`;
}

const reportSections = (report: ContactCard['report']) => html`
  ${section('University', report.university, fact)}
  ${section('Companies', report.companies, fact)}
  ${section(
    'Recent posts',
    report.posts,
    (p) => html`<p><span class="muted">${formatDate(p.date)}</span> · ${p.text} ${externalLink(p.url, 'Open post', 'source')}</p>`,
    'No recent posts.',
  )}`;

export function contact(result: GetContactResult, backHref: string | null, query: Query = { input: '' }): Html {
  const back = backHref && html`<div><a href="${backHref}">Back to the list</a></div>`;
  if (result.status === 'left') {
    return html`${back}<h1>${result.person.name}</h1><p>${result.message}</p>
      <p>${externalLink(result.person.profileUrl, 'View profile')}</p><div>${colleagues(result.employer)}</div>`;
  }
  if (result.status !== 'ok') {
    return html`${back}<h1>${result.status === 'error' ? 'Something went wrong' : 'Not available'}</h1><p>${result.message}</p>
      <div><a class="button secondary" href="/">New search</a></div>`;
  }
  const { person, email, report, tips } = result;
  return html`${back}
  <div class="row between"><div><h1>${person.name}</h1><p class="muted">${person.title}</p></div>
    <div class="row">${colleagues(result.employer)}${externalLink(person.profileUrl, 'View profile', 'button secondary')}</div></div>
  ${report.inCommon.items.length > 0 &&
  html`<div class="card common"><h2>What you have in common</h2>${report.inCommon.items.map(fact)}</div>`}
  <div class="columns">
    <div>
      <div class="card">${emailBlock(email, person.id, query)}${contactedForm(person.id, result.contacted, result.note, query)}</div>
      <div class="card report">${reportSections(report)}</div>
    </div>
    <aside>
      <div class="card"><h2>Before you send</h2><ul class="tips">${tips.map((tip) => html`<li>${tip}</li>`)}</ul></div>
    </aside>
  </div>`;
}

const REMOVAL_FIELDS = [
  ['email', 'Work email', 'email', 'you@company.com'],
  ['profileUrl', 'Your LinkedIn profile link', 'text', 'linkedin.com/in/your-name'],
  ['name', 'Your name', 'text', ''],
  ['company', 'Company', 'text', ''],
] as const;

function removalFields(values: RemovalRequest): Html {
  const [email, profile, name, company] = REMOVAL_FIELDS.map(
    ([key, label, type, placeholder]) => html`<div class="field"><label for="${key}">${label}</label>
      <input type="${type}" id="${key}" name="${key}" maxlength="300" placeholder="${placeholder}" value="${values[key] ?? ''}"></div>`,
  );
  return html`${email}${profile}<p class="small muted">No profile link? Give your name and company instead.</p>${name}${company}`;
}

const REMOVAL_TITLE = html`<h1>Remove yourself from sprlookup</h1>`;

/** Step 1 of removal. `needsManual` offers to send the same details for a person to check. */
export function removal(values: RemovalRequest = {}, outcome?: Notice & { needsManual?: boolean }): Html {
  return html`${REMOVAL_TITLE}
  ${noticeCard(outcome)}
  ${outcome?.needsManual &&
  html`<form method="post" action="/remove/manual" class="card">
    <p>We can check your request by hand. It takes effect once it has been checked.</p>
    ${REMOVAL_FIELDS.map(([key]) => values[key] && html`<input type="hidden" name="${key}" value="${values[key]}">`)}
    <div><button>Send a manual request</button></div>
  </form>`}
  <p>We email a code to your work address to check it is you. Once you enter it, you will not appear in any search, list or report again. No account needed.</p>
  <form method="post" action="/remove" class="card">
    ${removalFields(values)}
    <div><button>Email me a code</button></div>
  </form>
  <p><a href="/remove/manual">No work email? Send a manual request.</a></p>
  <p class="small muted">We hold the details you enter while we wait for your code, and delete them from our database within about a day if you do not confirm. Once you confirm, we keep only a coded version that cannot be turned back into your details, used solely to exclude you from future results. Database backups clear within 30 days.</p>`;
}

export function removalCode(values: RemovalRequest, notice: Notice, resent?: boolean): Html {
  return codeStep({
    email: values.email ?? '',
    check: '/remove/confirm',
    send: '/remove',
    fields: Object.fromEntries(REMOVAL_FIELDS.map(([key]) => [key, values[key]])),
    other: '/remove',
    button: 'Remove me',
    notice,
    resent,
  });
}

export function manualRemoval(values: RemovalRequest = {}, notice?: Notice): Html {
  return html`${REMOVAL_TITLE}
  ${noticeCard(notice)}
  <p>A person checks each manual request. It takes effect once it has been checked.</p>
  <form method="post" action="/remove/manual" class="card">
    ${removalFields(values)}
    <div><button>Send request</button></div>
  </form>
  <p class="small muted">We keep your request as you typed it until it is reviewed, for no longer than about 30 days. Once it is approved, we keep only a coded version that cannot be turned back into your details, used solely to exclude you from future results. Database backups clear within 30 days.</p>`;
}

export const removalDone = (notice: Notice): Html => html`${REMOVAL_TITLE}${noticeCard(notice)}`;
