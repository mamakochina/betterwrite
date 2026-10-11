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
  const response = await fetch(base + "/api/analyze", { method: "POST", body: JSON.stringify({ text: "essay" }) });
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
