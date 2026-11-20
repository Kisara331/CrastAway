import { describe, expect, it } from "vitest";
import {
  clockMinutes,
  eventDuration,
  protectedItems,
  dayBounds,
  layoutDay,
  validSlot,
} from "./calendar-layout";
const item = (key: string, start: string, end: string) => ({
  key,
  start: Date.parse(start),
  end: Date.parse(end),
});
describe("time grid layout", () => {
  it("positions exact durations and assigns overlap groups without hiding events", () => {
    const result = layoutDay(
      [
        item("a", "2026-11-19T09:15Z", "2026-11-19T10:15Z"),
        item("b", "2026-11-19T09:30Z", "2026-11-19T11:00Z"),
        item("c", "2026-11-19T10:15Z", "2026-11-19T10:45Z"),
        item("d", "2026-11-19T11:00Z", "2026-11-19T12:00Z"),
      ],
      "2026-11-19",
      "UTC",
    );
    expect(result.map((s) => [s.top, s.height, s.lane, s.lanes])).toEqual([
      [555, 60, 0, 2],
      [570, 90, 1, 2],
      [615, 30, 0, 2],
      [660, 60, 0, 1],
    ]);
  });
  it("clips overnight events at local midnight, including non-hour offsets", () => {
    const event = item("night", "2026-11-19T17:45Z", "2026-11-19T19:45Z");
    expect(
      layoutDay([event], "2026-11-19", "Asia/Kolkata").map((s) => [
        s.top,
        s.height,
      ]),
    ).toEqual([[1395, 45]]);
    expect(
      layoutDay([event], "2026-11-20", "Asia/Kolkata").map((s) => [
        s.top,
        s.height,
      ]),
    ).toEqual([[0, 75]]);
    expect(clockMinutes(event.start, "Asia/Kolkata")).toBe(1395);
  });
  it("splits a spring-forward gap with correct elapsed duration", () => {
    const result = layoutDay(
      [item("spring", "2026-03-08T09:30Z", "2026-03-08T10:30Z")],
      "2026-03-08",
      "America/Los_Angeles",
    );
    expect(result.map((s) => [s.top, s.height, s.offset])).toEqual([
      [90, 30, "-08:00"],
      [180, 30, "-07:00"],
    ]);
    expect(validSlot("2026-03-08", 150, "America/Los_Angeles")).toBe(false);
    const bounds = dayBounds("2026-03-08", "America/Los_Angeles");
    expect((bounds.end - bounds.start) / 3600000).toBe(23);
  });
  it("keeps repeated fall-back hours visible with separate offsets and lanes", () => {
    const result = layoutDay(
      [item("fall", "2026-11-01T08:00Z", "2026-11-01T10:00Z")],
      "2026-11-01",
      "America/Los_Angeles",
    );
    expect(result.map((s) => [s.top, s.height, s.offset, s.lanes])).toEqual([
      [60, 60, "-07:00", 2],
      [60, 60, "-08:00", 2],
    ]);
    expect(validSlot("2026-11-01", 90, "America/Los_Angeles")).toBe(false);
    expect(validSlot("2026-11-01", 180, "America/Los_Angeles")).toBe(true);
  });
});

it("renders saved sleep, protected windows and session breaks using real zone durations", () => {
  const data = {
    preferences: {
      timezone: "UTC",
      bedtime: "23:00",
      wakeTime: "07:00",
      protectedTime: [{ days: [4], start: "12:00", end: "13:00" }],
      breakMinutes: 10,
      bufferMinutes: 5,
    },
    sessions: [],
  } as unknown as import("./calendar").CalendarData;
  const items = protectedItems(data, "2026-11-19", 1);
  expect(items.some((s) => s.title === "Protected time")).toBe(true);
  expect(
    layoutDay(items, "2026-11-19", "UTC")
      .filter((s) => s.title === "Sleep")
      .map((s) => s.height),
  ).toEqual([420, 60]);
  expect(
    eventDuration("2026-03-08", "01:30", "03:30", "America/Los_Angeles"),
  ).toBe(60);
});
