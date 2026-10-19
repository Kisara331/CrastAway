# Smart Assignment Planner

A solo CS 4800 project that helps college students decide what to work on next.
React + TypeScript + Vite + Tailwind, Express, and PostgreSQL, with Supabase Auth.

The `dev` branch adds private student accounts and an optional OpenAI-powered
Study Assistant. Production remains on `main`.

## Features

- Signup, verified email, login, password recovery, and persistent sessions.
- Private assignment creation, editing, completion, reopening, and deletion.
- Search, course/status filters, progress, deadlines, and workload summaries.
- Existing deterministic priority algorithm and study-budget allocation.
- Opt-in AI advice using only the signed-in student's active assignments.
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
AI advice does not edit assignments, and can be inaccurate. The automatic daily
plan remains available without AI. Old shared records are preserved but not shown
until an operator verifies ownership and explicitly migrates them.
