# Free-beta QA — 2026-10-17

## Automated verification completed

- `pnpm test`: **85 passing tests**, no failures or skips.
- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm build:next`: passed, including TypeScript and production route generation.
- `node tests/http-smoke.mjs`: passed against an isolated production server. Eight pages, signup fields without phone, free-beta landing copy/config, the old phone redirect and retired SMS endpoints were checked.
- The new migration applies and reapplies in PostgreSQL/PGlite. All **eight free-beta readiness checks PASS**.

Tests use the actual SQL migrations with pgcrypto and the actual HTTP handler/core middleware. Managed Supabase identity/session state, Next request cookies and external provider I/O are fixtures. No real customer account or payment was changed during these tests.

## Current release coverage

| Area                               | Evidence                                                                                                                                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access                             | Verified accounts have free access with no expiry; unverified, suspended and revoked sessions remain denied                                                                                                     |
| Upgrade                            | Active/expired/paid/previously claimed emails unlock; content, trial/claim/payment rows and dates stay unchanged; reapplication is safe                                                                         |
| Trial retirement                   | Verification/reinstatement creates no trial; old command/helper cannot grant trials; metadata cannot bypass verification                                                                                        |
| Checkout retirement                | HTTP returns 410 even with payment keys/forged inputs; adapter rejects before provider calls; database blocks both card/transfer intent creation and URL storage                                                |
| Privacy                            | Client roles cannot call service/retained billing functions or read claims; workspace omits tokens and billing dates                                                                                            |
| Core workflow                      | Consent, duplicate/self mutuals, more than 100 mutuals, third daily post, URL ownership, uniqueness after removal, 24-hour expiry, private/idempotent completion, pagination/history and burst limits           |
| Auth/security                      | Approved signup metadata, CAPTCHA gates/rejection, rate limits, cookies, Origin enforcement, login/email redirects, signed recovery, revoked sessions and admin role/audit                                      |
| Previous renewals                  | Fetch/disable/re-fetch before local cancellation; retries, stale local flags, missing token, provider failure and unknown status handled; dry run is read-only; cursor inventory reaches more than 100 accounts |
| Previous payments                  | Exact-byte signatures, ownership/amount/currency/mode checks, duplicate/reordered events and reversals retained; delayed success reconciles without gating free access                                          |
| Cancellation failure after payment | Webhook remains retryable; retried duplicate fulfilment still stops renewal, without duplicating payment records                                                                                                |
| Shared provider account            | A signed subscription event never disables an unlinked subscription merely because it arrives                                                                                                                   |

The historical email-migration and paid-adapter tests intentionally replay the earlier schema/policy to protect existing records. They do not mean the current release sells subscriptions. Current-policy tests independently reject all purchases.

## Checks still required on the actual deployment

The local build and provider fixtures do **not** prove the production Supabase migration, live email/CAPTCHA delivery, actual Paystack cancellation or the Vercel rollout. No new browser visual/mobile pass is claimed for this release. The cloud browser cannot reach this local server. The Windows installer is included for convenience; its Git patch is checked and round-tripped locally, but Windows PowerShell itself is not available here.

After following [FREE-BETA-UPDATE.md](FREE-BETA-UPDATE.md), verify:

1. Eight readiness PASS rows in the same Supabase project Vercel uses.
2. The owner renewal script reports needing cancellation 0 and failed 0, and the matching Paystack dashboard has no recurring Looplane subscriptions, including unlinked ones.
3. New email-only signup → verification → onboarding → free workspace; valid/expired email links, resend and password recovery.
4. An existing expired user can submit, connect and complete items without paying; old billing bookmarks contain no purchase controls.
5. Two-account request/accept/share/open/done/refresh/history flow, post expiry, invalid links and account suspension.
6. Phone/desktop layouts at 320px+, keyboard/screen-reader behavior, loading/error states and feedback links.
7. Backup/restore, provider retry monitoring and realistic network/queue volume.

Queue and mutual snapshots remain unpaginated; recipient fan-out is synchronous. Load-test large networks and monitor provider usage before broad promotion. Admin MFA enforcement/enrollment and a background reconciliation worker are not part of this change.
