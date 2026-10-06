import Link from "next/link";
import { Brand } from "@/components/brand";
export function LegalPage({ type }: { type: string }) {
  return (
    <main className="legal-page">
      <Brand />
      <h1>
        {type === "privacy"
          ? "Your privacy matters."
          : type === "terms"
            ? "A few shared ground rules."
            : "A little help, when you need it."}
      </h1>
      {type === "privacy" ? (
        <>
          <p>
            This preview is not open for live customer registration. These
            product privacy notes explain the intended data handling; the
            business’s final privacy notice and support contact must be
            published before launch.
          </p>
          <h2>Your account and your queue</h2>
          <p>
            Live accounts use a name, verified email, username, and optional X
            handle. Your connections can see your display name, claimed X
            handle, and posts shared with them. Your email and completion
            history are private.
          </p>
          <h2>Payments and verification</h2>
          <p>
            Authentication is handled by Supabase. Our email provider delivers
            verification messages. Paystack handles payment details; Looplane
            stores payment references and subscription status, not card numbers.
          </p>
          <h2>Trial protection and deletion</h2>
          <p>
            A protected fingerprint of your verified email prevents another
            trial using the same email. Legacy trial records may also contain
            phone fingerprints from the previous verification flow. Deleting
            your account removes your profile, posts, and connections and stops
            recurring billing. Minimal payment, security, and trial-prevention
            records may remain for a documented, justified retention period. The
            final retention periods and data-controller contact must be set
            before live registration.
          </p>
          <h2>Sample workspace</h2>
          <p>
            The demo uses invented examples held in memory. Refreshing clears
            your changes. It does not create a real account or take payments.
          </p>
        </>
      ) : type === "terms" ? (
        <>
          <p>
            Looplane is an independent creator reading and organization tool. It
            is not affiliated with X Corp. This preview is for evaluation; final
            business, refund, and support terms must be completed before live
            launch.
          </p>
          <h2>Use it thoughtfully</h2>
          <p>
            Only submit links you are entitled to share. Do not impersonate
            creators, harass people, exchange paid or obligated engagement, or
            use the service to manipulate platform metrics. Interaction on X is
            optional and must follow X’s own rules.
          </p>
          <h2>One simple plan</h2>
          <p>
            The proposed Creator plan costs ₦1,000 per month. Eligible users
            receive one seven-day trial per verified email, starting
            automatically when the email is verified. Starting a trial does not
            authorize a charge. A recurring subscription begins only after an
            explicitly authorized checkout. Cancellation stops future renewals;
            already-paid access continues until the paid-through date.
          </p>
          <p>
            Bank transfer is a separate, one-time payment of ₦1,000 for one
            calendar month. It does not authorize automatic renewal. Access is
            added after Paystack confirms the payment. Early transfer renewals
            keep any remaining paid time. Calendar months are calculated in UTC
            and clamp to the last day of shorter months. You can renew manually
            from your subscription page.
          </p>
          <h2>Limits and completion</h2>
          <p>
            The Creator plan has no total mutual limit or daily post limit.
            Short-term request limits and anti-abuse checks apply to protect the
            service. Each post has a 24-hour lifetime from submission. Private
            checkmarks record your own progress and do not verify any action on
            X.
          </p>
        </>
      ) : (
        <>
          <h2>Try the main workflow</h2>
          <p>
            Open your queue, choose a post, open it on X, then return and mark
            it done or skip. Progress is private. Sample posts open X’s home
            page; real submitted links open their specific posts.
          </p>
          <p>
            <Link href="/app?demo=1">Open the sample workspace →</Link>
          </p>
          <h2>Can’t sign up or subscribe yet?</h2>
          <p>
            The current preview is waiting for live account and payment services
            to be connected. No account is created and no payment is taken in
            demo mode.
          </p>
          <h2>Verification or payment trouble</h2>
          <p>
            For a live account, use Forgot password to recover access. A payment
            that is still verifying should never be paid again immediately;
            check your subscription page first. The operator must publish a
            support email before live launch.
          </p>
          <h2>An email already used a trial?</h2>
          <p>
            Recover your existing account or subscribe. Deleting an account does
            not create another free trial for the same email.
          </p>
        </>
      )}
      <p className="mt-12">
        <Link href="/">← Back to Looplane</Link>
      </p>
    </main>
  );
}
