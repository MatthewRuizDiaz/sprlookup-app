/** What each screen looks like. No data access here. */
import {
  REASONS,
  REASON_LABELS,
  type Background,
  type Company,
  type EmailStatus,
  type Fact,
  type FindPeopleResult,
  type GetContactResult,
  type Person,
  type Reason,
  type RemovalRequest,
  type Section,
} from '../shared/types';
import { externalLink, html, type Html } from './html';

export interface Query {
  input: string;
  reason?: Reason;
}

const params = (values: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(values).filter((e): e is [string, string] => Boolean(e[1]))).toString();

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
    <input type="text" name="q" required minlength="2" maxlength="500" autofocus autocomplete="off" value="${query.input}" aria-label="Job link, company or person" placeholder="Job link, company or person">
    <button aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>
  </form>
  </div>`;
}

/** Asked only for a company, where the answer changes who is looked for. */
function whyStep(query: Query): Html {
  return html`<div class="ask-step">
  <h1 class="center">Why are you reaching out?</h1>
  <p class="muted center">${query.input}</p>
  <ol class="why">${REASONS.map(
    (r) => html`<li><a href="/people?${params({ q: query.input, reason: r })}">${REASON_LABELS[r]}</a></li>`,
  )}</ol>
  <p class="center"><a class="back" href="/?${params({ q: query.input })}">Back</a></p>
  </div>`;
}

/** Pasted job text is too long for an address, so it is sent as a form. It starts as a referral. */
function jobTextForm(message: string, query: Query): Html {
  return html`<h1>Paste the job text</h1>
  <p>${message}</p>
  <form method="post" action="/people" class="field">
    <textarea name="q" rows="12" required maxlength="20000" aria-label="Job text" placeholder="Paste the job description here"></textarea>
    <input type="hidden" name="reason" value="${query.reason ?? 'referral'}">
    <div><button>Find people</button></div>
  </form>`;
}

/** Re-runs the same search with another reason. */
function reasonSwitch(query: Query, selected?: Reason): Html {
  if (isPasted(query.input)) {
    return html`<form method="post" action="/people" class="chips" aria-label="Reason">
      <input type="hidden" name="q" value="${query.input}">
      ${REASONS.map((r) => html`<button class="chip ${r === selected ? 'on' : ''}" name="reason" value="${r}">${REASON_LABELS[r]}</button>`)}
    </form>`;
  }
  return html`<nav class="chips" aria-label="Reason">${REASONS.map(
    (r) => html`<a class="chip ${r === selected ? 'on' : ''}" ${r === selected ? 'aria-current="true"' : ''} href="/people?${params({ q: query.input, reason: r })}">${REASON_LABELS[r]}</a>`,
  )}</nav>`;
}

function companyLine(company: Company, query: Query): Html {
  const facts = [company.website?.replace(/^https?:\/\/|\/$/g, ''), company.staffCount && `${company.staffCount} staff`]
    .filter(Boolean)
    .join(' · ');
  return html`<div><h1>${company.name}</h1>
    <p class="muted">${facts}${facts ? ' · ' : ''}<a href="/?${params({ q: isPasted(query.input) ? undefined : query.input })}">Not this company?</a></p></div>`;
}

const CLOSED = html`<div class="card notice" role="status"><p><strong>This job looks closed.</strong> Here are people at the company anyway.</p></div>`;

const EMAIL_PREVIEW: Record<EmailStatus, string> = {
  verified: 'Email verified',
  unconfirmed: 'Email unconfirmed',
  not_found: 'No email found',
};

/** One box for each person, all of it a link: a glimpse of what we know, the rest on their page. */
function peopleList(people: Person[], query: Query, reason?: Reason): Html {
  const back = isPasted(query.input) ? {} : { q: query.input };
  return html`<ol class="people">${people.map(
    (p) => html`<li><a href="/person?${params({ id: p.id, reason, ...back })}">
      <span class="who"><strong>${p.name}</strong><span class="muted">${p.title}</span></span>
      <span class="facts">${p.highlights.map((line) => html`<span>${line}</span>`)}</span>
      ${p.email && html`<span class="badge ${p.email}">${EMAIL_PREVIEW[p.email]}</span>`}
      <span class="go" aria-hidden="true"></span>
    </a></li>`,
  )}</ol>`;
}

const message = (title: string, text: string, query: Query) => html`<h1>${title}</h1>
  <p>${text}</p>
  <div><a class="button secondary" href="/?${params({ q: isPasted(query.input) ? undefined : query.input })}">Try another search</a></div>`;

// With people on screen, that others were passed over is not worth a box. Other notes (the spending
// limit, a check that failed) still show. The wording is the one in lookup/check.ts.
const PASSED_OVER = 'The others we looked at have left, or we found no work email for them.';

export function results(result: FindPeopleResult, query: Query): Html {
  switch (result.status) {
    case 'ok':
      return html`${companyLine(result.company, query)}
        ${result.jobClosed && CLOSED}
        ${result.note && result.note !== PASSED_OVER && html`<div class="card notice" role="status"><p>${result.note}</p></div>`}
        ${reasonSwitch(query, result.reason)}
        ${peopleList(result.people, query, result.reason)}`;
    case 'confirm_person':
      return html`<h1>${result.matches.length === 1 ? 'Is this who you mean?' : 'Which one do you mean?'}</h1>
        <p class="muted">We only look up the email after you choose.</p>
        ${!result.profileFound && html`<div class="card notice" role="status"><p>We found no profile. We can still try the email from the name and company.</p></div>`}
        ${peopleList(result.matches, query)}
        <div><a class="button secondary" href="/?${params({ q: query.input })}">Neither, search again</a></div>`;
    case 'need_reason':
      return whyStep(query);
    case 'need_job_text':
      return jobTextForm(result.message, query);
    case 'company_not_found':
      return searchForm(query, `${result.message} Try the company's website or LinkedIn page.`);
    case 'no_one_found':
      return html`${result.company && companyLine(result.company, query)}
        ${result.jobClosed && html`<div class="card notice"><p>This job looks closed.</p></div>`}
        ${message('No one to suggest', result.message, query)}
        ${result.company && reasonSwitch(query, query.reason)}`;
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

export function contact(result: GetContactResult, backHref: string | null): Html {
  const back = backHref && html`<div><a href="${backHref}">Back to the list</a></div>`;
  if (result.status === 'left') {
    return html`${back}<h1>${result.person.name}</h1><p>${result.message}</p>
      <p>${externalLink(result.person.profileUrl, 'View profile')}</p>`;
  }
  if (result.status !== 'ok') {
    return html`${back}<h1>${result.status === 'error' ? 'Something went wrong' : 'Not available'}</h1><p>${result.message}</p>
      <div><a class="button secondary" href="/">New search</a></div>`;
  }
  const { person, email, report, tips } = result;
  const emailCard =
    email.state !== 'ok'
      ? html`<p>${email.state === 'not_checked' ? 'Email not checked, because this lookup reached its spending limit.' : 'We could not check the email. Try again in a moment.'}</p>`
      : email.address && email.status && email.status !== 'not_found'
        ? html`<div class="row between"><span class="address">${email.address}</span><button type="button" data-copy="${email.address}">Copy email</button></div>
            <span class="badge ${email.status}">${STATUS_LABEL[email.status]}</span>
            <p class="small muted">${STATUS_MEANING[email.status]}</p>`
        : html`<span class="address">Email not found</span><span class="badge not_found">Not found</span>
            <p class="small muted">We never guess an address.</p>`;
  return html`${back}
  <div class="row between"><div><h1>${person.name}</h1><p class="muted">${person.title}</p></div>
    ${externalLink(person.profileUrl, 'View profile', 'button secondary')}</div>
  <div class="columns">
    <div>
      <div class="card">${emailCard}</div>
      <div class="card report">
        ${section('What you have in common', report.inCommon, fact)}
        ${section('University', report.university, fact)}
        ${section('Companies', report.companies, fact)}
        ${section(
          'Recent posts',
          report.posts,
          (p) => html`<p><span class="muted">${formatDate(p.date)}</span> · ${p.text} ${externalLink(p.url, 'Open post', 'source')}</p>`,
          'No recent posts.',
        )}
      </div>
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
