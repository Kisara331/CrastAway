import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultPreferences,
  timestamp,
  plusDays,
  localDate,
} from "./calendar-model.js";
import {
  generateWeek,
  sessionInterval,
  overlaps,
  blockedIntervals,
} from "./calendar-engine.js";

test("varied student weeks never violate hard constraints, including DST weeks and half-hour zones", () => {
  for (const zone of [
    "UTC",
    "America/Los_Angeles",
    "Europe/London",
    "Asia/Kolkata",
  ]) {
    for (const from of ["2026-03-07", "2026-10-24", "2026-10-31"]) {
      const p = {
        ...defaultPreferences(),
        timezone: zone,
        breakEvery: 2,
        protectedTime: [
          { days: [1, 2, 3, 4, 5, 6, 7], start: "12:00", end: "13:00" },
        ],
        windows: [
          { days: [1, 2, 3, 4, 5, 6, 7], start: "06:00", end: "23:30" },
        ],
      };
      const now = timestamp(from, "08:07", zone);
      const assignments = Array.from({ length: 8 }, (_, i) => ({
        id: String(i),
        title: "Course " + i,
        due: plusDays(from, i % 7),
        hours: i + 1,
        progress: i === 7 ? 100 : i * 10,
        difficulty: 1 + (i % 5),
        weight: i * 10,
      }));
      const events = [
        {
          id: "work",
          data: {
            title: "Late shift",
            category: "work",
            date: from,
            start: "20:00",
            end: "01:00",
            repeatDays: [1, 3, 5],
            until: null,
          },
        },
      ];
      const c = { preferences: p, assignments, events, sessions: [] };
      const plan = generateWeek(c, from, now);
      const blocked = blockedIntervals(p, events, from, plusDays(from, 6));
      const daily = {},
        allocated = {};
      plan.sessions.forEach((s, i) => {
        const b = sessionInterval(s),
          a = assignments.find((a) => a.id === s.assignment_id);
        assert.ok(a.progress < 100);
        assert.ok(b.start >= now && b.end > b.start);
        assert.ok(
          b.end <= timestamp(plusDays(a.due, 1), "00:00", zone, "earlier"),
        );
        assert.ok(!blocked.some((block) => overlaps(b, block)));
        if (i) {
          const gap =
            (b.start - sessionInterval(plan.sessions[i - 1]).end) / 60000;
          assert.ok(gap >= p.bufferMinutes);
          if (i % p.breakEvery === 0) assert.ok(gap >= p.breakMinutes);
        }
        const date = localDate(b.start, zone),
          minutes = (b.end - b.start) / 60000;
        daily[date] = (daily[date] || 0) + minutes;
        allocated[a.id] = (allocated[a.id] || 0) + minutes;
      });
      Object.values(daily).forEach((minutes) =>
        assert.ok(minutes <= p.maxDailyMinutes),
      );
      assignments.forEach((a) =>
        assert.ok(
          (allocated[a.id] || 0) <=
            Math.ceil(a.hours * 60 * (1 - a.progress / 100)),
        ),
      );
    }
  }
});

test("break frequency carries across midnight and a tiny final workload is not dropped", () => {
  const from = "2026-11-02",
    p = {
      ...defaultPreferences(),
      bedtime: "04:00",
      wakeTime: "12:00",
      bufferMinutes: 0,
      breakEvery: 2,
      sessionMinutes: 30,
      windows: [
        { days: [1], start: "23:30", end: "23:59" },
        { days: [2], start: "00:00", end: "03:00" },
      ],
    };
  const a = {
    id: "one",
    title: "Night assignment",
    due: "2026-11-03",
    hours: 2,
    progress: 0,
    difficulty: 3,
    weight: 30,
  };
  const plan = generateWeek(
    { preferences: p, events: [], sessions: [], assignments: [a] },
    from,
    timestamp(from, "15:00", "UTC"),
  );
  assert.equal(plan.totalMinutes, 120);
  assert.ok(
    sessionInterval(plan.sessions[2]).start -
      sessionInterval(plan.sessions[1]).end >=
      10 * 60000,
  );
  assert.equal(
    (sessionInterval(plan.sessions.at(-1)).end -
      sessionInterval(plan.sessions.at(-1)).start) /
      60000,
    1,
  );
});

test("active session remaining minutes are reserved and empty availability cannot invent study time", () => {
  const from = "2026-11-02",
    now = timestamp(from, "09:15", "UTC");
  const a = {
    id: "one",
    title: "Essay",
    due: from,
    hours: 1,
    progress: 50,
    difficulty: 3,
    weight: 30,
  };
  const c = {
    preferences: defaultPreferences(),
    events: [],
    assignments: [a],
    sessions: [
      {
        assignment_id: a.id,
        status: "active",
        starts_at: from + "T09:00:00Z",
        ends_at: from + "T09:45:00Z",
      },
    ],
  };
  assert.equal(generateWeek(c, from, now).totalMinutes, 0);
  const empty = generateWeek(
    { ...c, preferences: { ...c.preferences, windows: [] }, sessions: [] },
    from,
    now,
  );
  assert.equal(empty.totalMinutes, 0);
  assert.equal(empty.unscheduled[0].minutes, 30);
});
