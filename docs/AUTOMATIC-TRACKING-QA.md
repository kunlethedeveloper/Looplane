# Automatic tracking QA

Automated verification uses the real PostgreSQL migrations under PGlite, mocked provider responses and isolated production HTTP checks. It does not consume provider credits or modify the live Supabase project.

Verified for this release: **146 tests pass with no failures or skips**, TypeScript checking passes, the Next.js production build passes, the production HTTP smoke check passes, and the packaged SQL returns **12 PASS rows**. Installer fixtures cover the free-beta and earlier tracking sources, LF/CRLF text, paths with spaces, repeat installation, preservation of customized branding and Vercel configuration, conflicting edits, modified package files, and rollback after a simulated partial-write failure. These installer fixtures ran on Linux with simulated Windows line endings, not on a Windows machine.

Covered in the new tests:

- Migration compilation, twelve readiness checks, repeatability and preservation of content, progress, historical usage and beta seats.
- Transition from the prior importer: lower the cap without resetting usage, pause once, and preserve an already configured on-demand release on reapplication.
- Verified real sessions, admin-only enrollment, ten seats, existing 100-account limit and private watchlists/completion.
- Five UTC-day cycles; a single counter across concurrent tabs; a fresh shared cache consumes no cycle; cursor continuations share one cycle.
- Fixed per-request reservation before I/O, the last permissible request, stop at the $5 cap, no blind refunds, and independent UTC-month ledgers.
- Shared profile/post fetches; 64-bit X IDs retained as strings; correct expiry from publication; pagination without missing a saved page.
- A **100-account / 500-post** fixture imported in one resumable cycle, with all 500 posts represented in queue counts. This is not a live capacity or cost guarantee.
- Provider outages and backoff, repeated-cursor blocking and audited admin retries, malformed/oversized data, fixed-host transport and no automated X actions.
- Revocation, suspension and deleted sessions stop further fetching; reauthentication resumes rather than resetting the cycle counter.
- Pause permits cached completion; expired posts cannot complete; text cleanup works even at the budget cap; removed/deleted posts cannot be revived.
- HTTP authentication, CSRF/origin enforcement, POST-only refresh, ignored forged limits/scope, no secret exposure, useful missing-migration errors and a retired cron that never performs paid work.
- Client scheduling while visible, duplicate-focus coalescing, stop/unmount behavior, continuation IDs and bounded retry delays.

Run:

```text
pnpm test
pnpm typecheck
pnpm build:next
node tests/http-smoke.mjs
```

The historical TwitterAPI.io adapter/migration tests remain regression tests for the previous schema. The current runtime uses `server/twittrapi.mjs`; the old adapter is never called by an HTTP route.

Before inviting ten testers, complete the live test in `AUTOMATIC-TRACKING.md`: one controlled public account, author/text/time comparison, a genuinely new post after freshness expires, manual engagement, second-user privacy, provider-dashboard reconciliation and a production host check.

Still outstanding without your credentials: real TwittrAPI search accuracy and latency, provider billing/card behavior, production Supabase upgrade, production deployment and device/browser visual QA. Automated HTTP checks do not replace those checks.
