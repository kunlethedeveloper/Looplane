# Looplane: email-only signup and unlimited Creator plan

> Historical release guide. Paid/trial setup below is superseded by [FREE-BETA-UPDATE.md](FREE-BETA-UPDATE.md). Apply historical migrations in order for a fresh database, then apply the free-beta migration. Do not re-enable checkout.

This update changes your existing application. It does not create a new project, database, domain or payment plan. The code has been prepared locally; your Windows copy, Supabase project and live Vercel deployment still need the steps below.

## What customers get

- Signup with name, username, email and password. No phone number or SMS.
- Seven days of access automatically after email verification, with no card or invitation code.
- Unlimited mutuals and daily posts on both the trial and the ₦1,000/month Creator subscription.
- Each post still expires after 24 hours. Mutuals must still accept connection requests.
- Short-term safeguards: up to 10 post submissions/minute and 10 connection requests/minute, plus account-wide request limits. These protect against rapid automated use; there is no daily post allowance or total mutual quota.
- My Posts can page through older submissions.

Existing trial and payment dates stay as they are. An expired trial does not restart. Existing verified users who were blocked only by the old phone step get a trial when the migration runs if they have never had one or paid before. Every new eligible account gets its trial after verifying email.

The system retains a protected email fingerprint to prevent another trial using that same email, including after account deletion. A person using a different email or alias may still obtain another trial. CAPTCHA helps with bots but cannot guarantee one trial per person. Old deleted accounts without an email fingerprint cannot be matched retrospectively.

The logo is already installed. This release does not change `components/brand.tsx`, `app/globals.css`, `app/layout.tsx` or any logo images. Your restored stylesheet and circular logo stay in place.

**Already applied the previous email-only update?** Do not apply this patch a second time. Check your signup page: if it no longer asks for a phone number, complete the database and provider checks below. The SQL migration is safe to rerun without restarting trials.

## 1. Extract the update

Download `Looplane-email-update-v2.zip`, right-click it and choose **Extract All**. For the commands below, extract into:

```text
C:\Users\thead\Downloads\Looplane-email-update-v2
```

The folder contains the code patch, the complete SQL migration, a read-only database check and this guide. Your existing `.env.local` and secrets are not included or changed.

## 2. Apply the code patch to your existing folder

Open PowerShell:

```powershell
cd "C:\Users\thead\OneDrive\Desktop\Looplane"
git status --short
$looplaneUpdate = Join-Path $env:USERPROFILE "Downloads\Looplane-email-update-v2"
git apply --check "$looplaneUpdate\looplane-email-update-v2.patch"
```

**If the last command prints an error, do not force it or replace your project folder. Share the error so differences in your local code can be preserved.** No output from `--check` means the patch fits.

Then apply it:

```powershell
git apply "$looplaneUpdate\looplane-email-update-v2.patch"
pnpm test
pnpm typecheck
pnpm lint
pnpm build:next
node tests/http-smoke.mjs
```

Run each check separately and resolve any failure before deployment. No new npm dependencies are required by this update. If dependencies are missing, run `pnpm install --frozen-lockfile` first.

## 3. Update your existing Supabase database

Keep registration closed during the update (`ALLOW_SIGNUPS=false`; if needed, also turn off new-user signup in Supabase). Keep a database backup before applying a production migration.

1. Open your existing Looplane project in Supabase.
2. Open **SQL Editor → New query**.
3. On your computer, open this file:

   ```text
   C:\Users\thead\OneDrive\Desktop\Looplane\supabase\migrations\202610050001_email_beta.sql
   ```

4. Copy the **entire file**, from the opening comment through the final `commit;`, into the editor and run it. It is safe to rerun this new migration. A result table from the backfill or “Success. No rows returned” is normal.

**Do not rerun `202609180001_looplane.sql` on your existing database.** The new file updates the existing schema. It does not erase accounts, trials, posts or subscriptions. It keeps legacy phone trial fingerprints; it does not rewrite Supabase's stored phone data.

Open `email-unlimited-readiness.sql` from the downloaded update folder, copy the entire file into a new SQL Editor query and run it. All six rows should say **PASS**. This query changes no data and displays no customer information. If a row says **ACTION NEEDED**, share that row's check name before continuing. These checks verify database setup; the live signup/payment tests in step 8 are still needed.

## 4. Create the CAPTCHA widget

1. Open the Cloudflare dashboard and select **Turnstile → Add widget**.
2. Name it **Looplane**.
3. Add `trylooplane.com` and `www.trylooplane.com` as hostnames.
4. Select **Managed**, then **Create**.
5. Keep the **Site key** and **Secret key** separate. Never post the secret key in chat or GitHub.

This widget can be used with the existing Vercel site. Your working DNS and Resend sender setup do not need to be changed for this update.

## 5. Prepare Vercel and deploy the code

In your existing Looplane Vercel project, open **Settings → Environment Variables**. For Production:

```text
APP_URL=https://www.trylooplane.com
ALLOW_SIGNUPS=false
CAPTCHA_SITE_KEY=the_site_key_from_step_4
```

Keep your existing Supabase keys, Paystack keys/plan and `SECURITY_HMAC_KEY`. Do not generate replacement HMAC keys. The CAPTCHA secret belongs in Supabase, not in `CAPTCHA_SITE_KEY`.

Commit and push the changed source files from PowerShell:

```powershell
cd "C:\Users\thead\OneDrive\Desktop\Looplane"
git add app components lib server supabase/migrations supabase/checks tests docs README.md .env.example
git diff --cached --stat
git commit -m "Use email trials and remove Creator plan caps"
git push origin main
```

Your GitHub repository is `kunlethedeveloper/Looplane`. Its existing Vercel connection should build automatically. Wait for the new Production deployment to say **Ready**. Keep the build command `pnpm build:next`.

## 6. Finish Supabase authentication settings

In your existing Supabase project:

- Keep the Email provider and email confirmation enabled.
- In Authentication's **Bot and Abuse Protection** settings, enable CAPTCHA, select **Cloudflare Turnstile**, paste its **Secret key**, and save.
- In Authentication's provider settings, open **Phone** and disable the Phone provider. New accounts use verified email only. This does not require deleting your Twilio account.
- Keep the working Resend SMTP sender `no-reply@auth.trylooplane.com` and your working signup/reset email templates.

Provider CAPTCHA must actually be enabled: adding a Vercel site key alone is not enough to protect Supabase's direct signup endpoint. Production signup in the updated app stays closed if its site key is missing.

## 7. Open signup and redeploy

Enable new-user signup in Supabase. In Vercel change Production `ALLOW_SIGNUPS` to `true`, save, then **redeploy** so the change takes effect.

## 8. Check the live flow

Use a fresh test email that has never had a Looplane trial:

1. Sign up at your domain. The form should not ask for a phone number.
2. Complete the security check and open the verification email.
3. Finish onboarding. The button now says **Go to dashboard**.
4. Open Subscription: it should show **Free trial** and a date seven days after verification.
5. Submit three different X post links from the X handle on that account. All three should be accepted without a two-post warning.
6. Log in to an existing account. Its trial or paid-through date should be unchanged.
7. Check connection requests, acceptance, opening a post and marking it done with another account.
8. Test password reset again and confirm phone OTP delivery is no longer requested.

The automated database tests also exercise 102 accepted mutuals, duplicate email trials, expired access and rate limits, so you do not need to create 100 real accounts just to check that limit.

The code tests do not replace real SMTP, CAPTCHA, payment-provider and phone-browser checks. Test these after deployment before promoting the site broadly. This update does not change Paystack test/live mode or charge a card.

## If something fails

Keep new registration closed while diagnosing. Send the error message with secrets removed. Do not drop trial tables, reset trial dates, run the original schema again or turn email confirmation off. Rolling back just the UI can restore the old phone gate for new email-only accounts, so prefer fixing the reported error with the new migration in place.

## Setup references

- [Supabase CAPTCHA settings](https://supabase.com/docs/guides/auth/auth-captcha)
- [Cloudflare Turnstile widget setup](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/)
- [Provider setup](SETUP.md), [API reference](API.md), [architecture](ARCHITECTURE.md), [QA record](QA.md)
