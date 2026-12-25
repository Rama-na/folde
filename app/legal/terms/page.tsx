import type { Metadata } from "next";
import { sharing } from "@/lib/sharing";
import { CompanyDetail } from "@/components/CompanyDetail";
import { BRAND } from "@/lib/brand";
import { formatBytes } from "@/lib/bytes";
import { PAID, priceText } from "@/lib/plans";

export const metadata: Metadata = {
  title: "Terms",
  ...sharing("/legal/terms/", "home"),
  description: "The terms of use, in the plainest language they can be written in.",
};

export default function Terms() {
  return (
    <>
      <h1>Terms of use</h1>
      <p className="text-soft">Last updated 25 December 2026.</p>

      <h2>Who we are</h2>
      <p>
        {BRAND.name} is run by <CompanyDetail of="legalName" />, <CompanyDetail of="address" />. Write to us at <CompanyDetail of="supportEmail" />. By using{" "}
        {BRAND.name} you accept these terms.
      </p>

      <h2>What is free</h2>
      <p>Everything that works on your own device is free and needs no account. There is no limit on how much you use it.</p>

      <h2>Your documents are yours</h2>
      <p>
        We claim no rights over anything you use here. The <a href="/legal/privacy/">privacy page</a> says exactly what we receive, which is usually nothing. You are
        responsible for having the right to use the documents you open, and for what you send and to whom.
      </p>

      <h2>What a paid plan includes</h2>
      <p>Prices are for a month and include any tax. A plan renews each month until you cancel it, for up to five years. After that you choose again.</p>
      <ul>
        {PAID.map((plan) => (
          <li key={plan.id}>
            <strong>{plan.name}</strong>, {priceText(plan)}: {plan.emails.toLocaleString("en-IN")} emails a month from your own Gmail, a sent log
            {plan.links ? `, ${plan.links.live} encrypted links at a time of up to ${formatBytes(plan.links.bytes)} each` : ""}
            {plan.people > 1 ? `, for up to ${plan.people} people` : ""}.
          </li>
        ))}
      </ul>
      <p>
        The number of emails is a fair-use figure. When you reach it, sending from here stops until the next month or a larger plan. Saving and sharing the files
        yourself never stops. Google has limits of its own on how much a Gmail account can send, and they apply as well.
      </p>
      <p>
        You buy the plan from us, and Razorpay takes the payment for us. If you move to a larger plan you pay its price that day and a new month starts. The <a href="/legal/refunds/">refunds page</a> covers
        cancelling and getting money back.
      </p>

      <h2>Sending email and links</h2>
      <p>
        Emails are sent from your own Gmail account and in your name. Do not use {BRAND.name} to send unwanted bulk email, anything unlawful, or anything you have no
        right to send. We cannot see what is in an encrypted link. If we are told that one is being used to break the law, we can switch it off.
      </p>

      <h2>What we do and do not promise</h2>
      <p>
        Every size we show for a finished file was measured on that file. We cannot promise that a particular form or mail server will accept it. Rules are published
        unclearly, applied unevenly and changed without notice, so check the notice for your own form.
      </p>
      <p>Making a file much smaller can lose detail. Look at the result before you use it, and keep your originals. Nothing here is a backup.</p>
      <p>If you lock a PDF with a password, we never see it and cannot recover it.</p>
      <p>We do not promise that the service will never be interrupted. The tools on your device keep working when our server does not.</p>

      <h2>Liability</h2>
      <p>
        As far as the law allows, the most we can owe you for any claim is what you paid us in the twelve months before it. We are not liable for a missed deadline, a
        rejected application or an email that did not arrive. Nothing here limits a liability that the law does not let us limit.
      </p>

      <h2>Ending it</h2>
      <p>You can cancel your plan or delete your account at any time from your account page. We may close an account that breaks these terms, and will say why.</p>

      <h2>Changes</h2>
      <p>If these terms change, the date at the top changes. If a change affects what you pay or what we keep, we will tell people with an account before it takes effect.</p>

      <h2>Law</h2>
      <p>
        These terms follow the laws of <CompanyDetail of="jurisdiction" />, and the courts at <CompanyDetail of="courts" /> decide any dispute.
      </p>
    </>
  );
}
