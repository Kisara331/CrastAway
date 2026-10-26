# Recovery Mode — CrastAway 2.0 stage 1

## Scope and integration

Recovery Mode is complete for this increment. It builds on the existing calendar and proposal system rather than replacing them. Stage 2 early-completion suggestions now extend this proposal system; see [Adaptive Scheduling](ADAPTIVE.md). Stage 3 [themes](THEMES.md) are available; Stage 4 [classes/semesters](CLASSES.md) now provide shared scheduling constraints behind their own flag.

The Dashboard links to `/calendar?recovery=1` with **I'm Falling Behind**. Calendar has the same action. Opening it retrieves an analysis without modifying sessions. Marking a session missed/unfinished opens Recovery Mode after the status has saved. The student can **Preview Recovery Plan**, inspect added/removed/rescheduled sessions and deadline feasibility, then **Apply Recovery Plan** or **Keep Current Schedule**. A pending recovery preview survives refresh. The latter action discards the proposal, not the accepted calendar.

## Algorithm and approval

- Analyze the next seven days in the saved time zone. Detect overdue assignments, missed sessions (including those just marked missed before their planned end), elapsed planned sessions from the preceding week, and conflicts between accepted study and protected commitments.
- Reconsider only `planned` sessions wholly inside the requested week whose start remains in the future. Preserve active sessions, past records, canceled/completed/missed records, sessions outside the window, and manual events.
- Call the existing deterministic scheduler with eligible sessions temporarily omitted. It retains sleep, personal time, events, buffers, breaks, daily limits, time zones/DST, unfinished-work estimates, deadline/weight/difficulty prioritization, and partial scheduling when work cannot fit. Future reservations after an assignment's changed deadline no longer hide its workload.
- Calculate additional feasible capacity using a synthetic large workload through the end of the window. This avoids falsely reporting capacity as small merely because there is little actual work. Preserved active sessions consume capacity. This is a conservative scheduling estimate, not a promise that each assignment can fit: individual deadlines are separately enforced and unscheduled minutes are shown.
- Compare revised blocks with the old blocks. Identical assignment/start/end blocks keep their existing UUIDs. Pair remaining blocks for the same assignment as rescheduled; identify the rest as added or removed. A shorter replacement is shown with both before/after times.
- Save the proposal in the existing JSON column, including the exact owner-scoped IDs to cancel. The preview never writes session status or assignment progress.
- Apply with the existing per-user database transaction and context fingerprint. Reject expired, stale, or already-applied previews. Each cancellation also checks that the owned session is still `planned` and starts after the server's current time, so a session that starts while a preview is open cannot be canceled. Cancel old sessions and insert new ones atomically. Failed inserts roll back all cancellations. Concurrent accepts can succeed only once.

Manual commitments and assignment progress are never changed by analysis, generation, approval, or decline. Removed study sessions remain stored as `canceled` history.

## API changes

All routes require the existing verified Supabase token and are registered only when `CALENDAR_ENABLED=true`.

| Method | Endpoint | Behavior |
| --- | --- | --- |
| GET | `/api/calendar/recovery` | Own workload/capacity totals and warnings for the next seven days; no proposal/session mutation |
| POST | `/api/calendar/proposals` | Existing route now accepts `{ "from": "YYYY-MM-DD", "mode": "recovery" }`; omitted mode keeps the ordinary weekly behavior |
| POST | `/api/calendar/proposals/:id/accept` | Existing route atomically applies the stored cancellation list and new sessions after revalidation |
| DELETE | `/api/calendar/proposals/:id` | Existing route discards the pending preview; used by Keep Current Schedule |

Recovery proposal JSON adds `mode`, `cancelIds`, `changes`, `summary`, and `priorities`. `sessions` contains only insertions; `totalMinutes` describes the revised generated plan, including unchanged eligible sessions. The change comparison identifies preserved eligible blocks separately. Existing proposals without these fields still work.

**No migration, dependency, assignment relationship, or authentication changes are required.** Recovery reuses migration 003's tables and the existing feature flag. No startup behavior or environment values were changed. Classes/terms do not exist yet, and existing course strings remain untouched.

## Testing on an isolated staging environment

No deployment is part of this change. Both dev commits include `[skip render]` to avoid automatic Render deployment. No real student database or live Supabase settings were accessed.

For a separately approved staging test, follow `docs/CALENDAR.md` to select an isolated database and test authentication configuration. Use `dev`, install existing dependencies with `npm ci`, and keep `CALENDAR_ENABLED=true` only in that test backend. There is no additional flag or migration to enable. If Calendar is not already enabled, migration 003 runs through the existing opt-in initializer; do not run ad-hoc SQL against production.

1. With test student A, create assignments with conflicting near deadlines and a large workload. Generate and accept an ordinary week.
2. Add a class/work commitment that overlaps one accepted future study session. Mark another eligible session missed. Do not alter assignment progress.
3. Open **I'm Falling Behind** from Dashboard. Check workload, additional capacity, missed/conflict warnings. Choose **Keep Current Schedule** and verify nothing moved.
4. Open it again and **Preview Recovery Plan**. Inspect Added, Removed, Rescheduled (before/after), unchanged counts, unscheduled work and deadline feasibility. Check sleep/work/personal blocks remain intact.
5. Reload before approval; the preview should remain. **Keep Current Schedule** must leave every accepted session as it was. Generate another preview and **Apply Recovery Plan**; only the listed future study sessions should be canceled/replaced. Verify assignment progress is unchanged.
6. Generate a preview and edit an assignment, commitment or availability in another tab. Applying must return a stale-preview error with no partial changes. Check duplicate Apply clicks do not duplicate sessions. A preview also expires after 15 minutes or once a proposed/canceled session starts.
7. Sign in as test student B. A's analysis, sessions and proposals must not appear. Applying or deleting A's proposal UUID must return 404. Missing/invalid tokens must return 401.

Automated tests use disposable PGlite databases and mocked browser services, not staging/production. Run `npm test` in backend; `npm test`, `npm run build`, and `npm run test:e2e` in frontend.

## Limits and remaining stages

Recovery is a seven-day greedy plan, not a global optimizer. Passed deadlines remain unscheduled until the student updates them. Active or outside-window sessions are deliberately preserved, even if a new commitment conflicts with them; warnings explain that they need manual attention. Existing manual events are never moved. Tiny gaps can remain unused because the scheduler favors useful study blocks and reserves review time.

Finishing an assignment already excludes it from new schedules; manually invoking Recovery can propose removing its now-unnecessary future sessions in the current window. Stage 2 now adds completion-triggered suggestions, verified immediate-time calculations and explicit free-time choices, with approval before changes; see [Adaptive Scheduling](ADAPTIVE.md). Stage 3 [themes](THEMES.md) are available; Stage 4 [classes/semesters](CLASSES.md) now provide shared scheduling constraints behind their own flag.

## Validation recorded

38 backend tests and 6 frontend unit tests passed. The complete 11-test Chromium browser suite passed; the three calendar/recovery browser tests also passed after the final UI refinements. TypeScript checks and the Vite production build passed. Recovery preview visuals were inspected. These checks used disposable databases and mocked browser services only.

