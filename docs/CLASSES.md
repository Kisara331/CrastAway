# Stage 4 — My Classes and semesters

## Behavior

`CLASSES_ENABLED` is a backend opt-in flag, defaulting to false. The frontend reads `/api/academic/status`; no new frontend flag is needed. `CALENDAR_ENABLED` remains independent. Classes can be managed without Calendar; class meetings become scheduling constraints only when both flags are true. No existing service flags were changed.

My Classes supports semester creation/editing, a saved active semester, viewing previous semesters, archive and restore. Classes have stable UUIDs, semester membership, name/code, optional instructor/description/location, six accessible identifying colors, dates, a named IANA time zone, and up to 14 weekly meeting patterns. An empty meeting list supports asynchronous courses. Class cards and details show linked assignments, due dates, completed work and remaining hours. Selecting the active semester is explicit; viewing a different semester does not change it.

Assignments gain an optional `class_id`. Their existing `course` text remains independent. Selecting a class fills a blank course label from its code but does not replace existing text. Assignment editing can move an assignment between owned classes or unlink it. All assignments, including legacy/unlinked and archived-semester work, remain in the main assignment list. That list supports class filtering and grouped class headings. My Classes offers a review-and-confirm flow for linking up to 100 unlinked assignments at once; a concurrent link causes a 409 rather than silently overwriting it.

Archiving is reversible and never deletes assignments, courses, or completed study history. There are no permanent-delete academic endpoints. Archiving an active semester clears the active selection. Archived semesters/classes stop contributing derived class meetings, including historical meeting occurrences; restore them to view their meeting series again. Accepted study sessions remain unchanged.

## Calendar and scheduling

Class meetings are derived from academic records on each calendar/scheduling request. They are not copied into `calendar_events`, so repeatedly saving meetings creates no stored duplicates. Stable derived IDs combine the class UUID and meeting index. Exact duplicate weekly meetings are rejected. Manually created commitments are separate and are never edited or deduplicated automatically.

Meeting occurrences use the class time zone, clipped to the intersection of class and semester dates. Overnight meetings stop at midnight after the final allowed date. The existing Temporal-based conservative DST boundaries protect both folds and gaps. Expansion includes adjacent local dates to handle different class/calendar time zones. Calendar displays times in its saved display zone; class details show the meeting's original time zone.

The same derived events enter ordinary weekly planning, Recovery Mode and Adaptive Rescheduling. Core scheduling/priority algorithms were not replaced. Academic writes take the existing per-user calendar lock when Calendar is enabled. Proposal fingerprints include the current class commitments: editing a meeting, changing a boundary or archiving a class invalidates stale previews before approval. Accepted study sessions are not moved automatically; review new conflicts in Recovery Mode. Clicking a derived meeting opens its class, rather than the manual-event editor.

## Migration and security

`backend/migrations/004_academics.sql` is additive and repeatable, and runs during normal backend initialization **only when `CLASSES_ENABLED=true`**. It adds:

- `academic_semesters`: user-owned semester metadata in validated JSON.
- `academic_classes`: user-owned class metadata and a composite owner/semester foreign key.
- `academic_accounts`: per-user active semester, protected by a composite owner foreign key.
- Nullable `assignments.class_id`, an owner-scoped composite foreign key, and lookup indexes.

No existing assignment is assigned to a class automatically. Pre-migration records retain their title, course, progress, owner and other values. There are no cascading assignment deletions. Disabling the flag hides academic functionality without dropping its data; older assignment clients that omit `class_id` preserve any existing link.

All endpoints below use the existing Supabase authentication middleware. Each lookup and mutation is scoped to the authenticated user. Guessed foreign semester/class/assignment IDs are rejected. Bulk linking checks every requested assignment before an atomic update. Foreign keys provide an additional ownership check at the database layer. JSON input schemas reject unknown fields and invalid dates, times, time zones and colors. The server creates semester and class UUIDs. Calendar class data is loaded only for the authenticated owner.

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/academic/status` | Authenticated feature availability |
| GET | `/api/academic` | Owned semesters/classes and `activeSemesterId` |
| POST | `/api/academic/semesters` | Create `{name,start,end,archived}` |
| PUT | `/api/academic/semesters/:id` | Replace validated semester fields; archive/restore via `archived` |
| PUT | `/api/academic/active-semester` | Select owned, non-archived semester with `{id}`; `null` clears it |
| POST | `/api/academic/classes` | Create class fields described below |
| PUT | `/api/academic/classes/:id` | Replace class fields; archive/restore via `archived` |
| PUT | `/api/academic/classes/:id/assignments` | Explicit linking: `{assignmentIds: [UUID, ...], confirm: true}` |

Class body: `{semester_id,name,code,instructor,description,location,color,start,end,timezone,meetings,archived}`. Optional text fields use empty strings. `meetings` contains `{days:[1..7],start:"HH:mm",end:"HH:mm"}` (Monday = 1). Colors: sage, teal, blue, plum, amber, rose. Dates use `YYYY-MM-DD`. Create/edit class dates must fit the selected semester. Later semester edits clip existing series without rewriting class metadata.

Existing assignment GET/POST/PUT support optional `class_id` when enabled; `null` unlinks it. Existing calendar GET includes occurrences with `source:"class"`, `classId`, color, location and time zone. Manual occurrence contracts remain compatible. Academic create/update responses are JSON with status 200; missing owned records return 404, validation failures 400, and stale/conflicting operations 409. Academic routes other than status return 404 while disabled.

## Exact isolated staging setup (not executed)

These instructions are for a later, separately approved isolated test environment. Do not use the existing staging or production database or enable flags on existing services.

1. Create a new disposable PostgreSQL database containing no student records, and a separate test Supabase project or existing explicitly test-only authentication project. Create two verified test users in that test auth project. Do not import production accounts or data.
2. Check out `dev` at the Stage 4 commit in an isolated checkout. Run `npm ci` in `backend/` and `frontend/`.
3. In **that isolated backend's environment only**, configure:

   ```dotenv
   DATABASE_URL=postgresql://TEST_USER:TEST_PASSWORD@TEST_HOST:5432/crastaway_stage4_test
   DATABASE_SSL=true
   SUPABASE_URL=https://TEST_PROJECT.supabase.co
   SUPABASE_PUBLISHABLE_KEY=TEST_PUBLIC_PUBLISHABLE_KEY
   CORS_ORIGIN=https://YOUR_ISOLATED_TEST_FRONTEND
   CALENDAR_ENABLED=true
   CLASSES_ENABLED=true
   ```

   For local PostgreSQL without TLS, use `DATABASE_SSL=false`, `PORT=3001` and `CORS_ORIGIN=http://localhost:5173`. Never paste real credentials into Git. AI is optional; leave `OPENAI_API_KEY`/`OPENAI_MODEL` unset to test the existing deterministic fallback.
4. In **that isolated frontend's environment only**, set:

   ```dotenv
   VITE_API_BASE_URL=https://YOUR_ISOLATED_TEST_API
   VITE_SUPABASE_URL=https://TEST_PROJECT.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=TEST_PUBLIC_PUBLISHABLE_KEY
   ```

   For local testing, use `VITE_API_BASE_URL=http://localhost:3001`. Add the isolated frontend origin and its `/reset-password` URL to the test Supabase project's allowed redirect URLs, following the existing authentication setup. Never put a database URL, service-role key or AI key in frontend variables.
5. Start the isolated API using `npm start` from `backend/`. Normal initialization applies existing additive migrations and 004; no manual migration command is required. Run `npm run dev` from `frontend/` for local testing. For an approved future static test build, set frontend variables before `npm run build` and ensure SPA route fallback to `index.html`, including `/classes`. This work did not create or deploy any Render service.
6. Sign in as A. Create Fall and Spring semesters, make Fall active, and add a Monday/Wednesday class. Link legacy assignments only after reviewing the confirmation. Check their original course text, completed work and due dates. Move/unlink one assignment through Edit assignment. Switch semesters, archive/restore, then reload to check persistence.
7. In Calendar, verify one occurrence per meeting, the selected color, display-zone conversion, semester edges and overnight behavior. Generate a week and verify no study overlaps lectures. Change a class after previewing: accepting the old preview must fail without changing accepted sessions. Create a fresh Recovery/adaptive preview and check the revised class constraints before approval.
8. Sign in as B and try A's exact IDs in academic requests, assignment links and bulk linking; expect rejection and no leaked records. Test invalid/missing tokens. Inspect desktop/mobile, keyboard/Escape behavior, and Light/Dark/System. Test Safari/Firefox native controls as automated browser coverage is Chromium.
9. Keep existing service flags unchanged. To stop testing, stop the isolated processes; setting the isolated `CLASSES_ENABLED=false` hides the feature without deleting data. Do not drop tables or unlink assignments as a rollback.

## Validation and limitations

Local validation: **52 backend tests, 9 frontend unit tests, 19 Chromium browser tests**, both TypeScript project checks and production build passed. Backend integration tests use disposable PGlite PostgreSQL instances, including repeated migrations and a pre-migration legacy record. Browser tests mock authentication and API responses. Mobile dark class/detail form screenshots were inspected. No existing database, live-service smoke test or deployment was used.

- Class meetings are weekly series, with no holidays or single-occurrence exceptions yet. Edit the class pattern/date range; do not use manual-event editing on derived meetings.
- Archiving suppresses the whole derived meeting series, while keeping assignments and accepted/completed study sessions. There are no permanent-delete academic actions.
- Existing manual lecture commitments remain separate; remove them yourself only if you decide they duplicate a new class series.
- The active semester provides organization and dashboard context; it does not hide assignments or remove scheduling constraints from other non-archived semesters.
- Limits: 250 semesters and 250 classes per user, 14 meeting patterns per class, 100 assignments per approved bulk link. Archived records still count toward these limits.
- The build retains a non-blocking main-chunk warning (about 501 kB before gzip). No new runtime dependencies were added.

No production deployment has begun. Commits use `[skip render]` and target `dev` only.
