# Product and technical architecture

## Current product: free beta

Verified, active accounts use the full core platform without a trial, subscription or payment deadline. Old trial/paid dates do not determine access. No future charge is authorized by joining the beta. Future paid options require a deliberate product release, database migration and user agreement.

| Journey  | Screens                                                                 |
| -------- | ----------------------------------------------------------------------- |
| Discover | Landing, free-beta section, FAQ, help, privacy, terms                   |
| Join     | Signup → email verification → short onboarding → queue                  |
| Connect  | Mutuals → request → other member accepts                                |
| Share    | Add X post → accepted mutuals receive a queue item                      |
| Catch up | Earliest expiry → open on X → interact manually → return → done or skip |
| Review   | Private history, own posts, notifications                               |
| Account  | Settings, security, deletion; old billing URL shows free-beta access    |
| Operate  | Role-protected admin metrics, search, suspension and audit              |

## Boundaries

Next.js renders the interface and owns HTTP validation, Origin checks, secure cookies, CAPTCHA forwarding and rate limits. Supabase Auth manages passwords, verification, recovery and sessions. PostgreSQL RPCs enforce ownership, consent, account state, server time, limits and atomic completion. The browser only displays the result.

`lib/product.ts` declares the free-beta policy and disables payment creation. PostgreSQL `private.access_for(user,time)` independently allows only active profiles with verified, nonempty email. It returns `policy=free_beta`, `state=free_beta`, `allowed=true`, `ends_at=null`. Suspended, deleting, missing and unverified accounts remain denied. `/api/workspace` detects a missing migration rather than showing an old trial paywall.

## Database

| Tables                                                            | Purpose                                                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `auth.users`, `auth.sessions`                                     | Managed identity and revocable sessions                                                    |
| `private.profiles`                                                | Display data, X claim, timezone, preferences, role and status                              |
| `private.plans`                                                   | Current zero-price `free_beta` with NULL quotas; historical Creator configuration retained |
| `private.mutuals`                                                 | Sorted unique account pairs with explicit consent and soft removal                         |
| `private.posts`                                                   | Unique X ID, normalized URL, note, UTC submission and exact 24-hour expiry                 |
| `private.recipients`                                              | Per-post audience snapshot, opening and skipping                                           |
| `private.engagements`                                             | Private unique completion per user/post                                                    |
| `private.notifications`, `private.product_events`                 | Account notices and minimal product events                                                 |
| `private.rate_limits`, `private.audit_logs`                       | Atomic request throttling and administrative audit                                         |
| `private.trials`, trial claims, `private.secrets`                 | Historical records only; free beta creates no new trial claims                             |
| `private.billing`, checkouts, payments, reversals, webhook events | Previous financial records, cancellation and reconciliation                                |

Private tables use RLS and revoked table grants. Narrow RPCs perform application work. A cookie alone is insufficient: the JWT session ID must still exist in managed sessions. Client roles cannot call the payment service, retained private payment processors or retired trial helper. Provider keys/tokens never appear in workspace responses.

## Core rules

No total mutual or daily post cap is enforced by the free-beta plan. There are still 10 post submissions/minute and 10 connection requests/minute, plus account-wide throttles. Profile locks serialize writes; connection acceptance/removal locks participants in consistent UUID order. URL ownership uses the profile's self-reported X handle; it does not claim official X verification. Unique post IDs stay reserved after removal.

Every post expires exactly 24 hours after submission, using database time. The browser uses the server offset only for display. Queue queries check current consent, post availability and account status. Completion is recipient-only, private and idempotent. History and own posts are paginated in 100-row pages. Queue and mutual snapshots are currently unpaginated, so large networks need load testing; recipient fan-out is synchronous.

## Transition from the paid release

`202610170001_free_beta.sql` removes trial triggers, makes the old grant helper inert, rejects old trial/billing-check commands and replaces the central access rule. It adds `free_beta`; it never edits historical trial/payment periods or removes posts, connections or history. The migration is transactional and repeatable.

The service-only billing wrapper rejects `prepare` and `checkout_url`. HTTP checkout/management endpoints return 410, and the payment adapter independently rejects them before provider I/O. There is no environment switch that re-enables purchases. Old provider checkout URLs already issued may still be payable until the provider expires them; historical verification and refund/dispute handling remain available.

Existing recurring subscriptions must be disabled at Paystack. The owner script inventories only linked subscriptions through a service-only paginated RPC. Dry run reads; `--apply` fetches each provider subscription, disables it using its email token, re-fetches to confirm a stopped status, then synchronizes local cancellation. It does not trust old local cancellation flags. Failures stay visible and return a failing exit code. Also inspect the Looplane plan in Paystack for unlinked subscriptions.

The webhook verifies signatures over exact raw bytes and retains its retry/deduplication ledger. Previously issued payments are still independently verified for owner, reference, amount, currency, mode, customer and plan. In free beta a verified old card payment or a known subscription event also stops renewal. If cancellation fails after financial fulfilment, a retried event still attempts cancellation; duplicate payment records cannot extend periods. Unknown subscriptions from a shared provider account are never cancelled merely because an event arrives.

Historical financial state never changes free-beta access. The retained billing URL has no purchase/re-enable controls, but offers previous-payment checks and any necessary cancellation. Account deletion reauthenticates, stops previous renewal, then deletes personal content. Provider failures require retry before deletion completes.

## Operations

Keep SMTP, CAPTCHA and Supabase signup controls configured. Keep previous Paystack keys and the webhook available until outstanding renewals, payments, refunds and disputes are reconciled. New installations with no payment history do not need Paystack credentials. Publish support/retention policies, monitor usage and test backups. No background payment-reconciliation/deletion worker or admin MFA enrollment UI is included.
