import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { PGlite } from "@electric-sql/pglite";
import { initializeDatabase } from "./db.js";
import { createApp } from "./app.js";

test("acceptance rolls back partial inserts and concurrent clicks cannot duplicate sessions", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  let failInserts = false,
    insertCount = 0;
  const adapt = (client) => ({
    query: async (sql, params) => {
      if (
        failInserts &&
        sql.startsWith("INSERT INTO calendar_sessions") &&
        ++insertCount === 2
      )
        throw new Error("Injected failure");
      return params
        ? client.query(sql, params)
        : client.exec(sql).then((r) => r.at(-1));
    },
  });
  const db = {
    ...adapt(pg),
    transaction: (fn) => pg.transaction((tx) => fn(adapt(tx))),
  };
  await initializeDatabase(db, { calendarEnabled: true });
  const user = "11111111-1111-4111-8111-111111111111";
  const app = createApp({
    db,
    verifyUser: async () => ({ id: user }),
    calendarEnabled: true,
    calendarClock: () => Date.parse("2026-11-02T08:00Z"),
  });
  const call = (method, path) =>
    request(app)
      [method]("/api" + path)
      .set("Authorization", "Bearer test");
  await call("post", "/assignments")
    .send({
      id: "22222222-2222-4222-8222-222222222222",
      title: "Project",
      course: "CS",
      due: "2026-11-03",
      hours: 3,
      progress: 0,
      difficulty: 3,
      weight: 30,
    })
    .expect(201);
  const proposal = (
    await call("post", "/calendar/proposals")
      .send({ from: "2026-11-02" })
      .expect(200)
  ).body;
  assert.ok(proposal.data.sessions.length > 1);
  failInserts = true;
  await call("post", `/calendar/proposals/${proposal.id}/accept`).expect(500);
  assert.equal(
    (await db.query("SELECT * FROM calendar_sessions")).rows.length,
    0,
  );
  assert.equal(
    (await db.query("SELECT accepted FROM calendar_proposals")).rows[0]
      .accepted,
    false,
  );
  failInserts = false;
  const results = await Promise.all([
    call("post", `/calendar/proposals/${proposal.id}/accept`),
    call("post", `/calendar/proposals/${proposal.id}/accept`),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (await db.query("SELECT * FROM calendar_sessions")).rows.length,
    proposal.data.sessions.length,
  );
});
