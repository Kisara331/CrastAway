import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import request from "supertest";
import { createApp } from "./app.js";
import { createUserVerifier } from "./auth.js";
import { initializeDatabase } from "./db.js";

test("two verified accounts cannot cross assignment ownership boundaries", async (t) => {
  // No dotenv, server startup, external database, or real Supabase accounts.
  // Every schema/migration query goes only to this disposable in-memory database.
  const database = new PGlite();
  t.after(() => database.close());
  const db = {
    query: (sql, values) =>
      values
        ? database.query(sql, values)
        : database.exec(sql).then((results) => results.at(-1)),
  };
  await initializeDatabase(db);
  const userA = randomUUID();
  const userB = randomUUID();
  const identities = { "token-a": userA, "token-b": userB };
  // Exercise the real verifier and middleware; stub only the provider's HTTP response.
  const verifyUser = createUserVerifier({
    url: "https://auth.example.test",
    key: "test-public-key",
    fetchImpl: async (_url, options) => {
      const token = options.headers.Authorization.slice("Bearer ".length);
      const id = identities[token];
      return id
        ? Response.json({
            id,
            email_confirmed_at: "2026-10-21",
            is_anonymous: false,
          })
        : new Response(null, { status: 401 });
    },
  });
  const app = createApp({ db, verifyUser });
  const as = (token, method, path) =>
    request(app)[method](path).set("Authorization", `Bearer ${token}`);
  const a = {
    id: randomUUID(),
    title: "User A private assignment",
    course: "CS 4800",
    due: "2026-11-10",
    hours: 3,
    difficulty: 3,
    weight: 20,
    progress: 0,
  };
  const b = { ...a, id: randomUUID(), title: "User B private assignment" };

  await t.test(
    "A can create and retrieve their assignment; body ownership is ignored",
    async () => {
      const created = await as("token-a", "post", "/api/assignments")
        .send({ ...a, user_id: userB })
        .expect(201);
      assert.deepEqual(created.body, a);
      await as("token-b", "post", "/api/assignments").send(b).expect(201);
      assert.deepEqual(
        (await as("token-a", "get", "/api/assignments").expect(200)).body,
        [a],
      );
      const owner = await database.query(
        "SELECT user_id FROM assignments WHERE id=$1",
        [a.id],
      );
      assert.equal(owner.rows[0].user_id, userA);
    },
  );

  await t.test(
    "B cannot list A's data or change it using the exact UUID; isolation is symmetric",
    async () => {
      for (const [attacker, attackerId, own, target, targetOwner] of [
        ["token-b", userB, b, a, userA],
        ["token-a", userA, a, b, userB],
      ]) {
        const listed = await as(
          attacker,
          "get",
          `/api/assignments?user_id=${targetOwner}&id=${target.id}`,
        ).expect(200);
        assert.deepEqual(listed.body, [own]);
        // There is no single-assignment GET route; known IDs must not disclose data either.
        const read = await as(
          attacker,
          "get",
          `/api/assignments/${target.id}`,
        ).expect(404);
        assert.equal(JSON.stringify(read.body).includes(target.title), false);
        const rejected = await as(
          attacker,
          "put",
          `/api/assignments/${target.id}`,
        )
          .send({
            ...target,
            title: "Unauthorized change",
            progress: 100,
            user_id: attackerId,
          })
          .expect(404);
        const missingId = randomUUID();
        const absent = await as(
          attacker,
          "put",
          `/api/assignments/${missingId}`,
        )
          .send({ ...target, id: missingId })
          .expect(404);
        assert.deepEqual(rejected.body, absent.body);
        await as(attacker, "delete", `/api/assignments/${target.id}`).expect(
          404,
        );
        const unchanged = await database.query(
          "SELECT title, progress, user_id FROM assignments WHERE id=$1",
          [target.id],
        );
        assert.deepEqual(unchanged.rows, [
          { title: target.title, progress: 0, user_id: targetOwner },
        ]);
      }
    },
  );

  await t.test(
    "missing, malformed, forged, and expired credentials reject every CRUD operation",
    async () => {
      for (const authorization of [
        null,
        "Basic token-a",
        "Bearer",
        "Bearer forged",
        "Bearer expired",
      ]) {
        for (const method of ["get", "post", "put", "delete"]) {
          const path = ["put", "delete"].includes(method)
            ? `/api/assignments/${a.id}`
            : "/api/assignments";
          let pending = request(app)[method](path);
          if (authorization)
            pending = pending.set("Authorization", authorization);
          if (["post", "put"].includes(method)) pending = pending.send(a);
          await pending.expect(401);
        }
      }
      assert.deepEqual((await as("token-a", "get", "/api/assignments")).body, [
        a,
      ]);
      assert.deepEqual((await as("token-b", "get", "/api/assignments")).body, [
        b,
      ]);
    },
  );

  await t.test(
    "A can edit and retrieve persisted changes without affecting B",
    async () => {
      const edited = {
        ...a,
        title: "Updated by owner",
        hours: 4,
        progress: 40,
      };
      const saved = await as("token-a", "put", `/api/assignments/${a.id}`)
        .send(edited)
        .expect(200);
      assert.deepEqual(saved.body, edited);
      assert.deepEqual((await as("token-a", "get", "/api/assignments")).body, [
        edited,
      ]);
      assert.deepEqual((await as("token-b", "get", "/api/assignments")).body, [
        b,
      ]);
    },
  );

  await t.test(
    "A can delete their assignment while B's assignment remains intact",
    async () => {
      await as("token-a", "delete", `/api/assignments/${a.id}`).expect(204);
      assert.deepEqual(
        (await as("token-a", "get", "/api/assignments")).body,
        [],
      );
      assert.deepEqual((await as("token-b", "get", "/api/assignments")).body, [
        b,
      ]);
      assert.equal(
        (
          await database.query(
            "SELECT count(*)::int AS count FROM assignments WHERE id=$1",
            [a.id],
          )
        ).rows[0].count,
        0,
      );
    },
  );
});
