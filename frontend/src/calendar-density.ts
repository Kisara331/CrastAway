export const calendarDensities = {
  Compact: 42,
  Comfortable: 60,
  Spacious: 78,
} as const;
export type CalendarDensity = keyof typeof calendarDensities;
export const densityStorageKey = "crastaway.calendar-density";
export function readCalendarDensity(): CalendarDensity {
  try {
    const saved = localStorage.getItem(densityStorageKey);
    return saved && Object.hasOwn(calendarDensities, saved)
      ? (saved as CalendarDensity)
      : "Compact";
  } catch {
    return "Compact";
  }
}
export function saveCalendarDensity(density: CalendarDensity) {
  try {
    localStorage.setItem(densityStorageKey, density);
  } catch {
    /* Keep the selected density for this page when storage is unavailable. */
  }
}
