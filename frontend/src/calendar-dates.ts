export const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const addDays = (date: string, count: number) => {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
};
export const weekday = (date: string) =>
  (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7;
export const dateInZone = (date: Date, timezone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(date)
    .reduce(
      (parts, p) => ({ ...parts, [p.type]: p.value }),
      {} as Record<string, string>,
    );
export function todayInZone(timezone: string) {
  const p = dateInZone(new Date(), timezone);
  return `${p.year}-${p.month}-${p.day}`;
}
export function localDay(time: string | number, timezone: string) {
  const p = dateInZone(new Date(time), timezone);
  return `${p.year}-${p.month}-${p.day}`;
}
export const timeLabel = (time: string | number, timezone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(time));
export const dayLabel = (date: string) =>
  new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
export const durationLabel = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${Number((minutes / 60).toFixed(1))} hr`;
