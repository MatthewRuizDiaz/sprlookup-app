/** The page every screen sits in: its river picture, the header and the sliding glass menu. */
import { html, respond, type Html } from './html';

/** Each main screen has its own picture from the same set. */
const PICTURES = {
  home: '/rivers.webp',
  search: '/rivers-search.webp',
  background: '/rivers-background.webp',
  people: '/rivers-people.webp',
  person: '/rivers-person.webp',
  remove: '/rivers-remove.webp',
} as const;
export type Screen = keyof typeof PICTURES;

/** The sprlookup mark: two rings that turn around a point. */
const MARK = html`<svg class="mark" viewBox="0 0 32 32" aria-hidden="true">
  <path class="r r1" d="M16 3a13 13 0 1 1-12.6 9.8"/><path class="r r2" d="M16 23.5a7.5 7.5 0 1 1 7.3-5.8"/>
  <circle cx="16" cy="16" r="2.2" fill="#fff" stroke="none"/></svg>`;

export const item = (href: string, title: string, detail?: string) =>
  html`<a class="item" href="${href}">${title}${detail && html`<small>${detail}</small>`}</a>`;

export const heading = (text: string) => html`<p class="heading">${text}</p>`;

export const REMOVAL = [
  item('/remove', 'Remove yourself', 'No account needed'),
  item('/remove/manual', 'Request by hand', 'If you have no work email'),
];
export const PRIVACY = [item('/privacy', 'What we save', 'And who sees it'), ...REMOVAL];

/** One set of choices the glass box can show. A header link opens it by name. */
export const view = (name: string, content: Html | Html[]) => html`<div class="view" data-view="${name}">${content}</div>`;

/** The box of glass that holds a screen's content. */
export const sheet = (body: Html, wide?: boolean) =>
  html`<main class="wrap"><div class="sheet lensed${wide ? ' wide' : ''}"><canvas class="lens" aria-hidden="true"></canvas><div class="sheet-body">${body}</div></div></main>`;

interface Shell {
  title: string;
  screen: Screen;
  nav: Html | Html[];
  actions: Html | Html[];
  views: Html[];
  main: Html;
  status?: number;
  /** The front screen, with its large headline. Every other screen is a box of glass. */
  front?: boolean;
}

export const shell = ({ status = 200, ...parts }: Shell): Response => respond(document(parts), status);

/** The same page without the response around it, for a caller that sets its own headers. */
export function document({ title, screen, nav, actions, views, main, front }: Omit<Shell, 'status'>): Html {
  const picture = PICTURES[screen];
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="darkreader-lock">
<title>${title.toLowerCase()}</title>
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Inter+Tight:wght@600&display=swap">
<link rel="stylesheet" href="/site.css">
<link rel="preload" as="image" href="${picture}">
<script src="/site.js" defer></script>
</head>
<body class="${front ? 'front' : 'inner'}">
<div class="stage"><img src="${picture}" alt=""><canvas id="water" aria-hidden="true"></canvas><div class="scrim"></div></div>
<div class="page">
<header>
  <a class="brand" href="/" aria-label="sprlookup" data-i="0">${MARK}<b aria-hidden="true">spr<span>lookup</span></b></a>
  <nav class="menu" aria-label="Main">${nav}</nav>
  <div class="actions" data-i="4">${actions}</div>
</header>
${main}
</div>
<div id="panel" class="lensed"><canvas class="lens" aria-hidden="true"></canvas><div class="views">${views}</div></div>
</body>
</html>`;
}

export interface PageOptions {
  title: string;
  screen: Screen;
  /** The signed-in user's name, or null. */
  userName: string | null;
  /** True once they have marked someone, which adds the Contacted link. */
  contacted?: boolean;
  status?: number;
  /** A wider box, for the report. */
  wide?: boolean;
}

const signOut = html`<form method="post" action="/signout"><button class="item">Sign out</button></form>`;

/** Every screen after the front one: its content in one box of glass. */
export function page({ title, screen, userName, contacted, status, wide }: PageOptions, body: Html): Response {
  const account = [item('/background', 'Your background'), signOut];
  const privacy = html`<a class="trigger" data-i="3" href="/remove" data-panel="privacy" data-hover>Privacy</a>`;
  return shell({
    title: `${title} · sprlookup`,
    screen,
    status,
    nav: userName
      ? [html`<a class="trigger" data-i="1" href="/">New search</a><a class="trigger" data-i="2" href="/background">Your background</a>${contacted && html`<a class="trigger" data-i="2" href="/contacted">Contacted</a>`}`, privacy]
      : privacy,
    actions: [
      html`<a class="trigger only-small" href="/remove" data-panel="all">Menu</a>`,
      userName
        ? html`<a class="avatar" href="/background" data-panel="account" data-hover aria-label="Signed in as ${userName}">${userName.slice(0, 1).toUpperCase()}</a>`
        : html`<a class="pill" href="/signin">Sign in</a>`,
    ],
    views: [
      view('privacy', PRIVACY),
      view('account', account),
      view('all', [
        ...(userName
          ? [item('/', 'New search'), ...account.slice(0, 1), ...(contacted ? [item('/contacted', 'Contacted')] : []), ...account.slice(1)]
          : [item('/signin', 'Sign in')]),
        heading('Privacy'),
        ...PRIVACY,
      ]),
    ],
    main: sheet(body, wide),
  });
}
