import type { CourseClass } from "../academics";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { isAssignment } from "../planner";
import type { Assignment } from "../planner";

export default function AssignmentForm({
  initial,
  courses,
  classes,
  onSave,
  onClose,
  busy,
  saveError,
}: {
  initial: Assignment;
  courses: string[];
  classes?: CourseClass[];
  onSave: (a: Assignment) => void;
  onClose: () => void;
  busy: boolean;
  saveError: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function submit(event: FormEvent) {
    event.preventDefault();
    const cleaned = {
      ...draft,
      title: draft.title.trim(),
      course: draft.course.trim(),
    };
    if (!isAssignment(cleaned)) {
      setError(
        "Check all fields. Add a title, course, valid date, and numbers within the indicated ranges.",
      );
      return;
    }
    onSave(cleaned);
  }
  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else onClose();
      }}
      aria-labelledby="assignment-title"
      className="assignment-dialog"
    >
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="eyebrow">MAKE ROOM FOR WHAT MATTERS</p>
              <h2 id="assignment-title">
                {initial.title ? "Edit assignment" : "Add an assignment"}
              </h2>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Close form"
              onClick={onClose}
            >
              ×
            </button>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2">
              Assignment title
              <input
                autoFocus
                required
                maxLength={160}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="e.g. Search algorithms homework"
              />
            </label>
            {classes && (
              <label className="sm:col-span-2">
                Class (optional)
                <select
                  value={draft.class_id || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      class_id: e.target.value || null,
                      course:
                        draft.course ||
                        classes.find((c) => c.id === e.target.value)?.code ||
                        "",
                    })
                  }
                >
                  <option value="">No class — keep original course text</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                      {c.archived ? " (archived)" : ""}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-stone-500">
                  Your original Course text is preserved independently.
                </span>
              </label>
            )}
            <label>
              Course
              <input
                required
                maxLength={80}
                list="courses"
                value={draft.course}
                onChange={(e) => setDraft({ ...draft, course: e.target.value })}
                placeholder="e.g. CS 4200"
              />
              <datalist id="courses">
                {courses.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label>
              Due date
              <input
                required
                type="date"
                value={draft.due}
                onChange={(e) => setDraft({ ...draft, due: e.target.value })}
              />
            </label>
            <label>
              Total estimated hours
              <input
                required
                type="number"
                min="0.25"
                max="1000"
                step="0.25"
                value={draft.hours}
                onChange={(e) =>
                  setDraft({ ...draft, hours: e.target.valueAsNumber })
                }
              />
            </label>
            <details className="sm:col-span-2">
              <summary className="text-link cursor-pointer">
                More options
              </summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label>
                  Grade weight (%)
                  <input
                    required
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={draft.weight}
                    onChange={(e) =>
                      setDraft({ ...draft, weight: e.target.valueAsNumber })
                    }
                  />
                </label>
                <label>
                  Difficulty
                  <select
                    value={draft.difficulty}
                    onChange={(e) =>
                      setDraft({ ...draft, difficulty: Number(e.target.value) })
                    }
                  >
                    {[
                      "Very easy",
                      "Easy",
                      "Moderate",
                      "Challenging",
                      "Very challenging",
                    ].map((label, i) => (
                      <option value={i + 1} key={label}>
                        {i + 1} — {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Progress (%)
                  <input
                    required
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={draft.progress}
                    onChange={(e) =>
                      setDraft({ ...draft, progress: e.target.valueAsNumber })
                    }
                  />
                </label>
              </div>
            </details>
          </div>
          {(error || saveError) && (
            <p role="alert" className="error-message">
              {error || saveError}
            </p>
          )}
          <div className="mt-7 flex justify-end gap-3">
            <button type="button" className="secondary" onClick={onClose}>
              Cancel
            </button>
            <button className="primary">
              {busy ? "Saving…" : "Save assignment"}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
