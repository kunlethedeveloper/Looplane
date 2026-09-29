# QA record and remaining integration tests

## Automated verification

`pnpm test` runs the actual SQL migration in PGlite PostgreSQL with pgcrypto. Only Supabase's managed auth schema and JWT claims are fixtures. This checks database behavior, not actual SMS, SMTP or Paystack delivery, and not multi-connection production concurrency.

The 25 tests cover: anonymous/revoked sessions; required verification; seven-day nonrepeatable trial; server expiry; retained phone claim after deletion; consent/self/duplicate mutual rules; audience isolation; forged URL ownership; duplicate post ID; rolling quota including removal and exact boundary; recipient-only/idempotent/private completion; expiry/removal; direct-table/payment/admin privilege denial; role escalation denial; payment mismatch/deduplication/cancellation/reversal; webhook retries; 100-mutual limit; suspension/audit; atomic rate limits; timezone-based history filtering and ownership; URL/phone/handle validation; earliest-expiry ordering; raw-body HMAC verification; payment mode/reference/currency/amount/unsafe-ID rejection.

Run `pnpm typecheck`, `pnpm lint`, and the production build before publishing. Both the Sites production build and standard Next.js production build passed. TypeScript and lint checks passed after clearing conflicting generated framework types. A passing build is not a substitute for provider integration tests.

## Browser checks

The managed preview was inspected at desktop size and in real browser frames at 320px, 390px and 768px widths. A 3px queue overflow and non-secure-context sample-ID incompatibility were found and fixed. Narrow queue/landing/tablet pages were checked for horizontal overflow. The temporary layout harness is removed from the delivered source.

Manual QA covers the landing page, queue completion/next item, post URL validation, sample post creation, mutual search/request flow, history, settings, subscription and unconfigured signup state. No real user account or payment is created in demo mode. WebMCP registration is feature-detected, but runtime validation was unavailable because the browser did not expose modelContext; it is an optional enhancement, not required for app use.

## Live integration matrix — not yet executed

| Area          | Required acceptance test                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Signup        | Unique username; invalid fields; generic existing-email behavior; CAPTCHA; provider signup flag                          |
| Email         | Valid link, expired/reused link, resend cooldown, custom SMTP delivery                                                   |
| Phone         | Nigerian delivery, wrong/expired OTP, resend limit, verified identity uniqueness                                         |
| Login/logout  | Correct/wrong credentials, revoked/expired token, refresh rotation, logout all                                           |
| Recovery      | Valid recovery grant, expired/reused link, rejection without recovery grant, old sessions revoked                        |
| Trial         | Two verified accounts, same phone after deletion, exact expiry, expired-account billing/history                          |
| Mutuals       | Self/duplicate/unknown/pending/accept/remove, both participants at 100, concurrent acceptance                            |
| Posts         | Invalid/other-handle URL, duplicate, third rolling post, removal does not restore quota, simultaneous submissions        |
| Queue         | Audience ownership, expiry boundary, removal/suspension, duplicate completion, next focus, X new-tab link                |
| History       | Every filter, timezone midnight/DST, search and multiple 100-row pages                                                   |
| Payments      | Success/failure, provider mode mismatch, spoofed callback, wrong owner, signed webhook replay/order, invoice correlation |
| Subscription  | Renewal, failure, cancel paid-through access, expiry, management link, refund/dispute                                    |
| Settings      | Profile/preferences, password reauth, global revocation, deletion and provider failure retry                             |
| Admin         | Non-admin denial, suspension enforcement, audit records, dedicated admin MFA                                             |
| Accessibility | Keyboard traps/focus, screen reader labels, contrast, zoom and reduced motion                                            |
| Devices       | Real Safari/Chrome on phones, tablets and desktop; 320px without horizontal scrolling                                    |
| Operations    | Backups/restore, alarms, webhook replay, retention purge, deployment rollback and realistic load                         |

Do not label these live integration checks as passed until they have actually run against configured staging services.
