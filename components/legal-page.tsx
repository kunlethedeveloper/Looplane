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
            Looplane helps you organize posts shared within your creator circle.
            This page describes the account and activity data used by the
            platform during the free beta.
          </p>
          <h2>Your account and your queue</h2>
          <p>
            Live accounts use a name, verified email, username, and optional X
            handle. Your connections can see your display name, claimed X
            handle, and posts shared with them. Your email and completion
            history are private.
          </p>
          <h2>Verification and previous payments</h2>
          <p>
            Authentication is handled by Supabase. Our email provider delivers
            verification messages. No payment is required during the free beta.
            If you paid before the beta, Paystack handled the payment details;
            Looplane retains payment references and status, not card numbers.
          </p>
          <h2>Historical records and deletion</h2>
          <p>
            No new trial or trial-identity record is created during the free
            beta. Historical trial records may contain protected email or phone
            fingerprints from the earlier verification flow. Deleting your
            account removes your profile, posts and connections, and first stops
            any previous recurring billing. Limited historical payment, trial
            and security records may remain. Contact us about account or data
            requests using the support link below.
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
            is not affiliated with X Corp. During beta, features may change as
            we learn from creator feedback.
          </p>
          <h2>Use it thoughtfully</h2>
          <p>
            Only submit links you are entitled to share. Do not impersonate
            creators, harass people, exchange paid or obligated engagement, or
            use the service to manipulate platform metrics. Interaction on X is
            optional and must follow X’s own rules.
          </p>
          <h2>Free during beta</h2>
          <p>
            Verified, active accounts can use Looplane without a trial,
            subscription or payment. Free beta access has no countdown. Joining
            the beta does not authorize a charge. Any future paid option will be
            announced in advance and require your explicit agreement before you
            are charged.
          </p>
          <p>
            New card and bank-transfer checkouts are closed. If you previously
            had a card subscription, check Settings for any renewal that still
            needs to be stopped. For questions about a previous payment, contact
            us; you do not need to make another payment to use the beta.
          </p>
          <h2>Limits and completion</h2>
          <p>
            The free beta has no total mutual limit or daily post limit.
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
          <h2>How do I get access?</h2>
          <p>
            Create an account, verify your email and complete the short setup.
            Looplane is free during beta, including for users whose previous
            trial or subscription expired. Phone verification and payment are
            not required. The sample workspace does not create a real account.
          </p>
          <h2>Verification or payment trouble</h2>
          <p>
            For a live account, use Forgot password to recover access. A payment
            made before the free beta can still be checked on the{" "}
            <Link href="/app/subscription">account access page</Link>. Do not
            pay again; access no longer depends on a payment.
          </p>
          <h2>Something not working?</h2>
          <p>
            Keep your existing account. Recover it with Forgot password if
            needed. An expired trial no longer locks your workspace. Send us the
            error message using the support link below; never send your password
            or a verification code.
          </p>
        </>
      )}
      <p>
        <a
          href="https://x.com/trylooplane"
          target="_blank"
          rel="noopener noreferrer"
        >
          Contact Looplane on X ↗
        </a>
      </p>
      <p className="mt-12">
        <Link href="/">← Back to Looplane</Link>
      </p>
    </main>
  );
}
