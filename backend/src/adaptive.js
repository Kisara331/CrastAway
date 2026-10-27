import { getAheadPlan } from "./get-ahead.js";
import { generateWeek, sessionInterval } from "./calendar-engine.js";
import { localDate, plusDays } from "./calendar-model.js";

const MINUTE = 60000;
const duration = (s) =>
  (sessionInterval(s).end - sessionInterval(s).start) / MINUTE;

export function verifiedTiming(session, now) {
  if (
    !session ||
    session.status !== "completed" ||
    !session.actual_start ||
    !session.actual_end
  )
    return null;
  const start = new Date(session.actual_start).getTime(),
    end = new Date(session.actual_end).getTime();
  const planned = sessionInterval(session);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < planned.start ||
    start >= planned.end ||
    end <= start ||
    end > now
  )
    return null;
  return {
    actualStart: session.actual_start,
    actualEnd: session.actual_end,
    elapsedMinutes: Math.floor((end - start) / MINUTE),
    unusedMinutes: Math.max(0, Math.floor((planned.end - end) / MINUTE)),
    remainingMinutes: Math.max(0, Math.floor((planned.end - now) / MINUTE)),
    endsAt: session.ends_at,
  };
}

export function adaptiveAnalysis(context, target, now) {
  const sourceSession = target.sessionId
    ? context.sessions.find((s) => s.id === target.sessionId)
    : null;
  const assignmentId = target.assignmentId || sourceSession?.assignment_id;
  const assignment = context.assignments.find((a) => a.id === assignmentId);
  // Ownership and valid source states are checked by the route before invoking this helper.
  const obsolete =
    assignment?.progress === 100
      ? context.sessions.filter(
          (s) =>
            s.assignment_id === assignmentId &&
            s.status === "planned" &&
            sessionInterval(s).start > now,
        )
      : [];
  const cancelIds = new Set(obsolete.map((s) => s.id));
  const retained = context.sessions.filter((s) => !cancelIds.has(s.id));
  const revised = { ...context, sessions: retained };
  const timing = verifiedTiming(sourceSession, now);
  const from = localDate(now, context.preferences.timezone);
  const reorganized = generateWeek(revised, from, now);
  const candidates = {
    ...revised,
    assignments: context.assignments.filter((a) => a.id !== assignmentId),
  };
  const ready = generateWeek(candidates, from, now, {
    notBefore: now,
    notAfter: sourceSession
      ? timing
        ? new Date(timing.endsAt).getTime()
        : now
      : Infinity,
    maxSessions: 1,
  });
  const first = ready.sessions[0];
  const canStart = Boolean(
    first &&
    Date.parse(first.starts_at) === now &&
    !context.sessions.some((s) => s.status === "active"),
  );
  const recommendation =
    first ||
    reorganized.sessions.find((s) => s.assignment_id !== assignmentId) ||
    null;
  return {
    target,
    assignmentId,
    title: assignment?.title || sourceSession?.title || "Completed work",
    futureMinutes: Math.floor(
      obsolete.reduce((sum, s) => sum + duration(s), 0),
    ),
    futureSessionCount: obsolete.length,
    timing,
    recommendation,
    canStart,
    readyAt: first?.starts_at || null,
    startReason: canStart
      ? "A session fits now. Review and confirm before starting."
      : sourceSession && !timing
        ? "No verified early-finish interval is available."
        : context.sessions.some((s) => s.status === "active")
          ? "Finish your active session before starting another."
          : "No unreserved study block fits right now. A required break, your commitments, or already-scheduled workload may be using this time.",
    obsolete,
    reorganized,
    revised,
  };
}

export function adaptivePlan(context, target, action, now) {
  const analysis = adaptiveAnalysis(context, target, now);
  const { obsolete, reorganized } = analysis;
  const ahead =
    action === "reorganize" ? getAheadPlan(context, analysis, now) : null;
  let sessions = ahead ? ahead.sessions : [];
  if (action === "start")
    sessions = analysis.canStart ? [analysis.recommendation] : [];
  const plan = {
    ...reorganized,
    mode: "adaptive",
    action,
    target,
    sessions,
    cancelIds: [
      ...obsolete.map((s) => s.id),
      ...(ahead?.moved.map((m) => m.before.id) || []),
    ],
    changes: {
      added: ahead ? ahead.added : sessions,
      removed: obsolete,
      moved: ahead?.moved || [],
      unchanged:
        analysis.revised.sessions.filter((s) => s.status === "planned").length -
        (ahead?.moved.length || 0),
    },
    explanation: ahead?.explanation,
    totalMinutes: sessions.reduce((sum, s) => sum + duration(s), 0),
    coveredAssignments: new Set(sessions.map((s) => s.assignment_id)).size,
    unscheduled: [],
    warnings: [],
    completion: {
      title: analysis.title,
      futureMinutes: analysis.futureMinutes,
      futureSessionCount: analysis.futureSessionCount,
      timing: analysis.timing,
    },
  };
  if (
    obsolete.some(
      (s) =>
        localDate(sessionInterval(s).start, context.preferences.timezone) >
        plusDays(plan.from, 6),
    )
  )
    plan.warnings.push(
      "The removal list includes completed-assignment sessions beyond this week. New study is planned only for the next seven days.",
    );
  return plan;
}
