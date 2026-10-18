// End-to-end test of Learn with MY Word bank words: real server, real database (in memory), no AI.
// My own phrases come first in the round; a word upgrade brings my own sentence from the check.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server } = require("../server");
const { loadCurriculum } = require("../curriculum");
const { saveAnswer, getAnswers } = require("../learn-store");
const { getBank, savePhrase, savePhraseUses } = require("../word-bank-store");
const { saveAttempt } = require("../task-store");
const db = require("../db");

const { upgradeWords } = loadCurriculum();
const FIRST_LIST = upgradeWords.items[0];
const yesterday = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();

let baseUrl;
let upgrade; // "adopting", an upgrade from one of my checks

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
  saveAttempt(1, {
    taskId: "t1",
    skillId: "c1-hedging",
    topic: "Public transport",
    text: "Many cities are using electric buses. They save money.",
    passed: false,
    result: {
      word_upgrade: [{ from: "using", to: "adopting", meaning: "starting to use" }],
      c1_version: { text: "Many cities are adopting electric buses, which saves money." },
    },
  });
  upgrade = savePhrase(1, { phrase: "adopting", meaning: "starting to use", source: "upgrade", upgradeFrom: "using" }).entry;
});

test.after(() => server.close());

const get = (path) => fetch(baseUrl + path).then((r) => r.json());
const post = (path, body) =>
  fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("a saved upgrade comes first in the round, with my own sentence and where it comes from", async () => {
  const page = await get("/api/learn");
  assert.strictEqual(page.round.length, 5);
  const word = page.round[0];
  assert.strictEqual(word.id, "bank-" + upgrade.id);
  assert.strictEqual(word.c1, "adopting");
  assert.strictEqual(word.kind, "new");
  assert.strictEqual(word.exercise, "see");
  assert.strictEqual(word.source, "writing");
  assert.strictEqual(word.sourceLine, "From your writing: “using” → adopting");
  assert.strictEqual(word.weakSentence, "Many cities are using electric buses.", "my own sentence from the check");
  assert.strictEqual(word.example, "Many cities are adopting electric buses, which saves money.");
  assert.strictEqual(word.weakSentence.slice(word.weakMark.start, word.weakMark.end), "using");
  assert.strictEqual(word.gap.text, "Many cities are ___ electric buses, which saves money.");
  assert.strictEqual(word.distractors.length, 2);
  assert.deepStrictEqual(word.weak, ["using"]);
  // the list words follow, with their own source line and an exercise
  assert.strictEqual(page.round[1].id, FIRST_LIST.id);
  assert.deepStrictEqual([page.round[1].source, page.round[1].sourceLine], ["list", "From the C1 word list"]);
  assert.ok(page.round.every((w) => ["see", "gap", "recall", "rewrite", "own"].includes(w.exercise)));
  // the old fields are still sent
  assert.strictEqual(page.counts.total, upgradeWords.items.length);
  assert.strictEqual(page.reviewAfterDays, 3);
  assert.deepStrictEqual(page.reviewSteps, [3, 7, 21]);
  assert.deepStrictEqual(page.path, { practising: 0, learned: 0, owned: 0 });
});

test("skill chips, templates and owned phrases are never in the round; core and topic phrases are", async () => {
  savePhrase(1, { phrase: "a skill chip", meaning: "m", source: "skill", skillId: "c1-hedging" });
  savePhrase(1, { phrase: "not only ... but also", meaning: "m", source: "core" });
  const owned = savePhrase(1, { phrase: "an owned phrase", meaning: "m", source: "core" }).entry;
  savePhraseUses(1, "s1", "task", [{ phraseId: owned.id, sentence: "An owned phrase.", correct: true }], yesterday);
  savePhraseUses(1, "s2", "task", [{ phraseId: owned.id, sentence: "An owned phrase again.", correct: true }]);
  // the topic word is saved before the core phrase, but comes after it in the round
  const topic = savePhrase(1, { phrase: "foster a sense of belonging", meaning: "help people feel part of a group", source: "topic", topic: "Schools" }).entry;
  const core = savePhrase(1, { phrase: "on the grounds that", meaning: "because", example: "He left on the grounds that it was late.", source: "core" }).entry;

  const page = await get("/api/learn");
  const ids = page.round.map((w) => w.id);
  assert.deepStrictEqual(ids.slice(0, 3), ["bank-" + upgrade.id, "bank-" + core.id, "bank-" + topic.id], "upgrades first, then core phrases, then topic words");
  for (const word of page.round) assert.ok(!/skill chip|not only|owned phrase/.test(word.c1), word.c1);
  const [, coreWord, topicWord] = page.round;
  assert.deepStrictEqual([coreWord.source, coreWord.sourceLine, coreWord.exercise], ["bank", "From your Word bank", "see"]);
  assert.deepStrictEqual([topicWord.exercise, topicWord.example, topicWord.weakSentence, topicWord.gap, topicWord.weakMark], ["recall", "", "", null, null]);
  assert.deepStrictEqual(page.path, { practising: 0, learned: 0, owned: 1 }, "the owned phrase is on the last step of the path");
  // an owned phrase is still a valid word (it is mine), it just is not planned
  assert.strictEqual((await post("/api/learn/answer", { wordId: "bank-" + owned.id, game: "recall", answer: "an owned phrase" })).status, 200);
});

test("answering a bank word is saved and counts, with the usual checks", async () => {
  const id = "bank-" + upgrade.id;
  saveAnswer(1, id, "gap", true, yesterday); // typed right on one earlier day
  const wrong = await (await post("/api/learn/answer", { wordId: id, game: "recall", answer: "using" })).json();
  assert.strictEqual(wrong.correct, false);
  assert.strictEqual(wrong.answer, "adopting");
  assert.strictEqual(wrong.status, "learning");
  assert.deepStrictEqual(getAnswers(1)[id].map((a) => [a.game, a.correct]), [["gap", true], ["recall", false]], "the answer is saved");
  // the other games are checked by the same rules (practice: true = checked, not saved)
  const check = async (game, answer) => (await (await post("/api/learn/answer", { wordId: id, game, answer, practice: true })).json()).correct;
  assert.strictEqual(await check("gap", "Adopting"), true);
  assert.strictEqual(await check("rewrite", "Many cities are adopting electric buses."), true);
  assert.strictEqual(await check("rewrite", "Many cities are using electric buses."), false);
  assert.strictEqual(getAnswers(1)[id].length, 2, "nothing more was saved");

  const page = await get("/api/learn");
  const mine = page.words.find((w) => w.id === id);
  assert.deepStrictEqual([mine.c1, mine.weak, mine.status, mine.source, mine.correctDays], ["adopting", "using", "learning", "writing", 1]);
  assert.strictEqual(page.path.practising, 1);
  const again = page.round.find((w) => w.id === id);
  assert.ok(again && again.kind === "again", "a word I am learning is in the round again");
  assert.strictEqual(page.round[0].id, id, "and it comes before the new words");
  assert.strictEqual(again.exercise, "recall", "it was typed right once, so no more easy gap");
});

test("an unknown or foreign bank id is refused", async () => {
  assert.strictEqual((await post("/api/learn/answer", { wordId: "bank-99999", game: "recall", answer: "x" })).status, 400);
  assert.strictEqual((await post("/api/learn/answer", { wordId: "bank-abc", game: "recall", answer: "x" })).status, 400);
  const skill = db.prepare("SELECT id FROM word_bank WHERE phrase = 'a skill chip'").get();
  assert.strictEqual((await post("/api/learn/answer", { wordId: "bank-" + skill.id, game: "recall", answer: "a skill chip" })).status, 400, "not a trainable phrase");
});

test("a bank word that becomes learned is not saved into the bank a second time", async () => {
  const id = "bank-" + upgrade.id;
  const data = await (await post("/api/learn/answer", { wordId: id, game: "recall", answer: "adopting" })).json();
  assert.strictEqual(data.status, "learned");
  assert.strictEqual(data.justLearned, true);
  const rows = getBank(1).filter((e) => e.phrase.toLowerCase() === "adopting");
  assert.strictEqual(rows.length, 1, "no duplicate row");
  assert.strictEqual(rows[0].source, "upgrade", "its source is not changed to learn");
  const page = await get("/api/learn");
  assert.deepStrictEqual([page.path.practising, page.path.learned], [0, 1]);
  assert.ok(!page.round.some((w) => w.id === id), "a learned word waits for its review");
});

test("a list word that is also a saved phrase is not in the round twice", async () => {
  savePhrase(1, { phrase: upgradeWords.items[1].c1, meaning: "m", source: "core" });
  const page = await get("/api/learn");
  const c1s = page.round.map((w) => w.c1.toLowerCase());
  assert.strictEqual(new Set(c1s).size, c1s.length);
});

// ---- "Upgrade your own writing" (mine): a sentence I really wrote, found by the server ----
const MINE_WORD = upgradeWords.items[21]; // "deal with" -> "address"
const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
const addAnalysis = (text, date) =>
  db.prepare("INSERT INTO analyses (user_id, session_id, band, date, text, result) VALUES (1, ?, 'solid B2', ?, ?, '{}')").run("s-" + date, date, text);
const mine = (answer, extra = {}) => post("/api/learn/answer", { wordId: MINE_WORD.id, game: "mine", answer, ...extra });

test("mine: no sentence of mine uses the word yet, so the answer is refused with a clear message", async () => {
  const response = await mine("We must address the problem of noise in our town.");
  assert.strictEqual(response.status, 400);
  assert.match((await response.json()).error, /No sentence of yours uses this word yet/);
  assert.strictEqual((getAnswers(1)[MINE_WORD.id] || []).length, 0, "nothing saved");
});

test("mine: the newest sentence of mine wins, from a Today try or a Free write check", async () => {
  saveAttempt(1, { taskId: "t2", skillId: "c1-hedging", topic: "Noise", text: "I could not deal with the noise in my street last winter.", passed: false, date: daysAgo(5) });
  addAnalysis("The council must deal with the traffic problem in the city centre soon.", daysAgo(2));
  // make the word a due review so it is in the round: learned on two days, a while ago
  saveAnswer(1, MINE_WORD.id, "gap", true, daysAgo(12));
  saveAnswer(1, MINE_WORD.id, "recall", true, daysAgo(10));
  const word = (await get("/api/learn")).round.find((w) => w.id === MINE_WORD.id);
  assert.ok(word, "a learned word that is due is in the round");
  assert.strictEqual(word.kind, "review");
  assert.strictEqual(word.exercise, "mine");
  assert.strictEqual(word.ownSentence, "The council must deal with the traffic problem in the city centre soon.", "the newer Free write text");
  assert.strictEqual(word.ownSentence.slice(word.ownMark.start, word.ownMark.end), "deal with");
  // other words have no sentence of mine: empty string and no mark
  const other = (await get("/api/learn")).round.find((w) => w.id !== MINE_WORD.id);
  assert.deepStrictEqual([other.ownSentence, other.ownMark], ["", null]);
});

test("mine: right when the weak word is gone and the C1 word is in; wrong when the weak word stays", async () => {
  const right = await (await mine("The council must address the traffic problem in the city centre soon.")).json();
  assert.strictEqual(right.correct, true);
  assert.strictEqual(right.answer, "address");
  assert.deepStrictEqual(right.notes, []);
  const stays = await (await mine("The council must deal with the traffic problem in the city centre soon.")).json();
  assert.strictEqual(stays.correct, false);
  const noCapital = await (await mine("the council must address the traffic problem in the city centre soon")).json();
  assert.strictEqual(noCapital.correct, true);
  assert.ok(noCapital.notes.length >= 2, "capital letter and full stop are quiet notes");
  assert.deepStrictEqual(getAnswers(1)[MINE_WORD.id].filter((a) => a.game === "mine").map((a) => a.correct), [true, false, true]);
});

test("mine: a sentence sent by the browser is never trusted", async () => {
  const sneaky = await (await mine("We need to address it now.", { ownSentence: "We need to deal with it now." })).json();
  assert.strictEqual(sneaky.correct, false, "judged against the sentence the server found, which is longer");
});

test("mine: a Word bank upgrade uses the sentence from its check", async () => {
  const data = await (await post("/api/learn/answer", { wordId: "bank-" + upgrade.id, game: "mine", answer: "Many cities are adopting electric buses.", practice: true })).json();
  assert.strictEqual(data.correct, true);
});
