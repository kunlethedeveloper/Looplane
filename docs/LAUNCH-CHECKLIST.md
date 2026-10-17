# Free-beta release checks

Use [FREE-BETA-UPDATE.md](FREE-BETA-UPDATE.md) for the rollout sequence.

## Access and transition

- [ ] Apply the free-beta migration and confirm all eight readiness checks PASS.
- [ ] Stop linked previous subscriptions using the owner script, then verify there are no recurring Looplane subscriptions in the matching Paystack dashboard. Inspect unlinked subscriptions too.
- [ ] Keep historical payment keys/webhooks until pending events and any refund/support decisions are resolved.
- [ ] Verify an old expired user and a new email-verified user can use the queue without payment or an expiry date.
- [ ] Confirm checkout/management return 410 and old trial/billing-check commands cannot start a trial or charge.
- [ ] Confirm suspended/unverified accounts stay restricted; account settings and recovery remain usable.
- [ ] Check landing, signup, onboarding, sidebar, Settings and old billing bookmarks show free beta without price/trial offers.

## Accounts and core workflow

- [ ] Test real email delivery, verification/reused links, resend, CAPTCHA rejection, recovery and revoked sessions.
- [ ] Verify Supabase direct endpoints cannot bypass verification, role checks or request limits.
- [ ] Test request/accept/remove with two accounts; share a post only after acceptance; verify completion and history after refresh.
- [ ] Test duplicate/invalid/other-handle URLs, third daily post, 24-hour expiry and request-rate limits.
- [ ] Check mobile at 320px+, desktop, keyboard focus, screen-reader labels and reduced motion.
- [ ] Publish support and account-data/retention information; review X authenticity rules for the actual workflow and marketing.

## Operations

- [ ] Confirm HTTPS, Secure/HttpOnly cookies, Origin checks, private/no-store API responses and security headers.
- [ ] Keep secrets out of source, screenshots, logs and downloadable updates.
- [ ] Test backup restore, deployment recovery and historical-webhook replay. Never roll back to a paid database policy as an app-only rollback.
- [ ] Monitor database/email/hosting usage. Load-test large networks: total mutuals/posts are unlimited, but snapshots and recipient fan-out still need capacity planning.
- [ ] Keep dedicated admin access controlled; add/test MFA enforcement before broad admin access.
- [ ] Start with a small beta cohort and collect feedback before wider promotion.
