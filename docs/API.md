# API reference

Paths are rooted at `/api`. All state changes use POST JSON and require an Origin exactly matching `APP_URL`, except signed provider webhooks. Auth uses HttpOnly cookies. Authenticated responses are private/no-store. Errors return `{error: "Readable message"}` with appropriate 4xx/5xx statuses; 429 includes Retry-After.

| Method/path                         | Input/behavior                                                                                        |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| GET `/config`                       | Readiness booleans, `accessMode=free_beta`, `payments=false` and public CAPTCHA site key              |
| POST `/auth/signup`                 | name, username, email, password, captchaToken (required when CAPTCHA is configured)                   |
| POST `/auth/login`                  | email, password, optional captchaToken                                                                |
| POST `/auth/verify-email`           | token_hash, type=`email` or `recovery`                                                                |
| POST `/auth/resend`, `/auth/forgot` | email, optional captchaToken; generic response                                                        |
| POST `/auth/phone/send`             | Retired; returns 410 without contacting a provider                                                    |
| POST `/auth/phone/verify`           | Retired; returns 410 without contacting a provider                                                    |
| POST `/auth/reset`                  | password; valid recovery session plus signed short-lived grant                                        |
| POST `/auth/password`               | current password, newPassword                                                                         |
| POST `/auth/logout`                 | empty object; revoke current session                                                                  |
| POST `/auth/logout-all`             | password; reauthenticate and revoke all sessions                                                      |
| GET `/account`                      | Own email and verification status                                                                     |
| GET `/workspace`                    | Profile, queue, own posts, compact history, mutuals, access, notices, safe billing and server time    |
| GET `/history?period=7&q=&offset=0` | period=today/yesterday/7/30, search <=80 characters; 100-row pages and has_more                       |
| GET `/posts?filter=all&offset=0`    | Own posts; filter=all/active/archived; 100-row pages plus has_more                                    |
| POST `/command`                     | `{op,payload}`; ownership/entitlement enforced in PostgreSQL                                          |
| POST `/billing/checkout`            | Retired; 410 free-beta response, no checkout or provider request                                      |
| POST `/billing/verify`              | Previous payment reference; independently verifies ownership/provider, never required for beta access |
| POST `/billing/manage`              | Retired; 410 to avoid re-enabling old billing                                                         |
| POST `/billing/cancel`              | Empty object; stop and confirm an existing provider renewal before local sync                         |
| POST `/webhooks/paystack`           | Raw signed provider body, x-paystack-signature                                                        |
| GET `/admin`                        | Admin metrics and recent users                                                                        |
| POST `/admin`                       | id, status=active/suspended; audited role-protected operation                                         |
| POST `/account/delete`              | password; reauthenticate, cancel renewal, delete                                                      |

## Command payloads

| op                           | payload                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| profile                      | name, username, x_handle, timezone, notifications, onboarded; cannot alter role/status |
| trial                        | Retired; 410 in HTTP, TRIAL_RETIRED in direct RPC                                      |
| add_mutual                   | handle; existing member's claimed X username                                           |
| accept_mutual, remove_mutual | id; relationship participant permissions                                               |
| add_post                     | url, optional note <=280 characters                                                    |
| remove_post                  | id; owner only; unique post ID remains reserved                                        |
| open                         | id; records own opening, no X automation                                               |
| complete                     | id; private unique completion                                                          |
| skip                         | id; remove from pending queue                                                          |
| billing_check                | Retired; 410 in HTTP, BILLING_DISABLED in direct RPC                                   |

Business commands avoid duplicated CRUD authorization. Database rules still apply when an authenticated caller accesses Supabase RPC directly. Service-role functions reject normal roles.

Optional WebMCP: `read_my_queue({})` reads current pending posts; `start_add_post({})` opens the same form without submitting. Neither interacts with X. Unsupported browsers ignore this enhancement.

Email verification enables free-beta access inside PostgreSQL; no trial is created. The workspace returns `access: { policy: "free_beta", state: "free_beta", allowed: true, ends_at: null }` for active verified users. A missing free-beta migration returns 503 with a rollout message rather than a payment prompt. Signup/login never require a phone. `/verify-phone` bookmarks redirect to `/app`. Production signup requires `ALLOW_SIGNUPS=true` and `CAPTCHA_SITE_KEY`; Supabase must have mandatory email confirmation and the matching CAPTCHA secret configured. The application forwards CAPTCHA tokens to Supabase for validation.

Free beta has no total mutual or daily post cap. `/command` still enforces burst rate limits of 10 post submissions/minute and 10 mutual requests/minute, in addition to account-wide throttles. All expiry/access decisions use database time.

## Historical billing during free beta

`billing_service` remains service-role-only. It rejects `prepare` and `checkout_url` with `BILLING_DISABLED`, including for stale deployments. `free_beta_subscriptions` takes an optional `after` UUID and returns at most 100 linked subscriptions plus `has_more`; it is used only by the owner cancellation script. It omits email tokens. `free_beta_subscription_owner` supports safe webhook cancellation of known subscriptions. Verification, cancellation, refunds/disputes and webhook deduplication remain available for existing records. They cannot change the free-beta entitlement.

`/app/subscription` remains a compatibility page showing free-beta access, any legacy cancellation alert and previous-payment checks. It contains no checkout or management link.
