import {
  calendarDensities,
  readCalendarDensity,
  saveCalendarDensity,
} from "../calendar-density";
import type { CalendarDensity } from "../calendar-density";
import TimeGrid, { validSlot } from "./TimeGrid";
import FocusTimer from "./FocusTimer";
import { AdaptiveReview, adaptiveAcceptLabel } from "./AdaptiveScheduling";
import type { AdaptiveTarget } from "../calendar";
import { RecoveryPanel, RecoveryChanges } from "./RecoveryPanel";
import { useEffect, useState, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  addDays,
  calendarApi,
  dayLabel,
  durationLabel,
  localDay,
  timeLabel,
  todayInZone,
  weekday,
} from "../calendar";
import type {
  CalendarData,
  CalendarEvent,
  Occurrence,
  Proposal,
  Session,
} from "../calendar";
import {
  AvailabilityDialog,
  CalendarDialog,
  EventDialog,
} from "./CalendarForms";
import "./calendar.css";

export default function CalendarPage({
  onAdaptive,
}: {
  onAdaptive: (target: AdaptiveTarget) => void;
}) {
  const [density, setDensity] = useState(readCalendarDensity);
  const location = useLocation();
  const [recoveryOpen, setRecoveryOpen] = useState(
    () => new URLSearchParams(location.search).get("recovery") === "1",
  );
  const [anchor, setAnchor] = useState(() =>
    todayInZone(Intl.DateTimeFormat().resolvedOptions().timeZone),
  );
  const navigate = useNavigate();
  const [view, setView] = useState<"day" | "week" | "month">("week");
  const [data, setData] = useState<CalendarData | null>(null),
    [enabled, setEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [availability, setAvailability] = useState(false),
    [editing, setEditing] = useState<{
      event?: CalendarEvent;
      occurrence?: string;
      date?: string;
      startTime?: string;
    } | null>(null);
  const [selected, setSelected] = useState<Session | null>(null),
    [proposal, setProposal] = useState<Proposal | null>(null);
  const [previewSession, setPreviewSession] = useState<Session | null>(null);
  const initializedZone = useRef(false);
  const [retry, setRetry] = useState(0);
  const from =
    view === "month"
      ? addDays(
          anchor.slice(0, 7) + "-01",
          -weekday(anchor.slice(0, 7) + "-01"),
        )
      : view === "week"
        ? addDays(anchor, -((weekday(anchor) + 1) % 7))
        : anchor;
  const count = view === "month" ? 42 : view === "week" ? 7 : 1;
  const to = addDays(from, count - 1),
    zone = data?.preferences.timezone || "UTC";
  const openedLink = useRef("");
  const search = location.search;
  useEffect(() => {
    if (!data || !search || openedLink.current === search) return;
    openedLink.current = search;
    const params = new URLSearchParams(search);
    if (!params.has("session") && !params.has("assignment")) return;
    const target =
      data.sessions.find((s) => s.id === params.get("session")) ||
      data.sessions.find(
        (s) =>
          s.assignment_id === params.get("assignment") && s.status === "active",
      ) ||
      [...data.sessions]
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
        .find(
          (s) =>
            s.assignment_id === params.get("assignment") &&
            s.status === "planned" &&
            Date.parse(s.ends_at) > Date.now(),
        );
    if (target) setSelected(target);
    else
      setNotice(
        "No current study session found for this assignment. Review or generate your schedule to choose a study block.",
      );
  }, [data, search]);
  useEffect(() => {
    if (data)
      setSelected((old) =>
        old ? data.sessions.find((s) => s.id === old.id) || old : null,
      );
  }, [data]);
  async function refresh() {
    const result = await calendarApi.load(from, to);
    setData(result);
    setProposal(result.proposal);
  }
  useEffect(() => {
    let canceled = false;
    setLoading(true);
    setError("");
    calendarApi
      .status()
      .then(async (status) => {
        if (canceled) return;
        setEnabled(status.enabled === true);
        if (!status.enabled) return;
        const result = await calendarApi.load(from, to);
        if (!canceled) {
          if (!initializedZone.current) {
            initializedZone.current = true;
            setAnchor(todayInZone(result.preferences.timezone));
          }
          setData(result);
          setProposal(result.proposal);
          if (result.proposal?.data.mode === "recovery") setRecoveryOpen(false);
        }
      })
      .catch((e) => {
        if (!canceled) setError(e.message);
      })
      .finally(() => {
        if (!canceled) setLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [from, to, retry]);
  async function action(fn: () => Promise<unknown>, message: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
      setNotice(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function preview(mode: "week" | "recovery" = "week") {
    setBusy(true);
    setError("");
    try {
      const today = todayInZone(zone);
      const start = mode === "recovery" || anchor < today ? today : anchor;
      const result = await calendarApi.preview(start, mode);
      setProposal(result);
      setRecoveryOpen(false);
      setAnchor(start);
      setView("week");
      setNotice("Preview ready. Your accepted schedule has not changed.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function move(direction: number) {
    if (view !== "month") setAnchor(addDays(anchor, direction * count));
    else {
      const d = new Date(anchor.slice(0, 7) + "-01T12:00:00Z");
      d.setUTCMonth(d.getUTCMonth() + direction);
      setAnchor(d.toISOString().slice(0, 10));
    }
  }
  const openEvent = (o: Occurrence) =>
    setEditing({
      event: data!.events.find((e) => e.id === o.id),
      occurrence: o.occurrence,
    });
  return (
    <section className="calendar-page">
      <header className="calendar-header">
        <div>
          <p className="eyebrow">MAKE SPACE FOR WHAT MATTERS</p>
          <h1>Your calendar</h1>
          <p className="text-stone-500 mt-2">
            A realistic week, built around your life.
          </p>
        </div>
        {enabled && (
          <div className="calendar-actions">
            <button
              className="secondary"
              disabled={loading || busy}
              onClick={() => setRecoveryOpen(true)}
            >
              I'm Falling Behind
            </button>
            <button
              className="secondary"
              disabled={loading || busy}
              onClick={() => setAvailability(true)}
            >
              My Availability
            </button>
            <button
              className="secondary"
              disabled={loading || busy}
              onClick={() => setEditing({})}
            >
              Add Event
            </button>
            <button
              className="primary"
              disabled={loading || busy}
              onClick={() => void preview()}
            >
              {busy ? "Working…" : "Generate My Week"}
            </button>
          </div>
        )}
      </header>
      {error && (
        <div role="alert" className="error-message">
          {error}{" "}
          <button className="underline" onClick={() => setRetry((r) => r + 1)}>
            Retry loading
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className="success-message">
          {notice}
        </p>
      )}
      {loading && (
        <p role="status" className="panel">
          Loading your calendar…
        </p>
      )}
      {enabled === false && (
        <div className="panel">
          <h2>Calendar is not enabled yet</h2>
          <p className="mt-2">
            Your assignments and AI Study Planner are ready to use. Calendar
            becomes available after the test environment is configured.
          </p>
          <Link className="secondary mt-4" to="/dashboard">
            Back to dashboard
          </Link>
        </div>
      )}
      {enabled && data && (
        <>
          <div className="calendar-guide">
            <div>
              <strong>Your time comes first.</strong>
              <p>
                Review your availability and enter your real commitments. Sleep
                and protected time are never replaced.
              </p>
            </div>
            <span>
              {zone.replaceAll("_", " ")}
              <br />
              {durationLabel(data.preferences.maxDailyMinutes)} daily limit ·{" "}
              {data.preferences.sessionMinutes} min sessions
            </span>
          </div>
          {recoveryOpen && (
            <RecoveryPanel
              busy={busy}
              preview={() => void preview("recovery")}
              close={() => setRecoveryOpen(false)}
            />
          )}
          {proposal && (
            <section className="calendar-preview" aria-label="Schedule preview">
              <div className="calendar-header">
                <div>
                  <p className="eyebrow">
                    {proposal.data.mode === "recovery"
                      ? "RECOVERY PREVIEW · NOT YET APPLIED"
                      : proposal.data.mode === "adaptive"
                        ? "ADAPTIVE PREVIEW · YOUR APPROVAL REQUIRED"
                        : "PREVIEW · NOT YET ACCEPTED"}
                  </p>
                  <h2>
                    {dayLabel(proposal.data.from)} –{" "}
                    {dayLabel(proposal.data.to)}
                  </h2>
                  <p>
                    {durationLabel(proposal.data.totalMinutes)} of planned study
                    time · {proposal.data.coveredAssignments} assignments
                  </p>
                </div>
                <span className="text-sm">
                  {proposal.data.mode === "recovery" ||
                  proposal.data.mode === "adaptive"
                    ? "Review the changes below before applying."
                    : "Existing accepted sessions stay in place."}
                </span>
              </div>
              <p className="text-sm my-3">
                Suggested using your deadlines, workload and available time.
                Your commitments stay protected. Preview expires after 15
                minutes.
              </p>
              <RecoveryChanges proposal={proposal} />
              <AdaptiveReview proposal={proposal} />
              {proposal.data.warnings.map((w) => (
                <p key={w} className="calendar-warning">
                  {w}
                </p>
              ))}
              {proposal.data.unscheduled.length > 0 && (
                <details open>
                  <summary className="font-semibold">Unscheduled work</summary>
                  <ul className="calendar-unscheduled">
                    {proposal.data.unscheduled.map((w) => (
                      <li key={w.assignmentId}>
                        <strong>
                          {w.title} · {durationLabel(w.minutes)}
                        </strong>
                        <p>{w.reason}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <details>
                <summary className="font-semibold cursor-pointer">
                  New or replacement sessions ({proposal.data.sessions.length})
                </summary>
                <ul className="calendar-unscheduled">
                  {proposal.data.sessions.map((s, i) => (
                    <li key={i}>
                      <strong>{s.title}</strong> ·{" "}
                      {dayLabel(localDay(s.starts_at, zone))},{" "}
                      {timeLabel(s.starts_at, zone)}–
                      {timeLabel(s.ends_at, zone)}
                      <p>{s.reason}</p>
                    </li>
                  ))}
                </ul>
              </details>
              {!proposal.data.sessions.length && (
                <p className="my-3">
                  No new study sessions are proposed. Review any removals,
                  unscheduled work and your availability, or keep your current
                  schedule.
                </p>
              )}
              <div className="calendar-actions mt-4">
                <button
                  className="primary"
                  disabled={
                    busy ||
                    (!proposal.data.sessions.length &&
                      !proposal.data.cancelIds?.length)
                  }
                  onClick={() =>
                    void action(
                      () => calendarApi.accept(proposal.id),
                      "Schedule accepted. Your study sessions are saved.",
                    )
                  }
                >
                  {proposal.data.mode === "recovery"
                    ? "Apply Recovery Plan"
                    : proposal.data.mode === "adaptive"
                      ? adaptiveAcceptLabel(proposal.data.action)
                      : "Accept Schedule"}
                </button>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => setAvailability(true)}
                >
                  Adjust Preferences
                </button>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void action(
                      () => calendarApi.cancel(proposal.id),
                      "Preview canceled. Your schedule is unchanged.",
                    )
                  }
                >
                  {proposal.data.mode === "recovery"
                    ? "Keep Current Schedule"
                    : "Cancel Preview"}
                </button>
              </div>
            </section>
          )}
          <div className="calendar-toolbar">
            <div className="calendar-actions">
              <button
                className="secondary"
                aria-label="Previous dates"
                disabled={busy}
                onClick={() => move(-1)}
              >
                ←
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => setAnchor(todayInZone(zone))}
              >
                Today
              </button>
              <button
                className="secondary"
                aria-label="Next dates"
                disabled={busy}
                onClick={() => move(1)}
              >
                →
              </button>
              <strong>
                {view === "month"
                  ? new Date(anchor + "T12:00Z").toLocaleDateString("en-US", {
                      timeZone: "UTC",
                      month: "long",
                      year: "numeric",
                    })
                  : `${dayLabel(from)}${count > 1 ? " – " + dayLabel(to) : ""}`}
              </strong>
            </div>
            {view !== "month" && (
              <label className="calendar-density">
                Density
                <select
                  aria-label="Calendar density"
                  value={density}
                  onChange={(e) => {
                    const value = e.target.value as CalendarDensity;
                    setDensity(value);
                    saveCalendarDensity(value);
                  }}
                >
                  {Object.keys(calendarDensities).map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
            )}
            <div className="calendar-view" aria-label="Calendar view">
              {(["day", "week", "month"] as const).map((v) => (
                <button
                  key={v}
                  disabled={busy}
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                >
                  {v[0].toUpperCase() + v.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="calendar-legend">
            {[
              ["classes", "Classes"],
              ["study", "Study"],
              ["work", "Work"],
              ["personal", "Personal"],
              ["protected", "Protected time / breaks"],
              ["deadline", "Deadlines"],
            ].map(([tone, label]) => (
              <span key={tone} className={"legend-tone tone-" + tone}>
                <i />
                {label}
              </span>
            ))}
            <span>▱ Dashed = preview</span>
          </div>
          {view !== "month" ? (
            <TimeGrid
              hourPixels={calendarDensities[density]}
              data={data}
              proposal={proposal}
              from={from}
              count={count}
              busy={busy || loading}
              openEvent={(o) =>
                o.source === "class"
                  ? navigate("/classes?class=" + o.classId)
                  : openEvent(o)
              }
              openSession={setSelected}
              openPreview={setPreviewSession}
              create={(date, startTime) => {
                const [hour, minute] = startTime.split(":").map(Number);
                if (!validSlot(date, hour * 60 + minute, zone)) {
                  setNotice(
                    "This local time is skipped or repeated by a clock change. Choose another slot or use Add Event to review the time explicitly.",
                  );
                  return;
                }
                setEditing({ date, startTime });
              }}
            />
          ) : (
            <div
              className={`calendar-grid calendar-${view}`}
              aria-label={`${view} calendar`}
            >
              {Array.from({ length: count }, (_, i) => addDays(from, i)).map(
                (date) => {
                  const events = data.occurrences.filter(
                    (o) =>
                      localDay(o.start, zone) <= date &&
                      localDay(o.end - 1, zone) >= date,
                  );
                  const sessions = data.sessions.filter(
                    (s) =>
                      s.status !== "canceled" &&
                      localDay(s.starts_at, zone) <= date &&
                      localDay(new Date(s.ends_at).getTime() - 1, zone) >= date,
                  );
                  const drafts = (proposal?.data.sessions || []).filter(
                    (s) => localDay(s.starts_at, zone) === date,
                  );
                  const due = data.assignments.filter(
                    (a) => a.due === date && a.progress < 100,
                  );
                  const blocks = [
                    ...events.map((e) => ({
                      start: e.start,
                      key: "e" + e.id + e.occurrence,
                      node: (
                        <button
                          className={`calendar-block event-${e.category} ${e.source === "class" ? "class-color-" + e.color : ""}`}
                          onClick={() => {
                            if (e.source === "class")
                              navigate("/classes?class=" + e.classId);
                            else openEvent(e);
                          }}
                        >
                          <small className="sr-only">
                            {e.source === "class"
                              ? "My Classes · view class"
                              : "Manual · " + e.category}
                          </small>
                          <strong>{e.title}</strong>
                          <span>
                            {timeLabel(e.start, zone)}–{timeLabel(e.end, zone)}
                            {localDay(e.end - 1, zone) !==
                            localDay(e.start, zone)
                              ? " (+1 day)"
                              : ""}
                          </span>
                        </button>
                      ),
                    })),
                    ...sessions.map((s) => ({
                      start: new Date(s.starts_at).getTime(),
                      key: s.id,
                      node: (
                        <button
                          className="calendar-block calendar-study"
                          onClick={() => setSelected(s)}
                        >
                          <small
                            className={
                              s.status === "active" ||
                              proposal?.data.cancelIds?.includes(s.id)
                                ? ""
                                : "sr-only"
                            }
                          >
                            {proposal?.data.cancelIds?.includes(s.id)
                              ? "Will be canceled if approved"
                              : `Accepted study · ${s.status}`}
                          </small>
                          <strong>{s.title}</strong>
                          <span>
                            {timeLabel(s.starts_at, zone)}–
                            {timeLabel(s.ends_at, zone)}
                          </span>
                          {!data.assignments.some(
                            (a) => a.id === s.assignment_id && a.progress < 100,
                          ) && (
                            <em>
                              Assignment finished or removed · review session
                            </em>
                          )}
                        </button>
                      ),
                    })),
                    ...drafts.map((s, n) => ({
                      start: new Date(s.starts_at).getTime(),
                      key: "p" + n,
                      node: (
                        <div className="calendar-block calendar-draft">
                          <small>Proposed study</small>
                          <strong>{s.title}</strong>
                          <span>
                            {timeLabel(s.starts_at, zone)}–
                            {timeLabel(s.ends_at, zone)}
                          </span>
                        </div>
                      ),
                    })),
                  ].sort((a, b) => a.start - b.start);
                  return (
                    <section
                      className={`calendar-day-cell ${!blocks.length && !due.length ? "calendar-empty-day" : ""} ${date === todayInZone(zone) ? "is-today" : ""}`}
                      key={date}
                      aria-label={dayLabel(date)}
                    >
                      <h3>
                        {dayLabel(date)}
                        {date === todayInZone(zone) && <span>Today</span>}
                      </h3>
                      {due.map((a) => (
                        <Link
                          key={a.id}
                          to="/assignments"
                          className="calendar-due"
                        >
                          ◆ Due: {a.title}
                        </Link>
                      ))}
                      {blocks.map((b) => (
                        <div key={b.key}>{b.node}</div>
                      ))}
                      {!blocks.length && !due.length && (
                        <p className="calendar-empty">No scheduled events</p>
                      )}
                    </section>
                  );
                },
              )}
              <p className="calendar-mobile-empty">
                No scheduled events in this month.
              </p>
            </div>
          )}
          <p className="text-xs text-stone-500 mt-3">
            Times use {zone}. Date-only deadlines end at midnight in this time
            zone. Blank calendar space can still be protected sleep or personal
            time.
          </p>
        </>
      )}
      {availability && data && (
        <AvailabilityDialog
          preferences={data.preferences}
          close={() => setAvailability(false)}
          saved={refresh}
        />
      )}
      {editing && (
        <EventDialog
          {...editing}
          date={editing.date || anchor}
          timezone={zone}
          close={() => setEditing(null)}
          saved={async () => {
            await refresh();
            setNotice("Calendar event saved.");
          }}
        />
      )}
      {previewSession && (
        <CalendarDialog
          title={"Preview · " + previewSession.title}
          close={() => setPreviewSession(null)}
        >
          <p>
            {dayLabel(localDay(previewSession.starts_at, zone))} ·{" "}
            {timeLabel(previewSession.starts_at, zone)}–
            {timeLabel(previewSession.ends_at, zone)}
          </p>
          <p className="my-4">{previewSession.reason}</p>
          <p>
            Review and accept or cancel the full schedule in Schedule preview.
          </p>
        </CalendarDialog>
      )}
      {selected && (
        <CalendarDialog title={selected.title} close={() => setSelected(null)}>
          <p>
            {dayLabel(localDay(selected.starts_at, zone))} ·{" "}
            {timeLabel(selected.starts_at, zone)}–
            {timeLabel(selected.ends_at, zone)} ({zone})
          </p>
          <p className="my-4">Accepted study · {selected.status}</p>
          {selected.status === "active" && <FocusTimer session={selected} />}
          <details className="text-sm text-stone-600 my-3">
            <summary>Session details</summary>
            <p>{selected.reason}</p>
          </details>
          <p className="text-sm text-stone-500 my-4">
            Session actions never change assignment progress. Update progress on
            the Assignments page. A missed session leaves that work available to
            the next weekly plan.
          </p>
          {error && (
            <p role="alert" className="error-message">
              {error}
            </p>
          )}
          <div className="calendar-actions">
            {selected.status === "completed" && (
              <button
                className="secondary"
                onClick={() => {
                  onAdaptive({ sessionId: selected.id });
                  setSelected(null);
                }}
              >
                Review Unused Time
              </button>
            )}
            {selected.status === "planned" &&
              data?.assignments.some(
                (a) => a.id === selected.assignment_id && a.progress === 100,
              ) && (
                <button
                  className="primary"
                  onClick={() => {
                    onAdaptive({ assignmentId: selected.assignment_id });
                    setSelected(null);
                  }}
                >
                  Review Freed Study Time
                </button>
              )}
            {(selected.status === "planned" ||
              selected.status === "active") && (
              <>
                {selected.status === "planned" &&
                  Date.now() >= new Date(selected.starts_at).getTime() &&
                  Date.now() < new Date(selected.ends_at).getTime() && (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await calendarApi.session(selected.id, "active");
                          setSelected({
                            ...selected,
                            status: "active",
                            actual_start: undefined,
                          });
                        }, "Session started. Your start time was recorded.")
                      }
                    >
                      Start Session
                    </button>
                  )}
                {selected.status === "active" && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      void action(async () => {
                        await calendarApi.session(selected.id, "completed");
                        onAdaptive({ sessionId: selected.id });
                        setSelected(null);
                      }, "Session completed. Remember to update your assignment progress.")
                    }
                  >
                    Finish Session
                  </button>
                )}
                {Date.now() >= new Date(selected.starts_at).getTime() && (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void action(async () => {
                        await calendarApi.session(selected.id, "missed");
                        setRecoveryOpen(true);
                        setSelected(null);
                      }, "Session marked missed. Recovery Mode can help you find another study window.")
                    }
                  >
                    {selected.status === "active"
                      ? "Mark Unfinished"
                      : "Mark Missed"}
                  </button>
                )}
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Cancel this accepted study session?"))
                      void action(async () => {
                        await calendarApi.session(selected.id, "canceled");
                        setSelected(null);
                      }, "Study session canceled.");
                  }}
                >
                  Cancel Session
                </button>
              </>
            )}
          </div>
        </CalendarDialog>
      )}
    </section>
  );
}
