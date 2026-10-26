# CrastAway frontend

React + TypeScript + Vite + Tailwind. Supabase handles accounts; Express handles
private assignments and AI. Configure `.env` using `.env.example`, then run
`npm ci` and `npm run dev`. See [setup](../docs/SETUP.md) for exact values.

`npm test` checks planner logic; `npm run build` checks TypeScript and production
bundling; `npm run test:e2e` checks account, assignment, and AI browser flows.
Install the test browser first with `npx playwright install chromium`.

The existing planner algorithm remains in `src/planner.ts`. Authentication lives
in `src/auth/`, routes in `src/Root.tsx`, the dashboard in `src/App.tsx`, and the
assignment dialog and AI interface in `src/components/`.

## CrastAway design

`Brand.tsx` provides the original C/forward-motion wordmark and symbol; the same
mark is used in `public/favicon.svg`. `Icon.tsx` supplies lightweight SVG UI
icons. `MomentumCard.tsx` shows actual completed/total assignment counts, not
a daily streak. Its value updates after successful assignment saves.

Shared styling in `src/index.css` uses calm teal/sage colors, keyboard focus
states, and reduced-motion support. Auth, dashboard, assignments, account and
AI planner routes share the identity. AI and rule-based results keep distinct
labels and styling. No external fonts, image downloads, or new dependencies
are required. Internal repository/package names and storage keys remain stable.

Browser coverage checks page titles, favicon loading, real completion feedback,
and viewport overflow at desktop, tablet and mobile sizes, alongside the
existing authentication, CRUD, recovery and AI flows.
