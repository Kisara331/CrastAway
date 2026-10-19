import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import request from "supertest";
import { createApp } from "./app.js";
import { initializeDatabase } from "./db.js";

const alice = "11111111-1111-4111-8111-111111111111";
const bob = "22222222-2222-4222-8222-222222222222";
const assignment = () => ({
  id: randomUUID(),
  title: "Algorithms",
  course: "CS 4800",
  due: "2026-11-01",
  hours: 3,
  difficulty: 3,
  weight: 20,
  progress: 0,
});
const question = {
  question: "Where should I start?",
  minutes: 60,
  today: "2026-10-19",
  consent: true,
};

test("real PostgreSQL semantics: migration, CRUD isolation, and AI access", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = {
    query: (sql, values) =>
      values
        ? pg.query(sql, values)
        : pg.exec(sql).then((results) => results.at(-1)),
  };
  // Simulate the exact pre-auth schema, with a shared row already present.
  await pg.exec(`CREATE TABLE assignments (
    id UUID PRIMARY KEY, title TEXT NOT NULL, course TEXT NOT NULL, due DATE NOT NULL,
    hours DOUBLE PRECISION NOT NULL, difficulty INTEGER NOT NULL, weight DOUBLE PRECISION NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  const legacy = assignment();
  await pg.query(
    "INSERT INTO assignments (id,title,course,due,hours,difficulty,weight,progress) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    Object.values(legacy),
  );
  await initializeDatabase(db);
  await initializeDatabase(db); // Idempotent startup.
  assert.equal(
    (await pg.query("SELECT user_id FROM assignments")).rows[0].user_id,
    null,
  );
  await assert.rejects(
    pg.query(
      "INSERT INTO assignments (id,title,course,due,hours,difficulty,weight) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      Object.values(assignment()).slice(0, 7),
    ),
  );

  let aiInput;
  let failAI = false;
  const verifyUser = async (token) => {
    if (token === "unavailable") throw new Error("offline");
    return token === "alice"
      ? { id: alice }
      : token === "bob"
        ? { id: bob }
        : null;
  };
  const app = createApp({
    db,
    verifyUser,
    assistant: async (input) => {
      aiInput = input;
      if (failAI) throw new Error("secret");
      return "Start with a 25-minute focus session.";
    },
  });
  const as = (method, path, token = "alice") =>
    request(app)[method](path).set("Authorization", `Bearer ${token}`);

  await t.test(
    "rejects missing, forged, and expired credentials and fails closed during outage",
    async () => {
      for (const method of ["get", "post", "put", "delete"]) {
        const path = ["put", "delete"].includes(method)
          ? `/api/assignments/${legacy.id}`
          : "/api/assignments";
        await request(app)[method](path).expect(401);
        await as(method, path, "forged").expect(401);
      }
      await as("get", "/api/assignments", "expired").expect(401);
      await as("get", "/api/assignments", "unavailable").expect(503);
      await request(app).post("/api/assistant").send(question).expect(401);
      await request(app).get("/api/health").expect(200);
    },
  );
  const a = assignment();
  const b = { ...assignment(), title: "Bob private task" };
  await t.test(
    "takes ownership from authentication, ignoring body spoofing",
    async () => {
      await as("post", "/api/assignments")
        .send({ ...a, user_id: bob })
        .expect(201);
      await as("post", "/api/assignments", "bob").send(b).expect(201);
      const owned = await pg.query(
        "SELECT user_id FROM assignments WHERE id=$1",
        [a.id],
      );
      assert.equal(owned.rows[0].user_id, alice);
      const response = await as("get", "/api/assignments").expect(200);
      assert.deepEqual(
        response.body.map((row) => row.id),
        [a.id],
      );
      assert.equal(response.headers["cache-control"], "no-store");
    },
  );
  await t.test(
    "cannot read, edit, delete, or claim another student’s or legacy record",
    async () => {
      for (const foreign of [b, legacy]) {
        await as("get", `/api/assignments/${foreign.id}`).expect(404);
        await as("put", `/api/assignments/${foreign.id}`)
          .send({ ...foreign, user_id: alice })
          .expect(404);
        await as("delete", `/api/assignments/${foreign.id}`).expect(404);
        await as("post", "/api/assignments").send(foreign).expect(409);
      }
      assert.equal(
        (await pg.query("SELECT title FROM assignments WHERE id=$1", [b.id]))
          .rows[0].title,
        b.title,
      );
    },
  );
  await t.test(
    "owner can edit, complete, and reopen; invalid input is rejected",
    async () => {
      await as("put", `/api/assignments/${a.id}`)
        .send({ ...a, progress: 100 })
        .expect(200);
      await as("put", `/api/assignments/${a.id}`)
        .send({ ...a, progress: 0 })
        .expect(200);
      await as("put", `/api/assignments/${a.id}`)
        .send({ ...a, id: b.id })
        .expect(400);
      await as("post", "/api/assignments")
        .send({ ...assignment(), due: "2026-02-30" })
        .expect(400);
      await as("post", "/api/assignments")
        .set("Content-Type", "application/json")
        .send("{bad")
        .expect(400);
      await as("post", "/api/assignments")
        .send({ title: "x".repeat(20000) })
        .expect(413);
    },
  );
  await t.test(
    "AI requires consent, uses only owner data, and enforces a persistent quota",
    async () => {
      await as("post", "/api/assistant")
        .send({ ...question, consent: false })
        .expect(400);
      await as("post", "/api/assistant")
        .send({ ...question, minutes: -1 })
        .expect(400);
      await as("post", "/api/assistant")
        .send({ ...question, assignments: [b], user_id: bob })
        .expect(200);
      assert.deepEqual(
        aiInput.assignments.map((row) => row.title),
        [a.title],
      );
      assert.equal("user_id" in aiInput.assignments[0], false);
      failAI = true;
      const failed = await as("post", "/api/assistant")
        .send(question)
        .expect(502);
      assert.equal(JSON.stringify(failed.body).includes("secret"), false);
      await pg.query(
        "UPDATE assistant_usage SET requests=19 WHERE user_id=$1",
        [alice],
      );
      failAI = false;
      const responses = await Promise.all([
        as("post", "/api/assistant").send(question),
        as("post", "/api/assistant").send(question),
      ]);
      assert.deepEqual(responses.map((r) => r.status).sort(), [200, 429]);
      await as("post", "/api/assistant", "bob").send(question).expect(200);
      const disabled = createApp({ db, verifyUser });
      await request(disabled)
        .post("/api/assistant")
        .set("Authorization", "Bearer alice")
        .send(question)
        .expect(503);
    },
  );
  await t.test(
    "owner can delete without changing any other records",
    async () => {
      await as("delete", `/api/assignments/${a.id}`).expect(204);
      assert.deepEqual((await as("get", "/api/assignments")).body, []);
      assert.equal(
        (await pg.query("SELECT count(*)::int AS count FROM assignments"))
          .rows[0].count,
        2,
      );
    },
  );
});
