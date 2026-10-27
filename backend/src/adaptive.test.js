import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "./app.js";
import { initializeDatabase } from "./db.js";
import { adaptiveAnalysis, adaptivePlan, verifiedTiming } from "./adaptive.js";
import { defaultPreferences, timestamp } from "./calendar-model.js";
import {
  overlaps,
  sessionInterval,
  occupiedInterval,
  blockedIntervals,
} from "./calendar-engine.js";

const day = "2026-11-02",
  at = (t) => Date.parse(day + "T" + t + ":00Z");
const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222";
const assignment = (fields = {}) => ({
  id: randomUUID(),
  title: "CS Project",
  course: "CS4800",
  due: day,
  hours: 2,
  difficulty: 3,
  weight: 30,
  progress: 0,
  ...fields,
});
const session = (a, start, end, fields = {}) => ({
  id: randomUUID(),
  assignment_id: a.id,
  title: a.title,
  starts_at: new Date(at(start)).toISOString(),
  ends_at: new Date(at(end)).toISOString(),
  status: "planned",
  reason: "Original accepted study",
  ...fields,
});
const context = (fields = {}) => ({
  preferences: defaultPreferences(),
  assignments: [],
  sessions: [],
  events: [],
  ...fields,
});

test("completed assignments release only their future planned sessions, with no invented immediate savings", () => {
  const done = assignment({ progress: 100 }),
    next = assignment({ title: "Essay" });
  const future = session(done, "14:00", "14:45"),
    other = session(next, "17:00", "17:45"),
    past = session(done, "08:00", "08:45"),
    active = session(done, "09:00", "10:00", {
      status: "active",
      actual_start: new Date(at("09:00")).toISOString(),
    });
  const beyond = {
    ...session(done, "14:00", "14:45"),
    starts_at: "2026-11-12T14:00:00Z",
    ends_at: "2026-11-12T14:45:00Z",
  };
  const c = context({
    assignments: [done, next],
    sessions: [future, other, past, active, beyond],
  });
  const original = JSON.stringify(c),
    analysis = adaptiveAnalysis(c, { assignmentId: done.id }, at("09:30"));
  assert.equal(analysis.futureMinutes, 90);
  assert.equal(analysis.futureSessionCount, 2);
  assert.equal(analysis.timing, null);
  assert.equal(analysis.canStart, false);
  const plan = adaptivePlan(
    c,
    { assignmentId: done.id },
    "reorganize",
    at("09:30"),
  );
  assert.deepEqual(plan.cancelIds, [future.id, beyond.id, other.id]);
  assert.equal(plan.changes.moved[0].before.id, other.id);
  assert.ok(plan.sessions.every((s) => s.assignment_id === next.id));
  assert.ok(
    plan.sessions.every(
      (s) => !overlaps(sessionInterval(s), sessionInterval(other)),
    ),
  );
  assert.ok(plan.warnings.some((w) => w.includes("beyond this week")));
  const free = adaptivePlan(c, { assignmentId: done.id }, "free", at("09:30"));
  assert.equal(free.sessions.length, 0);
  assert.equal(free.changes.removed.length, 2);
  assert.equal(JSON.stringify(c), original);
});
test("verified early finish uses elapsed time, conserves breaks and daily limits, and bounds a replacement to the original end", () => {
  const original = assignment({ progress: 100 }),
    urgent = assignment({ title: "Urgent report", due: day }),
    later = assignment({ due: "2026-11-05" });
  const finished = session(original, "09:00", "10:30", {
    status: "completed",
    actual_start: new Date(at("09:05")).toISOString(),
    actual_end: new Date(at("09:45")).toISOString(),
  });
  const c = context({
    assignments: [original, urgent, later],
    sessions: [finished],
  });
  const early = adaptiveAnalysis(c, { sessionId: finished.id }, at("09:45"));
  assert.equal(early.timing.elapsedMinutes, 40);
  assert.equal(early.timing.unusedMinutes, 45);
  assert.equal(early.canStart, false);
  assert.equal(occupiedInterval(finished).end, at("09:45"));
  const afterBreak = adaptiveAnalysis(
    c,
    { sessionId: finished.id },
    at("09:55"),
  );
  assert.equal(afterBreak.canStart, true);
  assert.equal(afterBreak.recommendation.assignment_id, urgent.id);
  assert.equal(Date.parse(afterBreak.recommendation.ends_at), at("10:30"));
  assert.equal(afterBreak.timing.remainingMinutes, 35);
  assert.equal(
    adaptiveAnalysis(c, { sessionId: finished.id }, at("10:31")).canStart,
    false,
  );
  assert.equal(
    adaptiveAnalysis(
      { ...c, preferences: { ...c.preferences, maxDailyMinutes: 45 } },
      { sessionId: finished.id },
      at("09:55"),
    ).canStart,
    false,
  );
  assert.equal(
    adaptiveAnalysis(
      { ...c, preferences: { ...c.preferences, maxDailyMinutes: 60 } },
      { sessionId: finished.id },
      at("09:55"),
    ).canStart,
    true,
  );
  const blocked = {
    id: randomUUID(),
    data: {
      title: "Work shift",
      category: "work",
      date: day,
      start: "09:50",
      end: "11:00",
      repeatDays: [],
      until: null,
    },
  };
  assert.equal(
    adaptiveAnalysis(
      { ...c, events: [blocked] },
      { sessionId: finished.id },
      at("09:55"),
    ).canStart,
    false,
  );
  assert.equal(
    adaptiveAnalysis(
      {
        ...c,
        preferences: {
          ...c.preferences,
          protectedTime: [{ days: [1], start: "09:50", end: "11:00" }],
        },
      },
      { sessionId: finished.id },
      at("09:55"),
    ).canStart,
    false,
  );
  const plan = adaptivePlan(
    { ...c, events: [blocked] },
    { sessionId: finished.id },
    "reorganize",
    at("09:55"),
  );
  const blocks = blockedIntervals(c.preferences, [blocked], day, "2026-11-08");
  assert.ok(
    plan.sessions.every(
      (s) => !blocks.some((b) => overlaps(sessionInterval(s), b)),
    ),
  );
});
test("missing, reversed, future, unstarted, missed and late timestamps never produce false unused minutes", () => {
  const a = assignment(),
    base = session(a, "09:00", "10:00", {
      status: "completed",
      actual_start: new Date(at("09:00")).toISOString(),
      actual_end: new Date(at("09:30")).toISOString(),
    });
  for (const fields of [
    { actual_start: null },
    { actual_end: null },
    { actual_end: new Date(at("08:59")).toISOString() },
    { actual_end: new Date(at("11:00")).toISOString() },
    { actual_start: new Date(at("08:00")).toISOString() },
    { status: "missed" },
    { status: "active" },
  ])
    assert.equal(verifiedTiming({ ...base, ...fields }, at("10:00")), null);
  assert.equal(
    verifiedTiming(
      { ...base, actual_end: new Date(at("10:05")).toISOString() },
      at("10:10"),
    ).unusedMinutes,
    0,
  );
  assert.equal(
    verifiedTiming({ ...base, actual_start: base.actual_end }, at("10:00")),
    null,
  );
});

async function fixture(t) {
  const pg = new PGlite();
  t.after(() => pg.close());
  const state = { now: at("09:55"), fail: false };
  const adapt = (client) => ({
    query: (sql, args) => {
      if (state.fail && sql.startsWith("INSERT INTO calendar_sessions"))
        throw new Error("Injected insert failure");
      return args
        ? client.query(sql, args)
        : client.exec(sql).then((r) => r.at(-1));
    },
  });
  const db = {
    ...adapt(pg),
    transaction: (fn) => pg.transaction((tx) => fn(adapt(tx))),
  };
  await initializeDatabase(db, { calendarEnabled: true });
  const app = createApp({
    db,
    calendarEnabled: true,
    calendarClock: () => state.now,
    verifyUser: async (token) =>
      token === "a" ? { id: A } : token === "b" ? { id: B } : null,
  });
  const call = (method, path, user = "a") =>
    request(app)
      [method]("/api" + path)
      .set("Authorization", "Bearer " + user);
  const putSession = async (s, user = A) =>
    db.query(
      "INSERT INTO calendar_sessions(id,user_id,assignment_id,title,starts_at,ends_at,status,actual_start,actual_end,reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [
        s.id,
        user,
        s.assignment_id,
        s.title,
        s.starts_at,
        s.ends_at,
        s.status,
        s.actual_start || null,
        s.actual_end || null,
        s.reason,
      ],
    );
  const done = assignment({ progress: 100 }),
    next = assignment({ title: "Next report" });
  for (const a of [done, next])
    await call("post", "/assignments").send(a).expect(201);
  const future = session(done, "14:00", "14:45");
  await putSession(future);
  const preview = async (action, target = { assignmentId: done.id }) =>
    (
      await call("post", "/calendar/proposals")
        .send({ mode: "adaptive", action, target })
        .expect(200)
    ).body;
  return { db, app, call, state, putSession, done, next, future, preview };
}
test("free time and reorganize proposals require approval, preserve history/events/progress, and reject cross-account IDs", async (t) => {
  const { db, app, call, done, next, future, preview } = await fixture(t);
  const analysis = (
    await call("get", "/calendar/adaptive?assignmentId=" + done.id).expect(200)
  ).body;
  assert.equal(analysis.futureMinutes, 45);
  assert.equal(analysis.timing, null);
  await call("get", "/calendar/adaptive?assignmentId=" + done.id, "b").expect(
    404,
  );
  await request(app)
    .get("/api/calendar/adaptive?assignmentId=" + done.id)
    .expect(401);
  await call(
    "get",
    "/calendar/adaptive?assignmentId=" + done.id,
    "invalid",
  ).expect(401);
  await call("post", "/calendar/proposals", "b")
    .send({
      mode: "adaptive",
      action: "free",
      target: { assignmentId: done.id },
    })
    .expect(404);
  const p = await preview("free");
  assert.equal(
    (
      await db.query("SELECT status FROM calendar_sessions WHERE id=$1", [
        future.id,
      ])
    ).rows[0].status,
    "planned",
  );
  await call("post", `/calendar/proposals/${p.id}/accept`, "b").expect(404);
  await call("delete", `/calendar/proposals/${p.id}`).expect(200);
  assert.equal(
    (
      await db.query("SELECT status FROM calendar_sessions WHERE id=$1", [
        future.id,
      ])
    ).rows[0].status,
    "planned",
  );
  const free = await preview("free");
  await call("post", `/calendar/proposals/${free.id}/accept`).expect(200);
  assert.equal(
    (
      await db.query("SELECT status FROM calendar_sessions WHERE id=$1", [
        future.id,
      ])
    ).rows[0].status,
    "canceled",
  );
  assert.equal(
    (await db.query("SELECT * FROM calendar_sessions")).rows.length,
    1,
  );
  const work = {
    title: "Work shift",
    category: "work",
    date: day,
    start: "11:00",
    end: "15:00",
    repeatDays: [1],
    until: null,
  };
  await call("post", "/calendar/events").send(work).expect(200);
  const reorganized = await preview("reorganize");
  await call("post", `/calendar/proposals/${reorganized.id}/accept`).expect(
    200,
  );
  assert.equal(
    (await db.query("SELECT data FROM calendar_events")).rows[0].data.title,
    work.title,
  );
  const records = (await call("get", "/assignments")).body;
  assert.equal(records.find((a) => a.id === done.id).progress, 100);
  assert.equal(records.find((a) => a.id === next.id).progress, 0);
});
test("start confirmation uses fresh server time, protects short windows, and cannot be replayed or overlap another timer", async (t) => {
  const { db, call, state, putSession, done, next, preview } = await fixture(t);
  const finished = session(done, "09:00", "10:30", {
    status: "completed",
    actual_start: new Date(at("09:00")).toISOString(),
    actual_end: new Date(at("09:45")).toISOString(),
  });
  await putSession(finished);
  await call("get", "/calendar/adaptive?sessionId=" + finished.id, "b").expect(
    404,
  );
  await call("post", "/calendar/proposals", "b")
    .send({
      mode: "adaptive",
      action: "start",
      target: { sessionId: finished.id },
    })
    .expect(404);
  const p = await preview("start", { sessionId: finished.id });
  state.now = at("09:57");
  const result = await call(
    "post",
    `/calendar/proposals/${p.id}/accept`,
  ).expect(200);
  const started = (
    await db.query("SELECT * FROM calendar_sessions WHERE id=$1", [
      result.body.sessionIds[0],
    ])
  ).rows[0];
  assert.equal(started.status, "active");
  assert.equal(new Date(started.actual_start).getTime(), state.now);
  assert.equal(new Date(started.starts_at).getTime(), state.now);
  assert.ok(new Date(started.ends_at).getTime() <= at("10:30"));
  assert.equal(started.assignment_id, next.id);
  await call("post", `/calendar/proposals/${p.id}/accept`).expect(409);
  await call("post", "/calendar/proposals")
    .send({
      mode: "adaptive",
      action: "start",
      target: { assignmentId: done.id },
    })
    .expect(409);
  const saved = (
    await db.query("SELECT * FROM calendar_sessions WHERE id=$1", [finished.id])
  ).rows[0];
  assert.equal(new Date(saved.ends_at).getTime(), at("10:30"));
  assert.equal(new Date(saved.actual_end).getTime(), at("09:45"));
});
test("failed inserts roll back removals; reopened assignments, changed commitments and elapsed windows reject stale proposals", async (t) => {
  const { db, call, state, done, putSession, future, preview } =
    await fixture(t);
  let p = await preview("reorganize");
  state.fail = true;
  await call("post", `/calendar/proposals/${p.id}/accept`).expect(500);
  state.fail = false;
  assert.equal(
    (
      await db.query("SELECT status FROM calendar_sessions WHERE id=$1", [
        future.id,
      ])
    ).rows[0].status,
    "planned",
  );
  await call("put", "/assignments/" + done.id)
    .send({ ...done, progress: 50 })
    .expect(200);
  await call("post", `/calendar/proposals/${p.id}/accept`).expect(409);
  await call("get", "/calendar/adaptive?assignmentId=" + done.id).expect(409);
  await call("put", "/assignments/" + done.id)
    .send(done)
    .expect(200);
  const finished = session(done, "09:00", "10:10", {
    status: "completed",
    actual_start: new Date(at("09:00")).toISOString(),
    actual_end: new Date(at("09:30")).toISOString(),
  });
  await putSession(finished);
  p = await preview("start", { sessionId: finished.id });
  state.now = at("09:57");
  await call("post", `/calendar/proposals/${p.id}/accept`).expect(409);
  assert.equal(
    (await db.query("SELECT * FROM calendar_sessions WHERE status='active'"))
      .rows.length,
    0,
  );
  state.now = at("09:55");
  p = await preview("reorganize");
  await call("post", "/calendar/events")
    .send({
      title: "Changed work",
      category: "work",
      date: day,
      start: "10:00",
      end: "12:00",
      repeatDays: [],
      until: null,
    })
    .expect(200);
  await call("post", `/calendar/proposals/${p.id}/accept`).expect(409);
});
test("server records real start/end values, ignores forged timestamps and keeps progress unchanged", async (t) => {
  const { db, call, state, putSession, next } = await fixture(t);
  state.now = at("09:00");
  const s = session(next, "09:00", "10:30");
  await putSession(s);
  await call("put", "/calendar/sessions/" + s.id)
    .send({ status: "active", actual_start: "1900-01-01" })
    .expect(200);
  state.now = at("09:45");
  await call("put", "/calendar/sessions/" + s.id)
    .send({ status: "completed", actual_end: "1900-01-01" })
    .expect(200);
  const analysis = (await call("get", "/calendar/adaptive?sessionId=" + s.id))
    .body;
  assert.equal(analysis.timing.unusedMinutes, 45);
  assert.equal(analysis.timing.elapsedMinutes, 45);
  assert.equal(
    (await db.query("SELECT progress FROM assignments WHERE id=$1", [next.id]))
      .rows[0].progress,
    0,
  );
  const disabled = createApp({ db, verifyUser: async () => ({ id: A }) });
  await request(disabled)
    .get("/api/calendar/adaptive?sessionId=" + s.id)
    .set("Authorization", "Bearer a")
    .expect(404);
});

test("PostgreSQL Date objects preserve milliseconds; DST elapsed time uses absolute timestamps", () => {
  const a = assignment();
  const start = at("09:00") + 123,
    end = at("09:30") + 456;
  const s = {
    ...session(a, "09:00", "10:00"),
    starts_at: new Date(start),
    status: "completed",
    actual_start: new Date(start + 10),
    actual_end: new Date(end),
  };
  assert.equal(verifiedTiming(s, at("09:40")).unusedMinutes, 29);
  assert.equal(occupiedInterval(s).end, end);
  const zone = "America/Los_Angeles";
  const fold = {
    ...s,
    starts_at: new Date(timestamp("2026-11-01", "01:00", zone, "earlier")),
    ends_at: new Date(timestamp("2026-11-01", "02:30", zone, "later")),
    actual_start: new Date(timestamp("2026-11-01", "01:10", zone, "earlier")),
    actual_end: new Date(timestamp("2026-11-01", "01:40", zone, "earlier")),
  };
  const timing = verifiedTiming(
    fold,
    timestamp("2026-11-01", "01:50", zone, "earlier"),
  );
  assert.equal(timing.elapsedMinutes, 30);
  assert.equal(timing.unusedMinutes, 110);
});

test("unfinished recorded work still consumes the daily budget and requires a break", () => {
  const done = assignment({ progress: 100 }),
    next = assignment();
  const unfinished = session(next, "09:00", "10:30", {
    status: "missed",
    actual_start: new Date(at("09:00")),
    actual_end: new Date(at("09:45")),
  });
  const c = context({
    preferences: { ...defaultPreferences(), maxDailyMinutes: 60 },
    assignments: [done, next],
    sessions: [unfinished],
  });
  assert.equal(
    adaptiveAnalysis(c, { assignmentId: done.id }, at("09:46")).canStart,
    false,
  );
  const ready = adaptiveAnalysis(c, { assignmentId: done.id }, at("09:55"));
  assert.equal(ready.canStart, true);
  assert.equal(
    (Date.parse(ready.recommendation.ends_at) -
      Date.parse(ready.recommendation.starts_at)) /
      60000,
    15,
  );
});

// Exact live regression: Tuesday released by an eight-hour completed assignment,
// while every minute of Project/Homework is already reserved Thursday/Friday.
function aheadScenario() {
  const done = assignment({
    title: "Emergency assignment",
    hours: 8,
    progress: 100,
    due: "2026-11-06",
  });
  const project = assignment({ title: "Project", hours: 2, due: "2026-11-05" });
  const homework = assignment({
    title: "Homework",
    hours: 1,
    due: "2026-11-06",
  });
  const block = (a, date, hour) =>
    session(a, "09:00", "10:00", {
      starts_at: date + "T" + hour + ":00:00Z",
      ends_at:
        date + "T" + String(Number(hour) + 1).padStart(2, "0") + ":00:00Z",
    });
  const freed = Array.from({ length: 8 }, (_, i) =>
    block(done, "2026-11-03", String(9 + i).padStart(2, "0")),
  );
  const later = [
    block(project, "2026-11-05", "09"),
    block(project, "2026-11-05", "11"),
    block(homework, "2026-11-06", "09"),
  ];
  const c = context({
    preferences: {
      ...defaultPreferences(),
      sessionMinutes: 60,
      maxDailyMinutes: 180,
    },
    assignments: [done, project, homework],
    sessions: [...freed, ...later],
  });
  return { done, project, homework, freed, later, c };
}
test("GET AHEAD REGRESSION: fully allocated Thursday Project and Friday Homework move into freed Tuesday without extra minutes", () => {
  const { done, project, homework, later, c } = aheadScenario();
  const original = JSON.stringify(c);
  const minutes = (s) =>
    (sessionInterval(s).end - sessionInterval(s).start) / 60000;
  for (const a of [project, homework])
    assert.equal(
      later
        .filter((s) => s.assignment_id === a.id)
        .reduce((n, s) => n + minutes(s), 0),
      a.hours * 60,
    );
  const plan = adaptivePlan(
    c,
    { assignmentId: done.id },
    "reorganize",
    at("08:00"),
  );
  assert.equal(plan.changes.moved.length, 3);
  assert.equal(plan.changes.added.length, 0);
  assert.deepEqual(
    plan.changes.moved.map((m) => m.after.assignment_id),
    [project.id, project.id, homework.id],
  );
  for (const { before, after } of plan.changes.moved) {
    assert.match(before.starts_at, /2026-11-0[56]/);
    assert.match(after.starts_at, /2026-11-03/);
    assert.ok(Date.parse(after.starts_at) < Date.parse(before.starts_at));
    assert.equal(minutes(before), minutes(after));
    assert.ok(plan.cancelIds.includes(before.id));
  }
  const after = [
    ...c.sessions.filter((s) => !plan.cancelIds.includes(s.id)),
    ...plan.sessions,
  ];
  for (const a of [project, homework])
    assert.equal(
      after
        .filter((s) => s.assignment_id === a.id)
        .reduce((n, s) => n + minutes(s), 0),
      a.hours * 60,
    );
  assert.equal(JSON.stringify(c), original);
  assert.match(plan.explanation, /Get ahead/);
  assert.deepEqual(
    plan,
    adaptivePlan(c, { assignmentId: done.id }, "reorganize", at("08:00")),
  );
  const free = adaptivePlan(c, { assignmentId: done.id }, "free", at("08:00"));
  assert.equal(free.changes.moved.length, 0);
  assert.equal(free.sessions.length, 0);
  assert.ok(later.every((s) => !free.cancelIds.includes(s.id)));
});
test("get-ahead keeps class/manual commitments, sleep, personal time, breaks and daily caps; never moves protected session states", () => {
  const { done, project, c, later } = aheadScenario();
  c.preferences.maxDailyMinutes = 120;
  c.preferences.windows = [{ days: [2], start: "08:00", end: "18:00" }];
  c.preferences.protectedTime = [{ days: [2], start: "14:00", end: "16:00" }];
  c.events = [
    {
      id: randomUUID(),
      data: {
        title: "Class",
        category: "classes",
        date: "2026-11-03",
        until: "2026-11-03",
        repeatDays: [2],
        start: "09:00",
        end: "10:30",
        source: "class",
        timezone: "UTC",
      },
    },
    {
      id: randomUUID(),
      data: {
        title: "Work",
        category: "work",
        date: "2026-11-03",
        until: null,
        repeatDays: [],
        start: "12:00",
        end: "13:00",
      },
    },
  ];
  const locked = ["active", "completed", "missed"].map((status) =>
    session(project, "07:00", "07:30", { status }),
  );
  const historical = session(project, "06:00", "06:30");
  c.sessions.push(...locked, historical);
  const plan = adaptivePlan(
    c,
    { assignmentId: done.id },
    "reorganize",
    at("08:00"),
  );
  const blocks = blockedIntervals(
    c.preferences,
    c.events,
    "2026-11-02",
    "2026-11-08",
  );
  assert.ok(plan.changes.moved.length > 0);
  assert.ok(plan.totalMinutes <= 120);
  for (const s of plan.sessions) {
    assert.ok(!blocks.some((b) => overlaps(b, sessionInterval(s))));
    assert.match(s.starts_at, /2026-11-03/);
  }
  const sorted = [...plan.sessions].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );
  for (let i = 1; i < sorted.length; i++)
    assert.ok(
      Date.parse(sorted[i].starts_at) - Date.parse(sorted[i - 1].ends_at) >=
        10 * 60000,
    );
  assert.ok(
    [...locked, historical].every((s) => !plan.cancelIds.includes(s.id)),
  );
  assert.ok(later.some((s) => !plan.cancelIds.includes(s.id)));
});
test("small gaps, current session limits and no released time leave allocated work unchanged", () => {
  const { done, c, later, freed } = aheadScenario();
  c.sessions = [{ ...freed[0], ends_at: "2026-11-03T09:30:00Z" }, ...later];
  let p = adaptivePlan(c, { assignmentId: done.id }, "reorganize", at("08:00"));
  assert.equal(p.changes.moved.length, 0);
  assert.equal(p.sessions.length, 0);
  c.sessions = later;
  p = adaptivePlan(c, { assignmentId: done.id }, "reorganize", at("08:00"));
  assert.equal(p.sessions.length, 0);
  assert.equal(p.cancelIds.length, 0);
  c.sessions = [...freed, ...later];
  c.preferences.sessionMinutes = 30;
  p = adaptivePlan(c, { assignmentId: done.id }, "reorganize", at("08:00"));
  assert.equal(p.changes.moved.length, 0);
  assert.equal(p.sessions.length, 0);
});
test("get-ahead atomic approval: Thursday/Friday sessions stay until approval; stale, cross-account, rollback and repeated acceptance cannot duplicate or lose hours", async (t) => {
  const {
    db,
    call,
    state,
    putSession,
    done: oldDone,
    next: oldNext,
    future,
  } = await fixture(t);
  await db.query("DELETE FROM calendar_sessions WHERE id=$1", [future.id]);
  const scenario = aheadScenario();
  scenario.done.id = oldDone.id;
  scenario.project.id = oldNext.id;
  // Rebuild references after using the fixture-owned assignments.
  for (const s of scenario.freed) s.assignment_id = oldDone.id;
  for (const s of scenario.later)
    if (s.title === "Project") s.assignment_id = oldNext.id;
  await call("put", "/assignments/" + oldDone.id)
    .send(scenario.done)
    .expect(200);
  await call("put", "/assignments/" + oldNext.id)
    .send(scenario.project)
    .expect(200);
  await call("post", "/assignments").send(scenario.homework).expect(201);
  for (const s of [...scenario.freed, ...scenario.later]) await putSession(s);
  await call("put", "/calendar/preferences")
    .send(scenario.c.preferences)
    .expect(200);
  const preview = async () =>
    (
      await call("post", "/calendar/proposals")
        .send({
          mode: "adaptive",
          action: "reorganize",
          target: { assignmentId: oldDone.id },
        })
        .expect(200)
    ).body;
  const planned = async () =>
    (
      await db.query(
        "SELECT id,assignment_id,starts_at,ends_at FROM calendar_sessions WHERE user_id=$1 AND status='planned' ORDER BY id",
        [A],
      )
    ).rows;
  const original = await planned();
  let p = await preview();
  assert.equal(p.data.changes.moved.length, 3);
  assert.ok(
    p.data.changes.moved.every((m) =>
      m.after.starts_at.startsWith("2026-11-03"),
    ),
  );
  assert.deepEqual(await planned(), original);
  await call("post", "/calendar/proposals/" + p.id + "/accept", "b").expect(
    404,
  );
  await call("post", "/calendar/proposals", "b")
    .send({
      mode: "adaptive",
      action: "reorganize",
      target: { assignmentId: oldDone.id },
    })
    .expect(404);
  await call("put", "/calendar/preferences")
    .send({ ...scenario.c.preferences, bufferMinutes: 6 })
    .expect(200);
  await call("post", "/calendar/proposals/" + p.id + "/accept").expect(409);
  assert.deepEqual(await planned(), original);
  p = await preview();
  state.fail = true;
  await call("post", "/calendar/proposals/" + p.id + "/accept").expect(500);
  state.fail = false;
  assert.deepEqual(await planned(), original);
  const responses = await Promise.all([
    call("post", "/calendar/proposals/" + p.id + "/accept"),
    call("post", "/calendar/proposals/" + p.id + "/accept"),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const rows = await planned();
  assert.equal(rows.length, 3);
  for (const a of [scenario.project, scenario.homework]) {
    const minutes = rows
      .filter((s) => s.assignment_id === a.id)
      .reduce(
        (n, s) => n + (new Date(s.ends_at) - new Date(s.starts_at)) / 60000,
        0,
      );
    assert.equal(minutes, a.hours * 60);
  }
  assert.ok(
    rows.every((s) =>
      new Date(s.starts_at).toISOString().startsWith("2026-11-03"),
    ),
  );
  const again = await preview();
  assert.equal(again.data.sessions.length, 0);
  assert.equal(again.data.cancelIds.length, 0);
});
