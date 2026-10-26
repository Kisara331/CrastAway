import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  academicApi,
  classColors,
  type Academics,
  type Semester,
  type CourseClass,
} from "../academics";
import { remainingHours, type Assignment } from "../planner";
import { CalendarDialog } from "./CalendarForms";
import "./calendar.css";
export default function ClassesPage({
  data,
  assignments,
  refresh,
  onEdit,
}: {
  data: Academics;
  assignments: Assignment[];
  refresh: () => Promise<void>;
  onEdit: (a: Assignment) => void;
}) {
  const [params, setParams] = useSearchParams();
  const [viewSemesterId, setSemesterId] = useState<string | null>(null);
  const semesterId =
    viewSemesterId ??
    data.classes.find((c) => c.id === params.get("class"))?.semester_id ??
    data.activeSemesterId ??
    data.semesters[0]?.id ??
    "";
  const semester = data.semesters.find((s) => s.id === semesterId);
  const selected = data.classes.find((c) => c.id === params.get("class"));
  const [semesterDraft, setSemesterDraft] = useState<Semester | null>(null),
    [classDraft, setClassDraft] = useState<CourseClass | null>(null);
  const [organize, setOrganize] = useState(false),
    [chosen, setChosen] = useState<string[]>([]),
    [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  async function action(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await refresh();
      setSemesterDraft(null);
      setClassDraft(null);
      setOrganize(false);
      setNotice(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function editSemester(s: Semester, archived: boolean) {
    const { id, ...body } = s;
    void action(
      () => academicApi.saveSemester({ ...body, archived }, id),
      archived
        ? "Semester archived. Assignments are preserved."
        : "Semester restored.",
    );
  }
  function editClass(c: CourseClass, archived: boolean) {
    const { id, ...body } = c;
    void action(
      () => academicApi.saveClass({ ...body, archived }, id),
      archived
        ? "Class archived. Assignments are preserved."
        : "Class restored.",
    );
  }
  const summary = (id: string) => assignments.filter((a) => a.class_id === id);
  const unlinked = assignments.filter((a) => !a.class_id);
  return (
    <section>
      <header className="page-heading">
        <div>
          <p className="eyebrow">YOUR ACADEMIC HOME</p>
          <h1>My Classes</h1>
          <p className="mt-3 text-stone-600">
            A place for each course. A clearer view of your semester.
          </p>
        </div>
        <button
          className="primary"
          onClick={() => {
            setError("");
            setSemesterDraft({
              id: "",
              name: "",
              start: "",
              end: "",
              archived: false,
            });
          }}
        >
          Add semester
        </button>
      </header>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="success-message">
          {notice}
        </p>
      )}
      <div className="panel mb-5">
        <label>
          View semester
          <select
            value={semesterId}
            onChange={(e) => {
              setSemesterId(e.target.value);
              setParams({});
            }}
          >
            <option value="">Choose a semester</option>
            {data.semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.archived ? " (archived)" : ""}
                {s.id === data.activeSemesterId ? " · active" : ""}
              </option>
            ))}
          </select>
        </label>
        {semester && (
          <>
            <p className="mt-3 text-sm text-stone-600">
              {semester.start} – {semester.end} ·{" "}
              {
                data.classes.filter(
                  (c) => c.semester_id === semester.id && !c.archived,
                ).length
              }{" "}
              active classes
            </p>
            <div className="calendar-actions mt-4">
              <button
                className="secondary"
                onClick={() => {
                  setError("");
                  setSemesterDraft(semester);
                }}
              >
                Edit semester
              </button>
              {!semester.archived && (
                <button
                  className="secondary"
                  disabled={busy || data.activeSemesterId === semester.id}
                  onClick={() =>
                    void action(
                      () => academicApi.active(semester.id),
                      "Active semester updated.",
                    )
                  }
                >
                  Make active
                </button>
              )}
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      semester.archived
                        ? "Restore this semester?"
                        : "Archive this semester? Assignments stay available; class meetings will stop blocking scheduling.",
                    )
                  )
                    editSemester(semester, !semester.archived);
                }}
              >
                {semester.archived ? "Restore semester" : "Archive semester"}
              </button>
              <button
                className="primary"
                disabled={semester.archived}
                onClick={() => {
                  setError("");
                  setClassDraft({
                    id: "",
                    semester_id: semester.id,
                    name: "",
                    code: "",
                    instructor: "",
                    description: "",
                    location: "",
                    color: "sage",
                    start: semester.start,
                    end: semester.end,
                    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                    meetings: [],
                    archived: false,
                  });
                }}
              >
                Add class
              </button>
            </div>
          </>
        )}
        {!data.semesters.length && (
          <p className="mt-4">
            Start with a semester, then add your classes. Existing assignments
            remain in Assignments.
          </p>
        )}
      </div>
      {selected ? (
        <article className={"panel class-card class-color-" + selected.color}>
          <button className="text-link mb-5" onClick={() => setParams({})}>
            ← All classes
          </button>
          <p className="eyebrow">
            {selected.code}
            {selected.archived ? " · archived" : ""}
          </p>
          <h2>{selected.name}</h2>
          <p className="mt-3 text-stone-600">
            {data.semesters.find((s) => s.id === selected.semester_id)?.name} ·{" "}
            {selected.start} – {selected.end}
          </p>
          <p className="mt-3 whitespace-pre-wrap break-words">
            {selected.description}
          </p>
          <p className="mt-3 text-sm">
            {selected.instructor || "Instructor not specified"} ·{" "}
            {selected.location || "Location not specified"}
          </p>
          <p className="mt-3 text-sm">Meeting time zone: {selected.timezone}</p>
          <ul className="mt-3 space-y-2">
            {selected.meetings.map((m, i) => (
              <li key={i}>
                {m.days
                  .map(
                    (d) =>
                      ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d - 1],
                  )
                  .join(", ")}{" "}
                · {m.start}–{m.end}
                {m.end < m.start ? " (+1 day)" : ""}
              </li>
            ))}
          </ul>
          <div className="calendar-actions mt-5">
            <button
              className="secondary"
              onClick={() => {
                setError("");
                setClassDraft(selected);
              }}
            >
              Edit class
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    selected.archived
                      ? "Restore this class?"
                      : "Archive this class? Assignments stay available; its meetings will stop blocking scheduling.",
                  )
                )
                  editClass(selected, !selected.archived);
              }}
            >
              {selected.archived ? "Restore class" : "Archive class"}
            </button>
            <button
              className="secondary"
              disabled={!unlinked.length}
              onClick={() => {
                setError("");
                setChosen([]);
                setReview(false);
                setOrganize(true);
              }}
            >
              Organize existing assignments
            </button>
          </div>
          <h3 className="mt-6 font-semibold">
            Assignments ·{" "}
            {summary(selected.id).filter((a) => a.progress < 100).length}{" "}
            unfinished ·{" "}
            {summary(selected.id)
              .reduce((n, a) => n + remainingHours(a), 0)
              .toFixed(1)}
            h remaining
          </h3>
          <p className="text-sm text-stone-600 mt-2">
            Use Edit assignment to move work to another class. Original course
            text stays unchanged.
          </p>
          <ul className="mt-4 space-y-3">
            {summary(selected.id)
              .sort((a, b) => a.due.localeCompare(b.due))
              .map((a) => (
                <li className="timeline-block" key={a.id}>
                  <div className="min-w-0 flex-1">
                    <strong className="break-words">{a.title}</strong>
                    <p className="text-sm">
                      Due {a.due} ·{" "}
                      {a.progress === 100
                        ? "Completed"
                        : remainingHours(a).toFixed(1) + "h remaining"}
                    </p>
                  </div>
                  <button className="text-link" onClick={() => onEdit(a)}>
                    Edit assignment
                  </button>
                </li>
              ))}
          </ul>
          {!summary(selected.id).length && (
            <p className="empty-state mt-4">
              No assignments linked yet. Select this class when creating an
              assignment, or organize existing work.
            </p>
          )}
        </article>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.classes
            .filter((c) => c.semester_id === semesterId)
            .map((c) => (
              <article
                className={"panel class-card class-color-" + c.color}
                key={c.id}
              >
                <p className="eyebrow">
                  {c.code}
                  {c.archived ? " · archived" : ""}
                </p>
                <h2 className="break-words">{c.name}</h2>
                <p className="mt-4 text-sm text-stone-600">
                  {summary(c.id).filter((a) => a.progress < 100).length}{" "}
                  unfinished ·{" "}
                  {summary(c.id)
                    .reduce((n, a) => n + remainingHours(a), 0)
                    .toFixed(1)}
                  h left
                </p>
                <button
                  className="text-link mt-5"
                  onClick={() => setParams({ class: c.id })}
                >
                  View {c.code}
                </button>
              </article>
            ))}
        </div>
      )}
      <p className="mt-6 text-sm text-stone-600">
        {unlinked.length} assignments without a class remain available in{" "}
        <Link className="text-link" to="/assignments">
          Assignments
        </Link>
        . Class meetings sync when Smart Calendar is enabled. Archived classes
        and semesters preserve assignments.
      </p>
      {semesterDraft && (
        <CalendarDialog
          busy={busy}
          title={semesterDraft.id ? "Edit semester" : "Add semester"}
          close={() => {
            if (!busy) setSemesterDraft(null);
          }}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const { id, ...body } = semesterDraft;
              void action(async () => {
                const saved = await academicApi.saveSemester(
                  body,
                  id || undefined,
                );
                setSemesterId(saved.id);
              }, "Semester saved.");
            }}
          >
            <label>
              Semester name
              <input
                required
                maxLength={80}
                value={semesterDraft.name}
                onChange={(e) =>
                  setSemesterDraft({ ...semesterDraft, name: e.target.value })
                }
              />
            </label>
            <label>
              Semester start
              <input
                type="date"
                required
                value={semesterDraft.start}
                onChange={(e) =>
                  setSemesterDraft({ ...semesterDraft, start: e.target.value })
                }
              />
            </label>
            <label>
              Semester end
              <input
                type="date"
                min={semesterDraft.start}
                required
                value={semesterDraft.end}
                onChange={(e) =>
                  setSemesterDraft({ ...semesterDraft, end: e.target.value })
                }
              />
            </label>
            <p className="text-sm text-stone-600">
              Changing dates clips class meetings to these boundaries. Accepted
              study sessions stay unchanged; review conflicts in Recovery Mode.
            </p>
            {error && (
              <p role="alert" className="error-message">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              Save semester
            </button>
          </form>
        </CalendarDialog>
      )}
      {classDraft && (
        <CalendarDialog
          busy={busy}
          title={classDraft.id ? "Edit class" : "Add class"}
          close={() => {
            if (!busy) setClassDraft(null);
          }}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const { id, ...body } = classDraft;
              void action(
                () => academicApi.saveClass(body, id || undefined),
                "Class saved. Calendar proposals will be rechecked before approval.",
              );
            }}
          >
            <fieldset disabled={busy} className="space-y-4">
              <label>
                Academic semester
                <select
                  value={classDraft.semester_id}
                  onChange={(e) =>
                    setClassDraft({
                      ...classDraft,
                      semester_id: e.target.value,
                    })
                  }
                >
                  {data.semesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.archived ? " (archived)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {(["name", "code", "instructor", "location"] as const).map(
                (k) => (
                  <label key={k}>
                    {
                      {
                        name: "Course name",
                        code: "Course code",
                        instructor: "Instructor (optional)",
                        location: "Location or meeting format (optional)",
                      }[k]
                    }
                    <input
                      required={k === "name" || k === "code"}
                      maxLength={
                        k === "code" ? 40 : k === "location" ? 160 : 120
                      }
                      value={classDraft[k]}
                      onChange={(e) =>
                        setClassDraft({ ...classDraft, [k]: e.target.value })
                      }
                    />
                  </label>
                ),
              )}
              <label>
                Description (optional)
                <textarea
                  maxLength={1000}
                  value={classDraft.description}
                  onChange={(e) =>
                    setClassDraft({
                      ...classDraft,
                      description: e.target.value,
                    })
                  }
                />
              </label>
              <label>
                Class color
                <select
                  value={classDraft.color}
                  onChange={(e) =>
                    setClassDraft({
                      ...classDraft,
                      color: e.target.value as CourseClass["color"],
                    })
                  }
                >
                  {classColors.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <div className="calendar-form-grid">
                <label>
                  Class start
                  <input
                    type="date"
                    required
                    value={classDraft.start}
                    onChange={(e) =>
                      setClassDraft({ ...classDraft, start: e.target.value })
                    }
                  />
                </label>
                <label>
                  Class end
                  <input
                    type="date"
                    min={classDraft.start}
                    required
                    value={classDraft.end}
                    onChange={(e) =>
                      setClassDraft({ ...classDraft, end: e.target.value })
                    }
                  />
                </label>
              </div>
              <label>
                Meeting time zone
                <input
                  required
                  placeholder="America/Los_Angeles"
                  value={classDraft.timezone}
                  onChange={(e) =>
                    setClassDraft({ ...classDraft, timezone: e.target.value })
                  }
                />
              </label>
              <h3 className="font-semibold">Weekly meetings</h3>
              <p className="text-sm text-stone-600">
                No meetings is fine for asynchronous classes. An end earlier
                than the start means overnight. Meetings block study time;
                accepted study is never moved automatically.
              </p>
              {classDraft.meetings.map((m, i) => (
                <fieldset className="calendar-window" key={i}>
                  <legend>Meeting {i + 1}</legend>
                  <div className="calendar-days">
                    {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
                      (d, n) => (
                        <label key={d}>
                          <input
                            type="checkbox"
                            checked={m.days.includes(n + 1)}
                            onChange={(e) =>
                              setClassDraft({
                                ...classDraft,
                                meetings: classDraft.meetings.map((v, j) =>
                                  i === j
                                    ? {
                                        ...m,
                                        days: e.target.checked
                                          ? [...m.days, n + 1].sort()
                                          : m.days.filter((x) => x !== n + 1),
                                      }
                                    : v,
                                ),
                              })
                            }
                          />
                          {d}
                        </label>
                      ),
                    )}
                  </div>
                  <div className="calendar-form-grid">
                    {(["start", "end"] as const).map((k) => (
                      <label key={k}>
                        Meeting {i + 1} {k}
                        <input
                          type="time"
                          required
                          value={m[k]}
                          onChange={(e) =>
                            setClassDraft({
                              ...classDraft,
                              meetings: classDraft.meetings.map((v, j) =>
                                i === j ? { ...m, [k]: e.target.value } : v,
                              ),
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="text-link mt-3"
                    onClick={() =>
                      setClassDraft({
                        ...classDraft,
                        meetings: classDraft.meetings.filter((_, j) => j !== i),
                      })
                    }
                  >
                    Remove meeting {i + 1}
                  </button>
                </fieldset>
              ))}
              <button
                className="secondary"
                type="button"
                disabled={classDraft.meetings.length >= 14}
                onClick={() =>
                  setClassDraft({
                    ...classDraft,
                    meetings: [
                      ...classDraft.meetings,
                      { days: [1], start: "09:00", end: "10:00" },
                    ],
                  })
                }
              >
                Add weekly meeting
              </button>
              {error && (
                <p role="alert" className="error-message">
                  {error}
                </p>
              )}
              <button className="primary block" type="submit">
                Save class
              </button>
            </fieldset>
          </form>
        </CalendarDialog>
      )}
      {organize && selected && (
        <CalendarDialog
          busy={busy}
          title="Organize existing assignments"
          close={() => {
            if (!busy) setOrganize(false);
          }}
        >
          <p className="mb-4">
            Link selected assignments to {selected.code} — {selected.name}.
            Titles, original course text, progress and deadlines stay unchanged.
          </p>
          {review ? (
            <>
              <h3 className="font-semibold">
                Review {chosen.length} assignment links
              </h3>
              <ul className="my-4">
                {unlinked
                  .filter((a) => chosen.includes(a.id))
                  .map((a) => (
                    <li key={a.id}>
                      {a.title} · {a.course} → {selected.code}
                    </li>
                  ))}
              </ul>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  void action(
                    () => academicApi.organize(selected.id, chosen),
                    "Assignments organized. Original course text preserved.",
                  )
                }
              >
                Confirm assignment links
              </button>
              <button
                className="secondary ml-2"
                disabled={busy}
                onClick={() => setReview(false)}
              >
                Back
              </button>
            </>
          ) : (
            <>
              <div className="space-y-3">
                {unlinked.map((a) => (
                  <label className="flex items-center gap-3" key={a.id}>
                    <input
                      className="w-4"
                      type="checkbox"
                      checked={chosen.includes(a.id)}
                      onChange={(e) =>
                        setChosen(
                          e.target.checked
                            ? [...chosen, a.id]
                            : chosen.filter((id) => id !== a.id),
                        )
                      }
                    />
                    {a.title} · {a.course}
                  </label>
                ))}
              </div>
              <button
                className="primary mt-5"
                disabled={!chosen.length || chosen.length > 100}
                onClick={() => setReview(true)}
              >
                Review assignment links
              </button>
            </>
          )}
          {error && (
            <p role="alert" className="error-message">
              {error}
            </p>
          )}
        </CalendarDialog>
      )}
    </section>
  );
}
