import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { initializeDatabase } from "./db.js";
import { createApp } from "./app.js";
import {
  defaultPreferences,
  expandEvents,
  timestamp,
  interval,
  preferencesSchema,
} from "./calendar-model.js";
import {
  generateWeek,
  overlaps,
  sessionInterval,
  blockedIntervals,
} from "./calendar-engine.js";

const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222";
const day = "2026-11-02",
  now = Date.parse(day + "T08:00:00Z");
const assignment = (overrides = {}) => ({
  id: randomUUID(),
  title: "CS project",
  course: "CS4800",
  due: day,
  hours: 3,
  difficulty: 3,
  weight: 30,
  progress: 0,
  ...overrides,
});
const event = (overrides = {}) => ({
  title: "Lecture",
  category: "classes",
  date: day,
  start: "09:00",
  end: "10:00",
  repeatDays: [1, 3],
  until: null,
  ...overrides,
});
const context = (overrides = {}) => ({
  preferences: defaultPreferences(),
  assignments: [assignment()],
  events: [],
  sessions: [],
  ...overrides,
});

test("weekly scheduling respects commitments, sleep, buffers, limits, breaks, deadlines and completed assignments", () => {
  const c = context({
    events: [{ id: randomUUID(), data: event() }],
    assignments: [assignment({ hours: 10 }), assignment({ progress: 100 })],
  });
  const plan = generateWeek(c, day, now);
  assert.equal(plan.totalMinutes, 180);
  assert.equal(plan.unscheduled[0].minutes, 420);
  assert.ok(plan.warnings.length);
  const blocks = blockedIntervals(c.preferences, c.events, day, "2026-11-08");
  plan.sessions.forEach((s, i) => {
    const b = sessionInterval(s);
    assert.ok(!blocks.some((x) => overlaps(b, x)));
    assert.ok(b.end <= Date.parse("2026-11-03T00:00Z"));
    assert.equal(s.assignment_id, c.assignments[0].id);
    if (i)
      assert.ok(
        b.start - sessionInterval(plan.sessions[i - 1]).end >= 10 * 60000,
      );
  });
  assert.deepEqual(generateWeek(c, day, now), plan);
});
test("overnight recurrence, single occurrence edits and deletions preserve other instances", () => {
  const data = event({
    start: "22:00",
    end: "02:00",
    exceptions: {
      "2026-11-02": null,
      "2026-11-04": event({ start: "21:00", end: "01:00" }),
    },
  });
  const result = expandEvents(
    [{ id: "event", data }],
    day,
    "2026-11-11",
    "UTC",
  );
  assert.deepEqual(
    result.map((r) => r.occurrence),
    ["2026-11-04", "2026-11-09", "2026-11-11"],
  );
  assert.equal(result[0].end - result[0].start, 4 * 3600000);
});
test("DST spring gap and autumn fold protect the full sleep interval", () => {
  const zone = "America/Los_Angeles";
  assert.equal(
    (interval("2026-03-07", "23:00", "07:00", zone).end -
      interval("2026-03-07", "23:00", "07:00", zone).start) /
      3600000,
    7,
  );
  assert.equal(
    (interval("2026-10-31", "23:00", "07:00", zone).end -
      interval("2026-10-31", "23:00", "07:00", zone).start) /
      3600000,
    9,
  );
  assert.equal(
    (interval("2026-11-01", "01:00", "02:00", zone).end -
      interval("2026-11-01", "01:00", "02:00", zone).start) /
      3600000,
    2,
  );
  for (const date of ["2026-03-08", "2026-11-01"]) {
    const c = context({
      preferences: {
        ...defaultPreferences(),
        timezone: zone,
        windows: [{ days: [7], start: "00:00", end: "12:00" }],
      },
      assignments: [assignment({ due: date, hours: 8 })],
    });
    const plan = generateWeek(c, date, timestamp(date, "00:00", zone));
    assert.ok(plan.sessions.length > 0);
    for (const s of plan.sessions)
      assert.ok(sessionInterval(s).start >= timestamp(date, "07:05", zone));
  }
});
test("past deadlines, overlapping windows, reserved workload and cross-midnight accepted time", () => {
  const a = assignment({ hours: 1 });
  const p = {
    ...defaultPreferences(),
    maxDailyMinutes: 60,
    windows: [
      { days: [1], start: "09:00", end: "12:00" },
      { days: [1], start: "10:00", end: "13:00" },
    ],
  };
  const c = context({
    preferences: p,
    assignments: [a, assignment({ due: "2026-11-01" })],
    sessions: [
      {
        assignment_id: a.id,
        status: "planned",
        starts_at: "2026-11-01T23:30:00Z",
        ends_at: "2026-11-02T00:30:00Z",
      },
    ],
  });
  const result = generateWeek(c, day, now);
  assert.equal(result.totalMinutes, 30);
  assert.match(
    result.unscheduled.find((x) => x.assignmentId !== a.id).reason,
    /passed/,
  );
  c.sessions = [
    {
      assignment_id: a.id,
      status: "planned",
      starts_at: day + "T09:00:00Z",
      ends_at: day + "T10:00:00Z",
    },
  ];
  assert.equal(generateWeek(c, day, now).totalMinutes, 0);
  assert.equal(
    preferencesSchema.safeParse({ ...p, timezone: "Invalid/Zone" }).success,
    false,
  );
});
test("calendar API: opt-in migrations, ownership, recurrence, persisted approval, stale previews and status transitions", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const adapt = (client) => ({
    query: (sql, values) =>
      values
        ? client.query(sql, values)
        : client.exec(sql).then((r) => r.at(-1)),
  });
  const db = {
    ...adapt(pg),
    transaction: (fn) => pg.transaction((tx) => fn(adapt(tx))),
  };
  await initializeDatabase(db);
  assert.equal(
    (await db.query("SELECT to_regclass('calendar_events') AS name")).rows[0]
      .name,
    null,
  );
  await initializeDatabase(db, { calendarEnabled: true });
  await initializeDatabase(db, { calendarEnabled: true });
  let time = now;
  const verifyUser = async (token) =>
    token === "a" ? { id: A } : token === "b" ? { id: B } : null;
  const app = createApp({
    db,
    verifyUser,
    calendarEnabled: true,
    calendarClock: () => time,
  });
  const call = (method, path, user = "a") =>
    request(app)
      [method]("/api" + path)
      .set("Authorization", "Bearer " + user);
  const get = () => call("get", "/calendar?from=" + day + "&to=2026-11-08");
  const a = assignment();
  await call("post", "/assignments").send(a).expect(201);
  const e = (await call("post", "/calendar/events").send(event()).expect(200))
    .body;
  await call("put", `/calendar/events/${e.id}?occurrence=${day}`)
    .send(event({ start: "10:00", end: "11:00" }))
    .expect(200);
  await call("delete", `/calendar/events/${e.id}?occurrence=2026-11-04`).expect(
    200,
  );
  let calendar = (await get().expect(200)).body;
  assert.equal(calendar.occurrences.length, 1);
  assert.equal(calendar.occurrences[0].start, Date.parse(day + "T10:00Z"));
  for (const method of ["put", "delete"])
    await call(method, `/calendar/events/${e.id}`, "b")
      .send(event())
      .expect(404);
  assert.equal(
    (await call("get", "/calendar?from=" + day + "&to=2026-11-08", "b")).body
      .events.length,
    0,
  );
  const proposal = (
    await call("post", "/calendar/proposals").send({ from: day }).expect(200)
  ).body;
  assert.equal((await get()).body.sessions.length, 0);
  assert.equal((await get()).body.proposal.id, proposal.id);
  await call("post", `/calendar/proposals/${proposal.id}/accept`, "b").expect(
    404,
  );
  await call("delete", `/calendar/proposals/${proposal.id}`, "b").expect(404);
  await call("post", `/calendar/proposals/${proposal.id}/accept`).expect(200);
  await call("post", `/calendar/proposals/${proposal.id}/accept`).expect(409);
  calendar = (await get()).body;
  assert.ok(calendar.sessions.length > 0);
  const s = calendar.sessions.sort((x, y) =>
    x.starts_at.localeCompare(y.starts_at),
  )[0];
  await call("put", `/calendar/sessions/${s.id}`, "b")
    .send({ status: "canceled" })
    .expect(404);
  await call("put", `/calendar/sessions/${s.id}`)
    .send({ status: "active" })
    .expect(400);
  time = Date.parse(s.starts_at) + 60000;
  await call("put", `/calendar/sessions/${s.id}`)
    .send({ status: "active" })
    .expect(200);
  time += 5 * 60000;
  await call("put", `/calendar/sessions/${s.id}`)
    .send({ status: "missed" })
    .expect(200);
  assert.equal((await call("get", "/assignments")).body[0].progress, 0);
  const stored = (await get()).body.sessions.find((x) => x.id === s.id);
  assert.ok(stored.actual_start && stored.actual_end);
  const stale = (await call("post", "/calendar/proposals").send({ from: day }))
    .body;
  await call("put", "/assignments/" + a.id)
    .send({ ...a, progress: 100 })
    .expect(200);
  await call("post", `/calendar/proposals/${stale.id}/accept`).expect(409);
  const fresh = (await call("post", "/calendar/proposals").send({ from: day }))
    .body;
  assert.equal(fresh.data.sessions.length, 0);
  time += 16 * 60000;
  await call("post", `/calendar/proposals/${fresh.id}/accept`).expect(409);
  await call("put", "/calendar/preferences", "b")
    .send({ ...defaultPreferences(), timezone: "America/New_York" })
    .expect(200);
  assert.equal((await get()).body.preferences.timezone, "UTC");
  for (const [method, path, body] of [
    ["get", "/calendar/status"],
    ["get", "/calendar?from=" + day + "&to=" + day],
    ["post", "/calendar/events", event()],
    ["put", "/calendar/preferences", defaultPreferences()],
    ["post", "/calendar/proposals", { from: day }],
    ["delete", "/calendar/events/" + e.id],
    ["post", `/calendar/proposals/${fresh.id}/accept`],
    ["put", "/calendar/sessions/" + s.id, { status: "canceled" }],
  ]) {
    await request(app)
      [method]("/api" + path)
      .send(body)
      .expect(401);
    await call(method, path, "invalid").send(body).expect(401);
  }
  await call("delete", "/calendar/events/" + e.id).expect(200);
  assert.equal((await get()).body.events.length, 0);
});
