# sprlookup

**Find the right person. Write to them yourself.**

Paste a job link, a company or a name. sprlookup shows who to contact, their work email and a short background. You write and send the email from your own inbox.

[**sprlookup.com**](https://sprlookup.com)

![The sprlookup landing page](docs/landing.jpg)

![Searching for a company, picking a reason, and opening a person](docs/search.gif)

<sub>Every screenshot here is from a local run with made-up people and companies.</sub>

## What it does

1. **One search box.** It takes a job link, a company (name, website or LinkedIn page) or a person (profile link, or name and company).
2. **A reason shapes the list.** Referral, career advice, sales, partnership, fundraising, hiring, question or press. A company search asks which; a job link starts as a referral.
3. **Up to five people.** For a company or job, each one shown has been checked as still working there and having a work email.
4. **An email with an honest status.** *Verified*, *Unconfirmed* or *Not found*. sprlookup never makes up an address from a name itself; it shows only what an email finder returns.
5. **A short report.** University, companies, recent posts and what you have in common. Empty sections are left out.

![Ranked people, with what you share and each email's status](docs/results.jpg)

![A person's page with their email, its status and the report](docs/person.jpg)

Not every job page can be read. When one can't, it asks you to paste the job text.

## How it works

```mermaid
flowchart LR
  A[One search box] --> B{Job link, company<br>or person?}
  B --> C[Read the job<br>and the company]
  C --> D[Search and rank people]
  D --> E[Check each is still there]
  E --> F[Find and verify<br>a work email]
  F --> G[List, then report]
```

One Cloudflare Worker serves everything. People and email data come through [Treg](https://treg.to), behind a single module, `src/data/treg.ts`.

## Interesting parts

- **Paid calls have hard limits.** Each call reserves its maximum price in one SQL statement before it is made, so parallel requests cannot slip past a per-search, per-user or daily total limit. The charge is settled afterwards. ([`src/data/store.ts`](src/data/store.ts))
- **Cache before paying.** Profiles, companies, lists and emails are saved for set periods, and changing the reason reuses checks already done.
- **Ranking with a fallback.** A small model on Workers AI reads job posts and ranks people. If it gives no answer, a title-matching ranker takes over, so a model outage does not block a search. ([`src/data/ai.ts`](src/data/ai.ts))
- **Emails are cross-checked.** A second finder is asked when the first has nothing, and a separate verifier decides what counts as verified. ([`src/lookup/get-contact.ts`](src/lookup/get-contact.ts))
- **Anyone can remove themselves.** A public page confirms by a code sent to the work address, with a manual review as the other route. The removal list holds keyed hashes, not names or addresses. ([`src/data/removals.ts`](src/data/removals.ts))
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
| `src/lookup/` | `findPeople` and `getContact` |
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
