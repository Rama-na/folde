import type { Metadata } from "next";
import { sharing } from "@/lib/sharing";
import { CompanyDetail } from "@/components/CompanyDetail";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Privacy",
  ...sharing("/legal/privacy/", "home"),
  description: "What happens to your documents. They stay on your device unless you send them somewhere yourself.",
};

/**
 * Written from what the code does. Where a claim is made here there is a file, and
 * usually a test, that makes it true. Change one and change the other.
 */
export default function Privacy() {
  return (
    <>
      <h1>Privacy</h1>
      <p className="text-soft">Last updated 25 December 2026.</p>

      <h2>Your documents stay on your device</h2>
      <p>
        Fitting, joining, splitting, cropping, converting and locking are all done by your own browser. The files are not uploaded, not even for a moment. The page
        tells the browser to refuse connections to anywhere we have not listed, so this does not depend on our good behaviour.
      </p>
      <p>
        Your files are held in memory while the tab is open. When you close it they are gone. The only things {BRAND.name} remembers on your device are the light or
        dark setting, the last size limit you chose, and a copy of the app itself so that it opens without a connection.
      </p>
      <p>There are no analytics, no advertising and no trackers of any kind.</p>

      <h2>The two times something leaves</h2>
      <p>Both need you to press a button, and both tell you what will be sent before you press it.</p>
      <h3>When you send an email</h3>
      <p>
        The email and its files go from your device to Google, which sends them from your own Gmail account. They do not pass through us. Google asks for your
        permission first. It lets this page send email for you, and does not let it read anything. That permission lasts about an hour, is kept only in the open tab,
        and never reaches our server.
      </p>
      <h3>When you make a link</h3>
      <p>
        Your device encrypts the file, and only the encrypted copy is uploaded to us. The key is in the part of the link that browsers do not send to servers, so we
        cannot open the file or see its name. We see its size. The copy is deleted when the link runs out, when it has been opened as many times as you allowed, or
        when you switch it off. Deletion happens within about ten minutes, and the link stops working at once. Anybody who has the whole link can open the file, so
        treat it like the file.
      </p>

      <h2>If you make an account</h2>
      <p>You do not need one except to send emails from here or make links. We keep:</p>
      <ul>
        <li>Your email address, and your name if you sign in with Google.</li>
        <li>That you are signed in, for up to 30 days, with a cookie that does nothing else.</li>
        <li>
          For each send: when, how many emails and files, their total size, and whether they went. We do not keep the file names or who it was sent to. If you type a
          note for your own log, we keep the note.
        </li>
        <li>For each link: its size, when it was made, when it ends and how often it has been opened.</li>
        <li>Which plan you are on, when it renews, and the payment provider&apos;s reference for it.</li>
        <li>If you are in a team, whose team it is. The owner can see your name, your email address, and your sent log with any notes.</li>
      </ul>
      <p>
        To stop people guessing sign-in codes, the network address of recent sign-in requests is kept for about an hour. Our server&apos;s logs record faults and
        counts, not addresses, names or files, and are deleted within a week.
      </p>

      <h2>Who helps us run it</h2>
      <ul>
        <li>Cloudflare serves these pages and runs our server and its storage. Like any host, it sees the network address of whoever visits.</li>
        <li>Google, if you sign in with it or send with Gmail.</li>
        <li>Resend delivers sign-in codes, so it sees the address a code is sent to.</li>
        <li>Razorpay takes payments, on its own page. Your card or UPI details go to Razorpay and never to us. We tell it which plan you chose and an account number that means nothing outside {BRAND.name}, and it asks you for a phone number and an email address.</li>
      </ul>
      <p>We do not sell anything about you, and we do not use it to train anything.</p>

      <h2>Google user data</h2>
      <p>
        {BRAND.name}&apos;s use and transfer of information received from Google APIs follows the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.
        You can withdraw the permission at any time in your <a href="https://myaccount.google.com/permissions">Google account</a>.
      </p>

      <h2>Seeing it, and deleting it</h2>
      <p>
        Your account page has a button that saves everything we keep about you, and one that deletes it. Deleting removes your account, sent log and links straight
        away and cancels your plan. Razorpay keeps its own records of payments, and we keep what tax law makes us keep.
      </p>

      <h2>Children</h2>
      <p>Accounts are for people aged 18 or over. The tools that run on your device need no account and collect nothing from anybody.</p>

      <h2>Changes and questions</h2>
      <p>
        If this changes, the date at the top changes. If the change affects what happens to your documents or your account, we will say so in the app before it takes
        effect. Write to <CompanyDetail of="supportEmail" /> with any question. {BRAND.name} is run by <CompanyDetail of="legalName" />, <CompanyDetail of="address" />.
      </p>
    </>
  );
}
