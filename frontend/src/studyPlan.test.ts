import { describe, it, expect } from "vitest";
import { fallbackPlan } from "./studyPlan";
import type { Assignment } from "./planner";
const assignment: Assignment = {
  id: "1",
  title: "Essay",
  course: "Writing",
  due: "2026-11-01",
  hours: 2,
  difficulty: 3,
  weight: 20,
  progress: 0,
};
describe("fallback sessions", () => {
  it("includes breaks in the budget and respects session and remaining-work limits", () => {
    for (const minutes of [15, 26, 30, 60, 120, 480])
      for (const breaks of [0, 5, 30]) {
        const plan = fallbackPlan(
          [assignment, { ...assignment, id: "2", hours: 1, progress: 50 }],
          minutes,
          25,
          breaks,
        );
        expect(
          plan.blocks.reduce((s, b) => s + b.minutes, 0),
        ).toBeLessThanOrEqual(minutes);
        expect(plan.blocks.at(-1)?.kind).not.toBe("break");
        expect(
          plan.blocks
            .filter((b) => b.kind === "study")
            .every((b) => b.minutes <= 25),
        ).toBe(true);
        expect(
          plan.blocks
            .filter((b) => b.assignmentId === "2")
            .reduce((s, b) => s + b.minutes, 0),
        ).toBeLessThanOrEqual(30);
      }
  });
  it("does not schedule completed work or round tiny remaining work up", () => {
    expect(
      fallbackPlan([{ ...assignment, progress: 100 }], 60, 25, 5).blocks,
    ).toEqual([]);
    expect(
      fallbackPlan([{ ...assignment, hours: 0.01 }], 60, 25, 5).blocks,
    ).toEqual([]);
    expect(fallbackPlan([], 60, 25, 5).blocks).toEqual([]);
  });
});
