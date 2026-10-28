import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { PGlite } from "@electric-sql/pglite";
import { recoveryPlan } from "./recovery.js";
import { defaultPreferences } from "./calendar-model.js";
import {
  blockedIntervals,
  overlaps,
  sessionInterval,
} from "./calendar-engine.js";
import { createApp } from "./app.js";
import { initializeDatabase } from "./db.js";

const from = "2026-11-02",
  now = Date.parse(from + "T08:00:00Z");
const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222";
const assignment = (fields = {}) => ({
  id: randomUUID(),
  title: "Software engineering",
  course: "CS4800",
  due: from,
  hours: 3,
  progress: 0,
  difficulty: 3,
  weight: 30,
  ...fields,
});
const session = (a, start, end, status = "planned") => ({
  id: randomUUID(),
  assignment_id: a.id,
  title: a.title,
  starts_at: from + "T" + start + ":00Z",
  ends_at: from + "T" + end + ":00Z",
  status,
  reason: "Original plan",
});
const commitment = {
  id: randomUUID(),
  data: {
    title: "Lecture",
    category: "classes",
    date: from,
    start: "09:00",
    end: "10:00",
    repeatDays: [],
    until: null,
  },
};

test("recovery explains overload, missed work, conflicts and past deadlines while preserving every hard constraint", () => {
  const a = assignment({ hours: 12 }),
    late = assignment({ due: "2026-11-01" });
  const c = {
    preferences: {
      ...defaultPreferences(),
      windows: [{ days: [1], start: "09:00", end: "12:00" }],
    },
    assignments: [a, late],
    events: [commitment],
    sessions: [
      session(a, "09:00", "09:45"),
      session(a, "07:00", "07:45", "missed"),
      session(a, "07:30", "08:30", "active"),
    ],
  };
  const untouched = JSON.stringify(c),
    plan = recoveryPlan(c, from, now);
  assert.equal(JSON.stringify(c), untouched);
  assert.equal(plan.mode, "recovery");
  assert.equal(plan.summary.missedCount, 1);
  assert.equal(plan.summary.conflictCount, 1);
  assert.equal(plan.summary.overdueCount, 1);
  assert.ok(plan.summary.remainingMinutes > plan.summary.availableMinutes);
  assert.ok(plan.unscheduled.some((a) => a.reason.includes("passed")));
  assert.deepEqual(plan.cancelIds, [c.sessions[0].id]);
  assert.equal(plan.changes.moved.length, 1);
  const blocked = blockedIntervals(c.preferences, c.events, from, plan.to);
  for (const s of plan.sessions) {
    assert.ok(!blocked.some((b) => overlaps(b, sessionInterval(s))));
    assert.ok(!overlaps(sessionInterval(c.sessions[2]), sessionInterval(s)));
    assert.ok(Date.parse(s.ends_at) <= Date.parse("2026-11-03T00:00Z"));
  }
});
test("unchanged future sessions keep their IDs; completed or deleted work can be removed only by approval", () => {
  const a = assignment({ hours: 0.75 }),
    done = assignment({ progress: 100 });
  const keep = session(a, "09:00", "09:45"),
    obsolete = session(done, "10:00", "10:45");
  const c = {
    preferences: defaultPreferences(),
    assignments: [a, done],
    events: [],
    sessions: [keep, obsolete],
  };
  const plan = recoveryPlan(c, from, now);
  assert.equal(plan.changes.unchanged, 1);
  assert.deepEqual(plan.cancelIds, [obsolete.id]);
  assert.equal(plan.sessions.length, 0);
  assert.equal(plan.changes.removed[0].id, obsolete.id);
  const outside = {
    ...obsolete,
    id: randomUUID(),
    starts_at: "2026-11-10T10:00Z",
    ends_at: "2026-11-10T10:45Z",
  };
  const past = {
    ...obsolete,
    id: randomUUID(),
    starts_at: "2026-11-01T10:00Z",
    ends_at: "2026-11-01T10:45Z",
  };
  c.sessions.push(outside, past);
  assert.deepEqual(recoveryPlan(c, from, now).cancelIds, [obsolete.id]);
});

test("recovery proposals persist without changes; decline, ownership, atomic rollback, stale checks and concurrent apply", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  let failInsert = false,
    time = now;
  const adapt = (client) => ({
    query: async (sql, values) => {
      if (failInsert && sql.startsWith("INSERT INTO calendar_sessions"))
        throw new Error("Injected recovery insert failure");
      return values
        ? client.query(sql, values)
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
    calendarClock: () => time,
    verifyUser: async (token) =>
      token === "a" ? { id: A } : token === "b" ? { id: B } : null,
  });
  const call = (method, path, user = "a") =>
    request(app)
      [method]("/api" + path)
      .set("Authorization", "Bearer " + user);
  const a = assignment();
  await call("post", "/assignments").send(a).expect(201);
  const original = session(a, "09:00", "09:45");
  await db.query(
    "INSERT INTO calendar_sessions(id,user_id,assignment_id,title,starts_at,ends_at,reason) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [
      original.id,
      A,
      a.id,
      a.title,
      original.starts_at,
      original.ends_at,
      original.reason,
    ],
  );
  await call("post", "/calendar/events").send(commitment.data).expect(200);
  const analysis = (await call("get", "/calendar/recovery").expect(200)).body;
  assert.equal(analysis.summary.conflictCount, 1);
  assert.equal(
    (await call("get", "/calendar/recovery", "b")).body.summary
      .remainingMinutes,
    0,
  );
  await request(app).get("/api/calendar/recovery").expect(401);
  await call("get", "/calendar/recovery", "forged").expect(401);
  const generate = async () =>
    (
      await call("post", "/calendar/proposals")
        .send({ from, mode: "recovery" })
        .expect(200)
    ).body;
  const state = async () =>
    (await call("get", "/calendar?from=" + from + "&to=2026-11-08")).body;
  let proposal = await generate();
  assert.deepEqual(proposal.data.cancelIds, [original.id]);
  assert.equal((await state()).sessions[0].status, "planned");
  assert.equal((await state()).proposal.id, proposal.id);
  await call("post", `/calendar/proposals/${proposal.id}/accept`, "b").expect(
    404,
  );
  await call("delete", `/calendar/proposals/${proposal.id}`, "b").expect(404);
  await call("delete", `/calendar/proposals/${proposal.id}`).expect(200);
  assert.equal((await state()).sessions[0].status, "planned");
  proposal = await generate();
  failInsert = true;
  await call("post", `/calendar/proposals/${proposal.id}/accept`).expect(500);
  assert.equal((await state()).sessions[0].status, "planned");
  assert.equal((await state()).sessions.length, 1);
  failInsert = false;
  await call("put", "/assignments/" + a.id)
    .send({ ...a, hours: 4 })
    .expect(200);
  await call("post", `/calendar/proposals/${proposal.id}/accept`).expect(409);
  proposal = await generate();
  const applied = await Promise.all([
    call("post", `/calendar/proposals/${proposal.id}/accept`),
    call("post", `/calendar/proposals/${proposal.id}/accept`),
  ]);
  assert.deepEqual(applied.map((r) => r.status).sort(), [200, 409]);
  const final = await state();
  assert.equal(
    final.sessions.find((s) => s.id === original.id).status,
    "canceled",
  );
  assert.equal(
    final.sessions.filter((s) => s.status === "planned").length,
    proposal.data.sessions.length,
  );
  assert.equal(final.events[0].data.title, "Lecture");
  assert.equal((await call("get", "/assignments")).body[0].progress, 0);
  assert.equal(
    (await call("get", "/calendar?from=" + from + "&to=2026-11-08", "b")).body
      .sessions.length,
    0,
  );
  proposal = await generate();
  time += 16 * 60000;
  await call("post", `/calendar/proposals/${proposal.id}/accept`).expect(409);
  await call("post", "/calendar/proposals")
    .send({ from, mode: "unknown" })
    .expect(400);
  const disabled = createApp({ db, verifyUser: async () => ({ id: A }) });
  await request(disabled)
    .get("/api/calendar/recovery")
    .set("Authorization", "Bearer a")
    .expect(404);
});

test("newly missed sessions are detected immediately and reservations after a changed deadline do not hide workload", () => {
  const a = assignment({ hours: 1 });
  const justMissed = session(a, "07:45", "08:45", "missed");
  const later = {
    ...session(a, "09:00", "10:00"),
    starts_at: "2026-11-10T09:00:00Z",
    ends_at: "2026-11-10T10:00:00Z",
  };
  const plan = recoveryPlan(
    {
      preferences: defaultPreferences(),
      assignments: [a],
      events: [],
      sessions: [justMissed, later],
    },
    from,
    now,
  );
  assert.equal(plan.summary.missedCount, 1);
  assert.equal(plan.totalMinutes, 60);
  assert.equal(plan.cancelIds.length, 0);
  assert.ok(
    plan.sessions.every(
      (s) => Date.parse(s.ends_at) <= Date.parse("2026-11-03T00:00Z"),
    ),
  );
});

test("a session that starts while its recovery preview is open cannot be canceled", async (t) => {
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
  await initializeDatabase(db, { calendarEnabled: true });
  let time = now;
  const app = createApp({
    db,
    calendarEnabled: true,
    calendarClock: () => time,
    verifyUser: async () => ({ id: A }),
  });
  const call = (method, path) =>
    request(app)
      [method]("/api" + path)
      .set("Authorization", "Bearer a");
  const a = assignment(),
    original = session(a, "08:05", "08:50");
  await call("post", "/assignments").send(a).expect(201);
  await db.query(
    "INSERT INTO calendar_sessions(id,user_id,assignment_id,title,starts_at,ends_at,reason) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [
      original.id,
      A,
      a.id,
      a.title,
      original.starts_at,
      original.ends_at,
      original.reason,
    ],
  );
  const proposal = (
    await call("post", "/calendar/proposals")
      .send({ from, mode: "recovery" })
      .expect(200)
  ).body;
  assert.ok(proposal.data.cancelIds.includes(original.id));
  time = Date.parse(from + "T08:06:00Z");
  await call("post", `/calendar/proposals/${proposal.id}/accept`).expect(409);
  const result = await db.query(
    "SELECT status FROM calendar_sessions WHERE id=$1",
    [original.id],
  );
  assert.equal(result.rows[0].status, "planned");
});
