# Smart Assignment Planner

A solo CS 4800 project that helps students decide what to work on next.
Built with React, TypeScript, Tailwind CSS, and Vite.

## Run locally

Install Node.js 22.12 or newer, then run:

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite (usually http://localhost:5173).

```sh
npm test        # priority, scheduling, and data validation tests
npm run build   # TypeScript check and production build
npm run preview # serve the production build locally
```

## Milestone 1

- Responsive dashboard with active, upcoming, remaining-work, and completed totals.
- Add, edit, delete, complete, and reopen assignments.
- Course labels, due dates, total estimated hours, difficulty, grade weight, and progress.
- Search and course/status filters.
- Local browser persistence with validation and visible storage error handling.
- Deterministic priority ranking and a daily plan bounded by available study hours.
- Accessible native dialog and labeled form controls.

Priority combines calendar-day urgency, grade weight, difficulty, and remaining workload. Completed assignments are excluded from study plans. Overdue assignments receive extra urgency. Due dates use the device's local timezone and are date-only (no submission time). The study plan fills available hours in priority order; it does not guarantee that every deadline is feasible. Displayed time is rounded.

Data is stored only in this browser at `smart-assignment-planner.v1`. Clearing browser data removes assignments; there is no account, cross-device sync, or backup yet. Avoid editing the same planner in multiple tabs because the latest save wins.

## Next milestones

1. Supabase authentication and database, with per-user row-level security.
2. Dedicated course management and study availability.
3. AI-assisted explanations and planning through a server endpoint; API secrets must never be shipped in frontend code.
4. Calendar/Canvas integration as stretch goals.

No Supabase or AI credentials are needed for this milestone. Recommendations are rule-based, not AI-generated.
