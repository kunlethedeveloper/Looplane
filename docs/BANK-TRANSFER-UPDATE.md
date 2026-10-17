# Add bank transfer to your existing Looplane app

> Historical release guide. Paid/trial setup below is superseded by [FREE-BETA-UPDATE.md](FREE-BETA-UPDATE.md). Apply historical migrations in order for a fresh database, then apply the free-beta migration. Do not re-enable checkout.

This update adds **Pay by bank transfer · ₦1,000** alongside card subscriptions.

- Card: automatic monthly renewal, with cancellation controls.
- Bank transfer: one calendar month after verified payment; renew manually.
- An early transfer renewal adds to remaining paid time. A first paid purchase starts at the verified payment time; unused trial time is not added.
- Paystack supplies the temporary account details in checkout. Use those details for that payment only.
- Access is granted by the backend after independently verifying Paystack, never from a screenshot or an “I have paid” click.
- Existing trial dates, card subscription records, unlimited plan settings and branding are preserved.

The files in this package have been tested here. **They are not on your laptop, Supabase project or Vercel deployment until you apply the steps below.** The patch targets the email-only/unlimited v2 update you already installed. No new dependency, environment variable, Paystack plan or SMS service is required.

## 1. Download and apply the code update

Save `Looplane-bank-transfer-update.zip` in Downloads. Open PowerShell and run:

```powershell
cd "C:\Users\thead\OneDrive\Desktop\Looplane"
$looplaneTransfer = Join-Path $env:USERPROFILE "Downloads\Looplane-bank-transfer-update"
Expand-Archive -LiteralPath (Join-Path $env:USERPROFILE "Downloads\Looplane-bank-transfer-update.zip") -DestinationPath $looplaneTransfer -Force
git apply --check "$looplaneTransfer\looplane-bank-transfer.patch"
```

A successful check prints nothing. If it reports a patch error, stop and share the error; do not replace entire existing files or force the patch. If it passes, run:

```powershell
git apply "$looplaneTransfer\looplane-bank-transfer.patch"
pnpm test
pnpm build:next
```

Expect 61 passing tests and a successful Next.js build. Keep your local `.env.local` and Vercel variables as they are. This package contains no real credentials.

## 2. Apply the Supabase migration

Open `202610060001_bank_transfer.sql` from the extracted package. Copy **the entire file**, including `begin;` and the final `commit;`, into a new Supabase SQL Editor query and run it once. Do not rerun the original database setup migration. This requires the previously installed email-only migration.

The migration is transactional and safe to reapply. It adds payment-method fields and private transfer/refund helpers without resetting accounts, trials or payment dates. Preserve a database backup before production changes.

Next, run the complete `bank-transfer-readiness.sql` file from the package. It is read-only and should return **six PASS rows**. Resolve any ACTION NEEDED result before deployment. These checks validate database setup, not live Paystack delivery.

Apply the migration before deploying the new code. New checkout code refuses to start a payment if the required checkout fields are missing. The upgraded database remains compatible with the previous card-only application during rollout.

## 3. Push the changed files to GitHub

After the local tests/build and database checks pass:

```powershell
cd "C:\Users\thead\OneDrive\Desktop\Looplane"
$looplaneTransfer = Join-Path $env:USERPROFILE "Downloads\Looplane-bank-transfer-update"
$looplaneFiles = (Get-Content "$looplaneTransfer\MANIFEST.json" -Raw | ConvertFrom-Json).patch_files.path
git add -- $looplaneFiles
git diff --cached --stat
git commit -m "Add verified bank transfers with manual monthly renewal"
git push origin main
```

Review the staged summary before committing. The manifest lists only this update's files; it excludes your logo, CSS, secrets, backup files and the duplicate `Looplane-main`/`looplane` folders. If unrelated files were already staged, leave them out of this commit.

Wait for Vercel's new production deployment with that commit message to show **Ready**. Open `https://www.trylooplane.com/app/subscription` in a fresh tab. The page should offer both payment methods. Do not redeploy an older commit.

## 4. Check Paystack and make one live transfer

Keep the working Live secret key and matching Creator card plan. The live webhook URL is:

```text
https://www.trylooplane.com/api/webhooks/paystack
```

Bank transfer uses the same secret key and webhook. It deliberately omits the recurring plan from its checkout. If Paystack does not display a transfer option, check your business's payment-channel availability/preferences for **Pay with Transfer**, or contact Paystack; do not change the code back to a recurring plan for transfers.

Use an account that has never purchased a test-mode subscription. Existing test payment records are preserved by this update; they must not be mistaken for live payments. Do not delete real payment records or reset trial dates to work around a billing issue.

1. Select **Pay by bank transfer · ₦1,000**. Confirm the amount and that checkout is Live.
2. Follow Paystack's instructions and make one real transfer to the temporary account displayed for that transaction. Do not reuse an old temporary account number or send money to a personal account supplied elsewhere.
3. Return to Looplane. If confirmation is pending, use **Check payment**. It verifies the existing reference and does not start a new charge. Do not pay again just because confirmation is delayed.
4. Confirm **Status: Active**, a **Paid through** date and **Renews automatically: No**. Refresh and confirm access stays active.
5. In Paystack Live, confirm the successful transaction and the matching `charge.success` webhook delivered to the URL above with HTTP 200.
6. Check the page on a phone and desktop. Confirm both buttons, notes, errors and membership details fit without horizontal scrolling at 320px.

The first purchase grants one calendar month in UTC. For example, January 31 becomes February 28 (or 29 in a leap year). An early renewal adds another calendar month to paid access. Without another payment, access expires using database time; login/account/history remain available as before.

## Switching methods and retries

Cancel card renewal before choosing bank transfer. Cancellation preserves the existing paid-through date; a transfer then adds time after that date. While prepaid transfer access remains, a new automatic card subscription is blocked to avoid overlapping charges. A retained, non-renewing card subscription can still be managed through its existing provider link.

Successful duplicate callbacks and webhook retries cannot grant another month. Verified refund/dispute events revoke the corresponding payment's access; later transfer credits are recalculated so a reversed early payment does not leave an extra free month. Reversed references remain private even when a refund arrives before its success webhook. Full and partial refunds currently revoke that transaction's whole access grant, matching the existing conservative refund handling; support must review partial-refund requests.

If a payment is charged but not confirmed, retain its reference and inspect Vercel logs plus Paystack webhook delivery. Check `private.webhook_events` in the trusted SQL editor for unprocessed events. Fix the cause and resend that event using Paystack's tools; do not insert a success record manually. Normalized references and unique transaction IDs make retries safe. New pending-transfer references appear only for the signed-in account.

## Validation and deployment limits

See `VALIDATION.txt` for checks run on this package. Automated tests execute the real payment adapter and database functions with mocked Paystack HTTP responses. They do not move money. Managed Supabase compatibility, real transfer availability/delivery, multi-connection concurrency and the new UI on actual phones still require the live checks above. This update alone does not close the other launch gates in `docs/LAUNCH-CHECKLIST.md`.

If rollout fails, restore the previous application deployment while diagnosing. The additive database upgrade supports its card checkout. Do not drop payment columns/tables or remove financial records once transfers have been accepted. Keeping the previous UI temporarily will hide the transfer controls, so restore the updated UI promptly for manual-renewal customers.

Official provider references: [transaction initialization](https://paystack.com/docs/api/transaction/), [Pay with Transfer](https://paystack.com/docs/payments/payment-channels/), [subscriptions](https://paystack.com/docs/payments/subscriptions/), [webhooks](https://paystack.com/docs/payments/webhooks/).
