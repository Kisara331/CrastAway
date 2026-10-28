import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  calendarApi,
  todayInZone,
  addDays,
  localDay,
  timeLabel,
  type CalendarData,
} from "../calendar";
export default function TodaySchedule() {
  const [data, setData] = useState<CalendarData | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let canceled = false;
    const today = todayInZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    setError("");
    calendarApi
      .load(addDays(today, -1), addDays(today, 1))
      .then((d) => {
        if (!canceled) setData(d);
      })
      .catch((e) => {
        if (!canceled) setError(e.message);
      });
    return () => {
      canceled = true;
    };
  }, [retry]);
  const zone = data?.preferences.timezone || "UTC",
    today = todayInZone(zone),
    sessions =
      data?.sessions
        .filter(
          (s) =>
            ["planned", "active"].includes(s.status) &&
            localDay(s.starts_at, zone) === today,
        )
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at)) || [];
  return (
    <section className="panel" aria-label="Today's scheduled study">
      <h2>Today’s schedule</h2>
      {error ? (
        <p role="alert" className="mt-3 text-sm">
          {error}
          <button
            className="text-link ml-2"
            onClick={() => setRetry((n) => n + 1)}
          >
            Retry schedule
          </button>
        </p>
      ) : !data ? (
        <p className="mt-3 text-sm">Loading schedule…</p>
      ) : sessions.length ? (
        <ul className="upcoming-list">
          {sessions.map((s) => (
            <li key={s.id}>
              <Link className="text-link" to={"/calendar?session=" + s.id}>
                {s.title}
                <span className="block mt-1">
                  {s.status === "active" ? "In progress · " : ""}
                  {timeLabel(s.starts_at, zone)}–{timeLabel(s.ends_at, zone)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-stone-600">
          No study sessions scheduled today. Keep the space, or plan a block in
          Calendar.
        </p>
      )}
      <Link className="text-link mt-4 inline-block" to="/calendar">
        Open Calendar →
      </Link>
    </section>
  );
}
