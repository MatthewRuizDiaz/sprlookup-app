# sprlookup

**Find the right person. Write to them yourself.**

Search for a company, a person, or a role like *designers at Linear*. sprlookup shows who works there, their work email and a short background. You write and send the email from your own inbox.

[**sprlookup.com**](https://sprlookup.com)

![The sprlookup landing page](docs/landing.jpg)

![Searching for engineers at climate startups, picking a company, and opening a person](docs/search.gif)

<sub>Every screenshot here is from a local run with made-up people and companies.</sub>

## What it does

1. **One search box.** It takes a company, a person, a role or a description (*climate startups in Boston*). A LinkedIn link, a website or a job link goes straight to what it names.
2. **People who fit come first.** A company's page puts on top those whose title matches the role you asked for, those who share a school or past employer with you, and a job's hiring team. Everyone else is listed below.
3. **A work email when you open someone.** It is marked *Verified*, *Unconfirmed* or *Not found*. sprlookup never makes up an address from a name itself; it shows only what an email finder returns.
4. **Write it your way.** Open a draft in your email app, Gmail or Outlook (personal accounts), or copy the address.
5. **A short background.** What you have in common, university, companies and recent posts.
6. **Keep track.** Mark people as contacted and keep a private note on each.
7. **Report a bounce.** You are not offered that address again, and after a second person reports it, no one is.

![A company's people, with those who match on top](docs/results.jpg)

![A person's page with what you have in common, their email and the ways to write](docs/person.jpg)

![The contacted list with a note, opened in place](docs/contacted.jpg)

Not every job page can be read. When one can't, it asks you to paste the job text.

## How it works

```mermaid
flowchart LR
  A[One search box] --> B{Link, name<br>or description?}
  B --> C[Pick the company]
  B --> E[Open a person]
  C --> D[Its people,<br>matches on top]
  D --> E
  E --> F[Find and check<br>a work email]
  F --> G[Write it yourself]
```

One Cloudflare Worker serves everything. People and email data come through [Treg](https://treg.to), behind a single module, `src/data/treg.ts`.

## Interesting parts

- **Paid calls have hard limits.** Each call reserves its maximum price in one SQL statement before it is made, so parallel requests cannot slip past a per-search, per-user or daily total limit. The charge is settled afterwards. ([`src/data/store.ts`](src/data/store.ts))
- **Pay only for what is opened.** An email is looked up when you open a person, not for every name in a list. Each account can make 100 searches and open 30 people a day, and daily spending caps sit on top.
- **Cache before paying, then forget.** Found emails are kept for 1 day (a copy stays in your contacted list), profiles, posts and lists for 7 days, company details for up to 30. An hourly job clears what has expired.
- **AI with a fallback.** A small model on Workers AI reads searches written in plain words and job posts. If it gives no answer, a plain reading takes over, so a model outage does not block a search. ([`src/lookup/query.ts`](src/lookup/query.ts), [`src/data/ai.ts`](src/data/ai.ts))
- **Emails are cross-checked.** A second finder is asked when the first has nothing, and a separate verifier decides what counts as verified. ([`src/lookup/get-contact.ts`](src/lookup/get-contact.ts))
- **Anyone can remove themselves.** A public page confirms by a code sent to the work address, with a manual review as the other route. The removal list and bounce reports hold keyed hashes, not names or addresses. ([`src/data/removals.ts`](src/data/removals.ts))
- **No passwords.** Sign-in is a six-digit emailed code with expiry, attempt and sending limits.
- **Work information only.** Email addresses and phone numbers written into headlines and posts are stripped.
- **Liquid glass without a framework.** Server-rendered HTML, plain CSS and JavaScript, and a WebGL lens. The glow follows river maps made ahead of time, because some privacy tools return blank pixels when a page reads its own images. ([`public/site.js`](public/site.js), [`scripts/pictures.py`](scripts/pictures.py))

<p align="center"><img src="docs/email.jpg" width="400" alt="The sign-in code email"></p>

## Stack

| Part | Choice |
| --- | --- |
| Website and lookups | One Cloudflare Worker, TypeScript |
| Database | D1 |
| Sessions | Workers KV |
| AI | Workers AI |
| Email | Cloudflare Email Service |
| People and email data | Treg |
| Tests | Vitest on the Workers runtime |

## Run it locally

No accounts or keys are needed. Data is made up and nothing is spent.

```sh
npm install
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

Sign in with any email address. Nothing is sent; the terminal prints the path of a file holding the code.

```sh
npm test
npm run typecheck
```

| Path | What |
| --- | --- |
| `src/lookup/` | Search, a company's people, contact details, contacted list and bounces |
| `src/data/` | Data provider, model, cache, spending and removals |
| `src/auth/` | Sign-in by emailed code |
| `src/web/` | Pages |
| `src/rules.ts` | Every tunable lookup rule and limit |
| `src/shared/types.ts` | The contract between lookups and pages |

## Deploy your own

1. Create a D1 database named `sprlookup` and a KV namespace, and put your ids in `wrangler.jsonc`.
2. Run `migrations/0001_init.sql` in the D1 console.
3. Set up Cloudflare Email Sending for your domain, and change `PUBLIC_URL` and `EMAIL_FROM` in `wrangler.jsonc`.
4. Deploy with `npm run deploy` (Workers Paid).
5. Add the secrets `HASH_KEY` (long and random; changing it breaks removals), `ADMIN_EMAIL` and `TREG_TOKEN`.
