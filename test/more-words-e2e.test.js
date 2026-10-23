// End-to-end test of "More words" (POST /api/words/more) and saving its words: real server, real
// database (in memory), a FAKE small model, so it never calls the AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai, allLevels } = require("../server");
const { GuidedFixError } = require("../guided-fix");
const { MAX_MORE_SETS } = require("../more-topic-words");

let baseUrl;
let calls = []; // what the fake small model was asked
let failNext = false;

// Each call answers 8 words no one has seen: "<topic word> idea <call>.<n>".
ai.askModel = async (request) => {
  calls.push(request);
  if (failNext) {
    failNext = false;
    throw new GuidedFixError("The AI service had a problem. Wait a moment and try again.", 502);
  }
  return { words: Array.from({ length: 8 }, (_, i) => ({ phrase: `fresh idea ${calls.length} ${"abcdefgh"[i]}`, meaning: "a plain meaning" })) };
};

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => {
  server.closeAllConnections();
  server.close();
});

async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

const bankPhrase = async (phrase) => (await (await fetch(baseUrl + "/api/words")).json()).mine.find((e) => e.phrase === phrase);

test("C1 topic: More words gives 6 new words (one call), they can be saved, and a set made before is free", async () => {
  const first = (await post("/api/words/topic", { topic: "online shopping" })).data.words;
  const { status, data } = await post("/api/words/more", { topic: "online shopping", set: 1 });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.topic, "online shopping");
  assert.strictEqual(data.set, 1);
  assert.strictEqual(data.last, false);
  assert.strictEqual(data.words.length, 6);
  assert.ok(data.words.every((w) => w.saved === false && w.meaning));
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].purpose, "topic_words_more");
  assert.ok(first.every((w) => calls[0].user.includes("- " + w.phrase)), "the prompt lists the 6 words shown first");
  assert.ok(calls[0].system.includes("useful C1 words"));

  const saved = await post("/api/words/save", { source: "topic", topic: "online shopping", phrase: data.words[2].phrase });
  assert.strictEqual(saved.status, 200);
  assert.strictEqual(saved.data.alreadySaved, false);
  assert.strictEqual((await bankPhrase(data.words[2].phrase)).from, "Words for online shopping");

  const again = await post("/api/words/more", { topic: "Online Shopping", set: 1 });
  assert.deepStrictEqual(again.data.words.map((w) => w.phrase), data.words.map((w) => w.phrase));
  assert.strictEqual(again.data.words[2].saved, true);
  assert.strictEqual(calls.length, 1, "no second call for a set made before");

  const back = await post("/api/words/more", { topic: "online shopping", set: 0 });
  assert.deepStrictEqual(back.data.words.map((w) => w.phrase), first.map((w) => w.phrase));
  assert.strictEqual(calls.length, 1);

  const action = db.prepare("SELECT details FROM usage_log WHERE kind = 'action' AND name = 'more_words' ORDER BY id DESC").get();
  assert.strictEqual(JSON.parse(action.details).topic, "online shopping");
});

test("only words the app showed for that topic can be saved", async () => {
  const notShown = await post("/api/words/save", { source: "topic", topic: "online shopping", phrase: "fresh idea 99 a" });
  assert.strictEqual(notShown.status, 400);
  const otherTopic = await post("/api/words/save", { source: "topic", topic: "city gardens", phrase: "fresh idea 1 a" });
  assert.strictEqual(otherTopic.status, 400);
});

test("all the sets, then the last says so; a set past the last is refused before any call", async () => {
  calls = [];
  let data;
  for (let set = 1; set <= MAX_MORE_SETS; set++) {
    ({ data } = await post("/api/words/more", { topic: "fast fashion", set }));
    assert.strictEqual(data.set, set);
  }
  assert.strictEqual(data.last, true);
  assert.strictEqual(calls.length, MAX_MORE_SETS);
  assert.ok(calls[MAX_MORE_SETS - 1].user.split("\n- ").length - 1 === 6 * MAX_MORE_SETS, "the last prompt lists every word shown before");

  for (const set of [MAX_MORE_SETS + 1, -1, "1", 1.5, null]) {
    const bad = await post("/api/words/more", { topic: "fast fashion", set });
    assert.strictEqual(bad.status, 400, String(set));
  }
  const tooLong = await post("/api/words/more", { topic: "x".repeat(81), set: 1 });
  assert.strictEqual(tooLong.status, 400);
  assert.strictEqual(calls.length, MAX_MORE_SETS);
});

test("a set that would skip one gives the next new set instead", async () => {
  const { data } = await post("/api/words/more", { topic: "public transport", set: 3 });
  assert.strictEqual(data.set, 1);
});

test("a failed AI call: a calm error, nothing saved, and the next press tries again", async () => {
  failNext = true;
  const failed = await post("/api/words/more", { topic: "remote work", set: 1 });
  assert.strictEqual(failed.status, 502);
  assert.ok(failed.data.error);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM more_topic_words WHERE topic_key = 'remote work'").get().n, 0);
  const retry = await post("/api/words/more", { topic: "remote work", set: 1 });
  assert.strictEqual(retry.status, 200);
});

test("my own topic: More words after its first 6, and its words can be saved", async () => {
  const first = await post("/api/words/topic", { topic: "  night   trains " });
  assert.strictEqual(first.data.topic, "night trains");
  const { data } = await post("/api/words/more", { topic: "night trains", set: 1 });
  assert.strictEqual(data.set, 1);
  assert.ok(calls.at(-1).user.startsWith("<topic>night trains</topic>"));
  const saved = await post("/api/words/save", { source: "topic", topic: "night trains", phrase: data.words[0].phrase });
  assert.strictEqual(saved.status, 200);
});

test("B2 learner: B2 words for a B2 topic, kept apart from C1, and saved like the first 6", async () => {
  const profile = await fetch(baseUrl + "/api/profile", { method: "PUT", body: JSON.stringify({ targetLevel: "B2", goal: "General" }) });
  assert.strictEqual(profile.status, 200);
  const topic = Object.keys(allLevels.B2.topicWords.topics)[0];
  const { status, data } = await post("/api/words/more", { topic, set: 1 });
  assert.strictEqual(status, 200);
  const system = calls.at(-1).system;
  assert.ok(system.includes("useful B2 words") && !system.includes("C1"));
  assert.ok(allLevels.B2.topicWords.topics[topic].every((w) => calls.at(-1).user.includes("- " + w.phrase)));
  assert.strictEqual(db.prepare("SELECT level FROM more_topic_words WHERE topic = ?").get(topic).level, "B2");
  const saved = await post("/api/words/save", { source: "topic", topic, phrase: data.words[1].phrase });
  assert.strictEqual(saved.status, 200);
});

test("Reset all my data empties the More words sets", async () => {
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM more_topic_words WHERE user_id = 1").get().n > 0);
  const response = await fetch(baseUrl + "/api/reset", { method: "POST" });
  assert.strictEqual(response.status, 200);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM more_topic_words WHERE user_id = 1").get().n, 0);
});
