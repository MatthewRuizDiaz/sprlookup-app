/**
 * The website. Everything under src/web belongs to the website work.
 * The engine is imported from '../lookup', sign-in from '../auth', removals from '../data/removals'.
 */
import { clientIp } from '../auth/codes';
import { requestSignInCode, verifySignInCode } from '../auth/signin';
import { confirmRemoval, requestManualRemoval, requestRemoval } from '../data/removals';
import { getBackground, saveBackground } from '../data/store';
import type { Env } from '../env';
import { getContact, listContacted, reportBounce, search, setContacted, setNote } from '../lookup';
import type { RemovalRequest, User } from '../shared/types';
import { home } from './home';
import { html, type Html } from './html';
import {
  backgroundForm,
  contact,
  contactedList,
  manualRemoval,
  removal,
  removalCode,
  removalDone,
  results,
  searchForm,
  signInCode,
  type Query,
} from './pages';
import { PRIVACY_PAGE } from './privacy';
import { createSession, endSession, sessionUser } from './session';
import { page } from './shell';

const redirect = (location: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 302, headers: { Location: location, ...headers } });

/** Only same-site paths, so sign-in cannot be used to send someone elsewhere. */
const safePath = (value: string) =>
  value.startsWith('/') && !value.startsWith('//') && !/[\\\s]/.test(value) ? value : '/';

function removalFrom(form: FormData): RemovalRequest {
  const value = (name: string) => String(form.get(name) ?? '').trim().slice(0, 300) || undefined;
  return { email: value('email'), profileUrl: value('profileUrl'), name: value('name'), company: value('company') };
}

/** What the header needs to know about the visitor. */
type Who = { userName: string | null; contacted: boolean };

/** The public removal pages. No account is needed, and nothing is removed without proof or a check. */
async function handleRemoval(request: Request, env: Env, path: string, who: Who): Promise<Response> {
  const show = (body: Html, ok = true) => page({ title: 'Remove yourself', screen: 'remove', ...who, status: ok ? 200 : 400 }, body);
  if (request.method !== 'POST') {
    if (path === '/remove/manual') return show(manualRemoval());
    return path === '/remove' ? show(removal()) : redirect('/remove');
  }
  const form = await request.formData();
  const values = removalFrom(form);
  const ip = clientIp(request);
  if (path === '/remove/confirm') {
    const email = values.email ?? '';
    const outcome = await confirmRemoval(env, email, String(form.get('code') ?? '').slice(0, 20), ip);
    return show(outcome.ok ? removalDone(outcome) : removalCode({ ...values, email }, outcome), outcome.ok);
  }
  if (path === '/remove/manual') {
    const outcome = await requestManualRemoval(env, values, ip);
    return show(outcome.ok ? removalDone(outcome) : manualRemoval(values, outcome), outcome.ok);
  }
  const outcome = await requestRemoval(env, values, ip);
  // Asking again from the code page stays on it, whatever the answer: the first code may still work.
  const resent = form.has('resend');
  return show(outcome.ok || resent ? removalCode(values, outcome, resent) : removal(values, outcome), outcome.ok);
}

async function handleSignIn(request: Request, env: Env, path: string): Promise<Response> {
  if (request.method !== 'POST') {
    const returnTo = safePath(new URL(request.url).searchParams.get('returnTo') ?? '/');
    return path === '/signin' ? home({ returnTo, signIn: true }) : redirect('/');
  }
  const form = await request.formData();
  const email = String(form.get('email') ?? '').trim().slice(0, 254);
  const returnTo = safePath(String(form.get('returnTo') ?? '/'));
  const ip = clientIp(request);
  const show = (body: Html, ok: boolean) => page({ title: 'Sign in', screen: 'home', userName: null, status: ok ? 200 : 400 }, body);

  if (path === '/signin') {
    const outcome = await requestSignInCode(env, email, ip);
    // After too many requests an earlier code may still be in the inbox, so the code box stays reachable.
    const resent = form.has('resend');
    const codeBox = outcome.ok || resent || outcome.message.startsWith('Too many');
    return codeBox
      ? show(signInCode(returnTo, email, outcome, resent), outcome.ok)
      : home({ returnTo, email, notice: outcome, signIn: true, status: 400 });
  }
  const user = await verifySignInCode(env, email, String(form.get('code') ?? '').slice(0, 20), ip);
  if (!user) {
    return show(signInCode(returnTo, email, { ok: false, message: 'That code is wrong or has expired.' }), false);
  }
  return finishSignIn(env, user, returnTo);
}

/** Starts the session. Someone who has added no background yet is offered that step first. */
export async function finishSignIn(env: Env, user: User, returnTo: string): Promise<Response> {
  const cookie = await createSession(env, user.id);
  const background = await getBackground(env, user.id);
  const empty = !background.universities.length && !background.pastCompanies.length;
  return redirect(returnTo === '/' && empty ? '/background' : returnTo, { 'Set-Cookie': cookie });
}

function queryFrom(values: { get(name: string): unknown }): Query {
  const text = (name: string, max: number) => String(values.get(name) ?? '').trim().slice(0, max);
  const page = Number(text('page', 3));
  return {
    input: text('q', 20_000),
    from: text('from', 20) === 'contacted' ? 'contacted' : undefined,
    // Absent and empty differ: an emptied filter must not be filled in again from a job's title.
    role: values.get('role') == null ? undefined : text('role', 80),
    page: Number.isInteger(page) && page > 1 ? page : undefined,
    site: /^[\w-]+(\.[\w-]+)+$/.test(text('site', 200)) ? text('site', 200).toLowerCase() : undefined,
  };
}

const message = (text: string) => html`<h1>Not done</h1><p>${text}</p><div><a class="button secondary" href="/">New search</a></div>`;

/** The list a person was picked from, to go back to. */
function listParams({ input, role, page, site }: Query) {
  return {
    ...(input && {
      q: input,
      ...(site && { site }),
      ...(role !== undefined && { role }),
      ...(page && { page: String(page) }),
    }),
  };
}

/**
 * Searching and opening a person can cost money, so another website must not be able to start one
 * by sending a signed-in visitor here. Such a visit gets the filled-in search box instead.
 */
const fromAnotherSite = (request: Request) =>
  ['cross-site', 'same-site'].includes(request.headers.get('Sec-Fetch-Site') ?? '');

export async function handleWeb(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const post = request.method === 'POST';
  if (!post && request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 });
  }
  if (post && request.headers.get('Origin') !== url.origin) return new Response('Forbidden', { status: 403 });

  const user = await sessionUser(env, request);
  const who: Who = { userName: user?.name ?? null, contacted: Boolean(user) && (await listContacted(env, user!.id)).length > 0 };

  if (['/remove', '/remove/confirm', '/remove/manual'].includes(path)) {
    return handleRemoval(request, env, path, who);
  }
  if (path === '/privacy') return page({ title: 'Privacy', screen: 'remove', ...who }, PRIVACY_PAGE);
  if (path === '/signin' || path === '/signin/code') return handleSignIn(request, env, path);

  if (path === '/signout' && post) return redirect('/', { 'Set-Cookie': await endSession(env, request) });

  if (!['/', '/background', '/people', '/person', '/contacted', '/bounced'].includes(path)) {
    return page({ title: 'Page not found', screen: 'search', ...who, status: 404 }, html`<h1>Page not found</h1><p><a href="/">Go to the start</a></p>`);
  }
  if (!user) {
    // Someone on their way to a page that needs an account gets the sign-in box straight away.
    const returnTo = post || path === '/' ? safePath('/' + url.search) : path + url.search;
    return home({ returnTo, signIn: path !== '/' });
  }

  if (path === '/') return page({ title: 'Search', screen: 'search', ...who }, searchForm(queryFrom(url.searchParams)));

  if (path === '/background') {
    if (!post) return page({ title: 'Your background', screen: 'background', ...who }, backgroundForm(await getBackground(env, user.id)));
    const form = await request.formData();
    await saveBackground(env, user.id, {
      universities: form.getAll('university').map(String),
      pastCompanies: form.getAll('company').map(String),
    });
    return redirect('/');
  }

  if (path === '/people') {
    const query = queryFrom(post ? await request.formData() : url.searchParams);
    if (query.input.length < 2) return redirect('/');
    if (!post && fromAnotherSite(request)) {
      return page({ title: 'Search', screen: 'search', ...who }, searchForm(query, 'Check the search, then press the arrow.'));
    }
    const result = await search(env, user.id, query);
    // A pasted profile link names one person, so their page is the answer.
    if (result.status === 'confirm_person' && result.profileFound && result.matches.length === 1 && /linkedin\.com\/in\//i.test(query.input)) {
      return redirect(`/person?${new URLSearchParams({ id: result.matches[0].id })}`);
    }
    return page({ title: 'People', screen: 'people', ...who }, results(result, query));
  }

  if (path === '/contacted') {
    if (!post) {
      return page({ title: 'Contacted', screen: 'people', ...who }, contactedList(await listContacted(env, user.id)));
    }
    const form = await request.formData();
    const id = String(form.get('id') ?? '').slice(0, 64);
    if (!id) return redirect('/contacted');
    const action = form.get('do');
    if (action === 'note') {
      await setNote(env, user.id, id, String(form.get('note') ?? ''));
      // A note saving itself as it is typed wants no new page.
      if (request.headers.has('X-Autosave')) return new Response(null, { status: 204 });
    } else if (action === 'mark' || action === 'unmark') await setContacted(env, user.id, id, action === 'mark');
    const list = queryFrom(form);
    return redirect(list.from ? '/contacted' : `/person?${new URLSearchParams({ id, ...listParams(list) })}`);
  }

  if (path === '/bounced') {
    if (!post) return redirect('/');
    const form = await request.formData();
    const id = String(form.get('id') ?? '').slice(0, 64);
    if (!id) return redirect('/');
    const refused = await reportBounce(env, user.id, id);
    if (refused) return page({ title: 'Contact', screen: 'person', ...who }, message(refused));
    const list = queryFrom(form);
    if (!list.from) return redirect(`/person?${new URLSearchParams({ id, ...listParams(list) })}`);
    // The contacted page shows a saved copy, so look again now.
    await getContact(env, user.id, id);
    return redirect('/contacted');
  }

  // /person
  const id = url.searchParams.get('id') ?? '';
  if (post || !id || fromAnotherSite(request)) return redirect('/');
  const list = queryFrom(url.searchParams);
  const back = list.input ? `/people?${new URLSearchParams(listParams(list))}` : null;
  const result = await getContact(env, user.id, id.slice(0, 64));
  return page({ title: 'Contact', screen: 'person', ...who, wide: result.status === 'ok' }, contact(result, back, list));
}
