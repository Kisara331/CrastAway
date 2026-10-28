# CrastAway

**Less procrastination. More progress.**

Previously Smart Assignment Planner. A solo CS 4800 project that helps college students decide what to work on next.
React + TypeScript + Vite + Tailwind, Express, and PostgreSQL, with Supabase Auth.

The `dev` branch adds private student accounts and an optional OpenAI-powered
Study Assistant. Production remains on `main`.

## Features

- Signup, verified email, login, password recovery, and persistent sessions.
- Private assignment creation, editing, completion, reopening, and deletion.
- Search, course/status/urgency/priority filters, progress, deadlines, and live workload summaries.
- Existing deterministic priority algorithm and study-budget allocation.
- Dedicated AI Study Planner with time blocks, breaks, reasons, deadline warnings, and workload tips.
- AI task breakdowns that students can edit and explicitly save as private checklists.
- A clearly labeled rule-based fallback, with breaks included in the time budget.
- First-course/assignment onboarding, desktop sidebar, mobile navigation, and account settings.
- Responsive account pages and dashboard, accessible dialogs, and error feedback.

## Get started

Use Node 22.12+. Follow [Supabase and Render setup](docs/SETUP.md) for environment
variables, email configuration, local startup, and the safe legacy-data migration.
Run `npm ci` separately in `frontend/` and `backend/`; there is no root package.

## Validation

- `backend/`: `npm test` runs validation, authentication, ownership, migration,
  and AI tests without a live database or provider credentials.
- `frontend/`: `npm test` runs planner tests; `npm run build` checks both TypeScript
  projects and builds; `npm run test:e2e` runs browser flows after installing
  Chromium with `npx playwright install chromium`.

See [implementation notes](docs/IMPLEMENTATION.md) for architecture and limitations.
AI drafts do not save themselves, and can be inaccurate. The automatic daily
plan remains available without AI. Old shared records are preserved but not shown
until an operator verifies ownership and explicitly migrates them.

## Project structure

- `frontend/src/auth/`: Supabase sessions and signup/login/recovery forms.
- `frontend/src/App.tsx`: workspace navigation, dashboard and assignment CRUD.
- `frontend/src/components/`: assignment form, dedicated planner, account settings.
- `frontend/src/planner.ts` and `studyPlan.ts`: priority and bounded fallback schedules.
- `backend/src/`: Express routes, token verification, database initialization and provider adapters.
- `backend/migrations/`: repeatable, additive SQL migrations.
- `frontend/e2e/`: browser integration tests; `docs/`: setup and implementation details.
- `.github/workflows/ci.yml`: frontend build/unit/browser tests and backend tests on dev pushes and PRs.

The public-release target is 100 users by November 10, 2026. Real email delivery,
provider quality, and two-account isolation should be verified on staging before inviting students.

## Smart Calendar (opt-in on dev)

The first CrastAway 2.0 increment adds personal commitments, availability, and a deterministic weekly scheduler with explicit preview approval. It stays disabled by default (`CALENDAR_ENABLED=false`); migration 003 runs only when explicitly enabled.

See [calendar architecture, endpoints, limitations and isolated staging checks](docs/CALENDAR.md). Recovery Mode is implemented behind the calendar flag; see [Recovery Mode](docs/RECOVERY.md). Stage 2 early-completion suggestions are implemented; see [Adaptive Scheduling](docs/ADAPTIVE.md). Stage 3 Light/Dark/System themes are available; see [Theme behavior and testing](docs/THEMES.md). Stage 4 My Classes and semester management are implemented behind `CLASSES_ENABLED`; see [schema, API, limitations and isolated staging setup](docs/CLASSES.md).
