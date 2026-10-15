// After a fresh Free write check the server sends what this text changed in my ledger (progress)
// and how it did on its mission (mission), and saves the bank phrases I used. Real server and
// database (in memory), fake AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server, ai } = require("../server");
const { savePhrase, getBank } = require("../word-bank-store");

let baseUrl;
let sentPhrases = null; // the phrases the server sent to the check
let phraseUses = [];

test.before(async () => {
  ai.analyze = async (text, userId, purpose, phrases) => {
    sentPhrases = phrases;
    return {
      analysis: {
        band: "solid B2",
        band_evidence: "Some evidence.",
        target_feedback: "",
        strengths: [],
        issues: [{ pattern: "discuss_about", quote: "discuss about", explanation: "No 'about' after 'discuss'." }],
        mistakes: [{ pattern: "discuss_about", sentence: text, words: "discuss about", fix: "discuss" }],
        correct_uses: [],
        phrase_uses: phraseUses,
      },
      costUsd: 0,
    };
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function analyze(text, mission) {
  const response = await fetch(baseUrl + "/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, mission }) });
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

test("the mission report: the habit with its trend, the bank phrase as the check judged it; the use is saved", async () => {
  const { entry } = savePhrase(1, { phrase: "pose a risk", meaning: "be a danger", source: "core" });
  phraseUses = [{ phrase: "pose a risk", use: "correct" }];
  const text = "Cheap flights pose a risk to the climate, and we discuss about it too little.";
  const result = await analyze(text, { skillId: "nope", pattern: "comma_splice", phraseId: entry.id });
  assert.deepStrictEqual(sentPhrases, ["pose a risk"]);
  assert.deepStrictEqual(result.mission.habit, { pattern: "comma_splice", count: 0, trend: [0, 0, 0], done: true });
  assert.deepStrictEqual(result.mission.phrase, { id: entry.id, phrase: "pose a risk", use: "correct", done: true });
  assert.deepStrictEqual([result.mission.goals, result.mission.done], [2, 2]);
  const [saved] = getBank(1);
  assert.strictEqual(saved.uses.length, 1);
  assert.strictEqual(saved.uses[0].source, "free_writing");
  assert.strictEqual(saved.uses[0].correct, true);
});

test("no mission sent: no mission report; a phrase the check says is not used is not saved", async () => {
  phraseUses = [{ phrase: "pose a risk", use: "not_used" }];
  const result = await analyze("Old roofs pose a risk in storms, so we discuss about them.");
  assert.strictEqual(result.mission, undefined);
  assert.strictEqual(getBank(1)[0].uses.length, 1);
});
