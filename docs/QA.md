# QA record and remaining integration tests

## Verified for the email-only/unlimited update — 2026-10-06

- `pnpm test`: **45 passing automated tests**.
- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm build:next`: passed (standard Next.js production build for Vercel).
- `node tests/http-smoke.mjs`: **passed**. This starts an isolated production server with no provider credentials and checks eight pages, signup markup, pricing, the old phone redirect and retired SMS endpoints.
- `supabase/checks/email-unlimited-readiness.sql`: **passed**. All six setup checks report ACTION NEEDED on the old schema and PASS after the migration; the query also succeeds inside a read-only transaction.

The SQL tests execute both real application migrations in PGlite PostgreSQL with pgcrypto. Only Supabase's managed auth schema and JWT claims are fixtures. Upgrade tests seed existing active/expired/paid/phone-blocked accounts, run the migration and reapply it to verify dates and records are preserved. They also check reactivation without trial extension.

Coverage includes automatic email-only seven-day trials, denied unverified access, one email claim after account deletion, server-side expiration, private grant-function permissions, mutual consent and duplicates, 102 accepted mutuals, more than 20 pending requests, a third daily post, burst throttles, post URL ownership and uniqueness, 24-hour expiry, private/idempotent completion, account suspension, role/session authorization, billing deduplication and webhook retry records, history filtering, and post pagination beyond the 200-row dashboard snapshot.

HTTP route tests execute the real API handler and core middleware, replacing only provider I/O and the Next cookie store. They exercise email-only signup data, CAPTCHA configuration/token gates, provider rejection, request throttling, email/login redirects, secure cookies, account fields, retired SMS endpoints, CSRF, missing sessions and signed password recovery. Payment validation tests cover raw-body signatures, amount/currency/mode/reference mismatches and large transaction IDs.

These tests do not prove actual SMTP/CAPTCHA/Paystack delivery, Supabase production schema compatibility, or multi-connection production concurrency.

## Browser verification status

The previous version was checked at mobile and desktop widths. **The modified UI has not passed a new visual browser check in this environment.** The local browser runtime could not download a working browser, and the cloud browser could not open the local server (`ERR_BLOCKED_BY_CLIENT`). No visual-pass claim is made for this update. Run the live flow in [EMAIL-ONLY-UPDATE.md](EMAIL-ONLY-UPDATE.md) on a phone and desktop after deploying.

## Live integration matrix

Earlier provider tests reported by the owner do not automatically validate the changed email-only flow. Recheck affected paths on the configured deployment.

| Area          | Required acceptance test                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Signup        | Email-only fields; invalid input; existing-email behavior; real Turnstile success/failure; provider signup setting                   |
| Email         | New valid link, expired/reused link, resend, verified sender delivery                                                                |
| SMS removal   | No phone input or OTP step; old URL redirects; provider disabled; legacy SMS API returns 410                                         |
| Login/logout  | Correct/wrong credentials, token refresh, revoked sessions, logout all                                                               |
| Recovery      | Valid recovery link, rejection without grant, old sessions revoked                                                                   |
| Trial         | Starts on verification; same email after deletion denied; unverified account denied; existing active/expired dates unchanged         |
| Mutuals       | Self/duplicate/unknown/pending/accept/remove; no plan cap; concurrent acceptance; request-rate limits                                |
| Posts         | Third daily post accepted; invalid/other-handle URL denied; duplicate retained after removal; rapid submission throttled; pagination |
| Queue         | Audience ownership, expiry boundary, removal/suspension, duplicate completion, next focus, X new-tab link                            |
| History       | Filters, timezone midnight/DST, search and multiple pages                                                                            |
| Payments      | Success/failure, wrong owner/mode, signed duplicate/reordered webhooks, invoice correlation                                          |
| Subscription  | Renewal, failure, cancellation retains paid-through access, expiry, management, refund/dispute                                       |
| Settings      | Verified email label; preferences; password reauth; deletion and provider retry                                                      |
| Admin         | Non-admin denial, suspension/reactivation, audited changes, dedicated admin MFA                                                      |
| Accessibility | Keyboard focus, labels, contrast, zoom and reduced motion                                                                            |
| Devices       | Safari/Chrome on phones and desktop; 320px layout with no horizontal scrolling                                                       |
| Operations    | Backup/restore, alarms, replay, retention, coordinated rollback, realistic high-volume network load                                  |

Do not label live integration tests as passed until they run against the configured services. Queue and mutual snapshots still load their whole current list, and per-post recipients are created synchronously; larger networks need load testing and monitoring before broad rollout.
