# Smart Assignment Planner API

Express API backed by PostgreSQL. The frontend is in `../frontend`.

## Setup
1. Install Node.js 22 or later and create a PostgreSQL database named `smart_assignment_planner` (local or managed).
2. From `backend/`, run `npm install`.
3. Copy `.env.example` to `.env` and update `DATABASE_URL`. Never commit `.env`.
4. Run `npm run dev`. The server creates the `assignments` table on startup.
5. Open http://localhost:3001/api/health to verify database connectivity.

## API
- `GET /api/health` — reports API and database health
- `GET /api/assignments` — fetch all assignments
- `POST /api/assignments` — create a record
- `PUT /api/assignments/:id` — update a record
- `DELETE /api/assignments/:id` — delete a record

Records use the existing frontend schema: `id` (UUID), `title`, `course`, `due` (YYYY-MM-DD), `hours`, `difficulty` (1–5), `weight` (0–100), and `progress` (0–100). Use `crypto.randomUUID()` for new IDs.

Run `npm test` for validation tests. These tests do not require a running database. Live API requests require PostgreSQL.

**MVP note:** This API currently has no authentication. Do not expose it publicly without adding authorization and per-user data separation or otherwise restricting access. The React frontend still uses browser localStorage until the integration step.
