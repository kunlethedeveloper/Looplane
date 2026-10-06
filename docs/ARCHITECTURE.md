# Architecture

One application, one PostgreSQL database, managed authentication and hosted checkout. HTTP handlers validate inputs and sessions; database functions enforce business invariants atomically. Browser code cannot grant access or reset counters.

## Journeys and screens

| Journey  | Screens                                                                              |
| -------- | ------------------------------------------------------------------------------------ |
| Discover | Landing, pricing, FAQ, help, privacy, terms                                          |
| Join     | Signup → verify email (automatic trial) → short onboarding → dashboard               |
| Catch up | Queue → external X tab → return → mark done/skip → next; private history             |
| Share    | Add-post dialog → My posts → remove confirmation                                     |
| Connect  | Mutuals → request by X handle → recipient accepts → remove confirmation              |
| Pay      | Subscription → Paystack checkout → backend verification → paid access                |
| Manage   | Settings, password change, recovery/reset, logout, revoke sessions, account deletion |
| Operate  | Role-restricted admin metrics and account suspension                                 |

Onboarding explains consent and directs users to add mutuals after setup. Creators must already be members. No X follow-list importing or invitations to arbitrary people. Removing a mutual revokes active queue visibility. Reconnecting distributes only newly submitted posts.

## Relational schema

| Entity                                                        | Ownership/invariants                                                                                                 |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `auth.users`, `auth.sessions`                                 | Supabase managed passwords and sessions; JWT session ID must exist.                                                  |
| `profiles`                                                    | Unique username and nonempty X handle; protected role/status.                                                        |
| `plans`                                                       | Integer-kobo price; NULL limits mean unlimited. Future plans need explicit entitlement mapping.                      |
| `mutuals`                                                     | Sorted user pair, one active relationship, requester and consent status.                                             |
| `posts`                                                       | Unique X ID as text; UTC submission/expiry; removed posts keep their unique X ID.                                    |
| `recipients`                                                  | Fixed audience snapshot linked to accepted mutual relationship.                                                      |
| `engagements`                                                 | Private completion timestamp, unique recipient/post.                                                                 |
| `trials`, `trial_email_claims`, `trial_identities`, `secrets` | One account trial; unique HMAC of verified email retained after deletion. Old phone claims remain as legacy records. |
| `billing`, `checkouts`, `payments`                            | Provider ownership, unique transaction/reference ledger, verified periods.                                           |
| `webhook_events`                                              | Exact signed-body hash, processing status and retry record.                                                          |
| `notifications`                                               | Recipient-owned connection/account updates.                                                                          |
| `rate_limits`                                                 | Atomic server buckets, IP only an additional signal.                                                                 |
| `audit_logs`, `product_events`                                | Admin changes and minimal first-party events; no advertising trackers.                                               |

Application tables live in `private`, with RLS and revoked direct client grants. Narrow public RPC wrappers expose authorized operations. Service functions are granted only to `service_role`; security-definer functions pin `search_path`. Authenticated users can execute only required private helpers, not read tables.

Indices cover queue recipients, post creation/expiry, history, paid periods, handles and both relationship participants. Profile locks serialize changes. Acceptance/removal locks participants in consistent ID order. History and My Posts have server filtering and 100-row pages. Dashboard history is bounded to 500 records and the own-post snapshot to 200; My Posts can page through older records. Queue and mutual snapshots are not paginated yet; load-test large networks and monitor payload size before broad promotion. There is no paid-plan total mutual or daily post quota.

## Access and time

`private.access_for(user, database_time)` is the central decision: active verified account plus an unexpired verified payment, otherwise an unexpired trial. Cancellation retains paid access. Failed renewal grants no extra time. Suspension blocks core activity; billing cancellation/deletion remains available. Expired trials retain login, account information and private history.

Post lifetime and trial expiration use database timestamps. Active queries exclude expired posts without relying on cron. The browser's server-clock offset is display-only. UTC values are formatted in an IANA timezone; history day boundaries are calculated in PostgreSQL in that timezone.

## Security and operations

All writes require exact same-origin JSON except signed webhooks. Cookies are HttpOnly, SameSite=Lax and Secure in production. Account/email/IP/database rate buckets complement Supabase throttles and CAPTCHA. Input text is rendered as text; submitted URLs are never fetched or scraped.

The Paystack adapter independently verifies status, reference, amount, currency, mode, customer, plan and subscription correlation. Renewal invoices must match the verified transaction. Signed invoice updates support delivery ordering. Unknown billing periods fail closed. Delayed events still require operational reconciliation; no background reconciliation worker is included.

Bank transfers use a server-created checkout with `payment_kind=transfer` and a fixed provider environment. The provider plan is omitted. Verified `bank_transfer` charges are tied to the stored checkout owner and must match NGN 100000 kobo. The service-only billing function inserts each transaction/reference once, then derives a calendar month in UTC from the verified payment time or existing paid-through boundary. Manual grants have no provider subscription code and never auto-renew. Paid card periods are preserved; manual grants are rebuilt deterministically after reordered payments or reversals so refunded early renewals do not leave extra free time. Per-reference advisory locks and per-user profile locks serialize fulfilment and reversal. The retained private `payment_reversals` ledger handles refunds that precede success delivery. Migration reapplication changes no existing dates.

The private legacy card adapter remains inaccessible to application roles; the service-only wrapper validates new checkout metadata and idempotency before delegation. The workspace exposes only `has_card_subscription`, `auto_renews`, `manual_access` and the account's latest pending transfer reference. No provider tokens are added to browser data. New checkout code fails closed when the migration is missing.

Deletion reauthenticates, cancels renewal first, marks deletion and then deletes the auth account with cascading personal content. Pseudonymous trial claims and anonymized financial records remain. Final retention periods and purge jobs require owner/legal decisions before launch. Provider failures are surfaced for retry; there is no deletion worker.

Out of scope: proof of X ownership, X API/OAuth, teams/circles, additional plans, public engagement scores, automatic X actions and advanced analytics. Completion is private progress, never proof of an X interaction.

## Email-only trial rules (October 2026)

The `looplane_start_email_trial` trigger calls a private grant function after `auth.users.email_confirmed_at` becomes non-null. It uses the database clock and creates an exact seven-day period. New email-unverified accounts receive no access. Finishing onboarding saves `onboarded=true`; it cannot restart the trial. The legacy `trial` command is idempotent.

An account with any trial or payment record receives no new trial. A unique keyed SHA-256 fingerprint of the lowercase, trimmed email protects the email across account deletion. Profile locks serialize same-account claims; the unique claim handles competing claims for an email. If a claim loses a race, its newly inserted trial is removed in the same transaction. Claim tables and the grant helper are unavailable to client roles. Existing verified accounts blocked only by phone verification receive a trial when the migration runs, unless they already had a trial/payment/claimed email. Existing trial and payment dates never reset.

This is one trial per account and verified email, **not per human**. Another email or email alias may obtain another trial. CAPTCHA and rate limits reduce scripted abuse but do not solve that identity problem. No raw email is added to the retained trial ledger; legacy phone fingerprints are not deleted by this migration. Old deleted accounts without a retained email fingerprint cannot be retrospectively matched by email.

Creator plan caps are NULL. Post submissions and mutual requests each permit up to 10 successful commands per 60-second window in the database; the HTTP layer also counts attempts. The database still limits all commands to 120/minute. These are burst protections, not daily allowances. Mutual consent, duplicates, ownership, active access, expiry, signed payments and authorization remain enforced.
