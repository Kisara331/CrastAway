import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    try {
      return Temporal.PlainDate.from(s).toString() === s;
    } catch {
      return false;
    }
  });
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const days = z
  .array(z.number().int().min(1).max(7))
  .max(7)
  .refine((a) => new Set(a).size === a.length);
const window = z
  .object({ days, start: time, end: time })
  .strict()
  .refine((w) => w.start !== w.end);
export const preferencesSchema = z
  .object({
    timezone: z
      .string()
      .max(100)
      .refine((s) => {
        try {
          Temporal.Now.zonedDateTimeISO(s);
          return !/^[+-]/.test(s);
        } catch {
          return false;
        }
      }),
    bedtime: time,
    wakeTime: time,
    windows: z
      .array(window)
      .max(21)
      .refine((ws) => ws.every((w) => w.start < w.end)),
    protectedTime: z.array(window).max(21),
    maxDailyMinutes: z.number().int().min(15).max(720),
    sessionMinutes: z.number().int().min(15).max(120),
    breakMinutes: z.number().int().min(5).max(60),
    breakEvery: z.number().int().min(1).max(4),
    bufferMinutes: z.number().int().min(0).max(60),
  })
  .strict()
  .refine((p) => p.bedtime !== p.wakeTime);
export const defaultPreferences = () => ({
  timezone: "UTC",
  bedtime: "23:00",
  wakeTime: "07:00",
  windows: [{ days: [1, 2, 3, 4, 5, 6, 7], start: "09:00", end: "21:00" }],
  protectedTime: [],
  maxDailyMinutes: 180,
  sessionMinutes: 45,
  breakMinutes: 10,
  breakEvery: 1,
  bufferMinutes: 5,
});
export const eventSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    category: z.enum([
      "classes",
      "work",
      "personal",
      "exercise",
      "meals",
      "other",
    ]),
    date: dateSchema,
    start: time,
    end: time,
    repeatDays: days,
    until: dateSchema.nullable(),
  })
  .strict()
  .refine((e) => e.start !== e.end && (!e.until || e.until >= e.date));

export const plusDays = (day, count) =>
  Temporal.PlainDate.from(day).add({ days: count }).toString();
export const localDate = (ms, zone) =>
  Temporal.Instant.fromEpochMilliseconds(ms)
    .toZonedDateTimeISO(zone)
    .toPlainDate()
    .toString();
export function timestamp(date, time, zone, disambiguation = "compatible") {
  return Temporal.PlainDate.from(date)
    .toPlainDateTime(time)
    .toZonedDateTime(zone, { disambiguation }).epochMilliseconds;
}
export function interval(date, start, end, zone, blocking = true) {
  // Conservative edges protect both folds of DST and never invent availability in a gap.
  return {
    start: timestamp(date, start, zone, blocking ? "earlier" : "later"),
    end: timestamp(
      end <= start ? plusDays(date, 1) : date,
      end,
      zone,
      blocking ? "later" : "earlier",
    ),
  };
}
export function occurs(event, date) {
  return (
    date >= event.date &&
    (!event.until || date <= event.until) &&
    (event.repeatDays.length
      ? event.repeatDays.includes(Temporal.PlainDate.from(date).dayOfWeek)
      : date === event.date)
  );
}
export function expandEvents(events, from, to, zone) {
  const result = [];
  for (
    let date = plusDays(from, -2);
    date <= plusDays(to, 2);
    date = plusDays(date, 1)
  ) {
    for (const row of events) {
      const e = row.data;
      if (e.source !== "class" && (date < plusDays(from, -1) || date > to))
        continue;
      if (!occurs(e, date)) continue;
      const override = e.exceptions?.[date];
      if (override === null) continue;
      const current = override || e;
      result.push({
        id: row.id,
        occurrence: date,
        title: current.title,
        category: current.category,
        ...interval(date, current.start, current.end, e.timezone || zone),
        source: e.source || "manual",
        ...(e.source === "class"
          ? {
              classId: e.classId,
              color: e.color,
              location: e.location,
              timezone: e.timezone,
            }
          : {}),
      });
      if (e.clipUntil)
        result[result.length - 1].end = Math.min(
          result[result.length - 1].end,
          timestamp(plusDays(e.clipUntil, 1), "00:00", e.timezone || zone),
        );
      if (e.source === "class") {
        const last = result[result.length - 1];
        if (
          last.start >= timestamp(plusDays(to, 1), "00:00", zone) ||
          last.end <= timestamp(plusDays(from, -1), "00:00", zone)
        )
          result.pop();
      }
    }
  }
  return result;
}
