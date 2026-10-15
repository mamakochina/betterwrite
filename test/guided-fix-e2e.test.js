// End-to-end test of the guided fix: real server and database, fake AI.
// Flow: analyze an essay -> ask for hints one rung at a time -> submit an attempt -> see it in the ledger.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { analyzeEssay } = require("../analyze");

const SENTENCE = "Yesterday we discuss about the new budget for our team.";
const ESSAY = SENTENCE + " " + "It was a long meeting and everybody had a lot to say. ".repeat(12);

let baseUrl;
let analysisCalls = 0;

// The fake AI. "hintReplies" is what the small model says for each hint call.
let hintReplies = [];
const modelRequests = [];

test.before(async () => {
  ai.analyze = async () => {
    analysisCalls++;
    // Real analyzeEssay adds issue.sentence; do the same step with the real helper.
    const { findSentence } = require("../guided-fix");
    const analysis = {
      band: "solid B1",
      band_evidence: "Clear ideas with some grammar slips.",
      strengths: ["Clear order", "Good vocabulary"],
      issues: [{ pattern: "discuss_about", quote: "discuss about", explanation: "Extra word after the verb." }],
      mistakes: [{ pattern: "discuss_about", sentence: SENTENCE }],
    };
    analysis.issues.forEach((issue) => (issue.sentence = findSentence(ESSAY, issue.quote)));
    return { analysis, costUsd: 0 };
  };
  ai.askModel = async (request) => {
    modelRequests.push(request);
    if (request.purpose === "judge_attempt") {
      return /discussed the/.test(request.user)
        ? { outcome: "correct", feedback: "Good." }
        : { outcome: "error", feedback: "Still an extra word." };
    }
    return hintReplies.shift();
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function post(path, body) {
  const response = await fetch(baseUrl + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test("the feedback screen files are served", async () => {
  const page = await (await fetch(baseUrl + "/write.html")).text();
  assert.ok(page.includes("guided-fix.js"));
  const script = await fetch(baseUrl + "/guided-fix.js");
  assert.strictEqual(script.status, 200);
});

test("the full guided fix: four hints, one at a time, then a saved attempt", async () => {
  const { data: analysis } = await post("/api/analyze", { text: ESSAY });
  assert.strictEqual(analysisCalls, 1);
  const issue = analysis.issues[0];
  assert.strictEqual(issue.sentence, SENTENCE);

  hintReplies = [
    { hint: "Look at the words right after we." },
    // First try gives the answer away, so the server must reject it and ask again.
    { hint: "Say: Yesterday we discussed the new budget for our team." },
    { hint: "Some verbs, like discuss, take no extra word." },
    { hint: "Think about what kind of verb discuss is." },
    { hint: "Yesterday we ___ the new budget for our team." },
  ];

  const fields = { pattern: issue.pattern, quote: issue.quote, sentence: issue.sentence, explanation: issue.explanation };
  const rung1 = await post("/api/hint", { ...fields, rung: 1 });
  assert.strictEqual(rung1.status, 200);
  assert.strictEqual(rung1.data.rung, 1);
  assert.strictEqual(rung1.data.lastRung, false);

  const requestsBefore = modelRequests.length;
  const rung2 = await post("/api/hint", { ...fields, rung: 2 });
  assert.strictEqual(rung2.status, 200);
  assert.ok(!rung2.data.hint.includes("discussed the new budget"), "the leaked answer must never reach the user");
  assert.strictEqual(modelRequests.length - requestsBefore, 2, "one rejected reply plus one retry");

  const rung3 = await post("/api/hint", { ...fields, rung: 3 });
  assert.strictEqual(rung3.data.rung, 3);

  const rung4 = await post("/api/hint", { ...fields, rung: 4 });
  assert.strictEqual(rung4.data.lastRung, true);
  assert.ok(rung4.data.hint.includes("___"));

  // The user's attempt becomes a practice event.
  const wrong = await post("/api/attempt", { ...fields, attempt: "Yesterday we discuss about budget.", fixId: "screen-1" });
  assert.deepStrictEqual(wrong.data.outcome, "error");
  const right = await post("/api/attempt", { ...fields, attempt: "Yesterday we discussed the budget.", fixId: "screen-1" });
  assert.strictEqual(right.data.outcome, "correct");

  const rows = db.prepare("SELECT * FROM events WHERE source = 'practice' ORDER BY id").all();
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual(rows.map((r) => r.outcome), ["error", "correct"]);
  assert.ok(rows.every((r) => r.user_id === 1 && r.pattern === "discuss_about" && r.session_id === "screen-1"));
  assert.strictEqual(rows[1].sentence, "Yesterday we discussed the budget.");

  // Practice shows up in the ledger.
  const ledger = await (await fetch(baseUrl + "/api/ledger")).json();
  const row = JSON.stringify(ledger);
  assert.ok(row.includes("discuss_about"));
});

test("bad requests are refused and save nothing", async () => {
  const before = db.prepare("SELECT COUNT(*) AS n FROM events").get().n;
  const good = { pattern: "discuss_about", sentence: SENTENCE, quote: "discuss about" };
  assert.strictEqual((await post("/api/hint", { ...good, rung: 9 })).status, 400);
  assert.strictEqual((await post("/api/hint", { ...good, pattern: "nope", rung: 1 })).status, 400);
  assert.strictEqual((await post("/api/attempt", { ...good, attempt: "", fixId: "x" })).status, 400);
  assert.strictEqual((await post("/api/attempt", { ...good, attempt: "ok", fixId: "" })).status, 400);
  const bad = await fetch(baseUrl + "/api/hint", { method: "POST", body: "{not json" });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM events").get().n, before);
});

test("the right sentence only after a try; attempts after it are not saved as practice", async () => {
  const fields = { pattern: "discuss_about", quote: "discuss about", sentence: SENTENCE, explanation: "Extra word." };
  const calls = modelRequests.length;
  assert.strictEqual((await post("/api/answer", fields)).status, 400, "no answer before a try");
  assert.strictEqual(modelRequests.length, calls, "and no AI call");

  hintReplies = [{ fixed_sentence: "Yesterday we discussed the new budget for our team.", why: "'discuss' needs no 'about'." }];
  const shown = await post("/api/answer", { ...fields, tried: true, rightWords: { words: "discuss about", fix: "discussed" } });
  assert.strictEqual(shown.status, 200);
  assert.strictEqual(shown.data.fixed_sentence, "Yesterday we discussed the new budget for our team.");
  assert.ok(modelRequests.at(-1).user.includes("should be 'discussed'"));

  const before = db.prepare("SELECT COUNT(*) AS n FROM events WHERE source = 'practice'").get().n;
  const copied = await post("/api/attempt", { ...fields, attempt: "Yesterday we discussed the new budget.", fixId: "screen-2", revealed: true });
  assert.strictEqual(copied.data.outcome, "correct");
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM events WHERE source = 'practice'").get().n, before);
});

test("ask the coach answers a question and saves nothing", async () => {
  const fields = { pattern: "discuss_about", quote: "discuss about", sentence: SENTENCE, explanation: "Extra word." };
  const before = db.prepare("SELECT COUNT(*) AS n FROM events").get().n;
  hintReplies = [{ answer: "'discuss' already includes 'about', so no second small word." }];
  const asked = await post("/api/ask", { ...fields, question: "Why not 'about'?" });
  assert.strictEqual(asked.status, 200);
  assert.ok(asked.data.answer.includes("'discuss'"));
  assert.strictEqual(modelRequests.at(-1).purpose, "coach_question");
  assert.strictEqual((await post("/api/ask", { ...fields, question: "" })).status, 400);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM events").get().n, before);
});

test("analyzeEssay is still exported for the real server", () => {
  assert.strictEqual(typeof analyzeEssay, "function");
});
