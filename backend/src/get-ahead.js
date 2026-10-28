import { generateWeek, sessionInterval } from "./calendar-engine.js";
import { localDate, plusDays, timestamp } from "./calendar-model.js";
const MINUTE = 60000;
const minutes = (s) =>
  (sessionInterval(s).end - sessionInterval(s).start) / MINUTE;

// Temporary removal releases exactly one reservation. Only a successful, whole,
// earlier replacement enters the proposal; otherwise the original stays put.
export function getAheadPlan(context, analysis, now) {
  const zone = context.preferences.timezone,
    from = localDate(now, zone),
    to = plusDays(from, 6);
  const horizon = timestamp(plusDays(to, 1), "00:00", zone);
  const earliest = Math.ceil((now + 5 * MINUTE) / MINUTE) * MINUTE;
  const released = analysis.obsolete.map(sessionInterval);
  if (analysis.timing?.unusedMinutes)
    released.push({
      start: new Date(analysis.timing.actualEnd).getTime(),
      end: new Date(analysis.timing.endsAt).getTime(),
    });
  const windows = [];
  for (const block of released
    .map((b) => ({
      start: Math.max(b.start, earliest),
      end: Math.min(b.end, horizon),
    }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start)) {
    const last = windows.at(-1);
    if (last && block.start <= last.end)
      last.end = Math.max(last.end, block.end);
    else windows.push({ ...block });
  }
  const byId = new Map(
    context.assignments.filter((a) => a.progress < 100).map((a) => [a.id, a]),
  );
  const candidates = analysis.revised.sessions
    .filter(
      (s) =>
        s.status === "planned" &&
        byId.has(s.assignment_id) &&
        sessionInterval(s).start > now &&
        sessionInterval(s).end <= horizon &&
        Number.isInteger(minutes(s)) &&
        minutes(s) > 0 &&
        minutes(s) <= context.preferences.sessionMinutes,
    )
    .sort(
      (a, b) =>
        byId
          .get(a.assignment_id)
          .due.localeCompare(byId.get(b.assignment_id).due) ||
        sessionInterval(a).start - sessionInterval(b).start ||
        a.id.localeCompare(b.id),
    );
  let retained = [...analysis.revised.sessions];
  const moved = [],
    added = [];
  for (const before of candidates) {
    const length = minutes(before),
      old = sessionInterval(before);
    const trial = retained.filter((s) => s.id !== before.id);
    for (const window of windows) {
      if (window.start > old.start - 60 * MINUTE) continue;
      const plan = generateWeek(
        {
          ...context,
          preferences: { ...context.preferences, sessionMinutes: length },
          sessions: trial,
          assignments: [byId.get(before.assignment_id)],
        },
        from,
        now,
        {
          notBefore: window.start,
          notAfter: Math.min(window.end, old.start),
          maxSessions: 1,
          minimumSessionMinutes: length,
        },
      );
      const next = plan.sessions[0];
      if (
        !next ||
        minutes(next) !== length ||
        sessionInterval(next).start > old.start - 60 * MINUTE
      )
        continue;
      const after = {
        ...next,
        reason:
          "Get ahead: move this " +
          length +
          "-minute session earlier into released time. Due " +
          byId.get(before.assignment_id).due +
          ". Same study time; no extra minutes.",
      };
      moved.push({ before, after });
      retained = [
        ...trial,
        { ...after, id: "moved:" + before.id, status: "planned" },
      ];
      break;
    }
  }
  // Keep support for truly unreserved work, but only in the released intervals.
  // Deduct ALL future reservations, even ones now beyond an edited deadline.
  // The generator only deducts valid-before-deadline reservations; adjust its
  // synthetic remaining workload by the others so these cannot become duplicates.
  for (const window of windows) {
    const assignments = context.assignments
      .filter((a) => a.progress < 100)
      .map((a) => {
        const deadline = timestamp(
          plusDays(a.due, 1),
          "00:00",
          zone,
          "earlier",
        );
        const invalidReserved = retained
          .filter(
            (s) =>
              s.assignment_id === a.id &&
              ["planned", "active"].includes(s.status) &&
              sessionInterval(s).end > now &&
              sessionInterval(s).end > deadline,
          )
          .reduce(
            (n, s) =>
              n +
              (sessionInterval(s).end -
                Math.max(now, sessionInterval(s).start)) /
                MINUTE,
            0,
          );
        return {
          ...a,
          hours:
            Math.max(
              0,
              Math.ceil(a.hours * 60 * (1 - a.progress / 100)) -
                invalidReserved,
            ) / 60,
          progress: 0,
        };
      });
    const plan = generateWeek(
      { ...context, assignments, sessions: retained },
      from,
      now,
      { notBefore: window.start, notAfter: window.end },
    );
    added.push(...plan.sessions);
    retained.push(
      ...plan.sessions.map((s, i) => ({
        ...s,
        id: "added:" + window.start + ":" + i,
        status: "planned",
      })),
    );
  }
  return {
    sessions: [...moved.map((m) => m.after), ...added],
    moved,
    added,
    explanation: moved.length
      ? "Get ahead on your work: " +
        moved.length +
        " later session(s) move into released time, with approaching deadlines considered first. Moved sessions keep exactly the same study minutes; untouched sessions stay in place."
      : "No whole later session can safely move at least an hour earlier into released time. Existing sessions stay in place. Only genuinely unreserved work may be added inside released intervals.",
  };
}
