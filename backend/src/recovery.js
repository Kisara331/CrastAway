import {
  generateWeek,
  blockedIntervals,
  overlaps,
  sessionInterval,
} from "./calendar-engine.js";
import { localDate, plusDays, timestamp } from "./calendar-model.js";

const MINUTE = 60000;
const minutes = (s) =>
  (sessionInterval(s).end - sessionInterval(s).start) / MINUTE;
const key = (s) =>
  `${s.assignment_id}:${sessionInterval(s).start}:${sessionInterval(s).end}`;

// Recovery reuses exactly the weekly scheduler's hard constraints. Only future,
// not-yet-started approved sessions in this seven-day window can be replaced.
export function recoveryPlan(context, from, now) {
  const to = plusDays(from, 6),
    zone = context.preferences.timezone;
  const windowStart = timestamp(from, "00:00", zone),
    windowEnd = timestamp(plusDays(to, 1), "00:00", zone);
  const before = context.sessions.filter(
    (s) =>
      s.status === "planned" &&
      sessionInterval(s).start > now &&
      sessionInterval(s).start >= windowStart &&
      sessionInterval(s).end <= windowEnd,
  );
  const candidateIds = new Set(before.map((s) => s.id));
  const retained = context.sessions.filter((s) => !candidateIds.has(s.id));
  const revisedContext = { ...context, sessions: retained };
  const plan = generateWeek(revisedContext, from, now);
  const unmatchedBefore = [...before].sort(
    (a, b) => sessionInterval(a).start - sessionInterval(b).start,
  );
  const inserted = [];
  let unchanged = 0;
  for (const session of plan.sessions) {
    const index = unmatchedBefore.findIndex((old) => key(old) === key(session));
    if (index >= 0) {
      unmatchedBefore.splice(index, 1);
      unchanged++;
    } else inserted.push(session);
  }
  const cancelIds = unmatchedBefore.map((s) => s.id);
  const added = [],
    moved = [];
  for (const session of inserted) {
    const index = unmatchedBefore.findIndex(
      (old) => old.assignment_id === session.assignment_id,
    );
    if (index >= 0)
      moved.push({
        before: unmatchedBefore.splice(index, 1)[0],
        after: session,
      });
    else added.push(session);
  }
  // Capacity is measured with a synthetic workload, so it does not shrink merely
  // because there are few assignments. It still respects breaks and daily caps.
  const capacity = generateWeek(
    {
      ...revisedContext,
      assignments: [
        {
          id: "capacity-only",
          title: "Available study time",
          due: to,
          hours: 1000,
          progress: 0,
          difficulty: 1,
          weight: 0,
        },
      ],
    },
    from,
    now,
  ).totalMinutes;
  const unfinished = context.assignments.filter((a) => a.progress < 100);
  const remainingMinutes = unfinished.reduce(
    (sum, a) => sum + Math.ceil(a.hours * 60 * (1 - a.progress / 100)),
    0,
  );
  const blocked = blockedIntervals(
    context.preferences,
    context.events,
    from,
    to,
  );
  const missed = context.sessions.filter(
    (s) =>
      (s.status === "missed" ||
        (s.status === "planned" && sessionInterval(s).end <= now)) &&
      sessionInterval(s).start >=
        timestamp(plusDays(from, -7), "00:00", zone) &&
      (s.status === "missed" || sessionInterval(s).end <= now),
  );
  const conflicts = context.sessions.filter(
    (s) =>
      ["planned", "active"].includes(s.status) &&
      overlaps(sessionInterval(s), {
        start: Math.max(now, windowStart),
        end: windowEnd,
      }) &&
      blocked.some((b) => overlaps(b, sessionInterval(s))),
  );
  const overdue = unfinished.filter((a) => a.due < localDate(now, zone));
  const warnings = [...plan.warnings];
  if (missed.length)
    warnings.push(
      `${missed.length} missed or elapsed planned session(s) detected. Assignment progress is unchanged.`,
    );
  if (conflicts.length)
    warnings.push(
      `${conflicts.length} accepted session(s) conflict with current commitments. Eligible future sessions are reconsidered; active sessions stay in place.`,
    );
  if (overdue.length)
    warnings.push(
      `${overdue.length} overdue assignment(s) need attention. Update their deadlines before scheduling further work.`,
    );
  return {
    ...plan,
    mode: "recovery",
    sessions: inserted,
    cancelIds,
    changes: { added, removed: unmatchedBefore, moved, unchanged },
    summary: {
      remainingMinutes,
      availableMinutes: capacity,
      newCapacityMinutes: capacity,
      missedCount: missed.length,
      conflictCount: conflicts.length,
      overdueCount: overdue.length,
      unscheduledMinutes: plan.unscheduled.reduce(
        (sum, a) => sum + a.minutes,
        0,
      ),
    },
    priorities: unfinished
      .map((a) => ({
        assignmentId: a.id,
        title: a.title,
        due: a.due,
        remainingMinutes: Math.ceil(a.hours * 60 * (1 - a.progress / 100)),
        scheduledMinutes: plan.sessions
          .filter((s) => s.assignment_id === a.id)
          .reduce((sum, s) => sum + minutes(s), 0),
        unscheduledMinutes:
          plan.unscheduled.find((s) => s.assignmentId === a.id)?.minutes || 0,
      }))
      .sort(
        (a, b) =>
          a.due.localeCompare(b.due) ||
          a.assignmentId.localeCompare(b.assignmentId),
      ),
    warnings,
  };
}
