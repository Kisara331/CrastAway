# Stage 2 — Early-completion adaptive rescheduling

## Completed behavior

After a successful assignment save transitions progress to 100%, the existing Dashboard/Assignments workspace opens **Your time, your choice**, when Calendar is enabled. It fetches the student's own completed assignment and identifies future `planned` sessions for that assignment. It shows the number and summed scheduled minutes without claiming those minutes are immediately free.

After **Finish Session** saves, Calendar opens the same dialog using the completed session's ID. An actual start and end recorded by the server are required before showing an early-finish claim. A completed session can be reopened with **Review Unused Time**. A future session belonging to a completed assignment offers **Review Freed Study Time**, including after a page refresh.

The three actions are:

- **Start Suggested Assignment**: available only when another unfinished assignment has unreserved work that fits now. It first opens a before/after preview. **Confirm and Start** rechecks the current constraints and the same suggested assignment, shortens the reviewed block for time spent reviewing, and starts one session using a server timestamp. For a verified early-session finish, the replacement cannot extend beyond the original planned end. A required break, an active timer, insufficient time, or fully reserved work disables this action with an explanation and Refresh Suggestion control.
- **Reorganize My Schedule**: preview removal of the completed assignment's unnecessary future sessions and **Get Ahead on My Work** moves into that released time. Existing later sessions for unfinished assignments can move earlier even when their estimated work is fully allocated. Each move shows its original and proposed date/time with identical study minutes. Only genuinely unreserved work can be added, and only inside released intervals. Explicit **Apply Revised Schedule** is required.
- **Keep My Free Time**: when future sessions need removal, show a cancellation-only comparison and require **Confirm Free Time**. No replacement study is created. When there are no unnecessary future sessions, this simply dismisses the suggestion. Choosing **Keep Current Schedule** on a preview deletes only the proposal and leaves accepted sessions unchanged.

Closing the dialog with Close/Escape leaves an already-created preview pending; it can be reviewed from Calendar. It is never applied automatically. There is one pending proposal per user, as in the existing calendar workflow; creating another replaces the previous pending preview.

## Time and constraints

Future released minutes and verified unused session minutes are separate fields. `futureMinutes` sums only future, not-yet-started `planned` sessions belonging to a currently completed assignment. Active, completed, missed, canceled and past planned sessions are not removed by the adaptive flow.

For a completed session, timing is verified only if the stored actual start is inside the original planned interval, actual end is later than actual start, both are valid timestamps, and actual end is not in the server's future. Elapsed minutes use actual end minus actual start. Unused minutes use planned end minus actual end, floored and clamped to zero. A late finish yields zero unused minutes. Missing or invalid timing yields no timing claim. PostgreSQL Date objects retain milliseconds; duration arithmetic uses absolute timestamps across time zones/DST.

Completed sessions retain their original planned start/end and actual timestamps as history. Unfinished sessions with valid recorded work also consume the daily study budget and protect the following break. For subsequent planning, verified actual ends determine occupied time, and the original planned start is conservatively retained for daily-limit accounting. A full configured break/buffer is protected after an existing session. Without valid actual timestamps, the original full planned interval remains occupied. Finishing an assignment alone does not end its active timer: the student must finish that session in Calendar before an immediate-time claim can be made.

The existing deterministic scheduler now accepts internal bounds for a single immediate replacement. It continues to enforce study windows, hard sleep/personal/commitment blocks, activity buffers, breaks, daily limits, remaining workload and deadlines. It prioritizes deadline urgency, workload pressure, difficulty and grade weight. Client bodies cannot set those bounds or supply replacement blocks. Other active timers prevent a new adaptive start. The ordinary Start Session action also rejects overlapping active timers.

## Get Ahead on My Work

The deterministic planner considers later sessions in deadline order, then original start time. It temporarily releases one reservation and asks the existing scheduler for a full-duration earlier replacement. A failed fit leaves the original untouched. Successful replacements become reservations before considering the next move, preventing overlaps and duplicate minutes. Existing classes, manual commitments, sleep, protected time, breaks, study windows, deadlines and daily limits remain hard constraints. Active, completed, missed and historical sessions never become move candidates.

The preview separates **Move earlier**, obsolete-session removals, and genuinely new study. Moving fully allocated work keeps each assignment's planned minutes unchanged; it does not increase its estimated workload or alter progress. Only explicitly approved moves change accepted sessions. **Keep My Free Time** remains cancellation-only and leaves all other assignments' sessions alone. Recovery Mode continues to handle missed or unfinished sessions and broader schedule revisions.

## Approval and ownership

Adaptive proposals use the existing `calendar_proposals.data` JSON, per-user transaction lock, context fingerprint and 15-minute expiry. Source assignment/session IDs are validated against records fetched using the authenticated user ID. Incomplete/reopened assignments and unfinished source sessions are rejected. Guessed cross-account UUIDs return 404. Missing/invalid tokens use the existing authentication rejection.

Accepting a proposal revalidates its source, fingerprint and expiry. Cancellation checks require each stored owned session to remain future and planned. Changes and insertions are atomic; failed inserts roll back cancellations. A repeated/concurrent approval cannot duplicate sessions. For immediate starts, confirmation uses one fresh server timestamp, the same suggested assignment, a duration no longer than the reviewed remaining interval, and all current constraints. Too little time remaining returns 409 without applying changes.

Only explicitly listed future planned sessions are moved by adaptive approval: their originals are canceled and equal-duration replacements inserted atomically. Unlisted accepted sessions, manual classes/work events, protected sleep/personal time, assignments and completed work remain unchanged. Session completion/start do not change assignment progress. Missed or unfinished sessions still open Recovery Mode after the existing status action succeeds.

## API and data changes

**No migration, dependency, new table, environment variable, or assignment schema change.** All behavior remains behind `CALENDAR_ENABLED`; its default is unchanged. Existing services were not enabled or deployed.

| Method | Endpoint | Contract |
| --- | --- | --- |
| GET | `/api/calendar/adaptive?assignmentId=<uuid>` | Analyze a completed owned assignment |
| GET | `/api/calendar/adaptive?sessionId=<uuid>` | Analyze a completed owned session and verified timing |
| POST | `/api/calendar/proposals` | `{ "mode": "adaptive", "action": "start\|reorganize\|free", "target": { "assignmentId": "<uuid>" } }`; alternatively target `sessionId`, never both. The server selects today's date in the saved zone. |
| POST | `/api/calendar/proposals/:id/accept` | Existing approval endpoint; returns accepted status and created session IDs. Adaptive start inserts one active session and records actual start. |
| DELETE | `/api/calendar/proposals/:id` | Existing decline endpoint; no accepted schedule changes |
| PUT | `/api/calendar/sessions/:id` | Existing status route; server-generated timestamps and single-active-timer guard |

Analysis includes `futureMinutes`, `futureSessionCount`, optional verified `timing`, `recommendation`, `canStart`, `readyAt`, and `startReason`. Adaptive proposal JSON adds `mode: adaptive`, `action`, `target`, `completion`, and the existing `cancelIds`/`changes` comparison. Existing ordinary and recovery proposals remain compatible.

## Isolated staging test instructions

No Render deployment, calendar enablement, database operation against staging/production, or live Supabase change was performed. Commits use `[skip render]`. Existing Dark Mode and Classes/Semester Management are preserved.

For a later, separately approved isolated test, use the existing Calendar test setup in `docs/CALENDAR.md`, a test-only PostgreSQL database, test identities, and `CALENDAR_ENABLED=true` only on that test backend. Run `npm ci` in backend/frontend. No additional migration/configuration is needed for Stage 2; do not change existing service flags as part of this work.

1. Student A: create two unfinished assignments and accept scheduled sessions for both. Mark one assignment 100% complete from Dashboard. Confirm that the dialog lists only that assignment's future planned sessions and makes no immediate-time claim.
2. Choose Keep My Free Time. Before confirming, verify nothing was canceled. Choose Keep Current Schedule and verify every accepted session remains unchanged. Reopen Review Freed Study Time from a session in Calendar, preview again, and Confirm Free Time. Verify only the listed obsolete sessions are canceled and no new study is inserted.
3. Repeat with Reorganize My Schedule. Review the before/after list, reload to confirm proposal persistence, and apply. Verify the listed later sessions move earlier only after approval, all unlisted sessions and manual commitments remain in place, and replacement study respects deadlines, sleep, windows, breaks, buffers and daily limits.
4. Start an eligible real test session and finish it before its planned end. Check elapsed/unused minutes against server timestamps. Start Suggested Assignment must remain unavailable during its required break. Refresh after the break; when enough unreserved work/time exists, review and Confirm and Start. Verify one active session with fresh actual start, no overlap, and no end later than the original source-session end.
5. Try accepting after the remaining interval becomes too short, changing a commitment in another tab, or reopening the completed assignment. Verify 409 and no partial changes. Repeated confirmation must not duplicate sessions.
6. Student B: try A's exact assignment, session and proposal UUIDs. Analysis/mutation must return 404; missing or invalid tokens must return 401. B must not see A's recommendations.
7. Mark a session missed/unfinished and confirm Recovery Mode still opens. Verify no session action alters assignment progress.

## Known limitations

- Reorganization moves whole future planned sessions within the next seven calendar days, only into intervals released by this completion and only when at least one hour earlier. It does not split blocks, move blocks longer than the current session-length preference, cascade into newly vacated later slots, or rearrange the whole week. Short gaps can remain free. Start Suggested Assignment still requires unreserved remaining work; Reorganize works with fully allocated assignments.
- All unnecessary future planned sessions for the completed assignment can be removed, including beyond seven days. Those removals are listed, and a warning distinguishes them from the seven-day replacement horizon.
- No actual timer end is inferred from setting assignment progress to 100%. An active session must be explicitly finished to verify immediate unused time. This avoids inventing elapsed/saved minutes.
- A saved preview is not automatically refreshed as time passes. Refresh Suggestion after a break; stale confirmations fail safely. Small gaps below the scheduler's useful minimum may remain free.
- Keep My Free Time does not create permanent protected calendar events. A later explicitly requested/accepted plan may reuse those intervals. Add protected personal time to reserve them for future planning.

## Final local validation

56 backend tests, 12 frontend unit tests, and 21 Chromium browser tests passed. Both TypeScript project checks and the Vite production build passed. Backend integration tests use disposable PGlite instances; browser tests mock authentication and API transport. The new browser regression uses the real backend adaptive planner to generate the reviewed proposal. Mobile dark-mode preview was visually inspected. No live database or deployed-service smoke test was performed.

The regression fixes the clock to Monday, November 2, 2026: completing an eight-hour emergency assignment releases Tuesday. Project already has two hours reserved on Thursday and Homework has one hour reserved on Friday. The proposal moves all three one-hour blocks to Tuesday (09:00, 10:10 and 11:20 UTC), with zero added blocks and unchanged per-assignment totals. The tests assert actual earlier timestamps, not just proposal creation. Preview persistence, explicit approval, cross-account rejection, stale proposals, concurrent/repeated approval and rollback after an injected insert failure are covered.
