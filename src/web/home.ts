/** The front screen for visitors: what Sprlookup does and the way into sign-in. */
import { html } from './html';
import { heading, item, REMOVAL, shell, view } from './shell';

export interface Notice {
  ok: boolean;
  message: string;
}

export interface HomeOptions {
  returnTo?: string;
  email?: string;
  notice?: Notice;
  /** Open the sign-in box straight away, for anyone who came here to sign in. */
  signIn?: boolean;
  status?: number;
}

const signInForm = (id: string, returnTo: string, email: string, notice?: Notice) => html`<form class="signin" method="post" action="/signin">
  ${notice && html`<p role="status">${notice.message}</p>`}
  <label for="${id}">Your email</label>
  <input type="email" id="${id}" name="email" required maxlength="254" autocomplete="email" value="${email}" placeholder="you@company.com">
  <input type="hidden" name="returnTo" value="${returnTo}">
  <button class="pill">Email me a sign-in code</button>
  <small>No password. We send a 6-digit code.</small>
</form>`;

const signInLink = (returnTo: string) => `/signin?${new URLSearchParams({ returnTo })}`;

const HOW = [
  item(signInLink('/'), '1. Search', 'A company, person or role'),
  item(signInLink('/'), '2. Pick', 'People there, your matches first'),
  item(signInLink('/'), '3. Write', 'Their work email and what you share'),
];
// Examples of what people use this for. They change nothing about the search.
const USES = ['Referrals', 'Career advice', 'Sales', 'Partnerships', 'Fundraising', 'Hiring', 'Questions', 'Press'].map(
  (use) => item(signInLink('/'), use),
);
export function home({ returnTo = '/', email = '', notice, signIn = false, status = 200 }: HomeOptions = {}): Response {
  // Sign-in happens in one place: the box by "Get started", which site.js opens for anyone who came
  // here to sign in. Without the script the same form stands in the page.
  const side = html`<div class="side">
        <p data-i="0">Search for a company, a person, or a role like designers at Linear. sprlookup shows who works there, their work email and a short background.</p>
        <div class="buttons" data-i="1">
          <a class="pill" href="${signInLink('/')}" data-panel="signin">Get started</a>
          <a class="pill ghost" href="${signInLink('/')}" data-panel="how">How it works</a>
        </div></div>`;
  const plain = html`<noscript><div class="side"><div class="card lensed">${signInForm('email-page', returnTo, email, notice)}</div></div></noscript>`;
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
      view('why', USES),
      view('privacy', REMOVAL),
      view('all', [heading('How it works'), ...HOW, heading('Reach out for'), ...USES, heading('Privacy'), ...REMOVAL]),
      view('signin', signInForm('email-menu', returnTo, email, notice)),
    ],
    main: html`<main class="hero" ${signIn && html`data-signin`}>
  <h1><span class="line"><span data-i="0">Find the right person.</span></span><span class="line"><span data-i="1">Write to them yourself.</span></span></h1>
  ${signIn && plain}${side}
</main>`,
  });
}
