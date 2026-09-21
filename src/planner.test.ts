import { describe, expect, it } from 'vitest';
import { buildStudyPlan, daysUntil, isAssignment, rankAssignments } from './planner';
import type { Assignment } from './planner';
const now = new Date(2026, 8, 21, 23, 30);
const task: Assignment = { id: '1', title: 'Homework', course: 'CS 4800', due: '2026-09-22', hours: 4, difficulty: 3, weight: 10, progress: 50 };
describe('planner', () => {
  it('uses calendar days rather than time remaining until midnight', () => {
    expect(daysUntil('2026-09-21', now)).toBe(0);
    expect(daysUntil('2026-09-22', now)).toBe(1);
    expect(daysUntil('2026-09-20', now)).toBe(-1);
  });
  it('ranks urgent work before equivalent future work and completed work last', () => {
    const overdue = { ...task, id: '2', due: '2026-09-20' };
    const complete = { ...overdue, id: '3', progress: 100 };
    expect(rankAssignments([complete, task, overdue], now).map(a => a.id)).toEqual(['2', '1', '3']);
  });
  it('allocates only remaining work and respects the study budget', () => {
    const second = { ...task, id: '2', due: '2026-09-25' };
    const plan = buildStudyPlan([task, second, { ...task, id: '3', progress: 100 }], 3, now);
    expect(plan.map(p => p.hours)).toEqual([2, 1]);
    expect(buildStudyPlan([task], 0, now)).toEqual([]);
    expect(buildStudyPlan([task], 8, now)[0].hours).toBe(2);
  });
  it('rejects malformed saved records and impossible dates', () => {
    expect(isAssignment(task)).toBe(true);
    for (const patch of [{ due: '2026-02-30' }, { due: 'oops' }, { hours: -2 }, { hours: NaN }, { progress: 101 }, { difficulty: 6 }, { title: ' ' }, { weight: -1 }]) expect(isAssignment({ ...task, ...patch })).toBe(false);
    expect(isAssignment(null)).toBe(false);
  });
});
