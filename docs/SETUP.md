# Provider setup and deployment

## Supabase

Create separate staging and production Supabase projects. Keep signup disabled during setup. For a fresh project, apply all three migrations in filename order with the SQL editor or migration CLI. Existing installations should apply only migrations not already installed: first [the email update](EMAIL-ONLY-UPDATE.md), then [the bank-transfer update](BANK-TRANSFER-UPDATE.md). Apply `202610060001_bank_transfer.sql` before deploying the transfer UI/backend. It requires the real Supabase auth schema; the auth fixture in tests is not production authentication.

Keep `private` out of exposed API schemas and do not grant clients table access. Set the URL, publishable/anon key and server-only secret/service-role key from Project Settings. Enable email/password auth, mandatory email confirmation. Disable the Phone provider; no SMS is used. Set minimum password length 12; enable leaked-password protection if supported by your plan.

Configure custom SMTP with a verified sender domain and monitoring. This installation already uses Resend with `no-reply@auth.trylooplane.com`. Preserve the working sender and templates when updating. No Twilio credentials, phone OTPs, or SMS billing are needed for this email-only flow.

Set Supabase Site URL to the exact HTTPS `APP_URL` and explicitly allow `/verify-email` and `/reset-password` redirects. Avoid wildcard production redirects. Customize email templates to exchange hashes on the backend:

```html
<!-- Confirm signup -->
<a href="{{ .SiteURL }}/verify-email?token_hash={{ .TokenHash }}"
  >Verify your email</a
>
<!-- Password recovery -->
<a href="{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}"
  >Reset your password</a
>
```

Enable Cloudflare Turnstile in Supabase Auth, configure its secret there, and set the matching public `CAPTCHA_SITE_KEY` in the app. Add the app's hostnames to the Turnstile widget. Set provider signup/recovery rate limits too: Supabase's public endpoint can be called directly. Production signup fails closed if `CAPTCHA_SITE_KEY` is missing. Provider CAPTCHA configuration must also be checked; a public site key alone does not validate tokens.

A new account receives seven days automatically after verified email. A retained email fingerprint prevents another trial for that email, including after account deletion. A different email may obtain another trial; email verification is not proof of a unique person. Keep existing trial/payment records and the DB HMAC secret. No invitation code or admin approval is needed.

Official setup: [Supabase CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha) and [Cloudflare Turnstile widget setup](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/).

## Paystack

Activate and verify your own business account. Start in test mode. Create a **monthly Creator plan for ₦1,000** (enter `1000` in the dashboard's NGN amount field; the API uses `100000` kobo). Set `PAYSTACK_SECRET_KEY` and matching `PAYSTACK_CREATOR_PLAN_CODE`. Cards use that plan for automatic monthly renewal. Bank transfer uses a separate one-time checkout with `channels: ["bank_transfer"]` and no provider plan. Bank/card details stay with Paystack. No new environment variable or second Paystack plan is needed.

Set `https://YOUR_DOMAIN/api/webhooks/paystack` as webhook URL in the matching environment. It must be publicly reachable without the private review site's owner gateway. The callback is `/app/subscription`. Configure provider subscription/customer emails.

The backend verifies exact raw-body signatures and independently verifies transactions. Renewal invoices must correlate to those transactions. Failed payments grant no extra time. Failed webhook processing remains in `private.webhook_events` and returns failure so Paystack can retry. Monitor and replay delayed events through provider tools; do not grant access from screenshots or frontend success callbacks.

Transfer access starts at verified payment time and lasts one calendar month in UTC, or is added after existing paid time on early renewal. An active free trial is not another paid period. Transfer renewals are manual. Cancel card renewal before switching to transfer; starting a new recurring card subscription while prepaid transfer access remains is blocked to avoid overlapping charges. Read the update guide for pending transfers, refunds and live-provider tests. Enable Pay with Transfer for your eligible Nigerian Paystack account; channel availability must be checked in real checkout.

Test real test-mode checkout, renewal, failure, cancellation, duplicate/reordered events, refund and account deletion with billing. Paystack states failed subscription charges are not automatically retried; explain card-update/recovery through subscription management. Delayed invoice reconciliation currently needs an operator. Official references: [transactions](https://paystack.com/docs/api/transaction/), [subscriptions](https://paystack.com/docs/payments/subscriptions/), [webhooks](https://paystack.com/docs/payments/webhooks/).

## Environment and secrets

Use `.env.example`. Set values in hosting secret settings; never use NEXT_PUBLIC_ for secrets. `APP_URL` is the canonical origin with no trailing slash. Generate `SECURITY_HMAC_KEY` using `openssl rand -hex 32` or equivalent. Rotation invalidates recovery grants/rate fingerprints, not trial claims.

The separate DB trial HMAC secret is created once in `private.secrets`. Retained fingerprints depend on it. Back it up encrypted, restrict access, and do not delete/rotate it without a deliberate migration plan.

Keep `ALLOW_SIGNUPS=false` until launch gates pass; existing login/billing handling can continue. Also disable Supabase direct signup while closed. Missing required auth configuration intentionally produces a labeled demo, not fake live accounts.

## Deploy Next.js

Use a commercial Next.js hosting plan suitable for a paid SaaS. Import source, use Node 22+, install with the checked-in pnpm lockfile, select Next.js and override build command to `pnpm build:next`. Set required environment values. Output is `.next`; Sites has its own separate build path.

For a Node server, run `pnpm build:next` then `pnpm start:next` behind a TLS reverse proxy that strips untrusted forwarded-IP headers. Production cookies require HTTPS. Never cache account/API responses publicly.

The Sites review deployment is private and uses the included Vinext adapter with no provider secrets. Public launch needs a public origin, configured providers and completed release QA. Keep the review audience private and reuse its existing project identity when updating it.

## Administration and maintenance

Bootstrap an administrator in a trusted SQL session using their verified user UUID:

```sql
update private.profiles set role='admin' where id='YOUR_VERIFIED_USER_UUID';
```

Use a dedicated strong account. Add and test MFA enforcement before granting access to real customer data; an MFA enrollment UX is not included. Ordinary profile updates cannot promote a role. Admin V1 supports metrics/recent users/suspension, with richer operational reporting deferred.

Prune rate-limit rows older than two days hourly. Monitor unprocessed webhooks and provider errors. Expiry never relies on maintenance jobs. Define notification/event retention, anonymized financial retention, trial-claim retention and purge jobs with your business/legal requirements. Enable backups and prove a staging restore. Use redacted logs and uptime/error alerts.

Finally, complete the launch checklist, publish final privacy/terms and a real business/support contact, enable Supabase signup and set `ALLOW_SIGNUPS=true`. Begin with a limited launch. The implementation does not constitute a penetration test or legal/platform-policy clearance.
