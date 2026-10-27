import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  calendarApi,
  dayLabel,
  durationLabel,
  localDay,
  timeLabel,
} from "../calendar";
import type {
  AdaptiveAnalysis,
  AdaptiveTarget,
  Proposal,
  Session,
} from "../calendar";
import { CalendarDialog } from "./CalendarForms";

export const adaptiveAcceptLabel = (action?: string) =>
  action === "start"
    ? "Confirm and Start"
    : action === "free"
      ? "Confirm Free Time"
      : "Apply Revised Schedule";
export function AdaptiveReview({ proposal }: { proposal: Proposal }) {
  const p = proposal.data;
  if (p.mode !== "adaptive") return null;
  const label = (s: Session) =>
    `${dayLabel(localDay(s.starts_at, p.timezone))}, ${timeLabel(s.starts_at, p.timezone)}–${timeLabel(s.ends_at, p.timezone)}`;
  return (
    <section aria-label="Before and after schedule" className="space-y-4 my-4">
      <h3 className="font-semibold">Before and after</h3>
      <p>
        {p.action === "free"
          ? "These unnecessary sessions will be canceled without adding more study."
          : p.action === "start"
            ? "Confirm to start this assignment now. We will recheck your available time before starting the timer."
            : "Get ahead on your work: review later sessions moving into released time in the next seven days."}
      </p>
      {p.explanation && <p className="calendar-guide">{p.explanation}</p>}
      {!!p.changes?.moved.length && (
        <section aria-label="Sessions moving earlier">
          <h4 className="font-semibold">
            Move earlier ({p.changes.moved.length})
          </h4>
          <ul className="space-y-4 mt-3">
            {p.changes.moved.map(({ before, after }) => (
              <li className="calendar-window" key={before.id}>
                <strong>{after.title}</strong>
                <p className="text-sm mt-2">Before: {label(before)}</p>
                <p className="text-sm mt-2">After: {label(after)}</p>
                <p className="text-sm mt-2">
                  {durationLabel(
                    (Date.parse(after.ends_at) - Date.parse(after.starts_at)) /
                      60000,
                  )}{" "}
                  · same study time
                </p>
                <p className="text-sm text-stone-600 mt-2">{after.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="calendar-form-grid">
        <div>
          <h4 className="font-semibold">
            Before · remove ({p.changes?.removed.length || 0})
          </h4>
          <ul className="calendar-unscheduled">
            {p.changes?.removed.map((s) => (
              <li key={s.id}>
                <strong>{s.title}</strong>
                <p>{label(s)}</p>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="font-semibold">
            After · add ({p.changes?.added.length ?? p.sessions.length})
          </h4>
          <ul className="calendar-unscheduled">
            {(p.changes?.added ?? p.sessions).map((s, i) => (
              <li key={i}>
                <strong>{s.title}</strong>
                <p>{label(s)}</p>
                <p>{s.reason}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className="text-sm text-stone-500">
        Only the moves listed above change other accepted sessions. Classes,
        manual commitments and completed session records stay in place. No
        assignment progress changes. You can decline without changing your
        schedule.
      </p>
    </section>
  );
}

export default function AdaptiveScheduling({
  target,
  close,
  applied,
}: {
  target: AdaptiveTarget;
  close: () => void;
  applied: () => void;
}) {
  const [analysis, setAnalysis] = useState<AdaptiveAnalysis | null>(null),
    [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let canceled = false;
    setAnalysis(null);
    setError("");
    calendarApi
      .adaptive(target)
      .then((data) => {
        if (!canceled) setAnalysis(data);
      })
      .catch((e) => {
        if (!canceled) setError(e.message);
      });
    return () => {
      canceled = true;
    };
  }, [target, retry]);
  async function preview(action: "start" | "reorganize" | "free") {
    if (busy || !analysis) return;
    if (action === "free" && analysis.futureSessionCount === 0) {
      close();
      return;
    }
    setBusy(true);
    setError("");
    try {
      setProposal(await calendarApi.adaptivePreview(target, action));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function accept() {
    if (!proposal || busy) return;
    setBusy(true);
    setError("");
    try {
      await calendarApi.accept(proposal.id);
      applied();
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function decline() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (proposal) await calendarApi.cancel(proposal.id);
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <CalendarDialog title="Your time, your choice" close={close} busy={busy}>
      {!analysis && !error && (
        <p role="status">Checking your completed work and available time…</p>
      )}
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      {analysis && !proposal && (
        <>
          <h3 className="text-lg font-semibold">
            {analysis.timing?.unusedMinutes
              ? "Nice work! You finished your session early."
              : analysis.futureSessionCount
                ? "Nice work! You're ahead of schedule."
                : target.sessionId
                  ? "Nice work finishing your session."
                  : "Nice work completing your assignment."}
          </h3>
          <p className="my-3">
            <strong>{analysis.title}</strong>
          </p>
          <p>
            {analysis.futureSessionCount
              ? `${analysis.futureSessionCount} future study session(s), totaling ${durationLabel(analysis.futureMinutes)}, are no longer needed. Nothing has been removed yet.`
              : "There are no unnecessary future sessions to remove."}
          </p>
          {analysis.timing ? (
            <p className="my-3">
              Your recorded session lasted{" "}
              {durationLabel(analysis.timing.elapsedMinutes)} and ended{" "}
              {durationLabel(analysis.timing.unusedMinutes)} before its planned
              end. Breaks and commitments may reduce the time available for
              another task.
            </p>
          ) : (
            <p className="text-sm text-stone-500 my-3">
              No immediate time savings are claimed. To measure an early finish,
              start and finish your session in Calendar.
            </p>
          )}
          {analysis.recommendation && (
            <div className="calendar-window my-4">
              <p className="eyebrow">SUGGESTED NEXT ASSIGNMENT</p>
              <strong>{analysis.recommendation.title}</strong>
              <p className="text-sm mt-2">{analysis.recommendation.reason}</p>
            </div>
          )}
          <p className="text-sm my-3">{analysis.startReason}</p>
          <div className="calendar-actions">
            <button
              className="primary"
              disabled={busy || !analysis.canStart}
              onClick={() => void preview("start")}
            >
              Start Suggested Assignment
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void preview("reorganize")}
            >
              Reorganize My Schedule
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void preview("free")}
            >
              Keep My Free Time
            </button>
          </div>
          <p className="text-xs text-stone-500 mt-3">
            Reorganize can bring later study forward without adding duplicate
            hours. Choosing free time is always okay. If future sessions need
            removal, you’ll review that change before confirming.
          </p>
        </>
      )}
      {proposal && (
        <>
          <AdaptiveReview proposal={proposal} />
          {error && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void preview(proposal.data.action || "reorganize")}
            >
              Refresh Preview
            </button>
          )}
          {proposal.data.warnings.map((w) => (
            <p className="calendar-warning" key={w}>
              {w}
            </p>
          ))}
          {proposal.data.unscheduled.length > 0 && (
            <details>
              <summary>Unscheduled work</summary>
              <ul className="calendar-unscheduled">
                {proposal.data.unscheduled.map((a) => (
                  <li key={a.assignmentId}>
                    {a.title}: {durationLabel(a.minutes)} — {a.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="calendar-actions mt-4">
            <button
              className="primary"
              disabled={
                busy ||
                (!proposal.data.sessions.length &&
                  !proposal.data.cancelIds?.length)
              }
              onClick={() => void accept()}
            >
              {adaptiveAcceptLabel(proposal.data.action)}
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void decline()}
            >
              Keep Current Schedule
            </button>
          </div>
          {!proposal.data.sessions.length &&
            !proposal.data.cancelIds?.length && (
              <p className="my-3">
                No changes are needed or no new study fits. You can keep your
                current schedule.
              </p>
            )}
        </>
      )}
      {!proposal && (
        <button
          className="text-sm underline mt-5"
          disabled={busy}
          onClick={() => setRetry((n) => n + 1)}
        >
          Refresh Suggestion
        </button>
      )}
      <div className="mt-4">
        <Link className="text-sm underline" to="/calendar" onClick={close}>
          View Calendar
        </Link>
      </div>
    </CalendarDialog>
  );
}
