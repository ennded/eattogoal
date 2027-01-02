# Eat2Goal: rules for Claude Code

Eat2Goal turns a health goal into a 7-day Indian meal plan and a grocery list, then fills the user's grocery app cart after approval. Mobile-first PWA for Indian users.

## Working rules (always follow)

- Show a short plan (files to create or change, packages to add) and wait for approval before major changes.
- Ask before installing any package or running commands that install, delete or overwrite files. Never install global packages.
- Commit and push only to the current feature branch, and only after the owner says yes to the report and file list. Never commit to or push main, never force push, never rewrite history, never skip hooks. Never create branches, merge, open PRs or deploy; the owner does that.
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
- Nutrition is stored once per 100 g of raw food. Recipes store raw grams per serving. Everything else is computed. `per100g` and `rawGrams` are always raw, never cooked. The cooked weight is `rawGrams x yieldFactor` (on the Food), computed only for display. Nutrition, cost and grocery amounts use raw grams.
- Health details are never sent to the AI and are encrypted at field level.
- The user always confirms before anything is added to a grocery cart. The app may place a Swiggy order only after the user has seen the items, total and address and chosen how to pay (off unless `INSTAMART_CHECKOUT_ENABLED=true`). Payment happens in the UPI app or on Swiggy's page, or in cash. The app never sees or stores payment details.
- Out-of-scope users (under 18, pregnancy, kidney or liver disease, insulin, diabetes, cholesterol, PCOS in version 1) get a doctor message, not a plan.

## Design tokens (Tailwind theme)

primary #17734B · primary-tint #E4F2EA · accent #F08A24 · accent-text #9A4D0A · page #F4F7F3 · card #FFFFFF · line #D5DED7 · ink #14201A · ink-soft #55635B · protein #3BAF7A · carbs #F2C94C · fat #F2994A · success #2E9E5B · warning #E0A100 · danger #C0392B. Font: Plus Jakarta Sans. Cards 16 px radius, pill buttons, one primary button per screen, min touch size 44 px, bottom tab bar (Home, Plan, Grocery, Progress, Profile).

## Build order

1 setup · 2 food data and admin · 3 nutrition engine · 4 goals and login · 5 About you · 6 meal plan · 7 grocery list · 8 buy (links, then Instamart MCP behind `INSTAMART_ENABLED`) · 9 payments · 10 weekly loop and profile. Build only the feature asked for.

## Known issues

- Mobile tests sometimes failed in a full `npm test` run with `Exceeded timeout of 5000 ms` (the first slow render of a file while all workspaces ran at once, mostly when the Android emulator and Expo were also running). `testTimeout: 20000` is now set in `apps/mobile/jest.config.js`. Two later full runs passed, but two earlier runs on a heavily loaded machine still failed (mobile timeouts, and api tests when Mongo started slowly). If it happens again, close the emulator and Expo, rerun, and note which tests failed.
- `jainSafe` on a recipe needs BOTH the hand-set flag on every food AND the name guard in `packages/shared/src/nutrition/jainGuard.ts` (onion, garlic, potato, sweet potato, carrot, beetroot, radish, fresh ginger, turmeric root, yam, arbi, mushroom, brinjal and honey are never Jain-safe). The guard works on food names, so a root vegetable with an unusual name still needs its flag set to `false`. `name` is required in `FoodNutritionSource`.
- Curd together with dal, besan or soya is never Jain-safe (`curdAndPulse.ts`). It is worked out from the food names and category.
- A recipe's `seasonings` list the masala that can hide an allergen (mustard seeds, hing, sesame and spice mixes). `sure: false` still counts as the allergen. `null` means not recorded and counts as gluten, mustard and sesame. Hing counts as gluten.
- For a gluten or mustard allergy, a dish is allowed without hing or whole mustard seeds when that is its only source (`leaveOut.ts`). Screens then say "Make this without hing" and the cooking steps are changed. Atta, rava, mustard oil, ready-made masala mixes, unrecorded masala and steps that cannot be changed with certainty keep the dish blocked. Oats count as gluten unless the food has `certifiedGlutenFree`.
- With an allergy, a week that misses its targets after 3 tries is not saved: the API answers `NO_SAFE_PLAN`.
- Home recipes: `data/realRecipes.json` is made by `npm run import-real-recipes --workspace=@eat2goal/api -- --write`, so change the source or the rules in `realRecipeSides.ts`, not that file. A curry, dal or sabzi is planned with its side as one meal (`pairMeal.ts`); a saved meal keeps its own `sides`. An ingredient with 0 g is optional: it counts for allergies, diet and "I avoid" only. The dal side (30 g toor dal, 3 g oil) is our own amount. Recipes with the same `sameDish` (one with a `source`, one ours) are never both in one week.
- Weekly calories: `balanceWeek.ts` runs once, last, when a new plan is made. It moves portions, then dishes, until the average is within 3% of the target. It never breaks the daily checks, the calorie floor or the budget, so some weeks stay further away. It has a limit on tries, not on time. Swaps and added dishes do not use it.
- New plans are made in a worker thread: `planRunner.ts` (one at a time, 5 may wait, 60 seconds each) runs `makeWeek.ts` from shared, and the route does all reading and saving. `planWorker.ts` may import packages only, or it does not start from source. The waiting line and "one plan per user" count inside one API process, so more than one API server needs a lock in the database.
- Login methods: `PHONE_LOGIN_ENABLED` is off by default, and then production needs `GOOGLE_CLIENT_ID`. `config/providers.ts` decides which outside services run: production never gets the console SMS provider or the keyword goal parser (typed goals then answer `CUSTOM_GOAL_OFF`, and no screen shows them). The apps ask `GET /config` which methods are on, show only those, and never guess. `npm run make-admin` takes an account ID (shown on `/admin` to a user who is not an admin) or a phone number. Host values are in `docs/hosting.md`.
- Body and health answers are encrypted field by field, and so are the target numbers in a plan's `builtWith`. Only `services/profile/profileStore.ts` may use `ProfileModel` (a test checks it): read with `readProfile`, change with `updateProfile`, whose callback can run more than once. `healthVault.ts` holds the key and `SEALED_FIELDS` is the list. A new body or health field goes in that list and in `privacyFacts.ts`. A wrong key or damaged row answers `PROFILE_UNREADABLE`, never an empty profile. Old plain rows still work, and `npm run encrypt-profiles --workspace=@eat2goal/api` (`-- --apply`) encrypts them. Never run an API version from before this on encrypted data: it would see no allergies.
- Own dishes: `OwnDishModel` is read only with the user's id (`services/ownDishes/ownDishStore.ts`). An edit saves a new dish and hides the old one, so a saved plan keeps its meals and groceries. Hidden ones that no plan has are removed. `isOwn` recipes reach the planner code, but `rejectReason` refuses them (`own_dish`) unless `allowOwn`: only the user puts them in a meal, with a portion of 0.5, 1, 1.5 or 2. Home measures are in `ownDishes/homeMeasures.ts`, equal to the USDA weights in `usdaWeights.json`, without our estimates and "close match" foods. So dals are in grams only.
- "Foods I want" (up to 5, encrypted as `wantFoodIds`): `planner/wantedFoods.ts` and `makeWeek.ts`. The week without picks is always made first and is the measure: a week with picked foods is used only when it is as good in budget, calories, macros and soya. It makes up to 8 weeks, so such a plan is slower; the limits in `makeWeek.ts` count tries, not time. Without picks the week is exactly the same as before. Reasons for "did not fit" can show an allergy, so the plan keeps them encrypted (`wantedNotes`). A sealed profile field added later goes in `ADDED_LATER` (`profileStore.ts`), or older encrypted profiles cannot be opened.
- A recipe with `onlyIfPicked` (a food name) is planned only for users who picked that food. `withPickRules` in `plannerContext.ts` sets this for the planner. A food can be picked only when an approved dish with it fits the user. The 6 special home dishes are drafts. Oats Chilla and Avocado Paratha wait for an oil or ghee amount, Homemade Muesli for a coconut flakes weight.
- Drinks (`planner/drinks.ts`): breakfast or snack only, fruit juice at most one glass (248 g) a day, also in own dishes, and never planned by itself. Juice foods have the category `beverage`, never `fruit`, or `addFruit` would plan them. A new juice also goes in `WHOLE_FRUIT_OF_JUICE`. Bread counts as gluten, milk and soya.
- Soya limits for the dietitian are in one place: `SOYA_LIMITS` in `packages/shared/src/planner/soya.ts`.
- `npm run check-recipes --workspace=@eat2goal/api` lists odd recipes and unsure masala from the data files. `update-recipes` brings a database up to date: it only previews unless `-- --apply` is added. `approve-recipes` (`-- --list <file>`) approves only the home recipes on a list, and `restore-backup` (`-- --from <folder>`) puts a backup back. With `--apply` all three show the database name and the number of changes, wait for a typed "yes" and save a backup in `backups/` first (`safeApply.ts`). `measure-plans` compares weeks with and without the home recipes, in memory only (`-- --want "Oats,Tofu"` shows how often picked foods come). `npm run seed` deletes data first, so it is only for a new database: it refuses if there is any user, plan, food at home or grocery item saved by hand (a real price, or not one of our samples). Use `update-recipes` instead. `data/approve-home-dishes.txt` is the list for `approve-recipes`: every home dish except the 16 near-duplicates (`LEFT_OUT.home` in `measurePlans.ts`), which stay draft.
- Check food values against IFCT 2017 before launch. The sample values (raw rice, dals, chana and chicken, and their yield factors) are not verified, so they stay `verified: false`.
- Food prices are on the grocery item and are edited on the admin Prices page (`routes/admin/prices.ts`). A price that is `mock` or has no `priceCheckedAt` is a sample. Age limits and the range (10%, 20%, 30%, our own estimates) are in `grocery/priceCheck.ts`. Packs in ml use the USDA cup weights in `grocery/packUnits.ts`; a food without a source there is priced by weight only. Saved lists link foods by id, never by item name.
- Peel and trim waste is not counted in the grocery list (for example banana, cauliflower, onion), so those amounts will be slightly short.

## Planned features (not built yet)

- AI helper: after code picks the top options, AI may choose between them to make the week feel natural and write one-line reasons. It never changes numbers. If AI fails, the rule-based plan is used.
- Weekly loop: use `weeklyAdjustment` and weigh-ins to update targets for the next plan.
