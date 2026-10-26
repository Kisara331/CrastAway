import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { initializeDatabase } from "./db.js";
import { createApp } from "./app.js";
import { classEvents } from "./academics.js";
import {
  expandEvents,
  defaultPreferences,
  interval,
} from "./calendar-model.js";
import { generateWeek, overlaps, sessionInterval } from "./calendar-engine.js";
import { adaptiveAnalysis, adaptivePlan } from "./adaptive.js";
import { recoveryPlan } from "./recovery.js";
const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222";
const semester = {
  name: "Fall 2026",
  start: "2026-10-01",
  end: "2026-12-20",
  archived: false,
};
const course = (semester_id, extra = {}) => ({
  semester_id,
  name: "Software Engineering",
  code: "CS4800",
  instructor: "Prof Test",
  description: "Team projects",
  location: "Room 10",
  color: "teal",
  start: semester.start,
  end: semester.end,
  timezone: "UTC",
  meetings: [{ days: [1, 3], start: "09:00", end: "10:15" }],
  archived: false,
  ...extra,
});
const assignment = (extra = {}) => ({
  id: randomUUID(),
  title: "Project",
  course: "Legacy course label",
  due: "2026-11-04",
  hours: 5,
  difficulty: 3,
  weight: 30,
  progress: 0,
  ...extra,
});
const auth = (r, user = A) => r.set("Authorization", "Bearer " + user);
async function fixture(t, calendarEnabled = true) {
  const pg = new PGlite();
  t.after(() => pg.close());
  const adapt = (client) => ({
    query: (sql, args) =>
      args ? client.query(sql, args) : client.exec(sql).then((r) => r.at(-1)),
  });
  const db = {
    ...adapt(pg),
    transaction: (fn) => pg.transaction((tx) => fn(adapt(tx))),
  };
  await initializeDatabase(db, { classesEnabled: true, calendarEnabled });
  await initializeDatabase(db, { classesEnabled: true, calendarEnabled });
  const app = createApp({
    db,
    classesEnabled: true,
    calendarEnabled,
    calendarClock: () => Date.parse("2026-11-02T08:00Z"),
    verifyUser: async (token) =>
      [A, B].includes(token) ? { id: token } : null,
  });
  return { db, app };
}
async function setup(app) {
  const sem = (
    await auth(request(app).post("/api/academic/semesters"))
      .send(semester)
      .expect(200)
  ).body;
  const cls = (
    await auth(request(app).post("/api/academic/classes"))
      .send(course(sem.id))
      .expect(200)
  ).body;
  return { sem, cls };
}
test("academic CRUD, archive/restore, active semester, ownership and authentication; migrations repeat without loss", async (t) => {
  const { app, db } = await fixture(t);
  const { sem, cls } = await setup(app);
  await request(app).get("/api/academic").expect(401);
  await request(app)
    .get("/api/academic")
    .set("Authorization", "Bearer forged")
    .expect(401);
  for (const path of [
    "/api/academic/semesters/" + sem.id,
    "/api/academic/classes/" + cls.id,
  ])
    await auth(request(app).put(path), B)
      .send(path.includes("semesters") ? semester : course(sem.id))
      .expect(404);
  await auth(request(app).post("/api/academic/classes"), B)
    .send(course(sem.id))
    .expect(404);
  await auth(request(app).put("/api/academic/active-semester"), B)
    .send({ id: sem.id })
    .expect(404);
  assert.deepEqual(
    (await auth(request(app).get("/api/academic"), B).expect(200)).body.classes,
    [],
  );
  await auth(request(app).put("/api/academic/active-semester"))
    .send({ id: sem.id })
    .expect(200);
  await auth(request(app).put("/api/academic/semesters/" + sem.id))
    .send({ ...semester, archived: true })
    .expect(200);
  assert.equal(
    (await auth(request(app).get("/api/academic"))).body.activeSemesterId,
    null,
  );
  await auth(request(app).put("/api/academic/active-semester"))
    .send({ id: sem.id })
    .expect(409);
  await auth(request(app).put("/api/academic/semesters/" + sem.id))
    .send(semester)
    .expect(200);
  await auth(request(app).put("/api/academic/classes/" + cls.id))
    .send(course(sem.id, { archived: true }))
    .expect(200);
  assert.equal((await classEvents(db, A)).length, 0);
  await auth(request(app).put("/api/academic/classes/" + cls.id))
    .send(course(sem.id))
    .expect(200);
  assert.equal((await classEvents(db, A)).length, 1);
  await auth(request(app).post("/api/academic/semesters"))
    .send({ ...semester, end: "2026-01-01" })
    .expect(400);
  await auth(request(app).post("/api/academic/classes"))
    .send(course(sem.id, { start: "2026-09-01" }))
    .expect(400);
  await auth(request(app).post("/api/academic/classes"))
    .send(
      course(sem.id, {
        meetings: [
          { days: [1], start: "09:00", end: "10:15" },
          { days: [1], start: "09:00", end: "10:15" },
        ],
      }),
    )
    .expect(400);
  await auth(request(app).post("/api/academic/classes"))
    .send(course(sem.id, { timezone: "Invalid/Zone" }))
    .expect(400);
  await initializeDatabase(db, { classesEnabled: true, calendarEnabled: true });
  assert.equal((await classEvents(db, A)).length, 1);
});
test("assignment class relationships preserve legacy text, reject cross-account links and require explicit atomic bulk approval", async (t) => {
  const { app, db } = await fixture(t);
  const { sem, cls } = await setup(app);
  const legacy = assignment();
  await auth(request(app).post("/api/assignments")).send(legacy).expect(201);
  const foreign = assignment();
  await auth(request(app).post("/api/assignments"), B)
    .send(foreign)
    .expect(201);
  await auth(request(app).post("/api/assignments"), B)
    .send(assignment({ class_id: cls.id }))
    .expect(404);
  await auth(request(app).put("/api/assignments/" + foreign.id), B)
    .send({ ...foreign, class_id: cls.id })
    .expect(404);
  await auth(
    request(app).put("/api/academic/classes/" + cls.id + "/assignments"),
    B,
  )
    .send({ assignmentIds: [foreign.id], confirm: true })
    .expect(404);
  await auth(
    request(app).put("/api/academic/classes/" + cls.id + "/assignments"),
  )
    .send({ assignmentIds: [legacy.id] })
    .expect(400);
  await auth(
    request(app).put("/api/academic/classes/" + cls.id + "/assignments"),
  )
    .send({ assignmentIds: [legacy.id, foreign.id], confirm: true })
    .expect(404);
  assert.equal(
    (await auth(request(app).get("/api/assignments"))).body[0].class_id,
    null,
  );
  await auth(
    request(app).put("/api/academic/classes/" + cls.id + "/assignments"),
  )
    .send({ assignmentIds: [legacy.id], confirm: true })
    .expect(200);
  let saved = (await auth(request(app).get("/api/assignments"))).body[0];
  assert.equal(saved.course, legacy.course);
  assert.equal(saved.class_id, cls.id);
  await auth(request(app).put("/api/assignments/" + legacy.id))
    .send({ ...legacy, progress: 20 })
    .expect(200);
  assert.equal(
    (await auth(request(app).get("/api/assignments"))).body[0].class_id,
    cls.id,
  );
  const second = (
    await auth(request(app).post("/api/academic/classes")).send(
      course(sem.id, { code: "CS3310" }),
    )
  ).body;
  await auth(
    request(app).put("/api/academic/classes/" + second.id + "/assignments"),
  )
    .send({ assignmentIds: [legacy.id], confirm: true })
    .expect(409);
  saved = (
    await auth(request(app).put("/api/assignments/" + legacy.id))
      .send({ ...legacy, class_id: second.id })
      .expect(200)
  ).body;
  assert.equal(saved.class_id, second.id);
  assert.equal(saved.course, legacy.course);
  await auth(request(app).put("/api/academic/semesters/" + sem.id))
    .send({ ...semester, archived: true })
    .expect(200);
  assert.equal(
    (await auth(request(app).get("/api/assignments"))).body.length,
    1,
  );
  await auth(request(app).put("/api/assignments/" + legacy.id))
    .send({ ...legacy, class_id: null })
    .expect(200);
  await assert.rejects(
    () =>
      db.query("UPDATE assignments SET class_id=$1 WHERE id=$2", [
        cls.id,
        foreign.id,
      ]),
    (e) => e.code === "23503",
  );
});
test("derived class events update without duplicates, honor semester edges, time zones and overnight/DST; manual events stay separate", async (t) => {
  const { app, db } = await fixture(t);
  const { sem, cls } = await setup(app);
  const url = "/api/calendar?from=2026-11-02&to=2026-11-08";
  let calendar = (await auth(request(app).get(url)).expect(200)).body;
  assert.equal(
    calendar.occurrences.filter((e) => e.source === "class").length,
    2,
  );
  await auth(request(app).post("/api/calendar/events"))
    .send({
      title: "Work",
      category: "work",
      date: "2026-11-02",
      start: "12:00",
      end: "13:00",
      repeatDays: [],
      until: null,
    })
    .expect(200);
  await auth(request(app).put("/api/academic/classes/" + cls.id))
    .send(
      course(sem.id, {
        meetings: [{ days: [2], start: "11:00", end: "12:00" }],
      }),
    )
    .expect(200);
  calendar = (await auth(request(app).get(url))).body;
  assert.equal(
    calendar.occurrences.filter((e) => e.source === "class").length,
    1,
  );
  assert.equal(
    calendar.occurrences.filter((e) => e.source === "manual").length,
    1,
  );
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM calendar_events")).rows[0]
      .n,
    1,
  );
  await auth(request(app).put("/api/academic/semesters/" + sem.id))
    .send({ ...semester, start: "2026-11-03", end: "2026-11-03" })
    .expect(200);
  const rows = await classEvents(db, A);
  assert.equal(rows[0].data.date, "2026-11-03");
  assert.equal(rows[0].data.until, "2026-11-03");
  const overnight = {
    id: cls.id,
    data: { ...rows[0].data, repeatDays: [2], start: "23:00", end: "02:00" },
  };
  const expanded = expandEvents([overnight], "2026-11-02", "2026-11-05", "UTC");
  assert.equal(expanded.length, 1);
  assert.equal(expanded[0].end, Date.parse("2026-11-04T00:00Z"));
  const dst = {
    id: cls.id,
    data: {
      ...rows[0].data,
      date: "2026-11-01",
      until: "2026-11-01",
      clipUntil: "2026-11-01",
      repeatDays: [7],
      start: "01:15",
      end: "01:45",
      timezone: "America/Los_Angeles",
    },
  };
  const fold = expandEvents([dst], "2026-11-01", "2026-11-01", "UTC")[0];
  assert.equal((fold.end - fold.start) / 60000, 90);
  const farZone = {
    id: cls.id,
    data: {
      ...rows[0].data,
      date: "2026-11-03",
      until: "2026-11-03",
      clipUntil: "2026-11-03",
      repeatDays: [2],
      start: "00:15",
      end: "01:00",
      timezone: "Pacific/Kiritimati",
    },
  };
  assert.ok(
    expandEvents([farZone], "2026-11-02", "2026-11-02", "America/Los_Angeles")
      .length,
  );
  assert.deepEqual(await classEvents(db, B), []);
});
test("week, recovery and adaptive plans share hard class constraints; class edits invalidate reviewed proposals", async (t) => {
  const { app, db } = await fixture(t);
  const { sem, cls } = await setup(app);
  const a = assignment();
  const done = assignment({ progress: 100 });
  await auth(request(app).post("/api/assignments")).send(a).expect(201);
  await auth(request(app).post("/api/assignments")).send(done).expect(201);
  const now = Date.parse("2026-11-02T09:30Z");
  const events = await classEvents(db, A);
  const context = {
    preferences: defaultPreferences(),
    events,
    assignments: [a, done],
    sessions: [],
  };
  const blocks = expandEvents(events, "2026-11-02", "2026-11-08", "UTC");
  const plans = [
    generateWeek(context, "2026-11-02", now),
    adaptivePlan(context, { assignmentId: done.id }, "reorganize", now),
    recoveryPlan(context, "2026-11-02", now),
  ];
  for (const plan of plans)
    for (const session of plan.sessions)
      assert.ok(!blocks.some((b) => overlaps(sessionInterval(session), b)));
  assert.equal(
    adaptiveAnalysis(context, { assignmentId: done.id }, now).canStart,
    false,
  );
  const proposal = (
    await auth(request(app).post("/api/calendar/proposals"))
      .send({ from: "2026-11-02" })
      .expect(200)
  ).body;
  await auth(request(app).put("/api/academic/classes/" + cls.id))
    .send(
      course(sem.id, {
        meetings: [{ days: [1], start: "10:00", end: "14:00" }],
      }),
    )
    .expect(200);
  await auth(
    request(app).post("/api/calendar/proposals/" + proposal.id + "/accept"),
  )
    .send({})
    .expect(409);
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM calendar_sessions")).rows[0]
      .n,
    0,
  );
});
test("feature disabled does not require academic schema; classes work independently of calendar flag", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const adapt = (client) => ({
    query: (sql, args) =>
      args ? client.query(sql, args) : client.exec(sql).then((r) => r.at(-1)),
  });
  const db = {
    ...adapt(pg),
    transaction: (fn) => pg.transaction((tx) => fn(adapt(tx))),
  };
  await initializeDatabase(db);
  const app = createApp({ db, verifyUser: async () => ({ id: A }) });
  assert.equal(
    (await auth(request(app).get("/api/academic/status"))).body.enabled,
    false,
  );
  await auth(request(app).get("/api/academic")).expect(404);
  const legacy = assignment();
  await auth(request(app).post("/api/assignments")).send(legacy).expect(201);
  assert.equal(
    (await db.query("SELECT to_regclass('academic_classes') AS name")).rows[0]
      .name,
    null,
  );
  await initializeDatabase(db, { classesEnabled: true });
  const preserved = (
    await db.query(
      "SELECT id,title,course,progress,class_id FROM assignments WHERE id=$1",
      [legacy.id],
    )
  ).rows[0];
  assert.deepEqual(preserved, {
    id: legacy.id,
    title: legacy.title,
    course: legacy.course,
    progress: legacy.progress,
    class_id: null,
  });
  const other = await fixture(t, false);
  await setup(other.app);
  await auth(request(other.app).get("/api/calendar")).expect(404);
  assert.equal(
    (await auth(request(other.app).get("/api/academic"))).body.classes.length,
    1,
  );
});
