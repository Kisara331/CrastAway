import test from "node:test";
import assert from "node:assert/strict";
import { createStudyAssistant } from "./assistant.js";

test("calls Responses with server credentials, bounded output and storage disabled", async () => {
  let sent;
  const assistant = createStudyAssistant({
    key: "server-secret",
    model: "configured-model",
    fetchImpl: async (url, options) => {
      sent = { url, options, body: JSON.parse(options.body) };
      return Response.json({
        status: "completed",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "A personalized plan." }],
          },
        ],
      });
    },
  });
  assert.equal(
    await assistant({
      question: "Help",
      minutes: 60,
      today: "2026-10-19",
      assignments: [],
    }),
    "A personalized plan.",
  );
  assert.equal(sent.url, "https://api.openai.com/v1/responses");
  assert.equal(sent.body.store, false);
  assert.equal(sent.body.max_output_tokens, 1800);
  assert.equal(sent.options.headers.Authorization, "Bearer server-secret");
  assert.equal(sent.body.model, "configured-model");
});
test("missing configuration disables AI; incomplete and failed responses are not passed off as advice", async () => {
  assert.equal(createStudyAssistant({}), null);
  for (const response of [
    new Response(null, { status: 429 }),
    Response.json({ status: "incomplete", output: [] }),
  ]) {
    const assistant = createStudyAssistant({
      key: "key",
      model: "model",
      fetchImpl: async () => response,
    });
    await assert.rejects(assistant({}));
  }
});
