# API reference

Paths are rooted at `/api`. All state changes use POST JSON and require an Origin exactly matching `APP_URL`, except signed provider webhooks. Auth uses HttpOnly cookies. Authenticated responses are private/no-store. Errors return `{error: "Readable message"}` with appropriate 4xx/5xx statuses; 429 includes Retry-After.

| Method/path                         | Input/behavior                                                                                     |
| ----------------------------------- | -------------------------------------------------------------------------------------------------- |
| GET `/config`                       | Readiness booleans and public CAPTCHA site key                                                     |
| POST `/auth/signup`                 | name, username, email, phone, password, optional captchaToken                                      |
| POST `/auth/login`                  | email, password, optional captchaToken                                                             |
| POST `/auth/verify-email`           | token_hash, type=`email` or `recovery`                                                             |
| POST `/auth/resend`, `/auth/forgot` | email, optional captchaToken; generic response                                                     |
| POST `/auth/phone/send`             | phone; authenticated account                                                                       |
| POST `/auth/phone/verify`           | phone and six-digit token; `phone_change` verification                                             |
| POST `/auth/reset`                  | password; valid recovery session plus signed short-lived grant                                     |
| POST `/auth/password`               | current password, newPassword                                                                      |
| POST `/auth/logout`                 | empty object; revoke current session                                                               |
| POST `/auth/logout-all`             | password; reauthenticate and revoke all sessions                                                   |
| GET `/account`                      | Own email/phone information                                                                        |
| GET `/workspace`                    | Profile, queue, own posts, compact history, mutuals, access, notices, safe billing and server time |
| GET `/history?period=7&q=&offset=0` | period=today/yesterday/7/30, search <=80 characters; 100-row pages and has_more                    |
| POST `/command`                     | `{op,payload}`; ownership/entitlement enforced in PostgreSQL                                       |
| POST `/billing/checkout`            | Empty object; hosted Creator checkout URL                                                          |
| POST `/billing/verify`              | reference; verifies ownership and provider payment                                                 |
| POST `/billing/manage`              | Empty object; provider management URL                                                              |
| POST `/billing/cancel`              | Empty object; cancel future renewal                                                                |
| POST `/webhooks/paystack`           | Raw signed provider body, x-paystack-signature                                                     |
| GET `/admin`                        | Admin metrics and recent users                                                                     |
| POST `/admin`                       | id, status=active/suspended; audited role-protected operation                                      |
| POST `/account/delete`              | password; reauthenticate, cancel renewal, delete                                                   |

## Command payloads

| op                           | payload                                                                     |
| ---------------------------- | --------------------------------------------------------------------------- |
| profile                      | name, username, x_handle, timezone, notifications; cannot alter role/status |
| trial                        | empty object; verified email/phone and unused phone claim                   |
| add_mutual                   | handle; existing member's claimed X username                                |
| accept_mutual, remove_mutual | id; relationship participant permissions                                    |
| add_post                     | url, optional note <=280 characters                                         |
| remove_post                  | id; owner only, retains rolling quota                                       |
| open                         | id; records own opening, no X automation                                    |
| complete                     | id; private unique completion                                               |
| skip                         | id; remove from pending queue                                               |
| billing_check                | empty object; verified account eligibility                                  |

Business commands avoid duplicated CRUD authorization. Database rules still apply when an authenticated caller accesses Supabase RPC directly. Service-role functions reject normal roles.

Optional WebMCP: `read_my_queue({})` reads current pending posts; `start_add_post({})` opens the same form without submitting. Neither interacts with X. Unsupported browsers ignore this enhancement.
