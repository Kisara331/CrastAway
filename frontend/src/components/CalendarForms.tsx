import { eventDuration } from "../calendar-layout";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { calendarApi, days, durationLabel } from "../calendar";
import type {
  CalendarEvent,
  EventData,
  Preferences,
  Window,
} from "../calendar";

export function CalendarDialog({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="calendar-dialog"
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else close();
      }}
      aria-label={title}
    >
      <div className="flex items-start justify-between gap-4 mb-5">
        <h2>{title}</h2>
        <button
          className="secondary"
          disabled={busy}
          onClick={close}
          aria-label="Close dialog"
        >
          Close
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Days({
  value,
  change,
}: {
  value: number[];
  change: (days: number[]) => void;
}) {
  return (
    <div className="calendar-days">
      {days.map((day, i) => (
        <label key={day}>
          <input
            type="checkbox"
            checked={value.includes(i + 1)}
            onChange={(e) =>
              change(
                e.target.checked
                  ? [...value, i + 1].sort()
                  : value.filter((d) => d !== i + 1),
              )
            }
          />
          {day}
        </label>
      ))}
    </div>
  );
}
export function EventDialog({
  event,
  occurrence,
  startTime,
  timezone,
  date,
  close,
  saved,
}: {
  event?: CalendarEvent;
  occurrence?: string;
  startTime?: string;
  timezone: string;
  date: string;
  close: () => void;
  saved: () => Promise<void>;
}) {
  const [scope, setScope] = useState<"occurrence" | "series">(
    event?.data.repeatDays.length ? "occurrence" : "series",
  );
  const source =
    scope === "occurrence" && occurrence
      ? event?.data.exceptions?.[occurrence] || event?.data
      : event?.data;
  const initial = (source?: EventData): EventData =>
    source
      ? {
          title: source.title,
          category: source.category,
          date: scope === "occurrence" ? occurrence! : source.date,
          start: source.start,
          end: source.end,
          repeatDays: [...source.repeatDays],
          until: source.until,
        }
      : {
          title: "",
          category: "classes",
          date,
          start: startTime || "09:00",
          end: startTime
            ? String((Number(startTime.slice(0, 2)) + 1) % 24).padStart(
                2,
                "0",
              ) + startTime.slice(2)
            : "10:00",
          repeatDays: [],
          until: null,
        };
  const [form, setForm] = useState<EventData>(() => initial(source));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const field = <K extends keyof EventData>(key: K, value: EventData[K]) =>
    setForm((old) => ({ ...old, [key]: value }));
  async function save(remove = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const instance = scope === "occurrence" ? occurrence : undefined;
      if (remove) await calendarApi.deleteEvent(event!.id, instance);
      else await calendarApi.event(form, event?.id, instance);
      await saved();
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <CalendarDialog
      title={event ? "Edit commitment" : "Add Event"}
      close={close}
      busy={busy}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-4"
      >
        <p className="text-sm text-stone-500">
          {durationLabel(
            eventDuration(form.date, form.start, form.end, timezone),
          )}{" "}
          scheduled · {timezone}
        </p>
        {event && event.data.repeatDays.length > 0 && (
          <label>
            Edit scope
            <select
              value={scope}
              onChange={(e) => {
                const next = e.target.value as typeof scope;
                setScope(next);
                const raw =
                  next === "occurrence"
                    ? event.data.exceptions?.[occurrence!] || event.data
                    : event.data;
                setForm({
                  title: raw.title,
                  category: raw.category,
                  date: next === "occurrence" ? occurrence! : raw.date,
                  start: raw.start,
                  end: raw.end,
                  repeatDays: raw.repeatDays,
                  until: raw.until,
                });
              }}
            >
              <option value="occurrence">Only this occurrence</option>
              <option value="series">
                Entire series (keep existing exceptions)
              </option>
            </select>
          </label>
        )}
        <label>
          Event title
          <input
            required
            maxLength={120}
            value={form.title}
            onChange={(e) => field("title", e.target.value)}
            autoFocus
          />
        </label>
        <div className="calendar-form-grid">
          <label>
            Category
            <select
              value={form.category}
              onChange={(e) => field("category", e.target.value)}
            >
              {[
                "classes",
                "work",
                "personal",
                "exercise",
                "meals",
                "other",
              ].map((c) => (
                <option key={c} value={c}>
                  {c[0].toUpperCase() + c.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input
              type="date"
              required
              disabled={scope === "occurrence"}
              value={form.date}
              onChange={(e) => field("date", e.target.value)}
            />
          </label>
          <label>
            Start time
            <input
              type="time"
              required
              value={form.start}
              onChange={(e) => field("start", e.target.value)}
            />
          </label>
          <label>
            End time
            <input
              type="time"
              required
              value={form.end}
              onChange={(e) => field("end", e.target.value)}
            />
          </label>
        </div>
        {form.end < form.start && (
          <p className="text-sm">
            Ends the following day. This entire interval is protected.
          </p>
        )}
        {scope !== "occurrence" && (
          <fieldset>
            <legend className="text-sm font-medium">
              Repeat weekly on (leave empty for one time)
            </legend>
            <Days
              value={form.repeatDays}
              change={(v) => field("repeatDays", v)}
            />
            {form.repeatDays.length > 0 && (
              <label>
                Repeat until (optional)
                <input
                  type="date"
                  min={form.date}
                  value={form.until || ""}
                  onChange={(e) => field("until", e.target.value || null)}
                />
              </label>
            )}
          </fieldset>
        )}
        <p className="text-sm text-stone-500">
          Manual commitment · CrastAway will never move this event.
        </p>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button className="primary" disabled={busy}>
            Save Event
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          {event && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    scope === "occurrence"
                      ? "Delete only this occurrence?"
                      : "Delete this event and all its occurrences?",
                  )
                )
                  void save(true);
              }}
            >
              Delete {scope === "occurrence" ? "occurrence" : "event"}
            </button>
          )}
        </div>
      </form>
    </CalendarDialog>
  );
}
function Windows({
  title,
  value,
  change,
  overnight = false,
}: {
  title: string;
  value: Window[];
  change: (value: Window[]) => void;
  overnight?: boolean;
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="font-semibold">{title}</legend>
      {value.map((w, i) => (
        <div key={i} className="calendar-window">
          <Days
            value={w.days}
            change={(v) =>
              change(
                value.map((old, n) => (n === i ? { ...old, days: v } : old)),
              )
            }
          />
          <div className="calendar-form-grid">
            <label>
              {title} start
              <input
                type="time"
                required
                value={w.start}
                onChange={(e) =>
                  change(
                    value.map((old, n) =>
                      n === i ? { ...old, start: e.target.value } : old,
                    ),
                  )
                }
              />
            </label>
            <label>
              {title} end
              <input
                type="time"
                required
                value={w.end}
                onChange={(e) =>
                  change(
                    value.map((old, n) =>
                      n === i ? { ...old, end: e.target.value } : old,
                    ),
                  )
                }
              />
            </label>
          </div>
          <button
            type="button"
            className="text-sm underline mt-2"
            onClick={() => change(value.filter((_, n) => n !== i))}
          >
            Remove window {i + 1}
          </button>
          {overnight && w.end < w.start && (
            <p className="text-xs mt-2">Ends the following day.</p>
          )}
        </div>
      ))}
      <button
        type="button"
        className="secondary"
        disabled={value.length >= 21}
        onClick={() =>
          change([
            ...value,
            {
              days: [1, 2, 3, 4, 5],
              start: overnight ? "18:00" : "09:00",
              end: overnight ? "19:00" : "21:00",
            },
          ])
        }
      >
        Add {title.toLowerCase()}
      </button>
    </fieldset>
  );
}
export function AvailabilityDialog({
  preferences,
  close,
  saved,
}: {
  preferences: Preferences;
  close: () => void;
  saved: () => Promise<void>;
}) {
  const [form, setForm] = useState(preferences),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const field = <K extends keyof Preferences>(key: K, value: Preferences[K]) =>
    setForm((old) => ({ ...old, [key]: value }));
  return (
    <CalendarDialog title="My Availability" close={close}>
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            await calendarApi.preferences(form);
            await saved();
            close();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="text-sm text-stone-600">
          These are editable defaults. Add your real classes, shifts, sleep and
          personal time before generating a plan. Existing accepted sessions
          stay in place when preferences change.
        </p>
        <label>
          Time zone
          <input
            required
            list="calendar-zones"
            value={form.timezone}
            onChange={(e) => field("timezone", e.target.value)}
          />
          <datalist id="calendar-zones">
            {[
              Intl.DateTimeFormat().resolvedOptions().timeZone,
              "UTC",
              "America/Los_Angeles",
              "America/New_York",
              "Europe/London",
              "Asia/Kolkata",
            ]
              .filter((z, i, all) => all.indexOf(z) === i)
              .map((z) => (
                <option key={z} value={z} />
              ))}
          </datalist>
        </label>
        <button
          type="button"
          className="text-sm underline"
          onClick={() =>
            field("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone)
          }
        >
          Use my device’s time zone
        </button>
        <div className="calendar-form-grid">
          <label>
            Bedtime
            <input
              type="time"
              required
              value={form.bedtime}
              onChange={(e) => field("bedtime", e.target.value)}
            />
          </label>
          <label>
            Wake-up time
            <input
              type="time"
              required
              value={form.wakeTime}
              onChange={(e) => field("wakeTime", e.target.value)}
            />
          </label>
        </div>
        <p className="text-sm">
          Sleep is protected every day, including across midnight.
        </p>
        <Windows
          title="Study windows"
          value={form.windows}
          change={(v) => field("windows", v)}
        />
        <p className="text-xs text-stone-500">
          Study windows must end on the same day. Split overnight availability
          into separate days. No windows means no available study time.
        </p>
        <Windows
          title="Protected personal time"
          value={form.protectedTime}
          change={(v) => field("protectedTime", v)}
          overnight
        />
        <div className="calendar-form-grid">
          {(
            [
              ["maxDailyMinutes", "Daily study limit (minutes)", 15, 720],
              ["sessionMinutes", "Session duration (minutes)", 15, 120],
              ["breakMinutes", "Break duration (minutes)", 5, 60],
              ["breakEvery", "Break after every N sessions", 1, 4],
              ["bufferMinutes", "Activity buffer (minutes)", 0, 60],
            ] as const
          ).map(([key, title, min, max]) => (
            <label key={key}>
              {title}
              <input
                type="number"
                required
                min={min}
                max={max}
                step="1"
                value={form[key]}
                onChange={(e) => field(key, Number(e.target.value))}
              />
            </label>
          ))}
        </div>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          Save Availability
        </button>
      </form>
    </CalendarDialog>
  );
}
