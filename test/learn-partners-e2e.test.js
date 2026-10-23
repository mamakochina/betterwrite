// End-to-end test of the Learn "partners" (whole phrases that go with the C1 word): real server,
// real database (in memory), no AI. The word lists in vocab/ may or may not have partners, so the test
// gives three words of the loaded list the example and the partners it needs, in memory only (the
// files are not touched), and puts the lists back afterwards.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server, allLevels } = require("../server");
const { saveAnswer, getAnswers } = require("../learn-store");
const { savePhrase } = require("../word-bank-store");

const items = allLevels.C1.upgradeWords.items;
const byId = (id) => items.find((item) => item.id === id);
const SUBSTANTIAL = byId("up-substantial");
const BENEFICIAL = byId("up-beneficial");
const DETRIMENTAL = byId("up-detrimental"); // gets no partners
const yesterday = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();

// What the test sets on the three words (a missing partners = none). The first five words of the
// list start the round, so the three must be among them.
const SETUP = [
  [SUBSTANTIAL, { example: "The company reported a substantial increase in profits.", partners: ["a substantial increase", "a substantial amount"] }],
  [BENEFICIAL, { example: "Regular exercise is beneficial for both your mind and body.", partners: ["is beneficial for", "a beneficial effect"] }],
  [DETRIMENTAL, { example: "Lack of sleep has a detrimental effect on memory.", partners: undefined }],
];
const original = SETUP.map(([item]) => ({ item, example: item.example, partners: item.partners }));

let baseUrl;

test.before(async () => {
  for (const [item] of SETUP) assert.ok(items.indexOf(item) < 5, item.id + " is one of the first five words of the list");
  for (const [item, set] of SETUP) {
    item.example = set.example;
    if (set.partners === undefined) delete item.partners;
    else item.partners = set.partners;
  }
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => {
  for (const { item, example, partners } of original) {
    item.example = example; // the lists are shared with other tests in this process
    if (partners === undefined) delete item.partners;
    else item.partners = partners;
  }
  server.close();
});

const get = (path) => fetch(baseUrl + path).then((r) => r.json());
const answer = (wordId, game, text) =>
  fetch(baseUrl + "/api/learn/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ wordId, game, answer: text }) }).then((r) => r.json());
const answersOf = (wordId, game) => (getAnswers(1)[wordId] || []).filter((a) => a.game === game).map((a) => a.correct);

test("GET /api/learn sends the partners, the gap with the whole phrase hidden and a recall gap", async () => {
  const page = await get("/api/learn");
  const word = page.round.find((w) => w.id === SUBSTANTIAL.id);
  assert.deepStrictEqual(word.partners, ["a substantial increase", "a substantial amount"]);
  assert.strictEqual(word.gap.text, "The company reported ___ in profits.");
  assert.strictEqual(word.gap.words, 3);
  assert.strictEqual(word.example.slice(word.gap.mark.start, word.gap.mark.end), "a substantial increase");
  assert.strictEqual(word.recallGap, "a ___ amount", "a partner the gap did not use");
  const other = page.round.find((w) => w.id === BENEFICIAL.id);
  assert.strictEqual(other.gap.text, "Regular exercise ___ both your mind and body.");
  assert.strictEqual(other.recallGap, "a ___ effect");
});

test("a word with no partners is sent as before: no partners, no recall gap, a gap of text and first letter only", async () => {
  const page = await get("/api/learn");
  const word = page.round.find((w) => w.id === DETRIMENTAL.id);
  assert.deepStrictEqual(word.partners, []);
  assert.strictEqual(word.recallGap, null);
  assert.deepStrictEqual(Object.keys(word.gap), ["text", "firstLetter"]);
  assert.strictEqual(word.gap.text, "Lack of sleep has a ___ effect on memory.");
});

test("fill the gap with partners: the whole phrase is the answer, and a wrong answer shows the phrase", async () => {
  const wrong = await answer(SUBSTANTIAL.id, "gap", "substantial");
  assert.strictEqual(wrong.correct, false, "the C1 word alone is not the phrase");
  assert.strictEqual(wrong.answer, "a substantial increase");
  assert.strictEqual(wrong.example, SUBSTANTIAL.example);
  assert.deepStrictEqual(answersOf(SUBSTANTIAL.id, "gap"), [false], "saved as a wrong answer");

  const other = await answer(SUBSTANTIAL.id, "gap", "a substantial amount");
  assert.strictEqual(other.correct, false, "another partner is not the phrase of this sentence");

  const right = await answer(SUBSTANTIAL.id, "gap", "  A  Substantial Increase. ");
  assert.strictEqual(right.correct, true);
  assert.strictEqual(right.answer, "a substantial increase");
  assert.deepStrictEqual(answersOf(SUBSTANTIAL.id, "gap"), [false, false, true]);
  assert.strictEqual(right.status, "learning");
  assert.strictEqual(right.correctDays, 1);
});

test("say it from memory with partners: the C1 word or a whole partner is right", async () => {
  const word = await answer(SUBSTANTIAL.id, "recall", "Substantial");
  assert.strictEqual(word.correct, true);
  assert.strictEqual(word.answer, "substantial", "the right answer to show is the C1 word");
  assert.strictEqual((await answer(SUBSTANTIAL.id, "recall", "a substantial amount.")).correct, true);
  assert.strictEqual((await answer(SUBSTANTIAL.id, "recall", "a substantial increase")).correct, true);
  assert.strictEqual((await answer(SUBSTANTIAL.id, "recall", "increase")).correct, false);
  assert.strictEqual((await answer(SUBSTANTIAL.id, "recall", "a big amount")).correct, false);
});

test("the learned rule does not change: a right gap on 2 different days makes the word learned", async () => {
  saveAnswer(1, BENEFICIAL.id, "gap", true, yesterday);
  const data = await answer(BENEFICIAL.id, "gap", "is beneficial for");
  assert.strictEqual(data.correct, true);
  assert.strictEqual(data.status, "learned");
  assert.strictEqual(data.justLearned, true);
  assert.strictEqual(data.correctDays, 2);
});

test("pick and match are not changed by partners", async () => {
  const pick = await answer(SUBSTANTIAL.id, "pick", "substantial");
  assert.deepStrictEqual([pick.correct, pick.answer], [true, "substantial"]);
  assert.strictEqual((await answer(SUBSTANTIAL.id, "pick", "a substantial increase")).correct, false);
  assert.strictEqual((await answer(SUBSTANTIAL.id, "match", SUBSTANTIAL.meaning)).correct, true);
});

test("a word with no partners is answered as before", async () => {
  const right = await answer(DETRIMENTAL.id, "gap", "Detrimental.");
  assert.deepStrictEqual([right.correct, right.answer], [true, "detrimental"]);
  const wrong = await answer(DETRIMENTAL.id, "gap", "a detrimental effect");
  assert.deepStrictEqual([wrong.correct, wrong.answer], [false, "detrimental"]);
  assert.strictEqual((await answer(DETRIMENTAL.id, "recall", "detrimentals")).correct, false, "no ending allowed without partners");
  assert.strictEqual((await answer(DETRIMENTAL.id, "recall", "detrimental")).correct, true);
});

test("a Word bank word has no partners, even when the list word with the same C1 word has them", async () => {
  savePhrase(1, { phrase: "adopting", meaning: "starting to use", source: "core" });
  savePhrase(1, { phrase: "beneficial", meaning: "good for you", source: "core" });
  const page = await get("/api/learn");
  const bank = page.round.filter((w) => w.id.startsWith("bank-"));
  assert.ok(bank.length > 0, "my own Word bank words are in the round");
  for (const word of bank) {
    assert.deepStrictEqual(word.partners, [], word.c1);
    assert.strictEqual(word.recallGap, null, word.c1);
  }
});
