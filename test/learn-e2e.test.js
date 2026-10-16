// End-to-end test of the Learn words routes: real server, real database (in memory), no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server } = require("../server");
const { loadCurriculum } = require("../curriculum");
const { saveAnswer } = require("../learn-store");
const { getBank } = require("../word-bank-store");
const { pickTryToUse } = require("../word-bank");

const { upgradeWords, coreWords } = loadCurriculum();
const FIRST = upgradeWords.items[0];

let baseUrl;

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

const get = (path) => fetch(baseUrl + path).then((r) => r.json());
const post = (path, body) =>
  fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("GET /api/learn gives a round of 5 words with everything the games need", async () => {
  const page = await get("/api/learn");
  assert.strictEqual(page.round.length, 5);
  assert.deepStrictEqual(page.counts, { total: upgradeWords.items.length, learned: 0, learning: 0, new: upgradeWords.items.length });
  const word = page.round[0];
  assert.strictEqual(word.id, FIRST.id);
  assert.ok(word.gap.text.includes("___") && !word.gap.text.includes(FIRST.c1));
  assert.strictEqual(word.distractors.length, 2);
  assert.ok(word.weakMark, "the weak word is marked in the weak sentence");
  assert.ok(FIRST.weak.includes(word.weakSentence.slice(word.weakMark.start, word.weakMark.end).toLowerCase()));
  assert.strictEqual(word.status, "new");
});

test("a wrong answer is saved and the word is learning, not learned", async () => {
  const response = await post("/api/learn/answer", { wordId: FIRST.id, game: "pick", answer: "nonsense" });
  const data = await response.json();
  assert.strictEqual(data.correct, false);
  assert.strictEqual(data.answer, FIRST.c1);
  assert.strictEqual(data.status, "learning");
  assert.strictEqual(data.justLearned, false);
  assert.deepStrictEqual((await get("/api/learn/learned")).upgrades, []);
});

test("right on 2 different days: learned, saved in the word bank, and found for the underline", async () => {
  const yesterday = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();
  saveAnswer(1, FIRST.id, "gap", true, yesterday);
  const data = await (await post("/api/learn/answer", { wordId: FIRST.id, game: "gap", answer: FIRST.c1.toUpperCase() })).json();
  assert.strictEqual(data.correct, true);
  assert.strictEqual(data.status, "learned");
  assert.strictEqual(data.justLearned, true);

  const learned = (await get("/api/learn/learned")).upgrades;
  assert.deepStrictEqual(learned.map((u) => u.c1), [FIRST.c1]);
  assert.deepStrictEqual(learned[0].weak, FIRST.weak);

  const bank = getBank(1);
  const entry = bank.find((e) => e.phrase === FIRST.c1);
  assert.ok(entry, "the learned word is in the bank");
  assert.strictEqual(entry.source, "learn");
  assert.strictEqual(entry.upgradeFrom, FIRST.weak[0]);

  // Another right answer does not save it twice or say "just learned" again.
  const again = await (await post("/api/learn/answer", { wordId: FIRST.id, game: "pick", answer: FIRST.c1 })).json();
  assert.strictEqual(again.justLearned, false);
  assert.strictEqual(getBank(1).filter((e) => e.phrase === FIRST.c1).length, 1);
});

test("a learned word is suggested as 'try to use' for any skill", () => {
  const picks = pickTryToUse(getBank(1), coreWords, "c1-hedging");
  assert.ok(picks.some((p) => p.phrase === FIRST.c1));
});

test("the match game is answered with the meaning", async () => {
  const second = upgradeWords.items[1];
  const right = await (await post("/api/learn/answer", { wordId: second.id, game: "match", answer: second.meaning })).json();
  assert.strictEqual(right.correct, true);
  const wrong = await (await post("/api/learn/answer", { wordId: second.id, game: "match", answer: second.c1 })).json();
  assert.strictEqual(wrong.correct, false);
});

test("an unknown word or game is refused", async () => {
  const noWord = await post("/api/learn/answer", { wordId: "up-nothing", game: "pick", answer: "x" });
  assert.strictEqual(noWord.status, 400);
  const noGame = await post("/api/learn/answer", { wordId: FIRST.id, game: "meet", answer: "x" });
  assert.strictEqual(noGame.status, 400);
});

test("the round moves on: words answered right today wait behind new words", async () => {
  const page = await get("/api/learn");
  assert.ok(!page.round.some((w) => w.id === FIRST.id), "a learned word is not in the round while new words are left");
  assert.strictEqual(page.counts.learned, 1);
  assert.ok(page.words.some((w) => w.id === FIRST.id && w.status === "learned"));
});
