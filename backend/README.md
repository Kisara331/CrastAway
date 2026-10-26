# Smart Assignment Planner API

Run `npm ci`, configure `.env` from `.env.example`, and run `npm run dev`.
See [setup and migration](../docs/SETUP.md) before starting against existing data.

## Endpoints

`GET /api/health` is public. Every other `/api` route requires
`Authorization: Bearer <Supabase access token>` from a verified student account.

- `GET /api/assignments`: list the current student's assignments.
- `POST /api/assignments`: create an assignment owned by the verified student.
- `PUT /api/assignments/:id`: edit/complete/reopen an owned assignment.
- `DELETE /api/assignments/:id`: delete an owned assignment.
- `GET /api/assistant/status`: report whether AI credentials are configured.
- `POST /api/assistant`: send `{ question, minutes, today, consent: true }`.
  The server reads this student's active assignments itself and returns `{ answer }`.

Assignment JSON: UUID `id`, `title`, `course`, date-only `due` (YYYY-MM-DD),
`hours`, `difficulty` (1–5), `weight` (0–100), `progress` (integer 0–100).
Create IDs with `crypto.randomUUID()`. Ownership is never accepted from the client.

`npm test` runs PostgreSQL-based isolation/migration tests via PGlite, plus
provider-adapter and validation tests. No live secrets or database are required.

## Structured planning and checklists

- `GET /api/planner/status`: whether the structured provider is configured.
- `POST /api/planner`: body `{ operation: "plan" | "breakdown", minutes,
  sessionMinutes, breakMinutes, goals, today, consent: true, assignmentId? }`.
  Available minutes: 15–480; sessions: 10–120; breaks: 0–30; goals: up to 1500 characters.
  Breakdowns require an active owned assignment ID. Returns
  `{ source: "ai", operation, result }`. See `src/planning.js` for result schemas.
- `GET /api/assignments/:id/subtasks`: get the owned assignment's checklist.
- `PUT /api/assignments/:id/subtasks`: explicitly replace its checklist with an
  array of up to 20 `{ title, minutes, done }` objects; an empty array clears it.

Foreign and legacy IDs return 404. Unknown request fields, invalid numbers,
missing consent and malformed output are rejected. Checklist writes do not
overwrite assignment details or progress. Migration 002 is applied on startup.
