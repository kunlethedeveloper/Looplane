# Setup and deployment

For the existing public Looplane installation, use [FREE-BETA-UPDATE.md](FREE-BETA-UPDATE.md). Preserve the working domain, SMTP sender, CAPTCHA and auth settings.

## Database

Fresh Supabase projects apply these complete files in order:

1. `202609180001_looplane.sql`
2. `202610050001_email_beta.sql`
3. `202610060001_bank_transfer.sql`
4. `202610170001_free_beta.sql`

Existing installations apply only unapplied migrations. Never rerun the original schema or delete tables to update. Run `supabase/checks/free-beta-readiness.sql`; expect eight PASS rows. Use a staging project first and keep a restorable production backup.

Keep `private` out of exposed API schemas. Do not grant table access to clients. The database owns authorization, account status, free-beta access, quotas and post expiry.

## Authentication and email

Use Supabase email/password auth with mandatory email confirmation. Keep the Phone provider disabled; no SMS is used. Set minimum password length 12. Use custom SMTP with a verified sender and provider rate limits. This installation already uses Resend with `no-reply@auth.trylooplane.com`; preserve the working sender and templates.

Set Site URL to the exact canonical HTTPS `APP_URL` and allow the email verification/recovery URLs. For this installation, preserve `https://www.trylooplane.com` if that is the configured canonical origin. Avoid wildcard production redirects.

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

Enable Turnstile in Supabase Auth and put its secret there. Set the matching public `CAPTCHA_SITE_KEY` in the application and allow the app hostname in the widget. Production signup fails closed without it. Supabase must validate the tokens; setting the public key alone is insufficient. Configure provider-direct signup/recovery throttles too.

After verification, an active account has free-beta access with no deadline. No trial or payment setup is required. Suspending the account still blocks activity.

## Environment

| Variable                     | Purpose                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------- |
| `APP_URL`                    | Canonical origin, no trailing slash; local default `http://localhost:3000`    |
| `ALLOW_SIGNUPS`              | `true` to accept new accounts after setup; `false` during initial setup       |
| `SUPABASE_URL`               | Project API URL                                                               |
| `SUPABASE_PUBLISHABLE_KEY`   | Public/anon project key                                                       |
| `SUPABASE_SECRET_KEY`        | Server-only secret/service-role key                                           |
| `SECURITY_HMAC_KEY`          | Random 32+ character secret for rate fingerprints and recovery cookies        |
| `CAPTCHA_SITE_KEY`           | Public Turnstile key; provider secret is configured in Supabase               |
| `PAYSTACK_SECRET_KEY`        | Optional for new free-only projects; retain for previous billing/cancellation |
| `PAYSTACK_CREATOR_PLAN_CODE` | Retain if reconciling payments from the previous paid plan                    |

No new environment variable is needed for free beta. Existing `ALLOW_SIGNUPS=true` can remain true. It controls registration, not whether accounts pay. Never change it to false merely to remove billing. Never expose server keys with `NEXT_PUBLIC_` or commit `.env.local`.

## Existing payments

Follow the renewal audit and cancellation steps in the free-beta rollout guide. Do not remove working Paystack credentials or the production webhook until previous subscriptions and pending financial events are handled. Keep the endpoint public at `APP_URL/api/webhooks/paystack`. New checkouts and provider management links are blocked in both the API and adapter, and new intent creation is blocked by PostgreSQL.

No Paystack business/plan setup is required for a new installation that has no billing history. Historical transaction amounts and dates are retained; they no longer determine access.

## Vercel / Next.js

Use the existing GitHub project and Vercel deployment. Select Next.js, install `pnpm install --frozen-lockfile`, build `pnpm build:next`, output `.next`. Set environment values in Vercel project settings, then redeploy when changing them. Keep the existing custom domain and production branch. For a Node server, use `pnpm build:next` and `pnpm start:next` behind HTTPS.

Run tests, typecheck and lint before deployment. Run `node tests/http-smoke.mjs` after building for a local production HTTP check. Then test the real hosted signup/email/queue flow with two accounts, including an old expired account. Local fixtures do not prove provider delivery or a live rollout.

## Administration and maintenance

Bootstrap a dedicated admin with a verified UUID in a trusted SQL session:

```sql
update private.profiles set role='admin' where id='YOUR_VERIFIED_USER_UUID';
```

The admin screen shows free-beta users, account/content totals, historical revenue and local legacy renewals requiring review. Role/session checks and auditing remain enforced. Admin MFA enforcement needs a separate implementation before broad customer-data access.

Prune old rate-limit rows, monitor failed webhooks and provider usage, test backup restores, and define retention/purge policies for events, historical claims and financial records. Queue expiry works without cron. The public beta is free for users; hosting, email and database usage may still incur operator costs.
