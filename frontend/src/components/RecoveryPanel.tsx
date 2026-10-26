import { useEffect, useState } from "react";
import {
  calendarApi,
  dayLabel,
  durationLabel,
  localDay,
  timeLabel,
} from "../calendar";
import type { Proposal, RecoverySummary, Session } from "../calendar";

export function RecoveryPanel({
  preview,
  close,
  busy,
}: {
  preview: () => void;
  close: () => void;
  busy: boolean;
}) {
  const [analysis, setAnalysis] = useState<{
    summary: RecoverySummary;
    warnings: string[];
  } | null>(null);
  const [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let canceled = false;
    setError("");
    setAnalysis(null);
    calendarApi
      .recovery()
      .then((result) => {
        if (!canceled) setAnalysis(result);
      })
      .catch((e) => {
        if (!canceled) setError(e.message);
      });
    return () => {
      canceled = true;
    };
  }, [retry]);
  return (
    <section className="calendar-preview" aria-label="Recovery Mode">
      <p className="eyebrow">RECOVERY MODE</p>
      <h2>Your workload needs a new plan.</h2>
      <p className="text-sm text-stone-600 mt-3">
        Let’s make the next seven days manageable. Preview changes before
        deciding; your commitments and assignment progress stay under your
        control.
      </p>
      {error && (
        <p className="error-message" role="alert">
          {error}{" "}
          <button className="underline" onClick={() => setRetry((n) => n + 1)}>
            Retry analysis
          </button>
        </p>
      )}
      {!analysis && !error && (
        <p role="status" className="my-3">
          Checking your workload and available study time…
        </p>
      )}
      {analysis && (
        <>
          <p className="my-4">
            You have approximately{" "}
            <strong>{durationLabel(analysis.summary.remainingMinutes)}</strong>{" "}
            of unfinished work and{" "}
            <strong>{durationLabel(analysis.summary.availableMinutes)}</strong>{" "}
            of additional study capacity in the next seven days.
          </p>
          <p className="text-sm text-stone-500">
            Capacity respects sleep, commitments, breaks and daily limits, after
            preserving active sessions. Individual deadlines may leave less time
            for a particular assignment.
          </p>
          {analysis.warnings.map((w) => (
            <p key={w} className="calendar-warning">
              {w}
            </p>
          ))}
        </>
      )}
      <div className="calendar-actions mt-4">
        <button
          className="primary"
          disabled={busy || !analysis}
          onClick={preview}
        >
          Preview Recovery Plan
        </button>
        <button className="secondary" disabled={busy} onClick={close}>
          Keep Current Schedule
        </button>
      </div>
    </section>
  );
}

export function RecoveryChanges({ proposal }: { proposal: Proposal }) {
  const { changes, summary, priorities, timezone } = proposal.data;
  if (!changes || !summary) return null;
  const label = (s: Session) =>
    `${dayLabel(localDay(s.starts_at, timezone))}, ${timeLabel(s.starts_at, timezone)}–${timeLabel(s.ends_at, timezone)}`;
  return (
    <div className="space-y-4 my-4" aria-label="Recovery changes">
      <p>
        Your revised plan prioritizes work that fits before its deadline.{" "}
        {durationLabel(summary.unscheduledMinutes)} remains unscheduled. Active
        sessions and past records stay in place.
      </p>
      <div className="calendar-form-grid">
        <div>
          <h3 className="font-semibold">Added ({changes.added.length})</h3>
          <ul className="calendar-unscheduled">
            {changes.added.map((s, i) => (
              <li key={i}>
                <strong>{s.title}</strong>
                <p>{label(s)}</p>
                <p>{s.reason}</p>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="font-semibold">Removed ({changes.removed.length})</h3>
          <ul className="calendar-unscheduled">
            {changes.removed.map((s) => (
              <li key={s.id}>
                <strong>{s.title}</strong>
                <p>{label(s)}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <h3 className="font-semibold">Rescheduled ({changes.moved.length})</h3>
      <ul className="calendar-unscheduled">
        {changes.moved.map(({ before, after }) => (
          <li key={before.id}>
            <strong>{before.title}</strong>
            <p>Before: {label(before)}</p>
            <p>After: {label(after)}</p>
            <p>{after.reason}</p>
          </li>
        ))}
      </ul>
      <p className="text-sm">
        {changes.unchanged} eligible session(s) already fit and will stay
        unchanged. Removed sessions remain in history as canceled.
      </p>
      <details>
        <summary className="font-semibold cursor-pointer">
          Assignments and deadline feasibility
        </summary>
        <ul className="calendar-unscheduled">
          {priorities?.map((a) => (
            <li key={a.assignmentId}>
              <strong>{a.title}</strong> · Due {dayLabel(a.due)}
              <p>
                {durationLabel(a.remainingMinutes)} remaining ·{" "}
                {durationLabel(a.scheduledMinutes)} in revised sessions ·{" "}
                {durationLabel(a.unscheduledMinutes)} unscheduled
              </p>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
