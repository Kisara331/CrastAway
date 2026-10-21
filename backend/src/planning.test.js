import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { PGlite } from "@electric-sql/pglite";
import { createApp } from "./app.js";
import { initializeDatabase } from "./db.js";
import {
  createPlanningProvider,
  validateOutput,
  inputSchema,
} from "./planning.js";
const alice = "11111111-1111-4111-8111-111111111111",
  bob = "22222222-2222-4222-8222-222222222222";
const a = {
  id: "33333333-3333-4333-8333-333333333333",
  title: "Essay",
  course: "Writing",
  due: "2026-11-01",
  hours: 1,
  difficulty: 3,
  weight: 20,
  progress: 50,
};
const input = {
  operation: "plan",
  minutes: 60,
  sessionMinutes: 25,
  breakMinutes: 5,
  goals: "Focus",
  today: "2026-10-21",
  consent: true,
};
const plan = {
  summary: "Start here",
  blocks: [
    { kind: "study", assignmentId: a.id, minutes: 25, reason: "Due soon" },
  ],
  warnings: [],
  tips: ["Review progress"],
};
test("rejects invalid AI inputs and semantic outputs", () => {
  for (const patch of [
    { minutes: 481 },
    { minutes: NaN },
    { sessionMinutes: 0 },
    { breakMinutes: -1 },
    { today: "2026-02-30" },
    { consent: false },
    { operation: "breakdown" },
    { goals: "x".repeat(1501) },
  ])
    assert.equal(inputSchema.safeParse({ ...input, ...patch }).success, false);
  assert.deepEqual(validateOutput(plan, input, [a]), plan);
  for (const blocks of [
    [{ ...plan.blocks[0], assignmentId: bob }],
    [{ ...plan.blocks[0], minutes: 26 }],
    [plan.blocks[0], plan.blocks[0]],
    [{ kind: "break", assignmentId: null, minutes: 5, reason: "Rest" }],
    [
      plan.blocks[0],
      { kind: "break", assignmentId: null, minutes: 5, reason: "Rest" },
    ],
  ])
    assert.throws(() => validateOutput({ ...plan, blocks }, input, [a]));
  assert.throws(() => validateOutput(plan, { ...input, minutes: 15 }, [a]));
  const breakdown = {
    tasks: [{ title: "Outline", minutes: 15, done: false }],
    advice: "Review this draft",
  };
  assert.deepEqual(
    validateOutput(
      breakdown,
      { ...input, operation: "breakdown", assignmentId: a.id },
      [a],
    ),
    breakdown,
  );
  assert.throws(() =>
    validateOutput(
      { ...breakdown, tasks: [{ title: "Outline", minutes: 31, done: false }] },
      { ...input, operation: "breakdown", assignmentId: a.id },
      [a],
    ),
  );
});
test("provider uses structured SDK output, no storage or tools, rejects incomplete responses", async () => {
  let captured;
  let status = "completed";
  const provider = createPlanningProvider({
    key: "test-key",
    model: "configured-model",
    client: {
      responses: {
        parse: async (options) => {
          captured = options;
          return { status, output_parsed: plan };
        },
      },
    },
  });
  assert.deepEqual(await provider(input, [a]), plan);
  assert.equal(captured.store, false);
  assert.equal(captured.tools, undefined);
  assert.equal(captured.text.format.type, "json_schema");
  assert.match(captured.instructions, /untrusted/);
  status = "incomplete";
  await assert.rejects(provider(input, [a]));
  assert.equal(createPlanningProvider({}), null);
});
test("private task persistence, AI access, limits, invalid output and database failures", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = {
    query: (sql, args) =>
      args ? pg.query(sql, args) : pg.exec(sql).then((r) => r.at(-1)),
  };
  await initializeDatabase(db);
  await initializeDatabase(db);
  let captured;
  let output = plan;
  let fail = false;
  const app = createApp({
    db,
    verifyUser: async (token) =>
      token === "alice" ? { id: alice } : token === "bob" ? { id: bob } : null,
    planningProvider: async (i, rows) => {
      captured = rows;
      if (fail) throw new Error("private provider detail");
      return output;
    },
  });
  const as = (method, path, token = "alice") =>
    request(app)
      [method](path)
      .set("Authorization", "Bearer " + token);
  await as("post", "/api/assignments").send(a).expect(201);
  const endpoint = "/api/assignments/" + a.id + "/subtasks";
  const tasks = [{ title: "Outline", minutes: 15, done: false }];
  await request(app).put(endpoint).send(tasks).expect(401);
  await as("get", endpoint, "bob").expect(404);
  await as("put", endpoint, "bob").send(tasks).expect(404);
  await as("put", endpoint)
    .send([{ ...tasks[0], minutes: -1 }])
    .expect(400);
  await as("put", endpoint).send(tasks).expect(200);
  assert.deepEqual((await as("get", endpoint)).body, tasks);
  await as("put", "/api/assignments/" + a.id)
    .send({ ...a, progress: 75 })
    .expect(200);
  assert.deepEqual((await as("get", endpoint)).body, tasks);
  await as("put", "/api/assignments/" + a.id)
    .send(a)
    .expect(200);
  await request(app).post("/api/planner").send(input).expect(401);
  await as("post", "/api/planner")
    .send({ ...input, consent: false })
    .expect(400);
  await as("post", "/api/planner", "bob")
    .send({ ...input, operation: "breakdown", assignmentId: a.id })
    .expect(404);
  await as("post", "/api/planner").send(input).expect(200);
  assert.deepEqual(
    captured.map((r) => r.id),
    [a.id],
  );
  assert.equal(captured[0].user_id, undefined);
  await as("post", "/api/planner").send(input).expect(429);
  await pg.query(
    "UPDATE assistant_usage SET last_request_at=NULL WHERE user_id=$1",
    [alice],
  );
  output = { ...plan, blocks: [{ ...plan.blocks[0], minutes: 80 }] };
  await as("post", "/api/planner").send(input).expect(502);
  await pg.query(
    "UPDATE assistant_usage SET last_request_at=NULL WHERE user_id=$1",
    [alice],
  );
  fail = true;
  const failed = await as("post", "/api/planner").send(input).expect(502);
  assert.equal(
    JSON.stringify(failed.body).includes("private provider detail"),
    false,
  );
  await pg.query(
    "UPDATE assistant_usage SET requests=20,last_request_at=NULL WHERE user_id=$1",
    [alice],
  );
  await as("post", "/api/planner").send(input).expect(429);
  const broken = createApp({
    db: {
      query: async () => {
        throw new Error("secret database URL");
      },
    },
    verifyUser: async () => ({ id: alice }),
  });
  const response = await request(broken)
    .get("/api/assignments")
    .set("Authorization", "Bearer alice")
    .expect(500);
  assert.equal(JSON.stringify(response.body).includes("secret"), false);
  await as("delete", "/api/assignments/" + a.id).expect(204);
  await as("get", endpoint).expect(404);
});
