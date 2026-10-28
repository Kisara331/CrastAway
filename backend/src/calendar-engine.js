import { Temporal } from "@js-temporal/polyfill";
import {
  expandEvents,
  interval,
  localDate,
  plusDays,
  timestamp,
} from "./calendar-model.js";

const MINUTE = 60000;
export const overlaps = (a, b) => a.start < b.end && b.start < a.end;
export const sessionInterval = (s) => ({
  start: new Date(s.starts_at).getTime(),
  end: new Date(s.ends_at).getTime(),
});
// Completed sessions retain their planned times for history, but verified actual
// finish times release unused occupancy for subsequent, explicitly approved plans.
export function recordedInterval(s) {
  const planned = sessionInterval(s);
  const start = s.actual_start ? new Date(s.actual_start).getTime() : NaN;
  const end = s.actual_end ? new Date(s.actual_end).getTime() : NaN;
  return ["completed", "missed"].includes(s.status) &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start >= planned.start &&
    start < planned.end &&
    end > start
    ? { start: planned.start, end }
    : null;
}
export const occupiedInterval = (s) =>
  recordedInterval(s) || sessionInterval(s);
export function blockedIntervals(preferences, events, from, to) {
  const p = preferences;
  const blocked = expandEvents(events, from, to, p.timezone);
  for (let date = plusDays(from, -1); date <= to; date = plusDays(date, 1)) {
    blocked.push(interval(date, p.bedtime, p.wakeTime, p.timezone));
    for (const w of p.protectedTime) {
      if (w.days.includes(Temporal.PlainDate.from(date).dayOfWeek))
        blocked.push(interval(date, w.start, w.end, p.timezone));
    }
  }
  return blocked.map((b) => ({
    start: b.start - p.bufferMinutes * MINUTE,
    end: b.end + p.bufferMinutes * MINUTE,
  }));
}

export function generateWeek(
  { preferences: p, events, sessions, assignments },
  from,
  now,
  options = {},
) {
  const to = plusDays(from, 6);
  const blocks = blockedIntervals(p, events, from, to);
  const existing = sessions.filter(
    (s) =>
      ["planned", "active", "completed"].includes(s.status) ||
      (s.status === "missed" && recordedInterval(s)),
  );
  // Reserve a full break around existing sessions; never insert new work into an already accepted break.
  const spacing = Math.max(p.bufferMinutes, p.breakMinutes) * MINUTE;
  blocks.push(
    ...existing.map((s) => {
      const b = occupiedInterval(s);
      return { start: b.start - spacing, end: b.end + spacing };
    }),
  );
  const work = assignments
    .filter((a) => a.progress < 100)
    .map((a) => {
      const deadline = timestamp(
        plusDays(a.due, 1),
        "00:00",
        p.timezone,
        "earlier",
      );
      const remaining = Math.ceil(a.hours * 60 * (1 - a.progress / 100));
      const reserved = existing
        .filter(
          (s) =>
            s.assignment_id === a.id &&
            ["planned", "active"].includes(s.status) &&
            sessionInterval(s).end > now &&
            sessionInterval(s).end <= deadline,
        )
        .reduce(
          (sum, s) =>
            sum +
            (sessionInterval(s).end - Math.max(now, sessionInterval(s).start)) /
              MINUTE,
          0,
        );
      const outstanding = Math.max(0, remaining - reserved);
      return { ...a, deadline, remaining: outstanding, initial: outstanding };
    });
  const proposed = [];
  const warnings = [];
  let count = 0,
    nextAllowed = 0;
  days: for (let date = from; date <= to; date = plusDays(date, 1)) {
    const dayStart = timestamp(date, "00:00", p.timezone),
      dayEnd = timestamp(plusDays(date, 1), "00:00", p.timezone);
    let used = existing.reduce((sum, s) => {
      const b = occupiedInterval(s);
      return (
        sum +
        Math.max(0, Math.min(b.end, dayEnd) - Math.max(b.start, dayStart)) /
          MINUTE
      );
    }, 0);
    const dayWindows = p.windows
      .filter((w) => w.days.includes(Temporal.PlainDate.from(date).dayOfWeek))
      .map((w) => interval(date, w.start, w.end, p.timezone, false))
      .sort((a, b) => a.start - b.start);
    // Union overlapping availability windows to avoid duplicated capacity.
    const merged = [];
    for (const w of dayWindows) {
      if (w.end <= w.start) continue;
      const last = merged.at(-1);
      if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
      else merged.push({ ...w });
    }

    for (const window of merged) {
      let cursor = Math.max(
        window.start,
        options.notBefore ?? Math.ceil((now + 5 * MINUTE) / MINUTE) * MINUTE,
        nextAllowed,
      );
      while (
        cursor < Math.min(window.end, options.notAfter ?? Infinity) &&
        used < p.maxDailyMinutes
      ) {
        const obstruction = blocks.find(
          (b) => b.start <= cursor && b.end > cursor,
        );
        if (obstruction) {
          cursor = obstruction.end;
          continue;
        }
        const nextBlock = blocks
          .filter((b) => b.start > cursor)
          .reduce(
            (end, b) => Math.min(end, b.start),
            Math.min(window.end, options.notAfter ?? Infinity),
          );
        // Urgency dominates; workload pressure, difficulty and grade weight break ties.
        const candidates = work
          .filter((a) => a.remaining > 0 && a.deadline > cursor)
          .sort((a, b) => {
            const score = (x) =>
              100000 / Math.max(60, (x.deadline - now) / MINUTE) +
              (x.remaining / Math.max(15, (x.deadline - cursor) / MINUTE)) *
                100 +
              x.difficulty * 2 +
              x.weight / 10;
            return (
              score(b) - score(a) ||
              a.due.localeCompare(b.due) ||
              a.id.localeCompare(b.id)
            );
          });
        const a = candidates.find(
          (x) =>
            Math.min(nextBlock, x.deadline) - cursor >=
            Math.max(
              options.minimumSessionMinutes || 0,
              Math.min(15, x.remaining),
            ) *
              MINUTE,
        );
        if (!a) {
          cursor = nextBlock;
          if (cursor < window.end) cursor += MINUTE;
          continue;
        }
        const duration = Math.floor(
          Math.min(
            p.sessionMinutes,
            a.remaining,
            p.maxDailyMinutes - used,
            (Math.min(nextBlock, a.deadline) - cursor) / MINUTE,
          ),
        );
        if (
          duration <
          Math.max(
            options.minimumSessionMinutes || 0,
            Math.min(15, a.remaining),
          )
        )
          break;
        const end = cursor + duration * MINUTE;
        proposed.push({
          assignment_id: a.id,
          title: a.title,
          starts_at: new Date(cursor).toISOString(),
          ends_at: new Date(end).toISOString(),
          reason: `Due ${a.due}; ${a.initial} minutes unreserved. Fits your availability and daily limit.`,
        });
        a.remaining -= duration;
        used += duration;
        count++;
        if (proposed.length >= (options.maxSessions ?? Infinity)) break days;
        const pause =
          Math.max(
            p.bufferMinutes,
            count % p.breakEvery === 0 ? p.breakMinutes : 0,
          ) * MINUTE;
        blocks.push({ start: cursor, end: end + pause });
        cursor = end + pause;
        nextAllowed = cursor;
      }
    }
  }
  const unscheduled = work
    .filter((a) => a.remaining > 0)
    .map((a) => ({
      assignmentId: a.id,
      title: a.title,
      minutes: a.remaining,
      reason:
        a.deadline <= now
          ? "Deadline has passed. Update it to schedule more work."
          : "Not enough available time in this seven-day window before the deadline.",
    }));
  if (unscheduled.length)
    warnings.push(
      "Some work cannot fit. Your sleep and commitments have been preserved.",
    );
  if (existing.some((s) => blocksConflict(s, p, events, from, to)))
    warnings.push(
      "An accepted session conflicts with your current commitments. Review or cancel it before generating more study time.",
    );
  if (
    sessions.some((s) => s.status === "planned" && sessionInterval(s).end < now)
  )
    warnings.push(
      "You have past planned sessions. Mark them completed or missed; assignment progress stays under your control.",
    );
  return {
    from,
    to,
    timezone: p.timezone,
    sessions: proposed,
    unscheduled,
    warnings,
    totalMinutes: proposed.reduce(
      (sum, s) => sum + (new Date(s.ends_at) - new Date(s.starts_at)) / MINUTE,
      0,
    ),
    coveredAssignments: new Set(proposed.map((s) => s.assignment_id)).size,
  };
}
function blocksConflict(s, p, events, from, to) {
  const b = occupiedInterval(s);
  return (
    localDate(b.start, p.timezone) >= from &&
    localDate(b.start, p.timezone) <= to &&
    blockedIntervals(p, events, from, to).some((x) => overlaps(b, x))
  );
}
