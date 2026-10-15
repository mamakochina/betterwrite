// "What moved" after a Free write check: the server sends what this text changed in my ledger
// (progress), only for a fresh check. Real server and database (in memory), fake AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server, ai } = require("../server");

let baseUrl;

test.before(async () => {
  ai.analyze = async (text) => ({
    analysis: {
      band: "solid B2",
      band_evidence: "Some evidence.",
      target_feedback: "",
      strengths: [],
      issues: [{ pattern: "discuss_about", quote: "discuss about", explanation: "No 'about' after 'discuss'." }],
      mistakes: [{ pattern: "discuss_about", sentence: text, words: "discuss about", fix: "discuss" }],
      correct_uses: [],
    },
    costUsd: 0,
  });
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function analyze(text) {
  const response = await fetch(baseUrl + "/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
  return response.json();
}

test("a first mistake is new to the ledger; the same kind again counts the earlier one", async () => {
  const first = await analyze("We discuss about the plan every week.");
  assert.deepStrictEqual(first.progress.before, { discuss_about: 0 });
  assert.strictEqual(first.progress.moves[0].pattern, "discuss_about");
  assert.strictEqual(first.progress.moves[0].before, null);
  assert.strictEqual(first.progress.moves[0].after, "Learning");
  assert.strictEqual(first.progress.moves[0].errors, 1);

  const second = await analyze("They discuss about money at dinner.");
  assert.deepStrictEqual(second.progress.before, { discuss_about: 1 });
  assert.strictEqual(second.progress.moves[0].before, "Learning");
});

test("the same text again gets its saved result without progress (nothing new was saved)", async () => {
  const again = await analyze("We discuss about the plan every week.");
  assert.strictEqual(again.reused, true);
  assert.strictEqual(again.progress, undefined);
});
