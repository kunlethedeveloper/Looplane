# Automatic post tracking: ten-person beta

This release uses **TwittrAPI at https://www.twittrapi.com/**. It is a different provider from TwitterAPI.io. The optional earlier hourly/cron update is superseded by this release.

## What testers get

- Ten **admin-approved API testers**, each with up to **100 public X accounts** in a private watchlist. These X creators do not need Looplane accounts. Adding a handle does not prove a mutual follow.
- On opening the tracked queue, recent public posts are fetched automatically. Users never paste post links for this queue.
- **Five fetch cycles per tester per UTC calendar day.** A fresh shared account cache is reused for an hour without starting a paid cycle. A refresh may span several HTTP requests; resuming its saved pages does not consume another cycle. Adding accounts is separate from fetching: add your people, then open the queue.
- While the queue stays visible, the client checks eligibility about every 15 minutes. The database decides whether accounts are due; this does not mean four paid checks per hour. Focus/visibility changes also check eligibility. Hidden or closed pages do not start another chunk. A request already in flight can finish and save its cursor.
- A shared **USD 5 per UTC calendar month** accounting cap. This is **not $5 per tester**. Imports pause at the cap; saved posts and private progress remain usable. The cap is not a prepaid balance or permission to purchase credits.
- Original public posts and quote posts. Replies and reposts are excluded. Posts expire **24 hours after their X publication time**, not 24 hours after import. The first fetch can backfill the last 24 hours, subject to provider search availability.
- Completion, skipped posts and history are private to each Looplane user. Imported creators do not receive engagement rankings or completion totals.

There is **no fixed daily post allowance** in this tracking feature. A database test imports 500 posts for one tester with 100 accounts. This proves the queue can represent that volume; it does not prove the provider returns every post or that real monthly use will always fit $5.

The ordinary shared-link Looplane circle remains free and separate. Unapproved users can use that existing workflow. Authentication, email verification, CAPTCHA, account restrictions, logo, icons and button styles are preserved. No SMS, subscription or seven-day trial is introduced.

## Install the source safely

Use the extracted **Looplane-automatic-tracking-update** folder. The installer supports either the free-beta source or the earlier TwitterAPI.io X-beta source. It validates the complete patch before editing, makes backups outside the repository, and refuses conflicting edits rather than overwriting them.

In **PowerShell**:

```powershell
cd "C:\Users\thead\OneDrive\Desktop\Looplane"
$looplaneAutoUpdate = "$env:USERPROFILE\Downloads\Looplane-automatic-tracking-update"
node "$looplaneAutoUpdate\install-automatic-tracking.mjs" --project "C:\Users\thead\OneDrive\Desktop\Looplane" --check
node "$looplaneAutoUpdate\install-automatic-tracking.mjs" --project "C:\Users\thead\OneDrive\Desktop\Looplane"
pnpm test
pnpm typecheck
pnpm build:next
node tests/http-smoke.mjs
```

If the extracted files are inside an extra nested folder, use the folder actually containing `install-automatic-tracking.mjs`. Keep the extracted installer folder outside the Git repository. Never use force/reset to resolve a patch mismatch. Share the error if the precheck fails.

The installer does **not** edit `.env.local`, call the provider, run SQL, commit, push, buy credits or change the live site. It removes only `/api/cron/x-tracking` from `vercel.json`; other Vercel settings and unrelated cron jobs are preserved. The retired cron route returns 410 even when given an old cron secret.

## Install the database update

First pause any previously enabled tracking imports and set `X_TRACKING_ENABLED=false` in your host if an older importer is live.

1. Open **Supabase → SQL Editor → New query** for the same project used by Looplane.
2. Open **INSTALL-AUTOMATIC-TRACKING.sql** from the extracted update folder in Notepad or VS Code. Copy **the entire file**, including its final `commit;`, paste it into the SQL Editor, and select **Run**. This combines the initial tracking schema and the new on-demand upgrade in one transaction. It requires the free-beta migration you already installed. Existing queue content, private progress, API usage and seats are preserved. The first transition pauses imports; repeated installation does not reset spending or disable an already installed on-demand release.
3. Open **automatic-tracking-readiness.sql** from the update folder. Run its entire contents as a new query. Expect **12 PASS rows**.

The individual migration files are also included in `supabase/migrations/` for normal migration-based deployment. Their order is `202610170002_x_tracking_beta.sql`, then `202610190001_tracking_on_demand.sql`. After this release, use `automatic-tracking-readiness.sql`; the old check file describes the retired initial schema.

## Configure TwittrAPI without buying credits first

1. Create an account directly at https://www.twittrapi.com/ and check the free-credit offer in your actual dashboard. The advertised initial credit is $0.50. No real provider call was made while preparing this update.
2. Read the current provider terms and confirm that your intended public-post display is permitted. This third-party provider does not license underlying X data or guarantee compliance with X's terms. The app's read-only implementation does not settle those permissions.
3. Create a **dedicated API key for Looplane**. Copy it only into the host's server environment settings and, if testing locally, `.env.local`. Never paste it into chat, GitHub, a screenshot, a client component or a `NEXT_PUBLIC_` variable.
4. Set these server values in Vercel **Production** and in `.env.local` only if testing locally:

```dotenv
X_TRACKING_ENABLED=true
TWITTRAPI_API_KEY=your_dedicated_private_key
```

Keep `APP_URL` set to your existing production origin. Keep the existing Supabase, security, signup and CAPTCHA values. No `CRON_SECRET` is required for this release. An old `TWITTERAPI_IO_KEY` is never used by the new runtime. Existing Paystack keys can remain if historical renewals still need reconciliation.

5. Keep recurring credit top-ups **off** while testing. If the provider offers a dedicated-key budget limit, set that too. The app ledger reserves $0.0001 before **each** HTTP request, including empty results and failed/uncertain requests. Refunds are not automatically credited back. This conservative accounting prevents repeated failures from spending around the cap.

At the published standard tariff of $0.10 per 1,000 requests, $5 corresponds to at most 50,000 requests from this app, less any carried-forward usage in the same UTC month. The cap cannot cover other software using your key or a provider price change. Recheck the tariff before enabling and use a dedicated key.

The provider currently advertises card top-ups from $20, with unused balance not expiring. That is an upfront funding amount, not a required $20 monthly subscription. Do not pay before the small live test below establishes that its search coverage and latency work for your accounts.

## Push and deploy

Check the files the installer changed:

```powershell
git status --short --branch
```

Stage only the update's manifest paths:

```powershell
$looplaneAutoManifest = Get-Content "$looplaneAutoUpdate\MANIFEST.json" -Raw | ConvertFrom-Json
foreach ($looplaneFile in $looplaneAutoManifest.changed_files) {
  git add -- $looplaneFile
  if ($LASTEXITCODE -ne 0) { throw "Git could not stage $looplaneFile" }
}
git diff --cached --stat
git diff --cached --name-only
git commit -m "Add budget-controlled automatic X tracking beta"
git push origin main
```

Confirm `.env.local`, backup files and duplicate downloaded project folders are absent from the staged list. Do not use `git add .` for this update. If a push is rejected, stop and share the output rather than force-pushing. Wait for a successful Vercel **Production** deployment using the latest commit, then confirm the real domain points to it.

There is no frequent cron schedule in this release, so it removes the old Vercel Hobby cron-frequency blocker. **It does not change Vercel's personal/non-commercial Hobby restriction.** Your commercial SaaS needs an eligible hosting plan. Hosting, database, email, tax and bank fees are separate from the API cap; this update does not purchase or change any hosting plan.

## Approve yourself and run the first live test

1. Sign in on your real domain with an email-verified account. Open `/app/admin` and find **X tracking beta**.
2. Approve your own **Looplane username**. Your account counts as one of the ten seats. If you cannot access the admin page, see the owner bootstrap below.
3. Select **Enable imports** only after the database, dedicated key and tariff/permissions checks above. This authorizes the app to consume the key's credits within its accounting cap. Enrolling a tester alone does not fetch posts.
4. Refresh the workspace. Open **Tracking**, add **one public X account** you control or have permission to use in the test, then open the **Tracked X accounts** queue.
5. Keep the queue visible while the first check finishes. The account does not need a Looplane login. Compare returned text, author, original time and link against X. Add a new original post, wait until the account is due for another check (about an hour), and verify it appears. Search indexing and provider outages can delay delivery; this is not an instant webhook feed.
6. Select **Open on X**, engage manually, return and select **Mark as Engaged**. Confirm the next post appears and your completed post is in private history.
7. Approve a second verified tester, track the same creator and verify that fresh posts are reused while completion remains independent.
8. Check the **estimated API usage** in admin against the provider dashboard. Only then add the remaining beta testers and expand watchlists.

The five-check limit resets at **00:00 UTC**, which is **01:00 in Nigeria**. Resuming a check, reloading a fresh queue and reading already cached posts do not start new cycles. A refresh with 100 new accounts may need several short requests; the queue must remain open to continue. Closing it does not discard its saved pages.

To stop consumption, use **Pause imports** in admin. Setting `X_TRACKING_ENABLED=false` and redeploying adds a server-level kill switch. Reading saved posts and completing them remain available to approved active accounts even when the paid-fetch configuration is disabled.

### Owner admin bootstrap, only if needed

In Supabase SQL Editor, replace the placeholder with **your own verified Looplane username**. This grants admin to that one existing account. Do not use a tester's username.

```sql
do $$
declare owner_id uuid;
begin
  select p.id into owner_id from private.profiles p join auth.users a on a.id=p.id
  where p.username='REPLACE_WITH_YOUR_OWN_LOOPLANE_USERNAME' and p.status='active' and a.email_confirmed_at is not null;
  if owner_id is null then raise exception 'Your verified account was not found. No role was changed.';end if;
  update private.profiles set role='admin' where id=owner_id;
end$$;
```

Sign out and back in, then open `/app/admin`.

## Architecture and endpoints

Existing shared X profiles, post cache and private progress remain in the original tracking tables. `tracking_refreshes` adds a user/session-bound journal with five daily cycles. The single worker lease serializes charges and keeps frozen search cursors tied to the same query and refresh. Each successful/failed request remains charged conservatively once. A global UTC-month ledger enforces the $5 cap before network I/O. All ten tracking tables have RLS and no ordinary direct table grants.

| Endpoint                                                    | Purpose                                                                      |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `GET /api/tracking/status`                                  | Own beta eligibility, daily counter and pause state; no provider call        |
| `GET /api/tracking/accounts`                                | Own private watchlist                                                        |
| `POST /api/tracking/add`                                    | Add a username; this does not fetch X immediately                            |
| `POST /api/tracking/remove`                                 | Remove an account from own watchlist                                         |
| `POST /api/tracking/sync`                                   | Begin/resume own automatic refresh; optional `{ "id": "refresh UUID" }`      |
| `GET /api/tracking/queue?filter=pending&offset=0`           | Saved queue in expiry order, 25 rows/page and full counts                    |
| `POST /api/tracking/open`, `/complete`, `/skip`, `/restore` | Private progress on a visible active post                                    |
| `GET /api/tracking/history?q=&offset=0`                     | Own completion history, 25 rows/page                                         |
| `GET /api/tracking/admin`                                   | Admin-only seats, cap and estimated usage                                    |
| `POST /api/tracking/admin`                                  | Approve/revoke testers, pause imports, retry blocked cursors or purge a post |
| `GET` / `HEAD /api/cron/x-tracking`                         | Retired; always 410 and no paid work                                         |

The server calls only `GET /user/by/username/{username}` and `GET /search` on `api.twittrapi.com`, using its simplified response format. This provider documents a two-character minimum for username lookups, so this release accepts **2–15 characters** for automatic tracking. Stable X IDs and post IDs remain strings; usernames cannot inject search operators. Unavailable/protected accounts and reported deleted posts are hidden and have cached text erased. Since search is not a deletion feed, unreported changes can lag until a later check; admin purge is available.

Expired text is erased on status activity or the next worker run, including when credits are exhausted; no background cleanup SLA is claimed while nobody uses the app. Private history shows no post text and lasts up to 30 days. Account deletion removes its watchlist, refresh journal and personal progress; shared public cache is independent. There is no automatic liking, reposting, replying or following.

## Sources checked when preparing this release

- https://www.twittrapi.com/pricing
- https://www.twittrapi.com/docs/reference/user-by-username-username
- https://www.twittrapi.com/docs/reference/search
- https://www.twittrapi.com/docs/simple-format
- https://www.twittrapi.com/terms
- https://vercel.com/docs/plans/hobby
- https://vercel.com/docs/cron-jobs/usage-and-pricing

Provider pricing and policies can change. Live data reliability, provider permissions, real card acceptance and the production domain still require the live setup checks above.
