/** What is saved, who sees it and for how long. Keep it in step with KEEP_MS in rules.ts and the providers. */
import { html } from './html';

export const PRIVACY_PAGE = html`<h1>Privacy</h1>
  <p>sprlookup shows work facts about people: their name, job, employer, schools, recent public posts and work email. It does not keep personal email, phone numbers, home or family details.</p>

  <h2>What we save about you</h2>
  <ul class="tips">
    <li>Your email address, and the schools and past companies you add. Kept until you change them.</li>
    <li>The people you mark as contacted, with the date, their email and your note. Kept up to 5 years. Only you can see your list.</li>
    <li>A sign-in cookie, for 30 days.</li>
    <li>To stop abuse, scrambled forms of email and internet addresses, for up to a day.</li>
    <li>What your searches cost and how many you made, for up to 30 days, to enforce the limits.</li>
  </ul>

  <h2>What we save about people you look up</h2>
  <ul class="tips">
    <li>Work emails: 1 day. A copy stays in the list of anyone who marked that person as contacted, until they remove the mark.</li>
    <li>Profiles, posts and lists of people: 7 days. Company details: up to 30 days.</li>
    <li>These are shared between users, so the same lookup is not paid for twice.</li>
    <li>A bounced address: only a scrambled form that cannot be turned back into it, for 5 years.</li>
  </ul>

  <h2>Services that receive data</h2>
  <ul class="tips">
    <li>Treg, which passes lookups to HarvestAPI (LinkedIn data), Anymail Finder and Crawl4AI (finding emails), MillionVerifier (checking them) and Exa (finding companies from a description). They receive what is being looked up, such as a name, company, profile link or email address. Searches for people who share your background include that school or company, without your name.</li>
    <li>Cloudflare, which runs the site, stores its data, sends sign-in codes, reads searches written in plain words and counts visits.</li>
    <li>Google Fonts, which supplies the lettering and so sees your browser's address.</li>
    <li>If you paste a job link, the site it points to is asked for that page.</li>
  </ul>

  <h2>Deleting</h2>
  <ul class="tips">
    <li>Your schools and past companies: remove them on <a href="/background">Your background</a> and save.</li>
    <li>A contacted record: empty its note, then remove the mark. If you remove the mark and leave a note, the note is kept.</li>
    <li>There is no button to delete your account yet.</li>
    <li>If you are someone who can be looked up, <a href="/remove">remove yourself</a>. No account is needed. What we hold about you is emptied at once and you do not appear again. Database backups clear within 30 days.</li>
  </ul>`;
