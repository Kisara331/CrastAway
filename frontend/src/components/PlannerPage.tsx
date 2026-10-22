import Icon from "./Icon";
import { useEffect, useRef, useState } from "react";
import type { Assignment } from "../planner";
import { request } from "../api";
import { fallbackPlan } from "../studyPlan";
import type { StudyPlan, Subtask } from "../studyPlan";

export default function PlannerPage({
  assignments,
  disabled,
}: {
  assignments: Assignment[];
  disabled: boolean;
}) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [minutes, setMinutes] = useState(120),
    [session, setSession] = useState(25),
    [breaks, setBreaks] = useState(5);
  const [goals, setGoals] = useState(""),
    [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [plan, setPlan] = useState<StudyPlan | null>(null);
  const [selected, setSelected] = useState(""),
    [tasks, setTasks] = useState<Subtask[]>([]);
  const [taskLoading, setTaskLoading] = useState(false),
    [loadFailed, setLoadFailed] = useState(false),
    [taskError, setTaskError] = useState("");
  const [advice, setAdvice] = useState(""),
    [notice, setNotice] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    let live = true;
    request<{ available: boolean }>("/planner/status")
      .then((r) => {
        if (live) setAvailable(r.available);
      })
      .catch(() => {
        if (live) setAvailable(false);
      });
    return () => {
      live = false;
      generation.current++;
    };
  }, []);
  useEffect(() => {
    setPlan(null);
  }, [assignments, minutes, session, breaks, goals]);
  useEffect(() => {
    let live = true;
    setTasks([]);
    setAdvice("");
    setNotice("");
    setTaskError("");
    setLoadFailed(false);
    if (!selected) return;
    setTaskLoading(true);
    request<Subtask[]>("/assignments/" + selected + "/subtasks")
      .then((t) => {
        if (live) setTasks(t);
      })
      .catch((e) => {
        if (live) {
          setTaskError(e.message);
          setLoadFailed(true);
        }
      })
      .finally(() => {
        if (live) setTaskLoading(false);
      });
    return () => {
      live = false;
    };
  }, [selected]);
  const valid =
    Number.isInteger(minutes) &&
    minutes >= 15 &&
    minutes <= 480 &&
    Number.isInteger(session) &&
    session >= 10 &&
    session <= 120 &&
    Number.isInteger(breaks) &&
    breaks >= 0 &&
    breaks <= 30;
  const fallback = fallbackPlan(
    assignments,
    valid ? minutes : 0,
    session,
    breaks,
  );
  const displayed = plan || fallback;
  async function generate(operation: "plan" | "breakdown") {
    if (busy || !valid || !consent) return;
    setBusy(true);
    setError("");
    setNotice("");
    if (operation === "plan") setPlan(null);
    const version = ++generation.current;
    const date = new Date();
    const today = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    try {
      const response = await request<{
        result: StudyPlan & { tasks: Subtask[]; advice: string };
      }>("/planner", {
        method: "POST",
        body: JSON.stringify({
          operation,
          minutes,
          sessionMinutes: session,
          breakMinutes: breaks,
          goals,
          today,
          consent,
          ...(operation === "breakdown" ? { assignmentId: selected } : {}),
        }),
      });
      if (version !== generation.current) return;
      if (operation === "plan") setPlan(response.result);
      else {
        setTasks(response.result.tasks);
        setAdvice(response.result.advice);
        setNotice(
          "AI draft ready. Review and edit each task, then choose Save tasks.",
        );
      }
    } catch (e) {
      if (version === generation.current)
        setError(
          e instanceof Error
            ? e.message
            : "AI could not respond. Use the rule-based plan.",
        );
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }
  async function saveTasks() {
    setBusy(true);
    setTaskError("");
    setNotice("");
    try {
      setTasks(
        await request<Subtask[]>("/assignments/" + selected + "/subtasks", {
          method: "PUT",
          body: JSON.stringify(tasks),
        }),
      );
      setNotice("Tasks saved. Assignment progress stays under your control.");
    } catch (e) {
      setTaskError(e instanceof Error ? e.message : "Could not save tasks.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-6">
      <div className="planner-intro">
        <p className="eyebrow">
          <Icon name="spark" /> THE CRASTAWAY STUDY ASSISTANT
        </p>
        <h1>AI Study Planner</h1>
        <p className="mt-3 text-stone-500">
          Big workload? Start with a small plan. Make room for focused work,
          real breaks, and a clearer head.
        </p>
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
        <section className="panel">
          <h2>Make time for progress</h2>
          <p className="mt-2 text-sm text-stone-500">
            Start with the time you actually have.
          </p>
          <fieldset disabled={busy || disabled} className="mt-5 space-y-4">
            <label>
              Available minutes today
              <input
                type="number"
                min="15"
                max="480"
                value={minutes}
                onChange={(e) => setMinutes(e.target.valueAsNumber)}
              />
            </label>
            <details>
              <summary className="text-link cursor-pointer">
                Session & break preferences
              </summary>
              <div className="mt-4 space-y-4">
                <label>
                  Study session minutes
                  <input
                    type="number"
                    min="10"
                    max="120"
                    value={session}
                    onChange={(e) => setSession(e.target.valueAsNumber)}
                  />
                </label>
                <label>
                  Break minutes (0 for none)
                  <input
                    type="number"
                    min="0"
                    max="30"
                    value={breaks}
                    onChange={(e) => setBreaks(e.target.valueAsNumber)}
                  />
                </label>
              </div>
            </details>
            <label>
              Study goals (optional)
              <textarea
                rows={3}
                maxLength={1500}
                value={goals}
                onChange={(e) => setGoals(e.target.value)}
                placeholder="e.g. Make a start on the hardest assignment"
              />
            </label>
            <label className="consent-row">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Allow sharing my assignment details and goals with the AI provider
              for this request.
            </label>
            <button
              className="primary w-full"
              disabled={
                !valid ||
                !consent ||
                !available ||
                !assignments.some((a) => a.progress < 100)
              }
              onClick={() => void generate("plan")}
            >
              {busy ? "Working…" : "Generate AI plan"}
            </button>
          </fieldset>
          {!valid && (
            <p role="alert" className="error-message">
              Use 15–480 available minutes, 10–120 minute sessions, and 0–30
              minute breaks.
            </p>
          )}
          {available === false && (
            <p className="mt-4 text-sm text-stone-500">
              The AI assistant is currently unavailable. Your rule-based plan is
              ready to use.
            </p>
          )}
          <p className="mt-4 text-xs leading-5 text-stone-500">
            Up to 20 AI requests per day, with 10 seconds between requests.
            Review suggestions; they cannot guarantee results.
          </p>
        </section>
        <section
          className={"panel plan-result " + (plan ? "is-ai" : "is-fallback")}
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2>Your study plan</h2>
            <span className={plan ? "ai-label" : "fallback-label"}>
              {plan && <Icon name="spark" />}
              {plan ? "AI-generated" : "Rule-based fallback"}
            </span>
          </div>
          {error && (
            <p role="alert" className="error-message">
              {error}
            </p>
          )}
          <p className="mt-4 text-sm text-stone-500">{displayed.summary}</p>
          <p className="plan-budget">
            <Icon name="clock" />
            {displayed.blocks.reduce((s, b) => s + b.minutes, 0)} of{" "}
            {valid ? minutes : 0} minutes planned · breaks included
          </p>
          {!displayed.blocks.length && (
            <p className="mt-6 text-stone-500">
              Add an active assignment with at least one minute of remaining
              work to get started.
            </p>
          )}
          <ol className="mt-6 space-y-3">
            {displayed.blocks.map((b, i) => (
              <li
                key={i}
                className={
                  b.kind === "break"
                    ? "timeline-block break-block"
                    : "timeline-block"
                }
              >
                <span className="timeline-number">
                  {b.kind === "break" ? <Icon name="leaf" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="block-kicker">
                    {b.kind === "break" ? "RESET & RECHARGE" : "FOCUS SESSION"}
                  </p>
                  <p className="font-semibold break-words">
                    {b.kind === "break"
                      ? "Take a breather"
                      : assignments.find((a) => a.id === b.assignmentId)?.title}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-stone-500">
                    {b.reason}
                  </p>
                </div>
                <span className="duration-chip">{b.minutes} min</span>
              </li>
            ))}
          </ol>
          {displayed.warnings.length > 0 && (
            <div className="mt-5 rounded-xl bg-amber-50 p-4">
              <h3 className="font-semibold text-amber-900">
                Deadlines to keep in view
              </h3>
              <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-amber-900">
                {displayed.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          <ul className="mt-5 list-disc space-y-2 pl-5 text-sm leading-6 text-stone-500">
            {displayed.tips.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </section>
      </div>
      <section className="panel">
        <p className="eyebrow">SMALL STEPS COUNT</p>
        <h2>Break down a big assignment</h2>
        <p className="mt-2 text-sm text-stone-500">
          Draft with AI or write your own checklist. Nothing is saved until you
          choose Save tasks.
        </p>
        <label className="mt-5 max-w-lg">
          Assignment to break down
          <select
            disabled={busy}
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">Choose an assignment</option>
            {assignments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title} · {a.course}
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <>
            <button
              className="secondary mt-4"
              disabled={
                busy ||
                disabled ||
                taskLoading ||
                !available ||
                !consent ||
                !valid ||
                assignments.find((a) => a.id === selected)?.progress === 100
              }
              onClick={() => void generate("breakdown")}
            >
              Break this assignment into smaller tasks
            </button>
            <p className="mt-3 text-xs text-stone-500">
              AI drafts require the sharing checkbox above. Generating a new
              draft replaces unsaved edits.
            </p>
            {taskLoading ? (
              <p role="status" className="mt-4">
                Loading saved tasks…
              </p>
            ) : (
              <fieldset
                disabled={busy || disabled || loadFailed}
                className="mt-5 space-y-3"
              >
                {tasks.map((t, i) => (
                  <div className="subtask-row" key={i}>
                    <input
                      aria-label={"Task " + (i + 1) + " complete"}
                      type="checkbox"
                      checked={t.done}
                      onChange={(e) =>
                        setTasks(
                          tasks.map((v, n) =>
                            n === i ? { ...v, done: e.target.checked } : v,
                          ),
                        )
                      }
                    />
                    <label className="min-w-0 flex-1">
                      Task {i + 1}
                      <input
                        maxLength={160}
                        value={t.title}
                        onChange={(e) =>
                          setTasks(
                            tasks.map((v, n) =>
                              n === i ? { ...v, title: e.target.value } : v,
                            ),
                          )
                        }
                      />
                    </label>
                    <label className="w-24">
                      Minutes
                      <input
                        type="number"
                        min="1"
                        max="60000"
                        value={t.minutes}
                        onChange={(e) =>
                          setTasks(
                            tasks.map((v, n) =>
                              n === i
                                ? { ...v, minutes: e.target.valueAsNumber }
                                : v,
                            ),
                          )
                        }
                      />
                    </label>
                    <button
                      className="text-link"
                      aria-label={"Remove task " + (i + 1)}
                      onClick={() => setTasks(tasks.filter((_, n) => n !== i))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-3">
                  <button
                    className="secondary"
                    disabled={tasks.length >= 20}
                    onClick={() =>
                      setTasks([
                        ...tasks,
                        { title: "", minutes: 15, done: false },
                      ])
                    }
                  >
                    Add a task
                  </button>
                  <button
                    className="primary"
                    disabled={tasks.some(
                      (t) =>
                        !t.title.trim() ||
                        !Number.isInteger(t.minutes) ||
                        t.minutes < 1 ||
                        t.minutes > 60000,
                    )}
                    onClick={() => void saveTasks()}
                  >
                    {busy ? "Saving…" : "Save tasks"}
                  </button>
                </div>
              </fieldset>
            )}
            {taskError && (
              <p role="alert" className="error-message">
                {taskError} Select another assignment and return to retry
                loading.
              </p>
            )}
            {advice && <p className="mt-4 text-sm text-stone-500">{advice}</p>}
          </>
        )}
        {notice && (
          <p role="status" className="success-message">
            {notice}
          </p>
        )}
      </section>
    </div>
  );
}
