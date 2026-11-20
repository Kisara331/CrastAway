import OpenAI from "openai";
import { planningDiagnostic, PlanningError } from "./planning-diagnostics.js";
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
        create: async (options) => {
          captured = options;
          return {
            status,
            output: [
              {
                type: "message",
                content: [{ type: "output_text", text: JSON.stringify(plan) }],
              },
            ],
          };
        },
      },
    },
  });
  assert.deepEqual(await provider(input, [a]), plan);
  assert.equal(captured.store, false);
  assert.equal(captured.tools, undefined);
  assert.equal(captured.text.format.type, "json_schema");
  assert.match(captured.instructions, /untrusted/);
  assert.equal(JSON.parse(captured.input).assignments[0].remainingMinutes, 30);
  assert.equal(captured.text.format.strict, true);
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
  const diagnostics = [];
  let captured;
  let output = plan;
  let fail = false;
  const app = createApp({
    db,
    verifyUser: async (token) =>
      token === "alice" ? { id: alice } : token === "bob" ? { id: bob } : null,
    planningLog: (entry) => diagnostics.push(entry),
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
  // An active assignment with sub-minute work cannot satisfy a positive
  // integer output budget. Reject before spending the daily/provider budget.
  await as("put", "/api/assignments/" + a.id)
    .send({ ...a, hours: 0.1, progress: 99 })
    .expect(200);
  for (const operation of ["plan", "breakdown"]) {
    const body =
      operation === "plan"
        ? input
        : { ...input, operation, assignmentId: a.id };
    const response = await as("post", "/api/planner").send(body).expect(400);
    assert.match(response.body.error, /one whole minute/);
  }
  assert.equal(captured, undefined);
  assert.equal(
    (await pg.query("SELECT * FROM assistant_usage")).rows.length,
    0,
  );
  const tiny = {
    ...a,
    id: "44444444-4444-4444-8444-444444444444",
    hours: 0.1,
    progress: 99,
  };
  await as("post", "/api/assignments").send(tiny).expect(201);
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
  assert.equal(diagnostics[0].category, "validation_failure");
  assert.equal(diagnostics[1].category, "provider_error");
  const logged = JSON.stringify(diagnostics);
  for (const privateValue of [
    "private provider detail",
    a.title,
    a.id,
    alice,
    input.goals,
  ])
    assert.equal(logged.includes(privateValue), false);
  assert.deepEqual((await as("get", endpoint)).body, tasks);
  assert.equal(
    (
      await pg.query("SELECT requests FROM assistant_usage WHERE user_id=$1", [
        alice,
      ])
    ).rows[0].requests,
    3,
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

test("raw Responses API status, refusal, JSON parsing and schema failures stay distinct", async () => {
  let response;
  let captured;
  const client = new OpenAI({
    apiKey: "test-only-key",
    maxRetries: 0,
    fetch: async (_url, options) => {
      captured = JSON.parse(options.body);
      return new Response(JSON.stringify(response), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-request-id": "req_0123456789abcdef",
        },
      });
    },
  });
  const provider = createPlanningProvider({
    key: "test-only-key",
    model: "gpt-4o-mini",
    client,
  });
  const body = (text) => ({
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text }] }],
  });
  response = body(JSON.stringify(plan));
  assert.deepEqual(await provider(input, [a]), plan);
  assert.equal(captured.text.format.strict, true);
  assert.equal(captured.max_output_tokens, 4000);
  for (const [raw, category, reason] of [
    [
      {
        ...body("{"),
        status: "incomplete",
        incomplete_details: { reason: "max_output_tokens" },
      },
      "incomplete_response",
      "max_output_tokens",
    ],
    [
      {
        ...body("{"),
        status: "incomplete",
        incomplete_details: { reason: "content_filter" },
      },
      "incomplete_response",
      "content_filter",
    ],
    [
      { status: "failed", output: [] },
      "provider_error",
      "response_not_completed",
    ],
    [
      {
        status: "completed",
        output: [
          {
            type: "message",
            content: [{ type: "refusal", refusal: "private refusal" }],
          },
        ],
      },
      "refusal",
      "model_refusal",
    ],
    [
      { status: "completed", output: [] },
      "parse_failure",
      "missing_or_ambiguous_output",
    ],
    [body("private invalid JSON"), "parse_failure", "invalid_json"],
    [
      body(JSON.stringify({ ...plan, privateField: "private value" })),
      "validation_failure",
      "schema",
    ],
  ]) {
    response = raw;
    await assert.rejects(provider(input, [a]), (error) => {
      const diagnostic = planningDiagnostic(error, "plan", 12);
      assert.equal(diagnostic.category, category);
      assert.equal(diagnostic.reason, reason);
      assert.equal(diagnostic.requestId, "req_0123456789abcdef");
      assert.equal(JSON.stringify(diagnostic).includes("private"), false);
      return true;
    });
  }
});

test("diagnostics allow only operational metadata for SDK failures and never error bodies", () => {
  for (const [error, category, reason] of [
    [
      new OpenAI.APIConnectionTimeoutError({ message: "private timeout" }),
      "timeout",
      "request_timeout",
    ],
    [
      new OpenAI.APIConnectionError({ message: "private connection" }),
      "provider_error",
      "connection",
    ],
    [
      new OpenAI.APIError(
        429,
        { code: "insufficient_quota", message: "private body" },
        "private message",
        new Headers(),
      ),
      "provider_error",
      "http_error",
    ],
    [
      new OpenAI.APIError(
        400,
        { code: "invalid_json_schema", message: "private schema" },
        "private message",
        new Headers(),
      ),
      "provider_error",
      "http_error",
    ],
  ]) {
    const diagnostic = planningDiagnostic(error, "plan", 31);
    assert.equal(diagnostic.category, category);
    assert.equal(diagnostic.reason, reason);
    if (error.status) assert.equal(diagnostic.httpStatus, error.status);
    if (error.code) assert.equal(diagnostic.providerCode, error.code);
    assert.equal(JSON.stringify(diagnostic).includes("private"), false);
  }
  const error = Object.assign(new Error("secret"), {
    code: "secret",
    request_id: "secret",
  });
  assert.equal(
    JSON.stringify(planningDiagnostic(error, "plan", 1)).includes("secret"),
    false,
  );
});

test("allocation still rejects cumulative overbooking, session excess, foreign IDs and illegal breaks", () => {
  const study = plan.blocks[0];
  const pause = {
    kind: "break",
    assignmentId: null,
    minutes: 5,
    reason: "Rest",
  };
  for (const [blocks, reason] of [
    [[study, { ...study, minutes: 6 }], "assignment_budget"],
    [[{ ...study, minutes: 26 }], "session_budget"],
    [[{ ...study, assignmentId: bob }], "assignment_not_allowed"],
    [
      [study, pause, pause, { ...study, minutes: 1 }],
      "break_placement_or_budget",
    ],
    [
      [study, { ...pause, assignmentId: a.id }, { ...study, minutes: 1 }],
      "break_placement_or_budget",
    ],
    [
      [study, { ...pause, minutes: 6 }, { ...study, minutes: 1 }],
      "break_placement_or_budget",
    ],
  ]) {
    assert.throws(
      () => validateOutput({ ...plan, blocks }, input, [a]),
      (error) => error instanceof PlanningError && error.reason === reason,
    );
  }
  assert.throws(
    () =>
      validateOutput(
        { ...plan, blocks: [study, pause, { ...study, minutes: 5 }] },
        { ...input, minutes: 30 },
        [a],
      ),
    /plan_budget/,
  );
  assert.throws(
    () =>
      validateOutput(
        { ...plan, blocks: [study, pause, { ...study, minutes: 5 }] },
        { ...input, breakMinutes: 0 },
        [a],
      ),
    /break_placement/,
  );
  const fractional = { ...a, hours: 0.7, progress: 90 };
  assert.equal(
    validateOutput({ ...plan, blocks: [{ ...study, minutes: 4 }] }, input, [
      fractional,
    ]).blocks[0].minutes,
    4,
  );
  assert.throws(
    () =>
      validateOutput({ ...plan, blocks: [{ ...study, minutes: 5 }] }, input, [
        fractional,
      ]),
    /assignment_budget/,
  );
});
