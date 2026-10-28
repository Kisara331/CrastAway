import type { Session } from "./calendar";
// Display only: the server remains authoritative for completion and unused time.
export function focusTiming(s: Session, now: number) {
  const start = s.actual_start ? Date.parse(s.actual_start) : NaN,
    planned = Date.parse(s.starts_at),
    end = Date.parse(s.ends_at);
  if (
    s.status !== "active" ||
    !Number.isFinite(now) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !Number.isFinite(planned) ||
    start < planned ||
    start >= end ||
    start > now
  )
    return null;
  return {
    elapsed: Math.floor((now - start) / 1000),
    remaining: Math.max(0, Math.ceil((end - now) / 1000)),
    percent: Math.min(100, (100 * (now - start)) / (end - start)),
  };
}
export function clockLabel(seconds: number) {
  return (
    Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0") +
    ":" +
    (seconds % 60).toString().padStart(2, "0")
  );
}
