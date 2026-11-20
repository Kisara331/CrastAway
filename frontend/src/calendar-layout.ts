import { Temporal } from "@js-temporal/polyfill";
export const clockMinutes = (time: string | number, zone: string) => {
  const z = Temporal.Instant.fromEpochMilliseconds(
    typeof time === "number" ? time : Date.parse(time),
  ).toZonedDateTimeISO(zone);
  return z.hour * 60 + z.minute + z.second / 60;
};
export function dayBounds(date: string, zone: string) {
  const start = Temporal.PlainDate.from(date).toZonedDateTime(zone);
  return {
    start: start.epochMilliseconds,
    end: start.add({ days: 1 }).epochMilliseconds,
  };
}
export function slotTime(minutes: number) {
  return (
    String(Math.floor(minutes / 60) % 24).padStart(2, "0") +
    ":" +
    String(minutes % 60).padStart(2, "0")
  );
}
export function validSlot(date: string, minutes: number, zone: string) {
  try {
    Temporal.ZonedDateTime.from(
      date + "T" + slotTime(minutes) + "[" + zone + "]",
      { disambiguation: "reject" },
    );
    return true;
  } catch {
    return false;
  }
}
export type TimedItem = { key: string; start: number; end: number };
export type Segment<T> = T & {
  top: number;
  height: number;
  offset: string;
  lane: number;
  lanes: number;
  segment: number;
};
// Split at midnight and offset changes. A repeated fall-back hour occupies
// parallel lanes; spring's skipped hour stays empty. Segment height is elapsed
// time, never a negative wall-clock subtraction.
export function layoutDay<T extends TimedItem>(
  items: T[],
  date: string,
  zone: string,
): Segment<T>[] {
  const bounds = dayBounds(date, zone);
  const result: Segment<T>[] = [];
  for (const item of items) {
    let cursor = Math.max(item.start, bounds.start);
    const end = Math.min(item.end, bounds.end);
    let segment = 0;
    while (cursor < end) {
      const z =
        Temporal.Instant.fromEpochMilliseconds(cursor).toZonedDateTimeISO(zone);
      const transition = z.getTimeZoneTransition("next");
      const stop = Math.min(end, transition?.epochMilliseconds ?? end);
      result.push({
        ...item,
        start: cursor,
        end: stop,
        top: clockMinutes(cursor, zone),
        height: (stop - cursor) / 60000,
        offset: z.offset,
        lane: 0,
        lanes: 1,
        segment: segment++,
      });
      cursor = stop;
    }
  }
  result.sort(
    (a, b) =>
      a.top - b.top || b.height - a.height || a.key.localeCompare(b.key),
  );
  let group: Segment<T>[] = [],
    laneEnds: number[] = [],
    groupEnd = -1;
  const finish = () =>
    group.forEach((item) => {
      item.lanes = laneEnds.length;
    });
  for (const item of result) {
    if (item.top >= groupEnd) {
      finish();
      group = [];
      laneEnds = [];
      groupEnd = -1;
    }
    let lane = laneEnds.findIndex((end) => end <= item.top);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = item.top + item.height;
    item.lane = lane;
    group.push(item);
    groupEnd = Math.max(groupEnd, item.top + item.height);
  }
  finish();
  return result;
}

// These are visual overlays of saved preferences and accepted-session spacing.
export function eventDuration(
  date: string,
  start: string,
  end: string,
  zone: string,
) {
  try {
    const day = Temporal.PlainDate.from(date);
    const first = day
      .toPlainDateTime(start)
      .toZonedDateTime(zone, { disambiguation: "earlier" });
    const last = (end <= start ? day.add({ days: 1 }) : day)
      .toPlainDateTime(end)
      .toZonedDateTime(zone, { disambiguation: "later" });
    return (last.epochMilliseconds - first.epochMilliseconds) / 60000;
  } catch {
    return 0;
  }
}
export function protectedItems(
  data: import("./calendar").CalendarData,
  from: string,
  count: number,
): (TimedItem & { title: string })[] {
  const p = data.preferences;
  const items: (TimedItem & { title: string })[] = [];
  const add = (
    date: Temporal.PlainDate,
    start: string,
    end: string,
    title: string,
  ) => {
    const first = date
      .toPlainDateTime(start)
      .toZonedDateTime(p.timezone, { disambiguation: "earlier" });
    const last = (end <= start ? date.add({ days: 1 }) : date)
      .toPlainDateTime(end)
      .toZonedDateTime(p.timezone, { disambiguation: "later" });
    items.push({
      key: title + date.toString() + start,
      start: first.epochMilliseconds,
      end: last.epochMilliseconds,
      title,
    });
  };
  for (let i = -1; i < count; i++) {
    const date = Temporal.PlainDate.from(from).add({ days: i });
    if (p.bedtime && p.wakeTime) add(date, p.bedtime, p.wakeTime, "Sleep");
    for (const w of p.protectedTime || [])
      if (w.days.includes(date.dayOfWeek))
        add(date, w.start, w.end, "Protected time");
  }
  const spacing = Math.max(p.breakMinutes || 0, p.bufferMinutes || 0) * 60000;
  for (const s of data.sessions) {
    if (s.status === "canceled") continue;
    const plannedStart = Date.parse(s.starts_at),
      plannedEnd = Date.parse(s.ends_at);
    const actualStart = Date.parse(s.actual_start || ""),
      actualEnd = Date.parse(s.actual_end || "");
    const recorded =
      ["completed", "missed"].includes(s.status) &&
      actualStart >= plannedStart &&
      actualStart < plannedEnd &&
      actualEnd > actualStart;
    if (s.status === "missed" && !recorded) continue;
    const end = recorded ? actualEnd : plannedEnd;
    if (spacing)
      items.push({
        key: "break-" + s.id,
        start: end,
        end: end + spacing,
        title: "Break / buffer",
      });
  }
  return items;
}
