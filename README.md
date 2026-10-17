# Looplane

A focused reading queue for X creators. **Free during beta · No trial or subscription · Unlimited mutuals · No daily post cap.**

Verified, active accounts get access without a payment or expiry date. Users with expired trials or subscriptions also get free beta access. Existing content and historical financial records are preserved. The demo uses sample data.

## Product

Connect with creators who accept your request, submit an X URL, and work through posts closest to expiry. Open on X, interact at your discretion, return, and mark your private queue done or skip it. Posts expire 24 hours after submission. Looplane does not automate likes, replies, reposts or follows.

Completion records are private progress, not proof of an action on X. X handles are self-reported, unique claims. Request limits and account suspension remain in place even though total mutuals and daily posts are unlimited.

## Stack

Next.js App Router, React, TypeScript, Tailwind and shadcn/Radix; PostgreSQL and Supabase Auth. The retained Paystack adapter reconciles previous payments and stops previous renewals. It cannot open a new checkout in this release. No Redis, microservices or X API is required.

## Local development

Use Node 22.13+ and the pnpm version pinned in `package.json`.

```sh
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev:next
```

Configure Supabase, email and CAPTCHA using [SETUP.md](docs/SETUP.md). Without provider credentials, `/app?demo=1` is an in-memory sample workspace. Changes reset on refresh. It does not create accounts or charge money.

```sh
pnpm typecheck
pnpm test
pnpm lint
pnpm build:next
node tests/http-smoke.mjs
```

`dev:next`, `build:next` and `start:next` are the standard Next.js/Vercel path. The separate Sites/Vinext scripts remain for the existing private review project.

## Project structure

| Path                                        | Responsibility                                              |
| ------------------------------------------- | ----------------------------------------------------------- |
| `app/page.tsx`                              | Landing, free-beta explanation and FAQ                      |
| `app/[screen]/page.tsx`                     | Authentication, onboarding and information pages            |
| `app/app/`                                  | Queue, mutuals, posts, history, settings, notices and admin |
| `app/api/[...path]/route.ts`                | HTTP validation, cookies, Origin checks and throttles       |
| `components/workspace-*`                    | Workspace interface, forms and client state                 |
| `lib/product.ts`                            | Free-beta release policy; payments disabled                 |
| `lib/domain.ts`                             | Validation, display helpers and sample fixtures             |
| `server/core.ts`                            | Sessions, database RPC and readable errors                  |
| `server/paystack.ts`, `server/renewals.mjs` | Historical payment verification and verified cancellation   |
| `scripts/stop-paid-renewals.mjs`            | Owner-only dry run/apply tool for previous card renewals    |
| `supabase/migrations/`                      | Schema, constraints, authorization and free-beta migration  |
| `supabase/checks/`                          | Database readiness checks                                   |
| `tests/`                                    | Real route, PostgreSQL, migration and payment-adapter tests |
| `docs/`                                     | Setup, rollout, API, architecture and QA                    |

The starter's unused `db/`, `drizzle/` and `examples/d1/` are not application persistence. No new dependency was added for free beta.

## Update an existing installation

Follow **[FREE-BETA-UPDATE.md](docs/FREE-BETA-UPDATE.md)**. Apply the new database migration, run its eight readiness checks, stop existing provider renewals, then deploy the new application. Do not reset your database, accounts, trials or payments.

Fresh installations apply all four migrations in filename order. The email-only and bank-transfer update guides describe historical releases; their paid-plan instructions are superseded by free beta.

See [API.md](docs/API.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [DESIGN.md](docs/DESIGN.md), [FREE-BETA-QA.md](docs/FREE-BETA-QA.md) and [LAUNCH-CHECKLIST.md](docs/LAUNCH-CHECKLIST.md). Keep secrets out of Git. Free beta has no payment requirement, but hosting and email usage still use the operator's provider accounts.
