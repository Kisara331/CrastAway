import { afterEach, expect, it, vi } from "vitest";
import {
  calendarDensities,
  readCalendarDensity,
  saveCalendarDensity,
} from "./calendar-density";
afterEach(() => vi.unstubAllGlobals());
it("defaults safely when storage is empty, invalid or unavailable", () => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  expect(readCalendarDensity()).toBe("Compact");
  vi.stubGlobal("localStorage", { getItem: () => "__proto__" });
  expect(readCalendarDensity()).toBe("Compact");
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw Error("blocked");
    },
    setItem: () => {
      throw Error("blocked");
    },
  });
  expect(readCalendarDensity()).toBe("Compact");
  expect(() => saveCalendarDensity("Spacious")).not.toThrow();
});
it("persists each supported density", () => {
  let stored: string | null = null;
  vi.stubGlobal("localStorage", {
    getItem: () => stored,
    setItem: (_key: string, value: string) => {
      stored = value;
    },
  });
  for (const density of ["Compact", "Comfortable", "Spacious"] as const) {
    saveCalendarDensity(density);
    expect(readCalendarDensity()).toBe(density);
  }
  expect(Object.values(calendarDensities)).toEqual([42, 60, 78]);
});
