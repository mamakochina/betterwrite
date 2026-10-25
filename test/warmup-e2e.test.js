// End-to-end test of the warm-up: real routes, real (in-memory) database, FAKE AI.
// The real AI is never called. Run with: npm test
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const db = require("../db");
const { getEvents } = require("../ledger-store");
const { AnalysisError } = require("../analyze");
const { handleWarmup } = require("../warmup-routes");
const { checkExercises, checkJudgements, cutNote } = require("../warmup-ai");

const DAY = 24 * 60 * 60 * 1000;
const START = new Date("2026-10-11T12:00:00Z");
let clock = START; // tests move this to "travel in time"

// A fake AI that records what it was asked and answers from a script.
const calls = { make: [], judge: [] };
let judgeVerdicts = [];
let failNext = null;
const fakeAi = {
  async makeExercises(items) {
    calls.make.push(items);
    if (failNext) throw failNext;
    return items.map((item) => ({ pattern: item.pattern, original: item.sentence, sentence: "NEW: " + item.sentence }));
  },
  async judgeAnswers(exercises, answers) {
    calls.judge.push({ exercises, answers });
    if (failNext) throw failNext;
    return judgeVerdicts.slice(0, exercises.length);
  },
};

const server = http.createServer((request, response) => {
  const urlPath = request.url.split("?")[0];
  if (!handleWarmup(request, response, urlPath, fakeAi, () => clock)) {
    response.writeHead(404);
    response.end();
  }
});

let base;
test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  base = "http://localhost:" + server.address().port;
});
test.after(() => server.close());

async function get() {
  const response = await fetch(base + "/api/warmup");
  return { status: response.status, body: await response.json() };
}
async function post(id, answers) {
  const response = await fetch(base + "/api/warmup/answers", { method: "POST", body: JSON.stringify({ id, answers }) });
  return { status: response.status, body: await response.json() };
}
function addError(pattern, sentence, daysBefore) {
  const date = new Date(START.getTime() - daysBefore * DAY).toISOString();
  db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (1, ?, ?, 'error', ?, 'free_writing', ?)"
  ).run(pattern, sentence, "essay-" + sentence, date);
}

test("with an empty ledger there is nothing to practice", async () => {
  const { status, body } = await get();
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(body, { id: null, items: [], nextDue: null });
  assert.strictEqual(calls.make.length, 0); // no AI call when nothing is due
});

test("a mistake from today is not due yet, and the page is told when it will be", async () => {
  addError("discuss_about", "We discuss about it.", 0);
  const { body } = await get();
  assert.strictEqual(body.items.length, 0);
  assert.strictEqual(body.nextDue, new Date(START.getTime() + DAY).toISOString());
});

test("a day later 2-3 old sentences come back, rewritten by the AI", async () => {
  addError("missing_article", "I saw dog.", 0);
  addError("wrong_preposition", "I depend of him.", 0);
  clock = new Date(START.getTime() + DAY);
  const { status, body } = await get();
  assert.strictEqual(status, 200);
  assert.ok(body.id);
  assert.strictEqual(body.items.length, 3);
  assert.ok(body.items.every((item) => item.sentence.startsWith("NEW: ")));
  // The AI got the OLD sentences; the browser only gets the new ones.
  assert.deepStrictEqual(calls.make[0].map((i) => i.sentence).sort(), ["I depend of him.", "I saw dog.", "We discuss about it."]);
  assert.ok(!JSON.stringify(body).includes("original"));
});

test("asking again before answering reuses the same warm-up (no new AI call)", async () => {
  const first = await get();
  const second = await get();
  assert.strictEqual(first.body.id, second.body.id);
  assert.strictEqual(calls.make.length, 1);
});

test("bad submissions are rejected and save nothing", async () => {
  const { body } = await get();
  const before = getEvents(1).length;
  assert.strictEqual((await post(body.id, ["only one"])).status, 400);
  assert.strictEqual((await post(body.id, ["a", "   ", "c"])).status, 400);
  assert.strictEqual((await post(body.id, ["a", "b", "x".repeat(500)])).status, 400);
  assert.strictEqual((await post("no-such-id", ["a", "b", "c"])).status, 404);
  const garbage = await fetch(base + "/api/warmup/answers", { method: "POST", body: "not json" });
  assert.strictEqual(garbage.status, 400);
  assert.strictEqual(getEvents(1).length, before);
  assert.strictEqual(calls.judge.length, 0);
});

test("if the AI fails while judging, nothing is saved and I can try again", async () => {
  const { body } = await get();
  failNext = new AnalysisError("The AI service had a problem. Wait a moment and try again.", 502);
  const before = getEvents(1).length;
  const result = await post(body.id, ["a", "b", "c"]);
  failNext = null;
  assert.strictEqual(result.status, 502);
  assert.strictEqual(getEvents(1).length, before);
  assert.strictEqual((await get()).body.id, body.id); // still waiting to be answered
});

test("answers are saved as practice events in ONE session, with the AI's verdicts", async () => {
  const { body } = await get();
  judgeVerdicts = [
    { correct: true, note: "Good." },
    { correct: false, note: "Still has the wrong preposition." },
    { correct: true, note: "Good." },
  ];
  const before = getEvents(1).length;
  const result = await post(body.id, ["fixed one", "fixed two", "fixed three"]);
  assert.strictEqual(result.status, 200);
  assert.deepStrictEqual(result.body.results.map((r) => r.correct), [true, false, true]);

  const added = getEvents(1).slice(before);
  assert.strictEqual(added.length, 3);
  assert.ok(added.every((e) => e.source === "practice" && e.sessionId === "warmup-" + body.id));
  assert.deepStrictEqual(added.map((e) => e.outcome), ["correct", "error", "correct"]);
  assert.deepStrictEqual(added.map((e) => e.sentence), ["fixed one", "fixed two", "fixed three"]);
  assert.ok(added.every((e) => e.date === clock.toISOString()));
  // The judge saw what I typed.
  assert.deepStrictEqual(calls.judge.at(-1).answers, ["fixed one", "fixed two", "fixed three"]);
});

test("a warm-up can only be answered once", async () => {
  const row = db.prepare("SELECT id FROM warmups WHERE submitted_at IS NOT NULL").get();
  const before = getEvents(1).length;
  assert.strictEqual((await post(row.id, ["a", "b", "c"])).status, 409);
  assert.strictEqual(getEvents(1).length, before);
});

test("the schedule follows the results: the failed pattern returns in 1 day, passed ones in 3", async () => {
  const answeredAt = clock;
  clock = new Date(answeredAt.getTime() + 0.5 * DAY);
  assert.strictEqual((await get()).body.items.length, 0); // nothing due after half a day
  clock = new Date(answeredAt.getTime() + 1.1 * DAY);
  let { body } = await get();
  assert.strictEqual(body.items.length, 1); // only the pattern that failed
  judgeVerdicts = [{ correct: true, note: "Good." }];
  assert.strictEqual((await post(body.id, ["fixed"])).status, 200);

  // 3 days after the first pass, the two patterns that passed return (stage 1 = 3 days).
  clock = new Date(answeredAt.getTime() + 3 * DAY + 60000);
  ({ body } = await get());
  assert.strictEqual(body.items.length, 2);
  assert.ok(!body.items.some((i) => i.pattern === "missing_article")); // its next date is later
});

test("bad AI answers are caught before they reach the database", () => {
  const items = [{ pattern: "discuss_about", sentence: "old" }];
  assert.throws(() => checkExercises([], items), /did not pass/);
  assert.throws(() => checkExercises([{ sentence: "  " }], items), /did not pass/);
  assert.throws(() => checkExercises([{ sentence: 5 }], items), /did not pass/);
  assert.deepStrictEqual(checkExercises([{ sentence: " New one. " }], items), [
    { pattern: "discuss_about", original: "old", sentence: "New one." },
  ]);
  assert.throws(() => checkJudgements([{ correct: "yes", note: "" }], 1), /did not pass/);
  assert.throws(() => checkJudgements([], 1), /did not pass/);
  assert.deepStrictEqual(checkJudgements([{ correct: true, note: "ok" }], 1), [{ correct: true, note: "ok" }]);
});

test("a judge's note that is too long is cut to whole sentences, never in the middle of a word (a live bug: '... that sho Trying first ...')", () => {
  // The note of a real warm-up: two sentences fit in 200 letters, the third did not (it was cut at 'that sho').
  const live = "'a long term benefits' is still wrong. You need to remove 'a' before 'long term' (or use a hyphen: 'long-term'). Also, 'an increased concentration' has an extra article before 'concentration' that should not be there.";
  assert.ok(live.length > 200);
  assert.strictEqual(cutNote(live), "'a long term benefits' is still wrong. You need to remove 'a' before 'long term' (or use a hyphen: 'long-term').");
  assert.strictEqual(checkJudgements([{ correct: false, note: live }], 1)[0].note, cutNote(live));
  // A short note is left as it is; a note without a full stop is never cut
  assert.strictEqual(cutNote("'is' is right now."), "'is' is right now.");
  assert.strictEqual(cutNote(""), "");
  // The first sentence is kept whole even when it is a bit long...
  const longFirst = "The words '" + "very ".repeat(30).trim() + "' break the rule. Second sentence that does not fit at all in the limit of the note.";
  assert.ok(longFirst.indexOf(".") > 160 && longFirst.indexOf(".") < 300);
  assert.strictEqual(cutNote(longFirst), longFirst.slice(0, longFirst.indexOf(".") + 1));
  // ...but one endless sentence is cut at a whole word and says so
  const endless = ("word ".repeat(100)).trim() + ".";
  const cut = cutNote(endless);
  assert.ok(cut.endsWith("...") && cut.length <= 304 && !/wor\.\.\.$/.test(cut));
  assert.ok(cut.slice(0, -3).split(" ").every((w) => w === "word"));
});

test("unusable exercises and judgements are written to the problem log", () => {
  const { listUsage } = require("../usage-log");
  db.exec("DELETE FROM usage_log");
  assert.throws(() => checkExercises([], [{ pattern: "articles", sentence: "x" }]), /did not pass/);
  assert.throws(() => checkJudgements([], 1), /did not pass/);
  const rows = listUsage(1, "2000-01-01T00:00:00.000Z");
  assert.deepStrictEqual(rows.map((r) => [r.kind, r.name, r.details.purpose]), [
    ["quality", "unusable", "warmup_exercises"],
    ["quality", "unusable", "warmup_judge"],
  ]);
});

test("a body that is too big gets a 413 with a message, not a cut connection", async () => {
  const response = await fetch(base + "/api/warmup/answers", { method: "POST", body: JSON.stringify({ answers: ["x".repeat(200000)] }) });
  assert.strictEqual(response.status, 413);
  assert.match((await response.json()).error, /too big/);
});
