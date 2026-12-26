/** The front screen for visitors: what Sprlookup does and the way into sign-in. */
import { REASONS, REASON_LABELS } from '../shared/types';
import { html, type Html } from './html';
import { heading, item, PRIVACY, shell, view } from './shell';

export interface Notice {
  ok: boolean;
  message: string;
}

export interface HomeOptions {
  returnTo?: string;
  email?: string;
  notice?: Notice;
  /** Show the sign-in box in the page itself, for anyone who came here to sign in. */
  signIn?: boolean;
  status?: number;
}

const signInForm = (id: string, returnTo: string, email: string) => html`<form class="signin" method="post" action="/signin">
  <label for="${id}">Your email</label>
  <input type="email" id="${id}" name="email" required maxlength="254" autocomplete="email" value="${email}" placeholder="you@company.com">
  <input type="hidden" name="returnTo" value="${returnTo}">
  <button class="pill">Email me a sign-in code</button>
  <small>No password. We send a 6-digit code.</small>
</form>`;

const signInLink = (returnTo: string) => `/signin?${new URLSearchParams({ returnTo })}`;

const HOW = [
  item(signInLink('/'), '1. Paste', 'A job link, company or person'),
  item(signInLink('/'), '2. Pick', 'People ranked, each with why they fit'),
  item(signInLink('/'), '3. Write', 'Their work email and what you share'),
];
const WHY = REASONS.map((reason) => {
  const returnTo = `/?reason=${reason}`;
  return html`<a class="item" href="${signInLink(returnTo)}" data-return="${returnTo}">${REASON_LABELS[reason]}</a>`;
});
export function home({ returnTo = '/', email = '', notice, signIn = false, status = 200 }: HomeOptions = {}): Response {
  const side: Html = signIn
    ? html`<div class="side"><div class="card lensed" data-i="0"><canvas class="lens" aria-hidden="true"></canvas>
        ${notice && html`<p role="status">${notice.message}</p>`}${signInForm('email-page', returnTo, email)}</div></div>`
    : html`<div class="side">
        <p data-i="0">Paste a job link, a company or a name. sprlookup shows who to contact, their work email and a short background.</p>
        <div class="buttons" data-i="1">
          <a class="pill" href="${signInLink('/')}" data-panel="signin">Get started</a>
          <a class="pill ghost" href="${signInLink('/')}" data-panel="how">How it works</a>
        </div></div>`;
  return shell({
    title: 'sprlookup · find the right person and their email',
    screen: 'home',
    front: true,
    status,
    nav: html`<a class="trigger" data-i="1" href="${signInLink('/')}" data-panel="how" data-hover>How it works</a>
      <a class="trigger" data-i="2" href="${signInLink('/')}" data-panel="why" data-hover>Reach out for</a>
      <a class="trigger" data-i="3" href="/remove" data-panel="privacy" data-hover>Privacy</a>`,
    actions: html`<a class="trigger only-small" href="/remove" data-panel="all">Menu</a>
      <a class="trigger wide" href="${signInLink('/')}" data-panel="signin">Sign in</a>
      <a class="pill" href="${signInLink('/')}" data-panel="signin">Get started</a>`,
    views: [
      view('how', HOW),
      view('why', WHY),
      view('privacy', PRIVACY),
      view('all', [heading('How it works'), ...HOW, heading('Reach out for'), ...WHY, heading('Privacy'), ...PRIVACY]),
      view('signin', signInForm('email-menu', returnTo, email)),
    ],
    main: html`<main class="hero">
  <h1><span class="line"><span data-i="0">Find the right person.</span></span><span class="line"><span data-i="1">Write to them yourself.</span></span></h1>
  ${side}
</main>`,
  });
}
