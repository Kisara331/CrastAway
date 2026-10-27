import { describe, it, expect } from "vitest";
import { focusTiming, clockLabel } from "./focus";
import type { Session } from "./calendar";
const s: Session = {
  id: "session",
  assignment_id: "assignment",
  title: "Project",
  status: "active",
  reason: "Accepted plan",
  starts_at: "2026-11-02T09:00:00Z",
  ends_at: "2026-11-02T10:00:00Z",
  actual_start: "2026-11-02T09:10:00Z",
};
describe("focus display uses recorded timing", () => {
  it("uses actual start and recovers after a long background interval", () => {
    expect(focusTiming(s, Date.parse("2026-11-02T09:20:00Z"))).toEqual({
      elapsed: 600,
      remaining: 2400,
      percent: 20,
    });
    expect(focusTiming(s, Date.parse("2026-11-02T10:05:00Z"))).toEqual({
      elapsed: 3300,
      remaining: 0,
      percent: 100,
    });
  });
  it("never substitutes planned start for missing, invalid or future actual starts", () => {
    for (const actual_start of [
      undefined,
      "invalid",
      "2026-11-02T09:30:00Z",
      "2026-11-02T08:59:00Z",
      "2026-11-02T10:00:00Z",
    ])
      expect(
        focusTiming({ ...s, actual_start }, Date.parse("2026-11-02T09:20:00Z")),
      ).toBeNull();
    expect(
      focusTiming(
        { ...s, status: "planned" },
        Date.parse("2026-11-02T09:20:00Z"),
      ),
    ).toBeNull();
  });
  it("uses absolute timestamps across a DST fold and formats extended sessions", () => {
    expect(
      focusTiming(
        {
          ...s,
          starts_at: "2026-11-01T01:00:00-07:00",
          ends_at: "2026-11-01T02:00:00-08:00",
          actual_start: "2026-11-01T01:30:00-07:00",
        },
        Date.parse("2026-11-01T01:30:00-08:00"),
      )?.elapsed,
    ).toBe(3600);
    expect(clockLabel(3661)).toBe("61:01");
  });
});
