# Production release gates

Do not mark the app ready for paying customers until every applicable item is complete. A working test deployment does not by itself establish readiness for live payments.

## Accounts and privacy

- [ ] Apply all migrations in order to a fresh staging project, then unapplied migrations to existing production; verify real Supabase schema compatibility.
- [ ] Configure custom SMTP, verified sender domain, provider throttles and Turnstile.
- [ ] Complete email verification, automatic trials, account recovery and revoked-session QA on real providers.
- [ ] Verify provider-direct API calls cannot bypass email confirmation, retained email trial claims, request limits or role restrictions.
- [ ] Complete legal/business identity, support address, refund/cancellation wording and data retention periods on public pages.
- [ ] Explain retained email fingerprints, legacy phone fingerprints and financial records; document that different emails can obtain new trials.
- [ ] Decide how to handle X-handle impersonation reports; current ownership is self-reported.

## Billing

- [ ] Activate the Paystack business, create matching test/live NGN monthly plans and configure public webhook/callback URLs.
- [ ] Test checkout success/failure, renewal, cancellation, refunds/disputes and duplicate/reordered event delivery.
- [ ] Apply `202610060001_bank_transfer.sql` before deploying transfer checkout and run the six bank-transfer readiness checks.
- [ ] Verify a real bank transfer, delayed confirmation, manual renewal, early renewal, refund-before-success ordering and no automatic transfer charges. Complete mobile/desktop billing checks.
- [ ] Verify amount/currency/customer/mode/plan mismatch never grants access.
- [ ] Test subscription confirmation delays and write an event-reconciliation runbook.
- [ ] Set alerts for unprocessed webhook records; verify safe replay.
- [ ] Test deletion with active billing, including provider outage and retry.

## Security and operations

- [ ] Confirm production HTTPS, Secure/HttpOnly cookies, Origin enforcement, no-store responses and security headers on the actual host.
- [ ] Keep service keys and trial HMAC secret private; perform a secret scan of source and artifacts.
- [ ] Enable/test admin MFA before granting real customer-data access; the V1 admin screen currently enforces role/session authorization only.
- [ ] Perform a hosted multi-connection concurrency test for simultaneous submissions/acceptances, same-email trial claims and webhook races.
- [ ] Review dependencies, third-party service permissions, CSP and the production deployment adapter.
- [ ] Enable encrypted backups; demonstrate restore, deploy rollback, and secret rotation procedures.
- [ ] Add redacted error monitoring, availability alerts, provider spend alerts and retained-data purge jobs.
- [ ] Load-test large networks and high-volume queues now that plan caps are removed; monitor snapshot payloads and recipient fan-out. Define response-time/error targets from the staging result.
- [ ] Conduct independent security review before wider launch.

## Product release

- [ ] Review X platform authenticity rules for the actual marketing/workflow; private manual tracking is not a blanket compliance guarantee.
- [ ] Verify brand/domain availability and the economics of ₦1,000 after fees, email delivery and hosting.
- [ ] Complete real-phone Safari/Chrome, keyboard and screen-reader checks.
- [ ] Run the QA matrix below with two real staging accounts.
- [ ] Switch to live credentials only after test mode passes; enable signup in both provider and application.
- [ ] Start with a small customer cohort and monitor errors, payment confirmation and support requests.
