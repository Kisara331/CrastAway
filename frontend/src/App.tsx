import TodaySchedule from "./components/TodaySchedule";
import ClassesPage from "./components/ClassesPage";
import { academicApi, type Academics } from "./academics";
import { ThemeToggle } from "./Theme";
import AdaptiveScheduling from "./components/AdaptiveScheduling";
import type { AdaptiveTarget } from "./calendar";
import CalendarPage from "./components/CalendarPage";
import { calendarApi } from "./calendar";
import Brand from "./components/Brand";
import Icon from "./components/Icon";
import type { IconName } from "./components/Icon";
import MomentumCard from "./components/MomentumCard";
import { Fragment, useEffect, useState } from "react";
import {
  buildStudyPlan,
  daysUntil,
  dueLabel,
  isAssignment,
  rankAssignments,
  remainingHours,
} from "./planner";
import type { Assignment } from "./planner";
import { assignmentApi } from "./api";
import { useAuth } from "./auth/AuthProvider";
import { supabase } from "./auth/supabase";
import AssignmentForm from "./components/AssignmentForm";
import PlannerPage from "./components/PlannerPage";
import AccountPage from "./components/AccountPage";
import { NavLink, Link, useLocation } from "react-router-dom";
import { priority } from "./planner";

const hoursLabel = (hours: number) => `${Number(hours.toFixed(1))}h`;
const emptyAssignment = (): Assignment => ({
  id: crypto.randomUUID(),
  title: "",
  course: "",
  due: "",
  hours: 2,
  difficulty: 3,
  weight: 10,
  progress: 0,
});

export default function App() {
  const { session } = useAuth();
  const page = useLocation().pathname;
  const [academicEnabled, setAcademicEnabled] = useState(false);
  const [academic, setAcademic] = useState<Academics>({
    semesters: [],
    classes: [],
    activeSemesterId: null,
  });
  const [academicError, setAcademicError] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [groupClasses, setGroupClasses] = useState(false);
  useEffect(() => {
    let canceled = false;
    academicApi
      .status()
      .then(async (status) => {
        if (canceled || status.enabled !== true) return;
        setAcademicEnabled(true);
        const value = await academicApi.list();
        if (!canceled) setAcademic(value);
      })
      .catch((e) => {
        if (!canceled) setAcademicError(e.message);
      });
    return () => {
      canceled = true;
    };
  }, []);
  async function refreshAcademic() {
    const value = await academicApi.list();
    setAcademic(value);
    setRetry((n) => n + 1);
    setCalendarRevision((n) => n + 1);
    setAcademicError("");
  }
  const [calendarEnabled, setCalendarEnabled] = useState(false);
  const [adaptiveTarget, setAdaptiveTarget] = useState<AdaptiveTarget | null>(
    null,
  );
  const [calendarRevision, setCalendarRevision] = useState(0);
  useEffect(() => {
    let canceled = false;
    calendarApi
      .status()
      .then((s) => {
        if (!canceled) setCalendarEnabled(s.enabled === true);
      })
      .catch(() => {});
    return () => {
      canceled = true;
    };
  }, []);
  const [urgency, setUrgency] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [firstCourse, setFirstCourse] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const [retry, setRetry] = useState(0);
  async function logout() {
    setLoggingOut(true);
    setLogoutError("");
    try {
      const result = await supabase!.auth.signOut({ scope: "local" });
      if (result.error) throw result.error;
    } catch {
      setLogoutError("Could not log out. Please try again.");
    } finally {
      setLoggingOut(false);
    }
  }
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [readError, setReadError] = useState("");
  const [writeError, setWriteError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Assignment | null>(null);
  const [course, setCourse] = useState("");
  const [filter, setFilter] = useState("active");
  const [search, setSearch] = useState("");
  const [budget, setBudget] = useState(2);
  const [now, setNow] = useState(() => new Date());
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  // Mounting is scoped to the signed-in user by Root; private state clears on logout.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setReadError("");
    assignmentApi
      .list()
      .then((data) => {
        if (!cancelled) {
          if (!Array.isArray(data) || !data.every(isAssignment))
            throw new Error("Invalid data returned by server");
          setAssignments(data);
          setReadError("");
        }
      })
      .catch((err) => {
        if (!cancelled)
          setReadError(
            `Could not load assignments: ${err.message}. Please try again in a moment.`,
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [retry]);
  const courses = [...new Set(assignments.map((a) => a.course))].sort();
  const active = rankAssignments(
    assignments.filter((a) => a.progress < 100),
    now,
  );
  const next = active[0];
  const shown = rankAssignments(
    assignments.filter(
      (a) =>
        (!classFilter ||
          (classFilter === "unlinked"
            ? !a.class_id
            : a.class_id === classFilter)) &&
        (!course || a.course === course) &&
        (!urgency ||
          (urgency === "overdue"
            ? daysUntil(a.due, now) < 0
            : daysUntil(a.due, now) >= 0 &&
              daysUntil(a.due, now) <= Number(urgency))) &&
        (!priorityFilter ||
          (priorityFilter === "high"
            ? priority(a, now) >= 60
            : priorityFilter === "medium"
              ? priority(a, now) >= 30 && priority(a, now) < 60
              : priority(a, now) < 30)) &&
        (filter === "all" ||
          (filter === "done" ? a.progress === 100 : a.progress < 100)) &&
        `${a.title} ${a.course}`.toLowerCase().includes(search.toLowerCase()),
    ),
    now,
  );
  const classLabel = (id?: string | null) => {
    const c = academic.classes.find((c) => c.id === id);
    return c
      ? c.code +
          " — " +
          c.name +
          " · " +
          (academic.semesters.find((s) => s.id === c.semester_id)?.name || "")
      : "Without a class";
  };
  if (groupClasses && academicEnabled)
    shown.sort(
      (a, b) =>
        classLabel(a.class_id).localeCompare(classLabel(b.class_id)) ||
        (a.class_id || "").localeCompare(b.class_id || ""),
    );
  const plan = buildStudyPlan(assignments, budget, now);
  async function save(a: Assignment) {
    if (busy) return;
    setBusy(true);
    setWriteError("");
    try {
      const exists = assignments.some((item) => item.id === a.id);
      const saved = exists
        ? await assignmentApi.update(a)
        : await assignmentApi.create(a);
      setAssignments((old) =>
        exists
          ? old.map((item) => (item.id === saved.id ? saved : item))
          : [...old, saved],
      );
      setEditing(null);
      if (
        calendarEnabled &&
        saved.progress === 100 &&
        assignments.find((item) => item.id === saved.id)?.progress !== 100
      )
        setAdaptiveTarget({ assignmentId: saved.id });
      setNotice(
        saved.progress === 100
          ? "One more done. Make room for your next small win."
          : "Assignment saved. Your next step is ready.",
      );
    } catch (err) {
      setWriteError(
        `Unable to save assignment: ${err instanceof Error ? err.message : "Unknown error"}`,
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove(a: Assignment) {
    if (busy || !window.confirm(`Delete “${a.title}”?`)) return;
    setBusy(true);
    setWriteError("");
    try {
      await assignmentApi.remove(a.id);
      setAssignments((old) => old.filter((item) => item.id !== a.id));
      setNotice("Assignment deleted.");
    } catch (err) {
      setWriteError(
        `Unable to delete assignment: ${err instanceof Error ? err.message : "Unknown error"}`,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-h-screen">
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <aside className="workspace-sidebar">
        <Link to="/dashboard" className="brand">
          <Brand />
        </Link>
        <p className="eyebrow mt-10 hidden lg:block">YOUR WORKSPACE</p>
        <nav aria-label="Workspace" className="workspace-nav">
          {[
            ["/dashboard", "Dashboard", "home"],
            ["/assignments", "Assignments", "assignments"],
            ...(academicEnabled
              ? [["/classes", "My Classes", "assignments"]]
              : []),
            ...(calendarEnabled ? [["/calendar", "Calendar", "calendar"]] : []),
            ["/planner", "AI Study Planner", "spark"],
            ["/settings", "Account Settings", "settings"],
          ].map(([path, label, icon]) => (
            <NavLink
              key={path}
              to={path}
              className={({ isActive }) =>
                isActive ? "nav-item active" : "nav-item"
              }
            >
              <Icon name={icon as IconName} />
              {label}
            </NavLink>
          ))}
          <ThemeToggle />
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <Icon name="leaf" />
            <p>
              Less procrastination.
              <br />
              <strong>More progress.</strong>
            </p>
          </div>
          <button
            className="secondary mt-4"
            disabled={loggingOut || busy}
            onClick={logout}
          >
            {loggingOut ? "Logging out…" : "Log out"}
          </button>
        </div>
      </aside>
      <main id="main" className="workspace-main">
        <div className="workspace-topline">
          <span>YOUR SPACE TO MOVE FORWARD</span>
          <span>
            <Icon name="calendar" />
            {now.toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
            })}
          </span>
        </div>
        {academicEnabled && page === "/dashboard" && (
          <p className="mb-5 text-sm text-stone-600">
            <Link className="text-link" to="/classes">
              {academic.semesters.find(
                (s) => s.id === academic.activeSemesterId,
              )?.name || "Choose your active semester"}
            </Link>{" "}
            ·{" "}
            {
              academic.classes.filter(
                (c) =>
                  c.semester_id === academic.activeSemesterId && !c.archived,
              ).length
            }{" "}
            active classes
          </p>
        )}
        {(page === "/dashboard" || page === "/assignments") && (
          <>
            <div className="page-heading">
              <div>
                <p className="eyebrow">
                  {session?.user.user_metadata.full_name
                    ? `WELCOME, ${String(session.user.user_metadata.full_name).split(" ")[0].toUpperCase()}`
                    : "YOUR PERSONAL WORKSPACE"}
                </p>
                <h1>
                  {page === "/assignments"
                    ? "Your semester, organized."
                    : `Good ${now.getHours() < 12 ? "morning" : now.getHours() < 17 ? "afternoon" : "evening"}${session?.user.user_metadata.full_name ? ", " + String(session.user.user_metadata.full_name).trim().split(" ")[0] : ""}.`}
                </h1>
                <p className="mt-3 text-stone-500">
                  {page === "/dashboard"
                    ? "Let’s turn a little focus into a little more progress."
                    : "Less mental clutter. More room to focus."}
                </p>
              </div>
              <button
                className="primary"
                disabled={!!readError || loading || busy}
                onClick={() => setEditing(emptyAssignment())}
              >
                ＋ Add assignment
              </button>
            </div>
          </>
        )}
        {loading && (
          <p role="status" className="mb-5">
            Loading your assignments…
          </p>
        )}
        {(readError || writeError) && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800"
          >
            {readError || writeError}
            {readError && (
              <button
                className="secondary ml-3"
                onClick={() => setRetry((value) => value + 1)}
              >
                Try again
              </button>
            )}
          </div>
        )}
        {logoutError && (
          <p role="alert" className="error-message">
            {logoutError}
          </p>
        )}
        {(page === "/dashboard" || page === "/assignments") && (
          <>
            {!loading && !readError && !assignments.length && (
              <section className="panel onboarding-card mb-6">
                <p className="eyebrow">WELCOME TO CRASTAWAY</p>
                <h2>Your fresh start, one assignment away.</h2>
                <p className="mt-2 text-sm leading-6 text-stone-500">
                  Keep your deadlines in one place and turn your available time
                  into a realistic plan. Start with one course and one
                  assignment.
                </p>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                  <label className="max-w-sm flex-1">
                    Your first course
                    <input
                      maxLength={80}
                      value={firstCourse}
                      onChange={(e) => setFirstCourse(e.target.value)}
                      placeholder="e.g. CS 4800"
                    />
                  </label>
                  <button
                    className="primary"
                    disabled={busy || !firstCourse.trim()}
                    onClick={() =>
                      setEditing({
                        ...emptyAssignment(),
                        course: firstCourse.trim(),
                      })
                    }
                  >
                    Add your first assignment
                  </button>
                </div>
                <p className="mt-4 text-xs text-stone-500">
                  Then open AI Study Planner, choose your available time, and
                  generate your first plan. Your course is saved with its first
                  assignment.
                </p>
              </section>
            )}
            <div
              className={
                page === "/dashboard"
                  ? "dashboard-layout grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]"
                  : "max-w-5xl"
              }
            >
              <div className="min-w-0">
                {page === "/dashboard" && (
                  <section className="focus-card">
                    <div className="focus-orbit" aria-hidden="true">
                      <Icon name="arrow" />
                    </div>
                    <p className="text-xs font-semibold tracking-widest text-emerald-200">
                      <span className="focus-kicker">
                        <Icon name="spark" /> UP NEXT
                      </span>
                    </p>

                    <h2 className="mt-4 text-2xl text-white">
                      {next?.title ||
                        (assignments.length
                          ? "You’re all caught up."
                          : "Start with one assignment.")}
                    </h2>
                    <p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50/80">
                      {next
                        ? `${next.course} · ${dueLabel(next.due, now)} · ${hoursLabel(remainingHours(next))} remaining.`
                        : assignments.length
                          ? "All your assignments are complete. Take a breather, or add what’s coming next."
                          : "Add a deadline and a time estimate. We’ll help you decide what deserves your attention first."}
                    </p>
                    <div className="focus-bottom">
                      <details className="text-xs text-white">
                        <summary>Why this task?</summary>
                        <p className="mt-2">
                          Suggested from deadlines, grade weight, difficulty and
                          remaining work.
                        </p>
                      </details>
                      {next && (
                        <Link
                          className="focus-action primary"
                          to={
                            calendarEnabled
                              ? "/calendar?assignment=" + next.id
                              : "/planner"
                          }
                        >
                          {calendarEnabled
                            ? "Start working →"
                            : "Plan a study block →"}
                        </Link>
                      )}
                      <button
                        className="focus-action"
                        disabled={!!readError || loading || busy}
                        onClick={() => setEditing(next || emptyAssignment())}
                      >
                        {next ? "Update progress ↗" : "Add your first task ↗"}
                      </button>
                    </div>
                  </section>
                )}
                {page === "/dashboard" && (
                  <section className="panel mt-6">
                    <h2>Upcoming deadlines</h2>
                    <ul className="upcoming-list">
                      {[...active]
                        .sort((a, b) => a.due.localeCompare(b.due))
                        .slice(0, 3)
                        .map((a) => (
                          <li key={a.id}>
                            <button
                              className="text-link"
                              onClick={() => setEditing(a)}
                            >
                              {a.title}
                            </button>
                            <span>{dueLabel(a.due, now)}</span>
                          </li>
                        ))}
                    </ul>
                    {!active.length && (
                      <p className="mt-3 text-sm text-stone-600">
                        No deadlines waiting on you.
                      </p>
                    )}
                  </section>
                )}
                <section
                  id="assignments"
                  className="panel assignment-panel mt-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2>Your assignments</h2>
                    <span className="text-xs text-stone-500">
                      Priority order · most urgent first
                    </span>
                  </div>
                  {academicEnabled && (
                    <div className="calendar-actions mt-4">
                      <label>
                        Filter by class
                        <select
                          value={classFilter}
                          onChange={(e) => setClassFilter(e.target.value)}
                        >
                          <option value="">
                            All classes and legacy assignments
                          </option>
                          <option value="unlinked">Without a class</option>
                          {academic.classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code} — {c.name} ·{" "}
                              {
                                academic.semesters.find(
                                  (s) => s.id === c.semester_id,
                                )?.name
                              }
                              {c.archived ? " (archived)" : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          className="w-4"
                          type="checkbox"
                          checked={groupClasses}
                          onChange={(e) => setGroupClasses(e.target.checked)}
                        />
                        Group by class
                      </label>
                    </div>
                  )}
                  <div className="filter-toolbar">
                    <input
                      aria-label="Search assignments"
                      placeholder="Search assignments…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <select
                      aria-label="Filter by course"
                      value={course}
                      onChange={(e) => setCourse(e.target.value)}
                    >
                      <option value="">All courses</option>
                      {courses.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter by status"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="active">Active</option>
                      <option value="done">Completed</option>
                      <option value="all">All statuses</option>
                    </select>
                  </div>
                  <div className="filter-secondary">
                    <label className="flex-1">
                      Due date / urgency
                      <select
                        aria-label="Filter by urgency"
                        value={urgency}
                        onChange={(e) => setUrgency(e.target.value)}
                      >
                        <option value="">Any deadline</option>
                        <option value="overdue">Overdue</option>
                        <option value="0">Due today</option>
                        <option value="7">Next 7 days</option>
                        <option value="30">Next 30 days</option>
                      </select>
                    </label>
                    <label className="flex-1">
                      Priority
                      <select
                        aria-label="Filter by priority"
                        value={priorityFilter}
                        onChange={(e) => setPriorityFilter(e.target.value)}
                      >
                        <option value="">All priorities</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </label>
                  </div>
                  {!shown.length && (
                    <div className="empty-state">
                      <p className="font-semibold">
                        {assignments.length
                          ? "No assignments match this view."
                          : "Your semester starts here."}
                      </p>
                      <p className="mt-2 text-sm text-stone-500">
                        {assignments.length
                          ? "Try another course, status, or search."
                          : "Add your first assignment to build your study plan."}
                      </p>
                    </div>
                  )}
                  <div className="assignment-stack">
                    {shown.map((a, index) => (
                      <Fragment key={a.id}>
                        {groupClasses &&
                          academicEnabled &&
                          (index === 0 ||
                            shown[index - 1].class_id !== a.class_id) && (
                            <h3 className="pt-4 font-semibold">
                              {classLabel(a.class_id)}
                            </h3>
                          )}
                        <article
                          key={a.id}
                          className={
                            "assignment-card" +
                            (a.progress === 100
                              ? " is-complete"
                              : daysUntil(a.due, now) <= 1
                                ? " is-urgent"
                                : "")
                          }
                        >
                          {academicEnabled && a.class_id && (
                            <p
                              className={
                                "class-tag class-color-" +
                                (academic.classes.find(
                                  (c) => c.id === a.class_id,
                                )?.color || "sage")
                              }
                            >
                              <Link to={"/classes?class=" + a.class_id}>
                                {academic.classes.find(
                                  (c) => c.id === a.class_id,
                                )?.name || "Linked class"}
                              </Link>
                            </p>
                          )}
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                                {a.course}
                              </p>
                              <h3 className="break-words font-semibold">
                                {a.title}
                              </h3>
                            </div>
                            <span
                              className={`badge ${a.progress === 100 ? "complete" : daysUntil(a.due, now) <= 1 ? "urgent" : ""}`}
                            >
                              {a.progress === 100
                                ? "Completed"
                                : dueLabel(a.due, now)}
                            </span>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
                            <span>
                              Due{" "}
                              {new Date(`${a.due}T00:00:00`).toLocaleDateString(
                                undefined,
                                {
                                  month: "short",
                                  day: "numeric",
                                  year: "numeric",
                                },
                              )}
                            </span>
                            <span>{hoursLabel(remainingHours(a))} left</span>
                          </div>
                          <details className="assignment-details">
                            <summary>Workload details</summary>
                            <p>
                              Difficulty {a.difficulty}/5 · {a.weight}% of grade
                            </p>
                          </details>
                          <div className="mt-4 flex items-center gap-3">
                            <progress
                              className="h-1.5 flex-1"
                              value={a.progress}
                              max="100"
                              aria-label={`${a.title} progress`}
                            />
                            <span className="text-xs text-stone-500">
                              {a.progress}%
                            </span>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-4 text-xs font-semibold">
                            <button
                              className="text-emerald-800"
                              disabled={busy || loading}
                              onClick={() => setEditing(a)}
                            >
                              Edit
                            </button>
                            <button
                              className="text-emerald-800"
                              disabled={busy || loading}
                              onClick={() => {
                                void save({
                                  ...a,
                                  progress: a.progress === 100 ? 0 : 100,
                                });
                              }}
                            >
                              {a.progress === 100 ? "Reopen" : "Mark complete"}
                            </button>
                            <button
                              className="text-stone-500"
                              disabled={busy || loading}
                              onClick={() => {
                                void remove(a);
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        </article>
                      </Fragment>
                    ))}
                  </div>
                </section>
              </div>
              {page === "/dashboard" && (
                <div className="dashboard-rail">
                  {calendarEnabled && <TodaySchedule key={calendarRevision} />}
                  <MomentumCard
                    completed={
                      assignments.filter((a) => a.progress === 100).length
                    }
                    total={assignments.length}
                    loading={loading || !!readError}
                  />
                  <details className="panel study-plan suggested-plan">
                    <summary>Suggested study plan</summary>
                    <aside>
                      <p className="eyebrow">RULE-BASED DAILY PLAN</p>
                      <h2>Today’s study plan</h2>
                      <p className="mt-2 text-sm leading-6 text-stone-500">
                        Choose the time you have. Start at the top and work your
                        way down.
                      </p>
                      <label className="mt-5">
                        Available study time
                        <select
                          value={budget}
                          onChange={(e) => setBudget(Number(e.target.value))}
                        >
                          {[0.5, 1, 1.5, 2, 3, 4, 6, 8].map((h) => (
                            <option value={h} key={h}>
                              {h} {h === 1 ? "hour" : "hours"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <ol className="mt-6 space-y-5">
                        {plan.map(({ assignment: a, hours }, i) => (
                          <li className="flex gap-3" key={a.id}>
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-xs font-bold text-emerald-800">
                              {i + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="break-words text-sm font-semibold">
                                {a.title}
                              </p>
                              <p className="mt-1 text-xs text-stone-500">
                                {a.course} · {Math.round(hours * 60)} min
                              </p>
                            </div>
                          </li>
                        ))}
                      </ol>
                      {!plan.length && (
                        <p className="mt-6 text-sm text-stone-500">
                          Your plan will appear when you have active
                          assignments.
                        </p>
                      )}
                      <div className="mt-6 border-t border-stone-200 pt-4 text-xs leading-5 text-stone-500">
                        {plan.length > 0 && (
                          <p className="mb-2 font-semibold text-stone-700">
                            {hoursLabel(
                              plan.reduce((sum, item) => sum + item.hours, 0),
                            )}{" "}
                            planned of {hoursLabel(budget)} available
                          </p>
                        )}
                        This rule-based plan uses your deadlines and workload.
                        Progress updates when you edit or complete an
                        assignment.
                      </div>
                      <Link
                        to="/planner"
                        className="text-link mt-5 inline-block"
                      >
                        Build a personalized AI plan →
                      </Link>
                    </aside>
                  </details>
                </div>
              )}
            </div>
            {page === "/dashboard" && (
              <details className="dashboard-summary">
                <summary>Assignment overview</summary>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  {[
                    ["Active assignments", active.length],
                    [
                      "Due within 7 days",
                      active.filter(
                        (a) =>
                          daysUntil(a.due, now) >= 0 &&
                          daysUntil(a.due, now) <= 7,
                      ).length,
                    ],
                    [
                      "Work remaining",
                      hoursLabel(
                        active.reduce((sum, a) => sum + remainingHours(a), 0),
                      ),
                    ],
                    [
                      "Completed",
                      assignments.filter((a) => a.progress === 100).length,
                    ],
                  ].map(([label, value], index) => (
                    <section className={"stat stat-" + index} key={label}>
                      <span className="stat-icon">
                        <Icon
                          name={
                            (
                              [
                                "assignments",
                                "calendar",
                                "clock",
                                "check",
                              ] as const
                            )[index]
                          }
                        />
                      </span>
                      <p className="text-xs font-medium text-stone-500">
                        {label}
                      </p>
                      <p className="mt-3 text-3xl font-semibold tracking-tight">
                        {value}
                      </p>
                    </section>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
        {page === "/planner" && (
          <PlannerPage
            assignments={assignments}
            disabled={loading || !!readError}
          />
        )}
        {page === "/dashboard" && calendarEnabled && (
          <div className="panel mt-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2>Need to adjust your week?</h2>
              <p className="text-sm text-stone-500 mt-1">
                Make a realistic plan around your commitments.
              </p>
            </div>
            <Link className="secondary" to="/calendar?recovery=1">
              I'm Falling Behind
            </Link>
          </div>
        )}
        {page === "/calendar" && (
          <CalendarPage key={calendarRevision} onAdaptive={setAdaptiveTarget} />
        )}
        {calendarEnabled && adaptiveTarget && (
          <AdaptiveScheduling
            target={adaptiveTarget}
            close={() => setAdaptiveTarget(null)}
            applied={() => {
              setCalendarRevision((n) => n + 1);
              setNotice(
                "Your schedule choice is saved. Assignment progress is unchanged.",
              );
            }}
          />
        )}
        {page === "/classes" &&
          (academicEnabled ? (
            <>
              {academicError && (
                <p className="error-message" role="alert">
                  {academicError}
                  <button
                    className="secondary"
                    onClick={() =>
                      void refreshAcademic().catch((e) =>
                        setAcademicError(e.message),
                      )
                    }
                  >
                    Retry classes
                  </button>
                </p>
              )}
              <ClassesPage
                data={academic}
                assignments={assignments}
                refresh={refreshAcademic}
                onEdit={setEditing}
              />
            </>
          ) : (
            <p className="panel">My Classes is not enabled on this service.</p>
          ))}
        {page === "/settings" && <AccountPage />}
        <footer className="mt-8 flex flex-wrap justify-between gap-3 text-xs text-stone-500">
          <p>CrastAway · Less procrastination. More progress.</p>
          <p>
            {readError || writeError
              ? "Changes may not be saved"
              : "Your private workspace"}{" "}
            · Plan at your own pace
          </p>
        </footer>
        <p role="status" className={notice ? "workspace-notice" : "sr-only"}>
          {notice && (
            <>
              <Icon name="check" />
              {notice}
              <button
                aria-label="Dismiss notification"
                onClick={() => setNotice("")}
              >
                ×
              </button>
            </>
          )}
        </p>
      </main>
      {editing && (
        <AssignmentForm
          key={editing.id}
          initial={editing}
          courses={courses}
          classes={academicEnabled ? academic.classes : undefined}
          onSave={save}
          busy={busy}
          saveError={writeError}
          onClose={() => {
            setEditing(null);
            setWriteError("");
          }}
        />
      )}
    </div>
  );
}
