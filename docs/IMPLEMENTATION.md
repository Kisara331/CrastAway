# Implementation notes

## Current development update (October 21, 2026)

The checkout was clean at `0f10c7c` on dev. `git pull --ff-only origin dev`
succeeded and confirmed it was current before edits. GitHub CLI transport is now
authenticated. The historical inspection below describes the earlier auth release.

The new workspace includes dedicated routes, expanded filtering, progressive
disclosure in the quick-add form, first-course onboarding and account profile
settings. The original assignment model, CRUD behavior and ranking algorithm
remain intact. `studyPlan.ts` adds sessions and breaks within the total budget.

`planning.js` isolates the official OpenAI SDK and defines structured schemas.
`planning-routes.js` checks ownership, consent, quotas and semantic validity
independently of the provider adapter. Migration 002 stores private checklists
inside their assignment rows, so existing ownership predicates protect them.
Generating a breakdown never writes a checklist; saving is a separate explicit
request. The old plain-text assistant endpoint remains for compatibility only.

The new tests cover invalid AI structures/budgets, foreign IDs, task persistence,
provider failures, database errors, bounded fallback plans, onboarding, filters,
account settings and complete browser flows. Screenshots cover desktop, tablet
and mobile. CI now retains failed browser test artifacts.

Current validation: 18 backend tests, 6 frontend unit tests, and 7 Chromium
browser tests passed. The TypeScript/Vite production build passed with lazy
workspace loading. Desktop, 820px tablet, and 390px mobile screenshots were
inspected; viewport overflow checks passed. Real Supabase email delivery,
paid model behavior, and Render staging deployment remain external checks.

## Repository inspection (earlier auth release)

Work is confined to `dev`. Local HEAD and GitHub `dev` were both
`9a164155de7484061067141422119d12b1ed9c0b` before edits. A normal
`git pull --ff-only origin dev` was attempted but the CLI has no GitHub login;
the connected GitHub API independently confirmed the latest remote commit.
No main checkout, merge, or push was performed. The pre-existing untracked
backend lockfile was backed up before dependency installation.

The original React dashboard held assignment CRUD, filtering, form state,
and study-budget state in `App.tsx`. `planner.ts` implements calendar-day
urgency plus weight, difficulty, and remaining work; `buildStudyPlan` fills
the available budget in priority order. Those algorithms remain unchanged.
The deployed frontend already used `VITE_API_BASE_URL` or the local Vite proxy.

The Express API previously exposed shared GET/POST `/api/assignments` and
PUT/DELETE `/api/assignments/:id`, with public GET `/api/health`.
The existing PostgreSQL schema has UUID `id`, text `title`/`course`, DATE `due`,
double precision `hours`/`weight`, integer `difficulty`/`progress`, and
`created_at` timestamp. No password table existed.

## Implementation sequence

1. Keep React/Express/PostgreSQL and preserve planner behavior.
2. Add Supabase email authentication, recovery pages, session management,
   and protected routes. Extract the assignment dialog into a component.
3. Verify tokens at Supabase on each API call and parameterize every record
   operation with the verified UUID. Add nullable legacy ownership safely.
4. Add a responsive account experience and navigation, friendly errors,
   request feedback, and an opt-in server-side AI Study Assistant.
5. Test the migration and two-user isolation with PostgreSQL via PGlite;
   test browser flows with Playwright and mocked external services.
6. Run frontend/backend tests and build; include dev in CI.

## Security and behavior

- Supabase handles passwords, confirmation email, recovery, session persistence,
  and refresh. Browser sessions use the Supabase SDK's standard local storage.
- Express calls the configured project's `/auth/v1/user` endpoint; it never
  trusts a decoded token or a submitted user ID. Unverified and anonymous
  accounts are denied. Authentication outages fail closed with 503.
- All reads/writes include user ownership in SQL. Foreign IDs return the same
  404 as missing IDs. An insert ID conflict returns a generic 409 and never
  claims or overwrites a record. CORS is not an authorization boundary.
- The dashboard is remounted for each user and unmounted on logout. Unscoped
  browser storage from the pre-auth version is no longer loaded or offered to
  every signed-in student. Its data is left intact; see migration instructions.
- New assignments require ownership at the database level. Legacy NULL rows
  remain untouched. Supabase stores identities only; Render PostgreSQL remains
  the assignment database. Authorization is in Express, not Supabase RLS.
- The assistant gets only active records fetched for the verified UUID, never
  client-supplied assignment lists. It makes an actual OpenAI Responses request;
  unavailable/failed AI is clearly reported, not substituted with fake AI text.
- AI has no tools and cannot edit assignments. Input/output are bounded, calls
  time out, and PostgreSQL enforces 20 attempts per user per database calendar
  day across instances (including failed provider calls). Maximum 50 active
  assignments per request. Prompts/responses are not saved by this application;
  OpenAI response storage is disabled, but provider abuse-retention policies
  still apply. Advice is not guaranteed to satisfy every planning constraint.
- No production database, Supabase settings, SMTP, or Render service is changed
  by the automated tests. External authentication and AI responses are mocked.

## CI

The existing workflow validated frontend and backend separately. It now also
runs on `dev`, uses committed lockfiles with `npm ci`, checks both TypeScript
projects explicitly, and runs Chromium browser tests. Existing main workflow
coverage is retained; editing the workflow on dev does not modify main.

## Validation completed

- Backend: 15 tests passed, including PostgreSQL migration/ownership and AI quota tests.
- Frontend: 4 existing planner tests passed.
- Chromium: 6 browser tests passed; desktop and 390px mobile screenshots inspected.
- Both TypeScript projects and the Vite production build passed.
- Backend clean install passed; frontend clean install passed in an isolated directory.
- Frontend and backend npm audits reported zero vulnerabilities.

On this Windows sandbox, native modules held open by a test Vite server prevented
an in-place frontend `npm ci`. Dependencies were restored with `npm install`,
then tests/build passed, and the lockfile was separately checked with a successful
clean `npm ci`. Browser tests were run against the already-started test server
with the same fixture environment to avoid sandbox restrictions on server teardown.
CI uses the standard Playwright-managed server on Linux.

Real Supabase email delivery, Render deployment, and a live paid AI response remain
manual staging checks after the environment variables in SETUP.md are configured.
