# Make Looplane free during beta

This release removes trials and paid access requirements. New and existing email-verified, active users get access with no expiry. Mutuals and daily posts remain unlimited; request-rate controls and 24-hour post expiry remain. Branding, authentication, content and historical financial records are preserved.

No new environment variable or paid provider is required. Keep the current `APP_URL`, email, CAPTCHA and Supabase settings. If public registration is already working, leave `ALLOW_SIGNUPS=true`.

## 1. Install the source update locally

Unzip `Looplane-free-beta-update-v2.zip` into Downloads. It contains a patch, a safe installer, the changed source files and a manifest. The installer checks the patch first, backs up affected files, then applies it. It does not deploy, push, edit secrets or contact payment providers.

In PowerShell:

```powershell
cd "C:\Users\thead\OneDrive\Desktop\Looplane"
$looplaneFreeUpdate = "$env:USERPROFILE\Downloads\Looplane-free-beta-update-v2"
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\Looplane-free-beta-update-v2.zip" -DestinationPath $looplaneFreeUpdate -Force
powershell -NoProfile -ExecutionPolicy Bypass -File "$looplaneFreeUpdate\Install-FreeBeta.ps1" -ProjectPath (Get-Location).Path
```

If the patch does not apply, stop and share the filename/error. Do not replace entire files with a short snippet or force an incompatible patch. The logo component, button stylesheet, existing page metadata (`app/layout.tsx`) and historical QA notes (`docs/QA.md`) are not part of this patch. Current release test results are in `docs/FREE-BETA-QA.md`.

Run local checks:

```powershell
pnpm test
pnpm typecheck
pnpm build:next
node tests/http-smoke.mjs
```

## 2. Apply the database update

Use your existing Supabase project. Keep a restorable backup. In **SQL Editor → New query**, paste the complete contents of:

`supabase/migrations/202610170001_free_beta.sql`

Click **Run**. Do not run only a selection or the original database file. This migration requires the previously installed email-only and bank-transfer migrations. It is transactional and safe to reapply.

In another query, paste and run:

`supabase/checks/free-beta-readiness.sql`

Expect **eight PASS results**. These check database installation; they do not cancel payments in Paystack.

## 3. Stop previous card renewals

Removing the paywall does not cancel an existing provider subscription. This step is necessary if any account ever subscribed by card. Bank transfers do not auto-renew.

Keep your own Supabase server key and the matching Paystack key in the local `.env.local`. Do not paste keys into chat or commit that file. This script works with the existing project dependencies; it does not install another service.

First run a read-only audit:

```powershell
node --env-file=.env.local scripts/stop-paid-renewals.mjs
```

It lists linked subscriptions and reports whether Paystack says each renewal is stopped. Exit code 2 means cancellation is still needed. Exit code 1 means something failed and needs checking.

Then stop them:

```powershell
node --env-file=.env.local scripts/stop-paid-renewals.mjs --apply
```

The script checks Paystack, disables each linked renewal, rechecks the provider status, then updates the local cancellation flag. Retry until **failed 0**; a provider failure is never recorded as a successful cancellation. Re-running is safe. Run the read-only audit again: it should report **needing cancellation 0; failed 0**.

If the database contains both historical test and live subscriptions, use the matching key for each environment and check unresolved records in that Paystack mode. Do not change production's live key to a test key. The script does not print customer email, provider tokens or API keys.

Also inspect the Looplane plan under **Paystack → Subscriptions** in the appropriate mode for subscriptions not linked in the database. Stop any remaining recurring Looplane subscriptions there. A zero-row database inventory cannot prove that no unlinked provider subscriptions exist.

Keep working Paystack secrets, plan code and the webhook endpoint for now: previous hosted checkout links can remain payable until the provider expires them, and previous payments/refunds may still need reconciliation. The app blocks all new checkout creation. Existing signed events still verify and record payments, but they never gate free access. A known old card subscription is also stopped when a signed event or previous-payment check processes it.

This update does not issue refunds or change past payment dates. Handle any previous-payment support/refund requests explicitly with affected users.

## 4. Commit and deploy

Use the manifest to stage only this update, keeping unrelated folders/backups out of Git:

```powershell
$looplaneManifest = Get-Content "$looplaneFreeUpdate\MANIFEST.json" -Raw | ConvertFrom-Json
$looplaneChangedFiles = @($looplaneManifest.changed_files)
git add -- $looplaneChangedFiles
git diff --cached --stat
git commit -m "Make Looplane free during beta"
git push origin main
```

If push is rejected because GitHub is ahead, use `git pull --rebase --autostash origin main`, resolve any reported conflicts before continuing, then push again. Never force-push to work around a conflict.

Wait for Vercel's new **Production** deployment from this commit to show **Ready**. You do not need to rebuild DNS, email, CAPTCHA or your existing domain. Keep signup enabled if it was already open.

## 5. Check the public release

On your real domain, in a fresh tab:

1. The landing page says free beta and offers no ₦1,000 plan or trial.
2. A new signup asks for no phone/payment, verifies email, and opens the workspace.
3. An old expired-trial account can add mutuals/posts and complete queue items.
4. Settings says free beta, with no countdown or billing date.
5. `/app/subscription` explains free access; it offers no purchase or provider management link.
6. `/api/config` reports `accessMode: "free_beta"` and `payments: false`.
7. With two accounts, accept a connection, share a post, open on X, mark done and refresh. Check History.
8. Test on phone and desktop. Confirm suspension, invalid URLs, duplicate posts and rapid-request limits still work.

These hosted checks and the provider renewal audit must run against your accounts. Local automated tests do not prove your Vercel deployment or real provider status.

## Recovery

If the app reports that the free-beta update is not installed, verify the complete migration ran in the same Supabase project used by Vercel. Keep the database on free-beta policy while diagnosing. Reapplying this migration is safe. Do not roll back financial tables, restore trial restrictions, or re-enable checkout as an app-only rollback; use a corrected free-beta build. Previous content and payment dates are retained so reconciliation remains possible.
