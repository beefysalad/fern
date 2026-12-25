import Link from "next/link";
import type { ReactNode } from "react";
import { AboutNav } from "./site-nav";
import { SiteFooter } from "./site-footer";

const UPDATED = "December 25, 2026";
const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL;

function Contact() {
  return CONTACT ? <a href={`mailto:${CONTACT}`}>{CONTACT}</a> : <>the contact details on the <Link href="/developer">developer page</Link></>;
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div id="aboutPage">
      <AboutNav />
      <article className="sec about-top legal">
        <h1>{title}</h1>
        <p className="legal-date">Last updated {UPDATED}</p>
        {children}
      </article>
      <SiteFooter />
    </div>
  );
}

export function PrivacyPage() {
  return (
    <Shell title="Privacy Policy">
      <p>
        Fern is a free life dashboard made by one developer, Patrick. In this policy, “Fern”, “I” and “me” mean that developer. This page explains what Fern collects, why, and the choices you have. If anything here is unclear, ask: <Contact />.
      </p>

      <h2>What Fern collects</h2>
      <ul>
        <li><b>Account details.</b> Your name and email address, and a password if you sign up with email. Passwords are stored only as a one-way hash. If you sign in with Google, Fern receives your name, email address and profile picture from Google.</li>
        <li><b>What you add.</b> Tasks, lists, notes, projects and tickets (with their text, links and activity), habits, bills and spending entries, calendar events, and your settings (theme, accent colour, time zone, monthly budget, dashboard layout).</li>
        <li><b>Google Calendar, only if you connect it.</b> Events from your primary calendar (title, start and end time, repeat rule and any meeting link), plus the permission token Google gives Fern so it can keep your calendar in sync.</li>
        <li><b>Project logos, only if you add them.</b> Your browser makes the picture small before sending it, which also removes hidden details such as where a photo was taken. Only you can see it in Fern.</li>
        <li><b>GitHub, only if you connect it.</b> Your GitHub username and the access tokens GitHub gives Fern, which are stored encrypted. While you import, Fern reads the names of the repositories you allowed and their issues. It saves only the issues you pick, with their comments and the usernames of the people who wrote them. Fern can also see pull requests in those repositories, but does not save them.</li>
        <li><b>Spotify, only if you connect it.</b> The access tokens Spotify gives Fern, which are stored encrypted. While Virtual Home is open, Fern asks Spotify what you are playing and shows it to you. Fern does not store what you listen to and cannot control your music. Spotify also lets connected apps see your public profile, but Fern does not read it. Your browser loads the cover from Spotify.</li>
        <li><b>Emails.</b> When you sign up with a password or ask to reset it, Fern sends you a one-off confirmation or reset link through Resend, an email delivery service. Fern does not send marketing email.</li>
        <li><b>Technical data.</b> A session cookie that keeps you signed in, and ordinary server logs. Fern has no analytics, advertising or tracking scripts.</li>
      </ul>

      <h2>How Fern uses it</h2>
      <p>Only to run Fern for you: to sign you in, show and save your data, and, if you connect Google Calendar, to show your Google events in Fern and send the events you create or edit in Fern to Google. Fern does not sell your data, show ads, build advertising profiles, or use your data to train AI models.</p>

      <h2>Passwords</h2>
      <p>The names and passwords you save in Passwords are encrypted in your browser with your master password before they reach Fern. Fern cannot read them or reset your master password. If you lose both your master password and your recovery key, they cannot be recovered.</p>

      <h2>Google user data</h2>
      <p>
        Fern&apos;s use and transfer to any other app of information received from Google APIs will adhere to the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>, including the Limited Use requirements.
      </p>
      <ul>
        <li>Fern asks for one Google Calendar permission (<code>calendar.events</code>) and uses it only on your primary calendar.</li>
        <li>Calendar data is used only to provide the two-way sync you asked for. It is not shared with anyone, not used for advertising, and not read by a person, except with your consent, to investigate abuse or a security problem, or where the law requires.</li>
        <li>Google tokens are stored on the server and are never sent to your browser.</li>
      </ul>

      <h2>Who else handles your data</h2>
      <p>Fern relies on a few services to run. They process data on Fern&apos;s behalf and for no other purpose:</p>
      <ul>
        <li>Vercel hosts the app, and Neon hosts the Postgres database where your data is stored.</li>
        <li>Google, for sign-in and for Google Calendar if you connect it.</li>
        <li>GitHub, if you connect it to import issues.</li>
        <li>Spotify, if you connect it to see what you are listening to.</li>
        <li>Cloudflare R2 stores the project logos you upload, in private storage.</li>
        <li>Cloudflare Turnstile, a bot check that may appear on the email sign-in and sign-up forms.</li>
      </ul>
      <p>Fern does not sell or rent your information to anyone.</p>

      <h2>Cookies and storage</h2>
      <p>Fern uses the essential session cookie that keeps you signed in, and your browser&apos;s local storage to remember your theme and to keep text you have not saved yet, such as a page or ticket you are writing. That text is removed from the browser once it is saved or when you sign out. There are no tracking or advertising cookies.</p>

      <h2>Keeping and deleting your data</h2>
      <ul>
        <li>Your data stays until you delete it or ask me to delete your account. Email <Contact /> to ask, and I will delete your account and its data.</li>
        <li>A ticket you delete is hidden right away. Fern keeps it for at least 30 days, and removes it for good the next time you delete a ticket after that. Deleting a project removes it and all its tickets right away.</li>
        <li>When you replace or remove a project&apos;s logo, or delete the project, Fern deletes the old picture. Deleting your account deletes any pictures left.</li>
        <li>Disconnecting Google Calendar in Settings removes Fern&apos;s stored Google link and tokens. Events already in Fern stay until you delete them, and nothing is deleted in Google.</li>
        <li>Disconnecting GitHub in Settings removes Fern&apos;s stored GitHub name and tokens, and asks GitHub to end the access. Tickets you imported stay until you delete them.</li>
        <li>Disconnecting Spotify at the music deck in Virtual Home removes the tokens Fern stored. You can also end Fern&apos;s access at <a href="https://www.spotify.com/account/apps/" target="_blank" rel="noopener noreferrer">spotify.com/account/apps</a>.</li>
        <li>You can also withdraw Fern&apos;s access to Google at any time at <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">myaccount.google.com/permissions</a>.</li>
      </ul>

      <h2>Security</h2>
      <p>Each account is kept separate from every other account, connections use HTTPS, and passwords are hashed. No service is perfectly secure, so please use a strong, unique password.</p>

      <h2>Children</h2>
      <p>Fern is not meant for children under 13, and I do not knowingly collect their information.</p>

      <h2>Changes</h2>
      <p>If this policy changes, I will update the date above, and for significant changes I will say so in the app.</p>

      <h2>Contact</h2>
      <p>Questions or requests about your data: <Contact />.</p>
    </Shell>
  );
}

export function TermsPage() {
  return (
    <Shell title="Terms of Service">
      <p>
        These terms cover your use of Fern, a free life dashboard made by one developer, Patrick. By creating an account or using Fern you agree to them. If you do not agree, please do not use Fern.
      </p>

      <h2>The service</h2>
      <p>Fern is free and is built as a side project. It may change, have bugs, or be paused or shut down. I will try to give notice before shutting it down, but I cannot promise it.</p>

      <h2>Your account</h2>
      <p>Give accurate details, keep your password safe, and tell me if you think someone else has access to your account. You are responsible for what happens under your account.</p>

      <h2>Your content</h2>
      <p>What you put into Fern stays yours. You give me permission to store and process it only as needed to run Fern for you, as described in the <Link href="/privacy">Privacy Policy</Link>.</p>

      <h2>Acceptable use</h2>
      <p>Do not use Fern to break the law, to attack or probe the service, to overload it, to get into other people&apos;s accounts or data, or to upload malicious content. I may suspend or remove an account that does.</p>

      <h2>Google Calendar and other services</h2>
      <p>If you connect Google Calendar, your use of Google is also governed by Google&apos;s own terms. Sync depends on Google&apos;s service and your permissions, and can be delayed or fail. Check important events in your Google Calendar, and disconnect at any time in Settings.</p>

      <h2>No warranty</h2>
      <p>Fern is provided “as is” and “as available”, without promises that it will be uninterrupted, error-free, or fit for a particular purpose. Please do not rely on Fern alone for anything where a missed reminder or lost note would cause serious harm, and keep your own backups of anything important.</p>

      <h2>Limit of liability</h2>
      <p>To the extent the law allows, I am not liable for indirect or consequential losses, or for lost data, income or opportunities, arising from your use of Fern. Nothing here limits rights you have by law that cannot be limited.</p>

      <h2>Ending your use</h2>
      <p>You can stop using Fern at any time and ask me to delete your account (see the Privacy Policy). I may suspend or end access for abuse or to protect the service.</p>

      <h2>Changes to these terms</h2>
      <p>I may update these terms. The date above shows the latest version, and continuing to use Fern after a change means you accept it.</p>

      <h2>Contact</h2>
      <p>Questions about these terms: <Contact />. See also the <Link href="/privacy">Privacy Policy</Link>.</p>
    </Shell>
  );
}
