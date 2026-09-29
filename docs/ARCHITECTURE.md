# Architecture

One application, one PostgreSQL database, managed authentication and hosted checkout. HTTP handlers validate inputs and sessions; database functions enforce business invariants atomically. Browser code cannot grant access or reset counters.

## Journeys and screens

| Journey  | Screens                                                                              |
| -------- | ------------------------------------------------------------------------------------ |
| Discover | Landing, pricing, FAQ, help, privacy, terms                                          |
| Join     | Signup → verify email → verify phone → short onboarding → activate trial             |
| Catch up | Queue → external X tab → return → mark done/skip → next; private history             |
| Share    | Add-post dialog → My posts → remove confirmation                                     |
| Connect  | Mutuals → request by X handle → recipient accepts → remove confirmation              |
| Pay      | Subscription → Paystack checkout → backend verification → paid access                |
| Manage   | Settings, password change, recovery/reset, logout, revoke sessions, account deletion |
| Operate  | Role-restricted admin metrics and account suspension                                 |

Onboarding explains consent and directs users to add mutuals after setup. Creators must already be members. No X follow-list importing or invitations to arbitrary people. Removing a mutual revokes active queue visibility. Reconnecting distributes only newly submitted posts.

## Relational schema

| Entity                                  | Ownership/invariants                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------- |
| `auth.users`, `auth.sessions`           | Supabase managed passwords and sessions; JWT session ID must exist.                         |
| `profiles`                              | Unique username and nonempty X handle; protected role/status.                               |
| `plans`                                 | Integer-kobo price and central limits. Future plans need explicit entitlement mapping.      |
| `mutuals`                               | Sorted user pair, one active relationship, requester and consent status.                    |
| `posts`                                 | Unique X ID as text; UTC submission/expiry; removal retains quota use.                      |
| `recipients`                            | Fixed audience snapshot linked to accepted mutual relationship.                             |
| `engagements`                           | Private completion timestamp, unique recipient/post.                                        |
| `trials`, `trial_identities`, `secrets` | One account trial; unique HMAC of normalized verified phone; retained claim after deletion. |
| `billing`, `checkouts`, `payments`      | Provider ownership, unique transaction/reference ledger, verified periods.                  |
| `webhook_events`                        | Exact signed-body hash, processing status and retry record.                                 |
| `notifications`                         | Recipient-owned connection/account updates.                                                 |
| `rate_limits`                           | Atomic server buckets, IP only an additional signal.                                        |
| `audit_logs`, `product_events`          | Admin changes and minimal first-party events; no advertising trackers.                      |

Application tables live in `private`, with RLS and revoked direct client grants. Narrow public RPC wrappers expose authorized operations. Service functions are granted only to `service_role`; security-definer functions pin `search_path`. Authenticated users can execute only required private helpers, not read tables.

Indices cover queue recipients, post quota windows/expiry, history, paid periods, handles and both relationship participants. Profile locks serialize quotas. Acceptance/removal locks participants in consistent ID order. History has server filtering and 100-row pages. Dashboard history is bounded to 500 records and own posts to 200; authoritative limits always query the database.

## Access and time

`private.access_for(user, database_time)` is the central decision: active verified account plus an unexpired verified payment, otherwise an unexpired trial. Cancellation retains paid access. Failed renewal grants no extra time. Suspension blocks core activity; billing cancellation/deletion remains available. Expired trials retain login, account information and private history.

Post lifetime and rolling limits use database timestamps. Active queries exclude expired posts without relying on cron. The browser's server-clock offset is display-only. UTC values are formatted in an IANA timezone; history day boundaries are calculated in PostgreSQL in that timezone.

## Security and operations

All writes require exact same-origin JSON except signed webhooks. Cookies are HttpOnly, SameSite=Lax and Secure in production. Account/email/phone/IP/database rate buckets complement Supabase throttles and CAPTCHA. Input text is rendered as text; submitted URLs are never fetched or scraped.

The Paystack adapter independently verifies status, reference, amount, currency, mode, customer, plan and subscription correlation. Renewal invoices must match the verified transaction. Signed invoice updates support delivery ordering. Unknown billing periods fail closed. Delayed events still require operational reconciliation; no background reconciliation worker is included.

Deletion reauthenticates, cancels renewal first, marks deletion and then deletes the auth account with cascading personal content. Pseudonymous trial claims and anonymized financial records remain. Final retention periods and purge jobs require owner/legal decisions before launch. Provider failures are surfaced for retry; there is no deletion worker.

Out of scope: proof of X ownership, X API/OAuth, teams/circles, additional plans, public engagement scores, automatic X actions and advanced analytics. Completion is private progress, never proof of an X interaction.
