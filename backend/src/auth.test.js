import test from "node:test";
import assert from "node:assert/strict";
import { createUserVerifier } from "./auth.js";

const confirmed = {
  id: "11111111-1111-4111-8111-111111111111",
  email_confirmed_at: "2026-10-19",
};
test("verifies the bearer token with the configured Supabase project", async () => {
  let sent;
  const verify = createUserVerifier({
    url: "https://auth.example.com",
    key: "public-key",
    fetchImpl: async (url, options) => {
      sent = { url, options };
      return Response.json(confirmed);
    },
  });
  assert.deepEqual(await verify("signed-token"), confirmed);
  assert.equal(sent.url.href, "https://auth.example.com/auth/v1/user");
  assert.equal(sent.options.headers.Authorization, "Bearer signed-token");
  assert.equal(sent.options.headers.apikey, "public-key");
});
test("rejects invalid, anonymous, unverified users and provider failures", async () => {
  for (const user of [
    { ...confirmed, id: "forged" },
    { ...confirmed, email_confirmed_at: null },
    { ...confirmed, is_anonymous: true },
  ]) {
    const verify = createUserVerifier({
      url: "https://auth.example.com",
      key: "key",
      fetchImpl: async () => Response.json(user),
    });
    assert.equal(await verify("token"), null);
  }
  for (const status of [401, 403, 429, 500]) {
    const verify = createUserVerifier({
      url: "https://auth.example.com",
      key: "key",
      fetchImpl: async () => new Response(null, { status }),
    });
    if (status < 429) assert.equal(await verify("token"), null);
    else await assert.rejects(verify("token"));
  }
  assert.throws(() => createUserVerifier({}));
  assert.throws(() =>
    createUserVerifier({ url: "http://remote.example.com", key: "key" }),
  );
});
