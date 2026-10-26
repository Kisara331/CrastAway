# Smart Calendar: first CrastAway 2.0 increment

This increment completes the manual Smart Calendar and deterministic weekly scheduler. **Recovery Mode is now available; see [Recovery Mode](RECOVERY.md). Stage 2 early-completion suggestions are available; see [Adaptive Scheduling](ADAPTIVE.md).** Existing authentication, assignments, and AI Study Planner remain unchanged. Calendar scheduling does not call OpenAI or consume its quota.

## Deployment and data safety

`CALENDAR_ENABLED` defaults to false. With it disabled, startup does **not** apply migration 003, the navigation hides Calendar, and only the authenticated `/api/calendar/status` endpoint is registered. A direct Calendar URL explains that it is unavailable. Existing migrations 001 and 002 keep their existing startup behavior.

Migration `backend/migrations/003_calendar.sql` is additive and repeatable. It creates:

- `calendar_accounts`: authenticated user ID and availability JSON; its row also serializes calendar mutations.
- `calendar_events`: user-owned manual events, weekly recurrence rules, and occurrence exceptions.
- `calendar_sessions`: accepted study blocks, owner, assignment reference, title snapshot, reason, status, optional actual start/end.
- `calendar_proposals`: server-generated proposal, owner, context fingerprint, expiry, acceptance marker.

Existing assignments/accounts are not changed or assigned new owners. There are no cascading deletes. Historical session titles survive assignment deletion. All calendar queries and mutations bind the authenticated Supabase user ID; request bodies cannot choose another owner. The private Render PostgreSQL database remains the assignment/calendar store; Supabase remains authentication only.

The feature was tested only with disposable in-memory PGlite databases and mocked browser services. No production/staging data, Supabase configuration, or Render services were accessed or modified. Dev commits use `[skip render]`, which [Render documents as an auto-deploy skip phrase](https://render.com/docs/deploys#skipping-an-auto-deploy). Do not manually deploy as part of this change.

## Calendar and availability

Daily, weekly (default), and monthly views include previous/next/Today controls, due-date links, color-coded manual commitments, accepted study, and dashed proposed study. Small screens use an agenda. Dialogs support keyboard navigation and Escape.

Manual events support classes, work, personal, exercise, meals, and other. An end time earlier than the start crosses midnight. Equal times are rejected. Weekly repeats have selected weekdays and an optional inclusive end date. Recurrence uses wall-clock time in the student's configured zone. Editing/deleting an occurrence writes an exception keyed by its original local date; the series and unrelated occurrences stay intact. Entire-series edits retain existing exceptions. Date changes for one occurrence are intentionally unsupported: delete that occurrence and create a new event instead.

Editable defaults: UTC time zone, sleep 23:00–07:00, study windows 09:00–21:00 every day, daily limit 180 minutes, 45-minute sessions, a 10-minute break after every session, and 5-minute activity buffers. Use “My Availability” to select the device's zone, add weekday windows and protected personal time, and change limits. Study windows end on the same day; split overnight study availability into two windows. Protected sleep/personal time and manual events can cross midnight. Blank space on the calendar is not necessarily available time.

Changing availability or commitments does not silently move an accepted session. A new preview warns about accepted sessions that conflict with current commitments. Review/cancel those sessions explicitly before generating a replacement plan.

## Scheduling algorithm

1. Load only the authenticated student's assignments, events, availability, and accepted sessions.
2. Expand weekly recurrence and occurrence exceptions for the seven-day planning window, including the previous day's overnight commitments.
3. Convert local times with `@js-temporal/polyfill` (new backend dependency). Block both occurrences of ambiguous fall-back times; conservatively shrink study windows in daylight-saving gaps. All duration arithmetic uses elapsed minutes.
4. Protect sleep, personal time, manual events and buffers. Reserve existing planned/active/completed sessions and a full break around them. Existing session time counts toward the daily limit, including portions across midnight.
5. Calculate estimated remaining minutes as `ceil(hours * 60 * (1 - progress/100))`, subtracting future uncompleted reserved time, including the remaining part of active sessions. Recorded study does not automatically change progress estimates.
6. Walk merged, non-overlapping study windows chronologically. Rank unfinished work using deadline urgency, workload pressure, difficulty and grade weight, then choose work feasible in the current slot. Never allocate after the deadline, during protected intervals, or beyond daily limits. Keep session duration within the preference, with shorter final blocks permitted. Break frequency carries across midnight.
7. Leave at least five minutes from generation to the first proposed session for review. Generate the feasible portion and itemize unscheduled minutes and passed deadlines. A date-only due date ends at the next local midnight.
8. Persist the preview separately. Accept only by proposal ID, never client-submitted blocks. Under a per-user transaction lock, compare a SHA-256 fingerprint of assignments, events, preferences and sessions; lock assignment rows while accepting. Expired (15 minutes), stale, already-accepted, or started previews are rejected with 409. All session inserts and proposal acceptance commit atomically. Cancel deletes only the pending proposal.

This is a deterministic greedy scheduler, not a global optimization solver. It may leave time unused when less than a minimum useful 15-minute block fits (except smaller final workload). It prioritizes feasible work without sacrificing hard constraints. Generate My Week starts on the selected day, or today if viewing the past, and covers seven days; the calendar itself groups weeks Monday–Sunday. The full preview list covers all seven proposed days even when the visible calendar week differs.

## API endpoints

Every endpoint below requires the existing verified Supabase bearer token.

| Method | Path under `/api/calendar` | Purpose |
| --- | --- | --- |
| GET | `/status` | `{ enabled }`; available even when disabled |
| GET | `?from=YYYY-MM-DD&to=YYYY-MM-DD` | Own preferences, event series, expanded occurrences, sessions, due dates, latest unexpired pending proposal; max 43 days |
| PUT | `/preferences` | Validate and save own availability |
| POST | `/events` | Create manual event; server chooses UUID |
| PUT / DELETE | `/events/:id` | Change/remove own event series |
| PUT / DELETE | `/events/:id?occurrence=YYYY-MM-DD` | Change/remove only one occurrence |
| POST | `/proposals` | Generate and persist preview with `{ from }`; starts today to 90 days ahead |
| POST | `/proposals/:id/accept` | Atomically accept unchanged, unexpired own preview |
| DELETE | `/proposals/:id` | Cancel own pending preview |
| PUT | `/sessions/:id` | Explicit `{ status }` transition for own accepted session |

Event bodies: `title, category, date, start, end, repeatDays` (ISO weekdays 1–7), `until` (date or null). Availability bodies: `timezone, bedtime, wakeTime, windows, protectedTime, maxDailyMinutes, sessionMinutes, breakMinutes, breakEvery, bufferMinutes`. Each window has `days, start, end`. Input is bounded: 250 event series, 500 exceptions per series, 21 windows of each kind, 500 assignments for generation, and the existing 16 KB body limit. Only one pending proposal is retained per account; accepted proposals remain as history.

## Completion and current limitations

Accepted sessions can be started during their planned interval; start time is recorded by the server. An active session can be finished or marked unfinished; actual end is recorded. Planned sessions can be marked missed after their start. Planned/active sessions can be canceled explicitly. These actions never mark an assignment complete or change its progress.

Marking an assignment 100% complete prevents it appearing in new generated schedules. Existing sessions are labeled for review when their assignment is completed or removed. They are **not automatically canceled or redistributed**. No “minutes saved” claims or immediate alternative-task suggestions are made in this increment. Recovery now supports explicit before/after comparison and approval. Automatic completion proposals and “Keep My Free Time” remain follow-up work.

Other limits: no drag/drop, calendar-provider sync, nonweekly recurrence, per-event zones, or automatic workload learning. Historical proposals/sessions are retained; no automatic retention job is included. Existing accepted-session conflicts are advisory and require explicit cancellation. This release does not send assignment text to an additional AI service.

## Local and later staging verification

No deployment is performed by this work. For a later, explicitly approved staging test:

1. Confirm `dev` and select an isolated test PostgreSQL database containing no real student records. Do not reuse the production database URL or an automatically copied Render preview connection string.
2. Install backend/frontend dependencies with `npm ci`. In the **test backend only**, set its test `DATABASE_URL`, existing test Supabase URL/public key and CORS origin, and `CALENDAR_ENABLED=true`. Calendar does not need a new secret or OpenAI setting. Do not change production variables or Supabase settings.
3. Start the test backend normally. Migration 003 runs through the normal initializer. Do not run ad-hoc migration SQL against production/staging. Point the test frontend at that backend using its existing API-base setting. No new frontend environment variable is required.
4. Sign in as test student A. Set the correct zone and realistic sleep/study windows. Add a weekly lecture, an overnight shift, and protected personal time. Change one lecture occurrence; verify the other occurrences remain. Check day/week/month and a narrow mobile viewport.
5. Create unfinished assignments with different deadlines and an intentionally overloaded estimate. Generate My Week, inspect all proposed sessions and unscheduled minutes, reload to confirm the preview persists, and Cancel. Verify no accepted study was added. Generate again and Accept; reload and verify the sessions persist.
6. Generate another preview, then change an assignment or commitment before accepting. Verify 409 and no inserted sessions. Test an expired preview. Start/finish or mark an eligible session missed; verify assignment progress is unchanged.
7. Sign in as student B. Verify A's events, preferences, sessions and proposals are absent. Use A's exact UUIDs with B's token to verify mutations return 404. Invalid/missing tokens must return 401.
8. Keep the feature disabled on existing services until a separate deployment decision. Setting the flag back to false hides routes/UI without deleting stored calendar data.

Automated commands (no real account/database required): backend `npm test`; frontend `npm test -- --run`, `npm run build`, `npm run test:e2e`. Backend integration tests create their own PGlite instances; browser tests mock Supabase and API responses. This does not replace a later isolated staging smoke test.

## Validation recorded for this increment

Local validation: 33 backend tests, 6 frontend unit tests, 10 Chromium browser tests, TypeScript checks and Vite production build passed. Coverage includes two-account ownership, invalid tokens, recurrence exceptions, overnight sleep, DST folds/gaps, daily limits, breaks across midnight, reserved active workload, stale/expired approval, transaction rollback, concurrent acceptance, and existing auth/assignment/AI flows. Desktop and mobile calendar screenshots were inspected. No staging smoke test or deployment was performed.

