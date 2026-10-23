// End-to-end test of the word bank routes: real server, real database (in memory), the real
// task check with a FAKE API underneath, and a fake small model, so it never calls the AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { checkTask, checkTaskRecords } = require("../task-check");
const { settleBackground } = require("../today-routes");
const { TASK_MODEL } = require("../config");
const { loadCurriculum } = require("../curriculum");
const { savePhraseUses, getBank } = require("../word-bank-store");

const { curriculum, coreWords } = loadCurriculum();
const SKILL1 = curriculum.skills[0]; // c1-noun-phrase: linked to the "formal" and "collocation" groups

let baseUrl;
let apiCalls = 0;
let smallCalls = 0;
let smallAnswer = null; // what the fake small model answers next
let smallRequest = null; // what it was asked last

// The bank phrases the check was sent, read from the user message.
function bankPhrases(content) {
  const part = content.split("<bank_phrases>\n")[1];
  return part ? part.split("\n</bank_phrases>")[0].split("\n").map((line) => line.slice(2)) : [];
}

// The fake API. The fast check: everything met. The records (the background call): each bank phrase is
// "correct", unless the text says "WRONG" (then "wrong") or "CHANCE" (then "not_used"), and one word
// upgrade when "many" is used (the word upgrade comes with the records, as in real use).
function fakeCreateMessage(request) {
  const content = request.messages[0].content;
  const writing = content.split("<writing>\n")[1].split("\n</writing>")[0];
  const schema = request.output_config.format.schema;
  const use = writing.includes("WRONG") ? "wrong" : writing.includes("CHANCE") ? "not_used" : "correct";
  let answer;
  if (schema.properties.verdicts) {
    apiCalls++;
    answer = {
      verdicts: schema.properties.verdicts.items.properties.id.enum.map((id) => ({ id, verdict: "met", evidence: writing.split(" ")[0], reason: "A plain reason.", fault: "", questions: [] })),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [],
      summary: "One short summary.",
    };
  } else {
    answer = {
      mistakes: [],
      correct_uses: [],
      phrase_uses: bankPhrases(content).map((phrase) => ({ phrase, use })),
      word_upgrade: writing.includes("many") ? [{ from: "many", to: "numerous", meaning: "a large number of" }] : [],
    };
  }
  return {
    model: TASK_MODEL,
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 200 },
    content: [{ type: "text", text: JSON.stringify(answer) }],
  };
}

const SIX = ["urban farming", "food miles", "a rooftop garden", "local produce", "green space", "seasonal crops"].map((phrase) => ({ phrase, meaning: "a plain meaning" }));

test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCreateMessage(request));
  ai.checkTaskRecords = (input) => checkTaskRecords(input, async (request) => fakeCreateMessage(request));
  ai.askModel = async (request) => {
    smallCalls++;
    smallRequest = request;
    return smallAnswer;
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}

async function post(path, body) {
  const response = await fetch(baseUrl + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

const bankPhrase = async (phrase) => (await get("/api/words")).data.mine.find((e) => e.phrase === phrase);

test("an empty bank: no phrases, and the whole core list to save from", async () => {
  const { status, data } = await get("/api/words");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(data.mine, []);
  assert.deepStrictEqual(data.counts, { saved: 0, tried: 0, owned: 0 });
  assert.strictEqual(data.core.flatMap((g) => g.items).length, coreWords.items.length);
});

test("saving from the core list: once, with its meaning and example; an unknown id is refused", async () => {
  const first = await post("/api/words/save", { source: "core", id: "v-pose-a-threat-to" });
  assert.deepStrictEqual(first.data, { phrase: "pose a threat to", alreadySaved: false });
  const again = await post("/api/words/save", { source: "core", id: "v-pose-a-threat-to" });
  assert.strictEqual(again.data.alreadySaved, true);
  const entry = await bankPhrase("pose a threat to");
  assert.strictEqual(entry.status, "saved");
  assert.strictEqual(entry.from, "Strong word partnerships");
  assert.ok(entry.meaning && entry.example);

  const unknown = await post("/api/words/save", { source: "core", id: "v-made-up" });
  assert.strictEqual(unknown.status, 400);
  const badSource = await post("/api/words/save", { source: "flashcards", phrase: "x" });
  assert.strictEqual(badSource.status, 400);
});

test("saving a skill card phrase: the core phrase when it is in the core list, otherwise the chip itself", async () => {
  const core = await post("/api/words/save", { source: "skill", skillId: SKILL1.id, phrase: "the widespread use of ..." });
  assert.deepStrictEqual(core.data, { phrase: "the widespread use of", alreadySaved: false });
  assert.strictEqual((await bankPhrase("the widespread use of")).from, "Strong word partnerships");

  const chip = await post("/api/words/save", { source: "skill", skillId: SKILL1.id, phrase: "a lack of ..." });
  assert.strictEqual(chip.data.phrase, "a lack of ...");
  assert.strictEqual((await bankPhrase("a lack of ...")).from, SKILL1.title);

  const notOnCard = await post("/api/words/save", { source: "skill", skillId: SKILL1.id, phrase: "anything I like" });
  assert.strictEqual(notOnCard.status, 400);
});

test("words for a curriculum topic come from the file, with no AI call, and can be saved", async () => {
  const { status, data } = await post("/api/words/topic", { topic: "online shopping" });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.words.length, 6);
  assert.strictEqual(smallCalls, 0);
  const [word] = data.words;
  assert.strictEqual(word.saved, false);

  const saved = await post("/api/words/save", { source: "topic", topic: "online shopping", phrase: word.phrase });
  assert.strictEqual(saved.data.alreadySaved, false);
  assert.strictEqual((await post("/api/words/topic", { topic: "online shopping" })).data.words[0].saved, true);
  assert.strictEqual((await bankPhrase(word.phrase)).from, "Words for online shopping");

  const notThere = await post("/api/words/save", { source: "topic", topic: "online shopping", phrase: "made up" });
  assert.strictEqual(notThere.status, 400);
});

test("words for my own topic: one small-model call the first time, then saved and reused", async () => {
  smallAnswer = { words: SIX };
  const first = await post("/api/words/topic", { topic: "  city   gardens " });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.topic, "city gardens");
  assert.deepStrictEqual(first.data.words.map((w) => w.phrase), SIX.map((w) => w.phrase));
  assert.strictEqual(smallCalls, 1);

  const again = await post("/api/words/topic", { topic: "City Gardens" });
  assert.strictEqual(again.data.words.length, 6);
  assert.strictEqual(smallCalls, 1, "no second call for the same topic");

  const saved = await post("/api/words/save", { source: "topic", topic: "city gardens", phrase: "food miles" });
  assert.strictEqual(saved.status, 200);
});

test("a bad small-model answer saves nothing, and a too long topic never calls the AI", async () => {
  smallAnswer = { words: SIX.slice(0, 2) };
  const bad = await post("/api/words/topic", { topic: "night trains" });
  assert.strictEqual(bad.status, 502);
  assert.strictEqual(smallCalls, 2);

  smallAnswer = { words: SIX };
  const retry = await post("/api/words/topic", { topic: "night trains" });
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(smallCalls, 3);

  const tooLong = await post("/api/words/topic", { topic: "x".repeat(81) });
  assert.strictEqual(tooLong.status, 400);
  assert.strictEqual(smallCalls, 3);
});

test("my own topic: the model is asked for 8 words, so one placeholder phrase still leaves 6", async () => {
  const before = smallCalls;
  smallAnswer = { words: [{ phrase: "put someone at ease", meaning: "make a person relaxed" }, ...SIX, { phrase: "a quiet carriage", meaning: "a train coach where people keep quiet" }] };
  const { status, data } = await post("/api/words/topic", { topic: "sleeper trains" });
  assert.strictEqual(status, 200);
  assert.strictEqual(smallCalls, before + 1);
  assert.ok(smallRequest.system.includes("Exactly 8 items"));
  assert.strictEqual(smallRequest.purpose, "topic_words");
  assert.deepStrictEqual(data.words.map((w) => w.phrase), SIX.map((w) => w.phrase), "the placeholder phrase is dropped, the first 6 good ones are kept");
});

test("the Today page gets my saved phrases and up to 2 try-to-use phrases for its skill", async () => {
  const { data } = await get("/api/today");
  assert.strictEqual(data.skill.id, SKILL1.id);
  assert.ok(data.words.saved.includes("the widespread use of"));
  // Oldest saved first, from groups linked to the skill (or this skill's card).
  assert.deepStrictEqual(data.words.tryToUse.map((p) => p.phrase), ["pose a threat to", "the widespread use of"]);
});

test("a check finds my saved phrases, the AI judges them, and the uses are saved", async () => {
  const text = "The widespread use of online shopping may pose a threat to many small shops.";
  const before = apiCalls;
  const check = await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text });
  assert.strictEqual(check.status, 200);
  assert.strictEqual(apiCalls, before + 1);
  // The records call judges the phrases in the background and saves them with the try.
  await settleBackground();
  const saved = JSON.parse(db.prepare("SELECT result FROM task_attempts ORDER BY id DESC").get().result);
  assert.deepStrictEqual(saved.phrase_uses, [
    { phrase: "pose a threat to", use: "correct" },
    { phrase: "the widespread use of", use: "correct" },
  ]);
  // The word upgrade comes with the records too, so it is saved with the try.
  assert.deepStrictEqual(saved.word_upgrade, [{ from: "many", to: "numerous", meaning: "a large number of" }]);

  const entry = await bankPhrase("pose a threat to");
  assert.strictEqual(entry.status, "tried");
  assert.deepStrictEqual(entry.uses.map((u) => [u.sentence, u.correct]), [[text, true]]);
  // A phrase I did not use stays Saved.
  assert.strictEqual((await bankPhrase("a lack of ...")).status, "saved");
});

test("a correct use in another session on another day makes a phrase Owned", async () => {
  const entry = getBank(1).find((e) => e.phrase === "pose a threat to");
  savePhraseUses(1, "older-task", "task", [{ phraseId: entry.id, sentence: "Floods pose a threat to farms.", correct: true }], "2026-01-02T12:00:00.000Z");
  const page = (await get("/api/words")).data;
  assert.strictEqual(page.mine.find((e) => e.phrase === "pose a threat to").status, "owned");
  assert.strictEqual(page.mine[page.mine.length - 1].status, "owned", "Owned phrases are at the bottom");
  assert.strictEqual(page.counts.owned, 1);
});

test("the word upgrade from a check can be saved, only with the phrase the check gave", async () => {
  const taskId = db.prepare("SELECT task_id FROM task_attempts ORDER BY id DESC").get().task_id;
  const bad = await post("/api/words/save", { source: "upgrade", taskId, phrase: "plentiful" });
  assert.strictEqual(bad.status, 400);
  const good = await post("/api/words/save", { source: "upgrade", taskId, phrase: "numerous" });
  assert.deepStrictEqual(good.data, { phrase: "numerous", alreadySaved: false });
  const entry = await bankPhrase("numerous");
  assert.strictEqual(entry.meaning, "a large number of");
  assert.strictEqual(entry.upgradeFrom, "many");
  assert.strictEqual(entry.from, "Upgrade for “many”");
});

test("a phrase that is only there by chance, or used wrongly, is judged as such", async () => {
  db.exec("DELETE FROM task_attempts"); // a fresh task for the same skill
  await post("/api/words/save", { source: "core", id: "v-enhance" });
  const chance = await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: "CHANCE: shops enhance nothing." });
  assert.strictEqual(chance.status, 200);
  await settleBackground();
  assert.strictEqual((await bankPhrase("enhance")).status, "saved", "not_used is not saved");

  db.exec("DELETE FROM task_attempts");
  await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: "WRONG: shops enhance to close." });
  await settleBackground();
  const entry = await bankPhrase("enhance");
  assert.strictEqual(entry.status, "tried");
  assert.deepStrictEqual(entry.uses.map((u) => u.correct), [false]);
});
