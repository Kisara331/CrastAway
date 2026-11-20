import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  addDays,
  dayLabel,
  durationLabel,
  localDay,
  timeLabel,
} from "../calendar";
import type { CalendarData, Occurrence, Proposal, Session } from "../calendar";
import {
  clockMinutes,
  protectedItems,
  dayBounds,
  layoutDay,
  slotTime,
  validSlot,
} from "../calendar-layout";

type Item = {
  key: string;
  start: number;
  end: number;
  title: string;
  category: string;
  label: string;
  occurrence?: Occurrence;
  session?: Session;
  draft?: boolean;
};
const category = (value: string) =>
  value === "classes" ? "classes" : value === "work" ? "work" : "personal";
export default function TimeGrid({
  data,
  hourPixels,
  proposal,
  from,
  count,
  busy,
  openEvent,
  openSession,
  openPreview,
  create,
}: {
  data: CalendarData;
  hourPixels: number;
  proposal: Proposal | null;
  from: string;
  count: number;
  busy: boolean;
  openEvent: (event: Occurrence) => void;
  openSession: (session: Session) => void;
  openPreview: (session: Session) => void;
  create: (date: string, time: string) => void;
}) {
  const zone = data.preferences.timezone;
  const [now, setNow] = useState(Date.now);
  const scroll = useRef<HTMLDivElement>(null);
  const positioned = useRef<{ scope: string; pixels: number } | null>(null);
  const [focused, setFocused] = useState(36);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const dates = useMemo(
    () => Array.from({ length: count }, (_, i) => addDays(from, i)),
    [from, count],
  );
  const items = useMemo<Item[]>(
    () => [
      ...data.occurrences.map((o) => ({
        key: "event-" + o.id + o.occurrence,
        start: o.start,
        end: o.end,
        title: o.title,
        category: category(o.category),
        label:
          o.source === "class"
            ? "My Classes · view class"
            : "Manual · " + o.category,
        occurrence: o,
      })),
      ...data.sessions
        .filter((s) => s.status !== "canceled")
        .map((s) => ({
          key: s.id,
          start: Date.parse(s.starts_at),
          end: Date.parse(s.ends_at),
          title: s.title,
          category: "study",
          label: proposal?.data.cancelIds?.includes(s.id)
            ? "Will be canceled if approved"
            : "Accepted study · " + s.status,
          session: s,
        })),
      ...(proposal?.data.sessions || []).map((s, i) => ({
        key: "preview-" + i,
        start: Date.parse(s.starts_at),
        end: Date.parse(s.ends_at),
        title: s.title,
        category: "study",
        label: "Proposed study · preview",
        session: s,
        draft: true,
      })),
    ],
    [data, proposal],
  );
  const protectedLayouts = useMemo(
    () =>
      dates.map((date) =>
        layoutDay(protectedItems(data, from, count), date, zone),
      ),
    [data, dates, from, count, zone],
  );
  const layouts = useMemo(
    () => dates.map((date) => layoutDay(items, date, zone)),
    [items, dates, zone],
  );
  useLayoutEffect(() => {
    const element = scroll.current;
    if (!element || busy) return;
    const scope = [from, count, zone].join("/");
    const previous = positioned.current;
    if (previous?.scope === scope) {
      if (previous.pixels !== hourPixels) {
        // Keep the same visible time when density changes.
        const gridTop = element.querySelector<HTMLElement>(".time-day")!;
        const offset =
          gridTop.getBoundingClientRect().top -
          element.getBoundingClientRect().top +
          element.scrollTop;
        element.scrollTop = Math.max(
          0,
          offset +
            ((element.scrollTop - offset) * hourPixels) / previous.pixels,
        );
      }
      positioned.current = { scope, pixels: hourPixels };
      return;
    }
    const current = Date.now();
    const today = localDay(current, zone);
    const todayIndex = dates.indexOf(today);
    const currentMinute = clockMinutes(current, zone);
    const first =
      todayIndex >= 0
        ? layouts[todayIndex].find((item) => item.end > current)
        : layouts.flat().sort((a, b) => a.start - b.start)[0];
    const minutes =
      todayIndex >= 0
        ? first && first.top > currentMinute + 120
          ? first.top
          : currentMinute
        : (first?.top ?? 480);
    positioned.current = { scope, pixels: hourPixels };
    element.scrollTo({
      top: Math.max(0, (minutes / 60) * hourPixels - 60),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }, [from, count, zone, hourPixels, busy, dates, layouts]);
  return (
    <div
      ref={scroll}
      className="time-grid-scroll"
      aria-label={count === 1 ? "day calendar" : "week calendar"}
      tabIndex={0}
    >
      <div
        className="time-grid"
        style={
          {
            "--hour-height": hourPixels + "px",
            gridTemplateColumns: `64px repeat(${count}, minmax(${count === 1 ? "220px" : "150px"}, 1fr))`,
          } as import("react").CSSProperties
        }
      >
        <div className="time-corner time-heading">Time</div>
        {dates.map((date) => (
          <header
            key={date}
            className={
              "time-heading " +
              (date === localDay(now, zone) ? "time-today" : "")
            }
          >
            <strong>{dayLabel(date)}</strong>
            {date === localDay(now, zone) && <span>Today</span>}
            {dayBounds(date, zone).end - dayBounds(date, zone).start !==
              86400000 && <small>Clock change · UTC offsets shown</small>}
          </header>
        ))}
        <div className="time-gutter time-deadline-label">All day</div>
        {dates.map((date) => (
          <div
            key={date}
            className="time-deadlines"
            aria-label={dayLabel(date) + " deadlines"}
          >
            {data.assignments
              .filter((a) => a.due === date && a.progress < 100)
              .map((a) => (
                <Link key={a.id} to="/assignments" className="time-deadline">
                  ◆ Due: {a.title}
                </Link>
              ))}
          </div>
        ))}
        <div
          className="time-hours time-gutter"
          style={{ height: 24 * hourPixels }}
        >
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} style={{ top: h * hourPixels }}>
              {h % 12 || 12} {h < 12 ? "AM" : "PM"}
            </span>
          ))}
        </div>
        {dates.map((date, dayIndex) => (
          <section
            key={date}
            className="time-day"
            aria-label={dayLabel(date)}
            style={{ height: 24 * hourPixels }}
          >
            {protectedLayouts[dayIndex].map((item) => (
              <div
                key={item.key + item.segment}
                className="time-protected tone-protected"
                style={{
                  top: (item.top / 60) * hourPixels,
                  height: (item.height / 60) * hourPixels,
                }}
              >
                <span>{item.title}</span>
              </div>
            ))}
            {Array.from({ length: 96 }, (_, i) => (
              <button
                key={i}
                type="button"
                className="time-slot"
                disabled={busy}
                tabIndex={focused === dayIndex * 96 + i ? 0 : -1}
                aria-label={"Add event " + date + " at " + slotTime(i * 15)}
                style={{ top: (i * hourPixels) / 4, height: hourPixels / 4 }}
                onFocus={() => setFocused(dayIndex * 96 + i)}
                onClick={() => create(date, slotTime(i * 15))}
                onKeyDown={(e) => {
                  const delta = {
                    ArrowDown: 1,
                    ArrowUp: -1,
                    ArrowRight: 96,
                    ArrowLeft: -96,
                  }[e.key];
                  if (delta === undefined) return;
                  e.preventDefault();
                  const next = Math.max(
                    0,
                    Math.min(count * 96 - 1, dayIndex * 96 + i + delta),
                  );
                  setFocused(next);
                  scroll.current
                    ?.querySelectorAll<HTMLButtonElement>(".time-slot")
                    [next]?.focus();
                }}
              />
            ))}
            {layouts[dayIndex].map((item) => (
              <button
                key={item.key + "-" + item.segment}
                type="button"
                className={`time-event ${(item.height / 60) * hourPixels < 32 ? "time-event-short" : ""} tone-${item.category} ${item.draft ? "time-preview" : ""} ${item.occurrence?.source === "class" ? "class-color-" + item.occurrence.color : ""}`}
                aria-label={
                  item.label +
                  " " +
                  item.title +
                  " " +
                  timeLabel(item.start, zone) +
                  "–" +
                  timeLabel(item.end, zone) +
                  " UTC" +
                  item.offset
                }
                disabled={busy}
                style={{
                  top: (item.top / 60) * hourPixels,
                  height: (item.height / 60) * hourPixels,
                  left: `calc(${(item.lane / item.lanes) * 100}% + 2px)`,
                  width: `calc(${100 / item.lanes}% - 4px)`,
                }}
                title={
                  item.label +
                  " · " +
                  item.title +
                  " · " +
                  timeLabel(item.start, zone) +
                  "–" +
                  timeLabel(item.end, zone) +
                  " · UTC" +
                  item.offset
                }
                onClick={() =>
                  item.occurrence
                    ? openEvent(item.occurrence)
                    : item.draft
                      ? openPreview(item.session!)
                      : openSession(item.session!)
                }
              >
                <span className="sr-only">{item.label} </span>
                <strong>
                  {item.draft && (item.height / 60) * hourPixels < 32
                    ? "Preview · "
                    : ""}
                  {item.title}
                </strong>
                <span>
                  {timeLabel(item.start, zone)}–{timeLabel(item.end, zone)}
                </span>
                {item.draft && <small>Preview</small>}
                {dayBounds(date, zone).end - dayBounds(date, zone).start !==
                  86400000 && (
                  <small>
                    UTC{item.offset} · {durationLabel(item.height)}
                  </small>
                )}
              </button>
            ))}
            {localDay(now, zone) === date && (
              <div
                className="time-now"
                aria-label={"Current time " + timeLabel(now, zone)}
                style={{ top: (clockMinutes(now, zone) / 60) * hourPixels }}
              >
                <span />
              </div>
            )}
          </section>
        ))}
      </div>
      <p className="sr-only">
        Use arrow keys between time slots, then Enter to add an event. Use Tab
        to open event details.
      </p>
    </div>
  );
}
export { validSlot };
