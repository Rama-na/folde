import type { Metadata } from "next";
import { sharing } from "@/lib/sharing";
import { CompanyDetail } from "@/components/CompanyDetail";

export const metadata: Metadata = {
  title: "Refunds",
  ...sharing("/legal/refunds/", "home"),
  description: "Cancelling, and getting your money back.",
};

/** A page of its own, because payment providers ask for one before they approve a seller. */
export default function Refunds() {
  return (
    <>
      <h1>Refunds and cancelling</h1>
      <p className="text-soft">Last updated 25 December 2026.</p>

      <h2>Cancelling</h2>
      <p>
        Cancel from your account page at any time. There are no more payments, and your plan works until the end of the month you have paid for. After that you keep
        your account and your sent log, and everything that works on your own device stays free.
      </p>
      <p>If you pay by UPI you can also cancel in your UPI app, under autopay or mandates.</p>
      <p>Deleting your account is different: it ends the plan the same day.</p>

      <h2>Refunds</h2>
      <ul>
        <li>
          <strong>In the first 7 days after your first payment</strong>, you can have all of it back. You do not need a reason.
        </li>
        <li>
          <strong>If something you paid for did not work</strong> and we could not fix it, you can have that month&apos;s payment back.
        </li>
        <li>
          <strong>If you were charged by mistake</strong>, twice, or after cancelling, you get the wrong charge back.
        </li>
      </ul>
      <p>We do not otherwise refund part of a month. That includes the days left on a plan when you move to a larger one.</p>

      <h2>How to ask</h2>
      <p>
        Write to <CompanyDetail of="supportEmail" /> from the address on your account and say what happened. We answer within 3 working days. The money goes back
        the way you paid it, through Razorpay. Banks usually take another 5 to 10 working days.
      </p>
    </>
  );
}
