import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

test("judge sends both screenshots and reads the JSON verdict", async () => {
  let body;
  const server = createServer((req, res) => {
    let d = "";
    req.on("data", (c) => (d += c)).on("end", () => {
      body = JSON.parse(d);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 },
        content: [{ type: "text", text: JSON.stringify({ verdict: "needs_a_look", summary: "The jobs list is empty." }) }] }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  process.env.ANTHROPIC_API_KEY = "test";
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  const { judgeChange } = await import("../src/judge.js");
  const png = Buffer.from("fake");
  const out = await judgeChange({ pageName: "Jobs", path: "/jobs", before: png, after: png });
  server.close();
  delete process.env.ANTHROPIC_API_KEY;
  assert.deepEqual(out, { verdict: "needs_a_look", summary: "The jobs list is empty." });
  assert.equal(body.output_config.format.type, "json_schema");
  assert.equal(body.messages[0].content.filter((b) => b.type === "image").length, 2);
});
