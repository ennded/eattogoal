# Eat2Goal: rules for Claude Code

Eat2Goal turns a health goal into an exact 7-day Indian meal plan and a grocery list, then fills the user's grocery app cart after approval. Mobile-first PWA for Indian users.

## Working rules (always follow)

- Show a short plan (files to create or change, packages to add) and wait for approval before major changes.
- Ask before installing any package or running commands that install, delete or overwrite files. Never install global packages.
- Never commit, push, create branches, merge or deploy. The owner does all Git work.
- Never delete files or discard existing code or uncommitted changes without asking.
- No secrets in code. Use `.env` (git-ignored) and `.env.example` with placeholders only.
- Never disable security checks, auth or TLS to make something work.
- Use mock data only. Never real customer, payment or production data.
- Never remove tests or hide errors to make a build pass.
- Never claim something works unless you ran it. Report real lint, typecheck and test results.
- At the end of each task, list changed files with one line each and show `git diff --stat` so the owner can review.
- npm scripts must work on Windows, macOS and Linux.
- Keep explanations short and in simple English.

## Stack

- npm workspaces monorepo, TypeScript strict, Node 22.
- `apps/web`: React + Vite PWA, Tailwind, React Router, TanStack Query, Zustand, React Hook Form + Zod, lucide-react.
- `apps/api`: Express + Mongoose + Zod, helmet, cors, rate limit, pino. Base path `/api/v1`.
- `packages/shared` (`@eat2goal/shared`): nutrition engine (pure functions, no DB or network), Zod schemas, types.
- Tests: Vitest everywhere, Supertest for API, Testing Library for web.

## Product rules that code must respect

- Every number the user sees (calories, protein, carbs, fat, grams, quantities, prices) is calculated by code from the database. AI may only choose dishes from a filtered list and write explanations.
- Nutrition is stored once per 100 g of raw food. Recipes store raw grams per serving. Everything else is computed.
- Health details are never sent to the AI and are encrypted at field level.
- The user always confirms before anything is added to a grocery cart. The app never handles grocery payments.
- Out-of-scope users (under 18, pregnancy, kidney or liver disease, insulin, diabetes, cholesterol, PCOS in version 1) get a doctor message, not a plan.

## Design tokens (Tailwind theme)

primary #17734B · primary-tint #E4F2EA · accent #F08A24 · accent-text #9A4D0A · page #F4F7F3 · card #FFFFFF · line #D5DED7 · ink #14201A · ink-soft #55635B · protein #3BAF7A · carbs #F2C94C · fat #F2994A · success #2E9E5B · warning #E0A100 · danger #C0392B. Font: Plus Jakarta Sans. Cards 16 px radius, pill buttons, one primary button per screen, min touch size 44 px, bottom tab bar (Home, Plan, Grocery, Progress, Profile).

## Build order

1 setup · 2 food data and admin · 3 nutrition engine · 4 goals and login · 5 About you · 6 meal plan · 7 grocery list · 8 buy (links, then Instamart MCP behind `INSTAMART_ENABLED`) · 9 payments · 10 weekly loop and profile. Build only the feature asked for.

## Known issues

- 4 mobile tests failed once in a full `npm test` run and passed on rerun. Cause not found yet (looks like load or timing). If it happens again, note which tests failed.
- `jainSafe` on a recipe is only the AND of hand-set `jainSafe` flags on its foods. Nothing checks onion, garlic or root vegetables, so admins must flag them `false`.

## Planned features (not built yet)

- AI helper: after code picks the top options, AI may choose between them to make the week feel natural and write one-line reasons. It never changes numbers. If AI fails, the rule-based plan is used.
- Weekly loop: use `weeklyAdjustment` and weigh-ins to update targets for the next plan.
- Grocery list: sum the approved plan, subtract pantry with `subtractPantry`, round to pack sizes.
