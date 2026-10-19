# Smart Assignment Planner frontend

React + TypeScript + Vite + Tailwind. Supabase handles accounts; Express handles
private assignments and AI. Configure `.env` using `.env.example`, then run
`npm ci` and `npm run dev`. See [setup](../docs/SETUP.md) for exact values.

`npm test` checks planner logic; `npm run build` checks TypeScript and production
bundling; `npm run test:e2e` checks account, assignment, and AI browser flows.
Install the test browser first with `npx playwright install chromium`.

The existing planner algorithm remains in `src/planner.ts`. Authentication lives
in `src/auth/`, routes in `src/Root.tsx`, the dashboard in `src/App.tsx`, and the
assignment dialog and AI interface in `src/components/`.
