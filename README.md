# Looplane

A focused reading queue for X creators. **₦1,000/month · 7-day trial · Unlimited mutuals · No daily post cap.**

The application includes an interactive sample workspace and real backend integrations. **Production uses verified email, automatic seven-day trials and Paystack billing. The demo uses sample data. Complete provider configuration and the launch checklist before taking customer payments.**

## Product

Connect with creators who accept your request, submit an X URL, and work through posts closest to expiry. Open on X, interact at your discretion, return, and mark your private queue done or skip it. Posts expire 24 hours after submission. No scraping, automated X interactions, engagement exchanges, or public completion scores.

Completion records are personal reading progress, not proof of likes, replies, or reposts. The creator cannot inspect who completed their post. X handles are self-reported unique claims, not verified ownership. Review [X's authenticity rules](https://help.x.com/en/rules-and-policies/authenticity) before launch; manual coordination alone does not establish compliance.

## Stack

Next.js App Router, React, TypeScript, Tailwind and shadcn/Radix; PostgreSQL and Supabase Auth; an isolated Paystack adapter. Sites/Vinext runs the private review deployment; standard Next.js scripts support a commercial Next.js host. Tests use Node's test runner and PGlite to execute the actual SQL migrations with pgcrypto. No Redis, microservices, or X API is required.

## Local development

Use Node 22.13+ and the pnpm version pinned in `package.json`.

```sh
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev:next
```

Open the address printed by Next.js. With provider variables empty, `/app?demo=1` is a clearly labeled, in-memory sample workspace. Changes reset on refresh. Sample links open X home; demo billing never charges a card.

```sh
pnpm typecheck
pnpm test
pnpm lint
pnpm build:next
```

Keep the supplied Sites `dev`, `build`, and hosting helpers for managed review publishing. `dev:next`, `build:next`, and `start:next` are the standard Next.js path.

## Project structure

| Path                                               | Responsibility                                                             |
| -------------------------------------------------- | -------------------------------------------------------------------------- |
| `app/page.tsx`                                     | Landing, pricing and FAQ                                                   |
| `app/[screen]/page.tsx`                            | Auth, onboarding, privacy, terms and help                                  |
| `app/app/`                                         | Queue, mutuals, posts, history, settings, billing, notifications and admin |
| `app/api/[...path]/route.ts`                       | HTTP boundary, validation, CSRF and throttles                              |
| `components/workspace-*`                           | UI, forms and client state                                                 |
| `components/ui/`                                   | Accessible component catalog                                               |
| `lib/domain.ts`                                    | Validation, display helpers, expiry helpers and sample fixtures            |
| `server/core.ts`                                   | Auth sessions, cookies, database RPC and errors                            |
| `server/paystack.ts`                               | Payment integration and webhook processing                                 |
| `server/payment-validation.ts`                     | Raw-body signatures and transaction validation                             |
| `supabase/migrations/`                             | PostgreSQL constraints, authorization, entitlements, trials and ledger     |
| `tests/`                                           | Domain, payment-validation and actual SQL tests                            |
| `docs/`                                            | Setup, API, architecture, design and launch/QA checklists                  |
| `.openai/`, `build/`, `scripts/`, `vite.config.ts` | Sites support                                                              |

The starter's unused `db/`, `drizzle/` and `examples/d1/` are not application persistence. The optional ChatGPT-auth helper is not used for Looplane accounts.

## Activate live services

Follow [SETUP.md](docs/SETUP.md) and [LAUNCH-CHECKLIST.md](docs/LAUNCH-CHECKLIST.md). See [.env.example](.env.example), [API.md](docs/API.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [DESIGN.md](docs/DESIGN.md), and [QA.md](docs/QA.md).

Keep `ALLOW_SIGNUPS=false` until setup and QA are complete. Also disable signup at Supabase while closed; an app flag alone cannot disable a provider's direct public endpoint.

## Update an existing Looplane installation

Follow [EMAIL-ONLY-UPDATE.md](docs/EMAIL-ONLY-UPDATE.md). Apply the new migration to your existing database; do not recreate the original schema. This update removes SMS, starts trials after email verification, and removes Creator plan caps. Existing trial and payment dates are preserved.

Then follow [BANK-TRANSFER-UPDATE.md](docs/BANK-TRANSFER-UPDATE.md) to add verified bank transfers with manual monthly renewal alongside automatic card subscriptions. Apply the transfer migration before deploying its application code. Existing branding and trial dates are unchanged.
