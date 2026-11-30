import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { PGlite } from "@electric-sql/pglite";
import { createPlanningProvider } from "./planning.js";
import { createApp } from "./app.js";
import { initializeDatabase } from "./db.js";

const user = "11111111-1111-4111-8111-111111111111";
const assignment = {
  id: "33333333-3333-4333-8333-333333333333",
  title: "Essay",
  course: "Writing",
  due: "2026-12-01",
  hours: 1,
  progress: 0,
  difficulty: 3,
  weight: 20,
};
const input = {
  operation: "plan",
  minutes: 60,
  sessionMinutes: 25,
  breakMinutes: 5,
  goals: "",
  today: "2026-11-29",
  consent: true,
};
const study = (minutes, assignmentId = assignment.id) => ({
  kind: "study",
  assignmentId,
  minutes,
  reason: "Due soon",
});
const pause = { kind: "break", assignmentId: null, minutes: 5, reason: "Rest" };
const plan = (...blocks) => ({
  summary: "Study",
  blocks,
  tips: [],
  warnings: [],
});
function harness(outputs, now) {
  const calls = [];
  const provider = createPlanningProvider({
    key: "test-only",
    model: "gpt-4o-mini",
    now,
    client: {
      responses: {
        create: async (body, options) => {
          calls.push({ body, options });
          const output =
            outputs[Math.min(calls.length - 1, outputs.length - 1)];
          if (output instanceof Error) throw output;
          const value =
            typeof output === "function" ? await output(options) : output;
          return {
            status: "completed",
            output: [
              {
                type: "message",
                content: [{ type: "output_text", text: JSON.stringify(value) }],
              },
            ],
          };
        },
      },
    },
  });
  return { calls, provider };
}

test("request schema encodes separate study/break limits and excludes disabled breaks", async () => {
  const h = harness([plan(study(10))]);
  for (const settings of [
    input,
    { ...input, minutes: 15, sessionMinutes: 120, breakMinutes: 30 },
    { ...input, sessionMinutes: 10, breakMinutes: 0 },
  ]) {
    await h.provider(settings, [assignment]);
    const format = h.calls.at(-1).body.text.format;
    assert.equal(format.strict, true);
    const item = format.schema.properties.blocks.items;
    const variants = item.anyOf || [item];
    assert.equal(
      variants[0].properties.minutes.maximum,
      Math.min(settings.sessionMinutes, settings.minutes),
    );
    assert.equal(variants[0].properties.minutes.minimum, 1);
    if (settings.breakMinutes) {
      assert.equal(
        variants[1].properties.minutes.maximum,
        Math.min(settings.breakMinutes, settings.minutes),
      );
      assert.equal(variants[1].properties.assignmentId.type, "null");
    } else assert.equal(variants.length, 1);
  }
});

test("overlong session gets exactly one corrective retry and returns only the validated complete draft", async () => {
  const invalid = plan(study(50));
  const valid = plan(study(25), pause, study(25));
  const h = harness([invalid, valid]);
  assert.deepEqual(await h.provider(input, [assignment]), valid);
  assert.equal(h.calls.length, 2);
  assert.match(h.calls[1].body.instructions, /session_budget/);
  assert.match(h.calls[1].body.instructions, /sessionMinutes=25/);
  assert.equal(h.calls[0].body.input, h.calls[1].body.input);
  assert.equal(invalid.blocks[0].minutes, 50);
  for (const call of h.calls) {
    assert.equal(call.options.maxRetries, 0);
    assert.equal(call.body.max_output_tokens, 4000);
    assert.equal(call.body.store, false);
  }
});

test("a second invalid draft is rejected without truncation or further attempts", async () => {
  for (const [blocks, reason] of [
    [[study(26)], "session_budget"],
    [[study(25), study(25), study(15)], "plan_budget_or_no_study"],
    [[study(25), pause, study(25)], "assignment_budget"],
    [[study(10, "foreign-account-id")], "assignment_not_allowed"],
    [[pause, study(10)], "break_placement_or_budget"],
  ]) {
    const h = harness([plan(study(26)), plan(...blocks)]);
    await assert.rejects(h.provider(input, [{ ...assignment, hours: 0.5 }]), {
      reason,
    });
    assert.equal(h.calls.length, 2);
  }
});

test("retry preserves total including breaks and per-assignment budgets", async () => {
  const h = harness([plan(study(26)), plan(study(25), pause, study(5))]);
  await assert.rejects(h.provider({ ...input, minutes: 30 }, [assignment]), {
    reason: "plan_budget_or_no_study",
  });
  const valid = plan(study(25), study(5));
  const good = harness([plan(study(26)), valid]);
  assert.deepEqual(
    await good.provider({ ...input, minutes: 30 }, [
      { ...assignment, hours: 0.5 },
    ]),
    valid,
  );
});

test("both attempts share the original 30-second deadline", async () => {
  let time = 0;
  const h = harness(
    [
      () => {
        time = 24000;
        return plan(study(26));
      },
      plan(study(25)),
    ],
    () => time,
  );
  await h.provider(input, [assignment]);
  assert.equal(h.calls[0].options.timeout, 30000);
  assert.equal(h.calls[1].options.timeout, 6000);
  assert.equal(h.calls[0].options.signal, h.calls[1].options.signal);
  assert.equal(h.calls[1].options.signal.aborted, true);
  time = 0;
  const exhausted = harness(
    [
      () => {
        time = 30000;
        return plan(study(26));
      },
    ],
    () => time,
  );
  await assert.rejects(exhausted.provider(input, [assignment]), {
    category: "timeout",
  });
  assert.equal(exhausted.calls.length, 1);
  time = 0;
  const late = harness(
    [
      () => {
        time = 29000;
        return plan(study(26));
      },
      () => {
        time = 30001;
        return plan(study(25));
      },
    ],
    () => time,
  );
  await assert.rejects(late.provider(input, [assignment]), {
    category: "timeout",
  });
  assert.equal(late.calls.length, 2);
});

test("deadline aborts even an unresponsive client; provider and parse failures do not retry", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = harness([() => new Promise(() => {})]);
  const pending = assert.rejects(h.provider(input, [assignment]), {
    category: "timeout",
  });
  t.mock.timers.tick(30000);
  await pending;
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].options.signal.aborted, true);
  const failed = harness([new Error("provider unavailable")]);
  await assert.rejects(failed.provider(input, [assignment]));
  assert.equal(failed.calls.length, 1);
  const malformed = harness([{ unexpected: true }]);
  await assert.rejects(malformed.provider(input, [assignment]));
  assert.equal(malformed.calls.length, 1);
});

test("retry stays inside one daily admission, preserves ownership and never saves invalid output", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = {
    query: (sql, args) =>
      args ? pg.query(sql, args) : pg.exec(sql).then((r) => r.at(-1)),
  };
  await initializeDatabase(db);
  const h = harness([plan(study(26)), plan(study(25))]);
  const app = createApp({
    db,
    planningProvider: h.provider,
    planningLog: () => {},
    verifyUser: async (token) => (token === "alice" ? { id: user } : null),
  });
  const as = (method, path) =>
    request(app)[method](path).set("Authorization", "Bearer alice");
  await as("post", "/api/assignments").send(assignment).expect(201);
  await request(app).post("/api/planner").send(input).expect(401);
  await as("post", "/api/planner").send(input).expect(200);
  assert.equal(h.calls.length, 2);
  assert.equal(
    (await pg.query("SELECT requests FROM assistant_usage")).rows[0].requests,
    1,
  );
  await as("post", "/api/planner").send(input).expect(429);
  assert.equal(h.calls.length, 2);
  await pg.query(
    "UPDATE assistant_usage SET requests=20, last_request_at=NULL",
  );
  await as("post", "/api/planner").send(input).expect(429);
  assert.equal(h.calls.length, 2);
  const bad = harness([plan(study(26)), plan(study(10, "foreign-account-id"))]);
  const failedApp = createApp({
    db,
    planningProvider: bad.provider,
    planningLog: () => {},
    verifyUser: async () => ({ id: user }),
  });
  await pg.query("UPDATE assistant_usage SET requests=0, last_request_at=NULL");
  const before = await pg.query("SELECT * FROM assignments");
  const result = await request(failedApp)
    .post("/api/planner")
    .set("Authorization", "Bearer alice")
    .send(input)
    .expect(502);
  assert.match(result.body.error, /rule-based plan/);
  assert.match(result.body.error, /No tasks were saved/);
  assert.deepEqual(await pg.query("SELECT * FROM assignments"), before);
  assert.equal(
    (await pg.query("SELECT requests FROM assistant_usage")).rows[0].requests,
    1,
  );
  assert.equal(bad.calls.length, 2);
});
