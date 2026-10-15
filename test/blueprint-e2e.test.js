// End-to-end test: the real server and a real (in-memory) database, but FAKE AI functions.
// It checks the whole path: write essays -> ledger -> blueprint and progress pages' data.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server, ai } = require("../server");

let base;
let analysisCount = 0;
let topicCalls = [];

// Fake AI: analysis comes from a variable we set; the topic writer records what it is asked.
let nextAnalysis;
ai.analyze = async () => ({ analysis: nextAnalysis, costUsd: 0 });
ai.writeTopic = async (pattern) => {
  topicCalls.push(pattern);
  return "A topic about " + pattern;
};

function analysis(band, patterns) {
  return {
    band,
    band_evidence: "Evidence.",
    strengths: ["a", "b"],
    issues: [],
    mistakes: patterns.map((pattern) => ({ pattern, sentence: "Sentence for " + pattern + "." })),
  };
}

async function submitEssay(band, patterns) {
  nextAnalysis = analysis(band, patterns);
  analysisCount++;
  const response = await fetch(base + "/api/analyze", { method: "POST", body: JSON.stringify({ text: "essay " + analysisCount }) }); // a new text each time, or the saved result comes back
  assert.strictEqual(response.status, 200);
}

const getJson = async (path) => (await fetch(base + path)).json();

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  base = "http://localhost:" + server.address().port;
});
test.after(() => {
  server.closeAllConnections(); // fetch keeps connections open, which would stop the test run from ending
  server.close();
});

test("empty ledger: generic blueprint, no AI call, empty progress", async () => {
  const blueprint = await getJson("/api/blueprint");
  assert.strictEqual(blueprint.focus, null);
  assert.strictEqual(topicCalls.length, 0);
  const progress = await getJson("/api/progress");
  assert.deepStrictEqual(progress.bands, []);
  assert.strictEqual(progress.patterns.retired, 0);
});

test("after two essays the code picks the most frequent pattern and the AI words the topic", async () => {
  await submitEssay("low B1", ["discuss_about", "discuss_about", "missing_article"]);
  await submitEssay("solid B1", ["discuss_about"]);

  const blueprint = await getJson("/api/blueprint");
  assert.strictEqual(blueprint.focus.pattern, "discuss_about");
  assert.strictEqual(blueprint.focus.status, "Learning");
  assert.strictEqual(blueprint.topic, "A topic about discuss_about");
  assert.strictEqual(blueprint.topicSource, "ai");
  assert.deepStrictEqual(topicCalls, ["discuss_about"]);
  assert.ok(blueprint.structure.length >= 2);
  assert.ok(blueprint.frames.length >= 3 && blueprint.frames.length <= 4);
  assert.match(blueprint.challenge.text, /discuss about/);
  assert.strictEqual(blueprint.challenge.lastSlip, "Sentence for discuss_about.");
});

test("reloading the blueprint does not call the AI again; a new essay does", async () => {
  await getJson("/api/blueprint");
  await getJson("/api/blueprint");
  assert.strictEqual(topicCalls.length, 1);
  await submitEssay("solid B1", ["discuss_about"]);
  await getJson("/api/blueprint");
  assert.strictEqual(topicCalls.length, 2);
});

test("if the AI topic fails, the blueprint still has a topic and the same code-chosen focus", async () => {
  const good = ai.writeTopic;
  ai.writeTopic = async () => { throw new Error("provider down"); };
  await submitEssay("solid B1", ["discuss_about"]); // new essay -> cache is not used
  const blueprint = await getJson("/api/blueprint");
  ai.writeTopic = good;
  assert.strictEqual(blueprint.focus.pattern, "discuss_about");
  assert.strictEqual(blueprint.topicSource, "fallback");
  assert.ok(blueprint.topic.length > 0);
});

test("progress shows the band over time, oldest first", async () => {
  const progress = await getJson("/api/progress");
  assert.deepStrictEqual(progress.bands.map((b) => b.band), ["low B1", "solid B1", "solid B1", "solid B1"]);
  assert.ok(progress.bands[1].level > progress.bands[0].level);
  assert.strictEqual(progress.patterns.learning, 2);
});

test("a retired pattern is counted on the progress page and never chosen as the focus", async () => {
  const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
  const events = [
    // An old error, then 5 correct uses over 3 sessions (one in free writing): Retired.
    { pattern: "tense_error", sentence: "Old slip.", outcome: "error", sessionId: "s0", source: "free_writing", date: daysAgo(60) },
    { pattern: "tense_error", sentence: "Good 1.", outcome: "correct", sessionId: "s1", source: "free_writing", date: daysAgo(40) },
    { pattern: "tense_error", sentence: "Good 2.", outcome: "correct", sessionId: "s1", source: "practice", date: daysAgo(40) },
    { pattern: "tense_error", sentence: "Good 3.", outcome: "correct", sessionId: "s2", source: "practice", date: daysAgo(30) },
    { pattern: "tense_error", sentence: "Good 4.", outcome: "correct", sessionId: "s3", source: "practice", date: daysAgo(20) },
    { pattern: "tense_error", sentence: "Good 5.", outcome: "correct", sessionId: "s3", source: "practice", date: daysAgo(20) },
  ];
  const imported = await fetch(base + "/api/import", {
    method: "POST",
    body: JSON.stringify({ app: "betterwrite", version: 1, events }),
  });
  assert.strictEqual(imported.status, 200);

  const progress = await getJson("/api/progress");
  assert.strictEqual(progress.patterns.retired, 1);
  assert.deepStrictEqual(progress.patterns.retiredPatterns, ["tense_error"]);
  const blueprint = await getJson("/api/blueprint");
  assert.notStrictEqual(blueprint.focus.pattern, "tense_error");
});

test("the export includes the band history, and importing it twice adds nothing twice", async () => {
  const exported = await getJson("/api/export");
  assert.strictEqual(exported.analyses.length, analysisCount);
  const again = await fetch(base + "/api/import", { method: "POST", body: JSON.stringify(exported) });
  assert.strictEqual(again.status, 200);
  const progress = await getJson("/api/progress");
  assert.strictEqual(progress.bands.length, analysisCount);
});

test("the pages are served", async () => {
  const writing = await (await fetch(base + "/write.html")).text();
  assert.doesNotMatch(writing, /id="blueprint"/); // parked: Free write has "Before you write" instead
  assert.match(writing, /id="before"/);
  const progressPage = await fetch(base + "/progress.html");
  assert.strictEqual(progressPage.status, 200);
});

test("the same text as the last check gets the saved result back, with no AI call and nothing saved again", async () => {
  let calls = 0;
  const saved = ai.analyze;
  ai.analyze = async () => {
    calls++;
    return { analysis: analysis(calls === 1 ? "solid B2" : "low B2", ["missing_article"]), costUsd: 0 };
  };
  const send = async (text) => (await fetch(base + "/api/analyze", { method: "POST", body: JSON.stringify({ text }) })).json();
  try {
    const before = (await getJson("/api/progress")).bands.length;
    const first = await send("My paragraph about libraries.");
    assert.strictEqual(first.band, "solid B2");
    assert.strictEqual(first.reused, undefined);

    // Same words, other spaces and line breaks: the saved result, marked as reused.
    const again = await send("  My paragraph\nabout   libraries. ");
    assert.strictEqual(calls, 1);
    assert.strictEqual(again.band, "solid B2");
    assert.strictEqual(again.reused, true);
    assert.deepStrictEqual(again.mistakes, first.mistakes);
    assert.strictEqual((await getJson("/api/progress")).bands.length, before + 1, "no second band saved");

    // A changed text is checked again.
    const changed = await send("My paragraph about public libraries.");
    assert.strictEqual(calls, 2);
    assert.strictEqual(changed.band, "low B2");
    assert.strictEqual(changed.reused, undefined);
  } finally {
    ai.analyze = saved;
  }
});

test("the problem log: a Free write check writes one check row; the same text again writes a 'reused' action", async () => {
  const { listUsage } = require("../usage-log");
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  nextAnalysis = { ...analysis("solid B2", ["articles"]), issues: [{ pattern: "articles", quote: "q", explanation: "e" }] };
  const post = () => fetch(base + "/api/analyze", { method: "POST", body: JSON.stringify({ text: "log essay text " + "word ".repeat(20) }) });
  assert.strictEqual((await post()).status, 200);
  assert.strictEqual((await post()).status, 200); // the same text: the saved result comes back

  const rows = listUsage(1, "2000-01-01T00:00:00.000Z");
  assert.deepStrictEqual(rows.map((r) => [r.kind, r.name]), [["check", "free_write"], ["action", "reused"]]);
  const check = rows[0].details;
  assert.deepStrictEqual([check.band, check.issues, check.mistakes, check.words], ["solid B2", 1, [{ pattern: "articles", sentence: "Sentence for articles." }], 23]);
  assert.ok(Number.isInteger(check.ms));
  assert.strictEqual(rows[1].details.where, "free_write");
});
