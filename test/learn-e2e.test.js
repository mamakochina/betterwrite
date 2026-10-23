// End-to-end test of the Learn words routes: real server, real database (in memory), no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server, ai } = require("../server");
const { loadCurriculum } = require("../curriculum");
const { answerOf } = require("../learn-words");
const { saveAnswer, getAnswers } = require("../learn-store");
const { getBank, savePhrase } = require("../word-bank-store");
const { pickTryToUse, findPhraseUses } = require("../word-bank");
const db = require("../db");

const { upgradeWords, coreWords } = loadCurriculum();
// A list word that gets the blue underline and that no other test here uses: the first items of the list have "underline": false
// since the audit of 22 Oct ("substantial"), and the tests below use the items 1 to 10 and the first underlined ones after them.
const FIRST = upgradeWords.items.filter((i) => i.underline !== false).at(-1);
const ROUND_FIRST = upgradeWords.items[0];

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
  assert.strictEqual(word.id, ROUND_FIRST.id);
  assert.ok(word.gap.text.includes("___") && !word.gap.text.includes(FIRST.c1));
  assert.strictEqual(word.distractors.length, 2);
  assert.ok(word.weakMark, "the weak word is marked in the weak sentence");
  assert.ok(ROUND_FIRST.weak.includes(word.weakSentence.slice(word.weakMark.start, word.weakMark.end).toLowerCase()));
  assert.strictEqual(word.status, "new");
  assert.strictEqual(word.kind, "new", "the page says why the word is in the round");
});

test("GET /api/learn sends the ten games in order, each with a level, in three steps", async () => {
  const page = await get("/api/learn");
  assert.deepStrictEqual(page.games.map((g) => g.id), ["meet", "pick", "match", "spot", "build", "gap", "recall", "rewrite", "mine", "own"]);
  assert.deepStrictEqual(page.games.map((g) => g.order), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepStrictEqual(page.levels, ["Easy", "Medium", "Hard", "Very hard"]);
  const gap = page.games.find((g) => g.id === "gap");
  assert.deepStrictEqual([gap.levelName, gap.counts, gap.stage], ["Hard", true, "remember"]);
  assert.strictEqual(page.games.find((g) => g.id === "pick").counts, false);
  assert.deepStrictEqual(page.stages.map((s) => s.id), ["know", "remember", "use"]);
  assert.strictEqual(page.ownMinWords, 6);
});

test("a wrong answer is saved and the word is learning, not learned", async () => {
  const response = await post("/api/learn/answer", { wordId: FIRST.id, game: "pick", answer: "nonsense" });
  const data = await response.json();
  assert.strictEqual(data.correct, false);
  assert.strictEqual(data.answer, FIRST.c1);
  assert.strictEqual(data.status, "learning");
  assert.strictEqual(data.justLearned, false);
  // A started word (right or wrong) is underlined in my writing as one I am still learning.
  const started = (await get("/api/learn/learned")).upgrades;
  assert.deepStrictEqual(started.map((u) => [u.c1, u.status]), [[FIRST.c1, "practising"]]);
});

test("a word upgrade saved from a check is also found for the underline", async () => {
  // (not "substantial": the wrong answer above has already put that list word in the bank, as a practising one)
  savePhrase(1, { phrase: "considerable", meaning: "large in amount", source: "upgrade", upgradeFrom: "a lot of" });
  const learned = (await get("/api/learn/learned")).upgrades;
  // The word from the wrong answer above is there too (practising); the saved upgrade has no Learn status of its own.
  assert.deepStrictEqual(learned.map((u) => [u.c1, u.status]), [[FIRST.c1, "practising"], ["considerable", "saved"]]);
  assert.deepStrictEqual(learned[1].weak, ["a lot of"]);
  db.prepare("DELETE FROM word_bank WHERE phrase = ?").run("considerable"); // the other tests share this database
});

test("right on 2 different days: learned, saved in the word bank, and found for the underline", async () => {
  const yesterday = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();
  saveAnswer(1, FIRST.id, "gap", true, yesterday);
  // (the answer to a gap is the whole partner phrase for a word with partners, else the C1 word)
  const data = await (await post("/api/learn/answer", { wordId: FIRST.id, game: "gap", answer: answerOf(FIRST, "gap").toUpperCase() })).json();
  assert.strictEqual(data.correct, true);
  assert.strictEqual(data.status, "learned");
  assert.strictEqual(data.justLearned, true);

  const learned = (await get("/api/learn/learned")).upgrades;
  assert.deepStrictEqual(learned.map((u) => [u.c1, u.status]), [[FIRST.c1, "learned"]]);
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

test("each new game is checked by the server", async () => {
  const item = upgradeWords.items[2];
  const answer = async (game, text) => (await (await post("/api/learn/answer", { wordId: item.id, game, answer: text })).json()).correct;
  assert.strictEqual(await answer("recall", item.c1), true);
  assert.strictEqual(await answer("recall", "nonsense"), false);
  assert.strictEqual(await answer("build", item.example), true);
  assert.strictEqual(await answer("build", "wrong order of words"), false);
  assert.strictEqual(await answer("rewrite", item.example), true);
  assert.strictEqual(await answer("rewrite", item.weakSentence), false);
  const at = item.weakSentence.toLowerCase().indexOf(item.weak.find((w) => item.weakSentence.toLowerCase().includes(w)));
  assert.strictEqual(await answer("spot", String(at)), true);
  assert.strictEqual(await answer("spot", "0.5"), false);
});

// ---- "Write your own sentence": code checks the basics, the small model judges (a FAKE model here) ----
const realAskModel = ai.askModel;
let modelCalls = [];
function fakeModel(answer) {
  modelCalls = [];
  ai.askModel = async (request) => {
    modelCalls.push(request);
    if (answer instanceof Error) throw answer;
    return answer;
  };
}
test.after(() => {
  ai.askModel = realAskModel;
});
const ownAnswers = (wordId) => (getAnswers(1)[wordId] || []).filter((a) => a.game === "own");

test("my own sentence: the coach says it is used well, so it counts and notes are quiet", async () => {
  const item = upgradeWords.items[3];
  fakeModel({ verdict: "correct", reason: "You use '" + item.c1 + "' with its right meaning.", how_to_fix: "" });
  const data = await (await post("/api/learn/answer", { wordId: item.id, game: "own", answer: "yesterday i met a person who was " + item.c1 })).json();
  assert.strictEqual(data.correct, true);
  assert.strictEqual(data.judged, true);
  assert.match(data.reason, /right meaning/);
  assert.strictEqual(data.howToFix, "");
  assert.ok(data.notes.length >= 2, "capital letter and full stop");
  assert.strictEqual(data.example, item.example);
  assert.strictEqual(modelCalls.length, 1);
  assert.strictEqual(modelCalls[0].purpose, "learn_sentence");
  assert.ok(modelCalls[0].user.includes("<word>" + item.c1 + "</word>") && modelCalls[0].user.includes("yesterday i met a person"));
  assert.deepStrictEqual(ownAnswers(item.id).map((a) => a.correct), [true], "saved as a right answer");
  const noNotes = await (await post("/api/learn/answer", { wordId: item.id, game: "own", answer: "Yesterday I met a person who was " + item.c1 + "." })).json();
  assert.deepStrictEqual(noNotes.notes, []);
});

test("my own sentence: the coach says not yet, so it is saved as wrong with a reason and what to do", async () => {
  const item = upgradeWords.items[6];
  fakeModel({ verdict: "not_yet", reason: "You wrote '" + item.c1 + "' but the sentence does not show what it means.", how_to_fix: "Add a detail that shows the meaning." });
  const data = await (await post("/api/learn/answer", { wordId: item.id, game: "own", answer: "I think my town is " + item.c1 + " today." })).json();
  assert.strictEqual(data.correct, false);
  assert.strictEqual(data.judged, true);
  assert.match(data.reason, /does not show/);
  assert.strictEqual(data.howToFix, "Add a detail that shows the meaning.");
  assert.deepStrictEqual(ownAnswers(item.id).map((a) => a.correct), [false]);
});

test("my own sentence: a sentence that fails the free check never reaches the model", async () => {
  const item = upgradeWords.items[7];
  fakeModel({ verdict: "correct", reason: "Fine.", how_to_fix: "" });
  for (const answer of ["Too short " + item.c1 + ".", "A long sentence without the word in it at all, really.", item.example]) {
    const data = await (await post("/api/learn/answer", { wordId: item.id, game: "own", answer })).json();
    assert.strictEqual(data.correct, false);
    assert.strictEqual(data.judged, false);
    assert.strictEqual(data.reason, "");
  }
  assert.strictEqual(modelCalls.length, 0, "no AI call, no cost");
});

test("my own sentence: if the model cannot answer, nothing is saved and the page can try again", async () => {
  const item = upgradeWords.items[8];
  const sentence = "My cousin told me about a " + item.c1 + " idea she had at work.";
  fakeModel(null); // a broken answer
  const broken = await post("/api/learn/answer", { wordId: item.id, game: "own", answer: sentence });
  assert.strictEqual(broken.status, 502);
  assert.match((await broken.json()).error, /still here/);
  const { GuidedFixError } = require("../guided-fix");
  fakeModel(new GuidedFixError("Too many requests right now. Wait a minute and try again.", 429));
  const busy = await post("/api/learn/answer", { wordId: item.id, game: "own", answer: sentence });
  assert.strictEqual(busy.status, 429);
  assert.strictEqual(ownAnswers(item.id).length, 0, "a failed check is not a wrong answer");
});

test("my own sentence counts towards learned: right on 2 different days", async () => {
  const item = upgradeWords.items[9];
  const yesterday = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();
  saveAnswer(1, item.id, "own", true, yesterday);
  fakeModel({ verdict: "correct", reason: "You use it well.", how_to_fix: "" });
  const data = await (await post("/api/learn/answer", { wordId: item.id, game: "own", answer: "My uncle has a " + item.c1 + " collection of old books at home." })).json();
  assert.strictEqual(data.status, "learned");
  assert.strictEqual(data.justLearned, true);
  assert.ok(getBank(1).some((e) => e.phrase === item.c1), "saved in the word bank");
});

test("each model check is written to the problem log", async () => {
  const rows = db.prepare("SELECT COUNT(*) AS n FROM usage_log WHERE name = 'learn_sentence_checked'").get();
  assert.ok(rows.n >= 3);
});

test("only typed games make a word learned: choosing on 2 days is not enough", async () => {
  const item = upgradeWords.items[4];
  const yesterday = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();
  saveAnswer(1, item.id, "pick", true, yesterday);
  const data = await (await post("/api/learn/answer", { wordId: item.id, game: "pick", answer: item.c1 })).json();
  assert.strictEqual(data.correct, true);
  assert.strictEqual(data.status, "learning");
  assert.strictEqual(data.justLearned, false);
  const typed = await (await post("/api/learn/answer", { wordId: item.id, game: "recall", answer: item.c1 })).json();
  assert.strictEqual(typed.status, "learning");
  assert.strictEqual(typed.correctDays, 1);
});

test("a second chance is checked but never saved", async () => {
  const item = upgradeWords.items[5];
  const data = await (await post("/api/learn/answer", { wordId: item.id, game: "recall", answer: item.c1, practice: true })).json();
  assert.strictEqual(data.correct, true);
  assert.strictEqual(data.practice, true);
  assert.strictEqual(data.justLearned, false);
  assert.strictEqual((getAnswers(1)[item.id] || []).length, 0, "nothing was saved");
  assert.strictEqual((await get("/api/learn")).words.some((w) => w.id === item.id), false);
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
  assert.strictEqual(page.counts.learned, 2, "the first word and the own-sentence word are learned");
  assert.ok(page.words.some((w) => w.id === FIRST.id && w.status === "learned"));
});

// ---- A list word goes into the bank on its first saved answer, but is underlined only when learned ----
const underlinable = upgradeWords.items.filter((i, index) => index >= 10 && i.underline !== false);
const bankRow = (item) => getBank(1).find((e) => e.phrase === item.c1);

test("a first saved answer puts the list word into the bank once; a second chance does not", async () => {
  const [item, other] = underlinable;
  // A second chance (practice: true) is checked but not saved, so it does not put the word in the bank.
  await post("/api/learn/answer", { wordId: other.id, game: "recall", answer: other.c1, practice: true });
  assert.strictEqual(bankRow(other), undefined);

  const data = await (await post("/api/learn/answer", { wordId: item.id, game: "pick", answer: "nonsense" })).json();
  assert.strictEqual(data.journey, "practising", "a wrong choosing answer: practising, not learned");
  const row = bankRow(item);
  assert.ok(row, "in the bank after the first answer, right or wrong");
  assert.strictEqual(row.source, "learn");
  assert.strictEqual(row.upgradeFrom, item.weak[0]);
  assert.strictEqual(row.meaning, item.meaning);
  assert.strictEqual(row.example, item.example);

  await post("/api/learn/answer", { wordId: item.id, game: "pick", answer: item.c1 });
  assert.strictEqual(getBank(1).filter((e) => e.phrase === item.c1).length, 1, "saved once");
});

test("a word I am practising is found in my writing, suggested, and gets the blue underline as 'practising'", async () => {
  const [item] = underlinable;
  const text = "Yesterday we talked about it and the " + item.c1 + " idea came up again.";
  assert.ok(findPhraseUses(getBank(1), text).some((u) => u.phrase === item.c1), "Today and Free write detect it");
  assert.ok(pickTryToUse(getBank(1).filter((e) => e.phrase === item.c1), coreWords, "c1-hedging").some((p) => p.phrase === item.c1), "Try to use suggests it for any skill");
  const underline = (await get("/api/learn/learned")).upgrades;
  assert.strictEqual(underline.find((u) => u.c1 === item.c1).status, "practising", "practising: underlined, tip says 'you are learning'");
  const never = upgradeWords.items.find((i, index) => index >= 10 && !getAnswers(1)[i.id] && i.underline !== false);
  assert.ok(!underline.some((u) => u.c1 === never.c1), "a word I never answered about is not underlined");
});

test("once it is learned the same word is underlined as 'learned'", async () => {
  const [item] = underlinable;
  const yesterday = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();
  saveAnswer(1, item.id, "recall", true, yesterday); // the first right typed day
  const data = await (await post("/api/learn/answer", { wordId: item.id, game: "recall", answer: item.c1 })).json();
  assert.strictEqual(data.justLearned, true);
  assert.strictEqual(data.journey, "learned");
  assert.strictEqual((await get("/api/learn/learned")).upgrades.find((u) => u.c1 === item.c1).status, "learned", "learned: underlined, tip says 'you learned'");
  assert.strictEqual(getBank(1).filter((e) => e.phrase === item.c1).length, 1, "still one row");
});

test("GET /api/learn tells where each word is: journey, learned date, and the three counts", async () => {
  const [item] = underlinable;
  const page = await get("/api/learn");
  const mine = page.words.find((w) => w.id === item.id);
  assert.strictEqual(mine.journey, "learned");
  assert.ok(mine.learnedAt, "the date it became learned");
  assert.ok(page.words.every((w) => ["practising", "learned", "owned"].includes(w.journey)));
  assert.ok(page.path.learned >= 1 && page.path.practising >= 1);
  assert.ok(page.round.every((w) => ["new", "practising", "learned", "owned"].includes(w.journey)));
});

test("a word whose phrase is Owned in the bank has the journey 'owned'", async () => {
  const item = underlinable[1];
  await post("/api/learn/answer", { wordId: item.id, game: "pick", answer: item.c1 }); // saved in the bank
  const row = bankRow(item);
  const { savePhraseUses } = require("../word-bank-store");
  const dayAgo = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();
  savePhraseUses(1, "owned-s1", "task", [{ phraseId: row.id, sentence: "a", correct: true }], dayAgo);
  savePhraseUses(1, "owned-s2", "write", [{ phraseId: row.id, sentence: "b", correct: true }]);
  const page = await get("/api/learn");
  assert.strictEqual(page.words.find((w) => w.id === item.id).journey, "owned");
  const answer = await (await post("/api/learn/answer", { wordId: item.id, game: "recall", answer: "nonsense" })).json();
  assert.strictEqual(answer.journey, "owned", "the answer says where the word is: owned");
});

test("words practised before the bank took them are saved when the Learn page loads", async () => {
  const item = underlinable[2];
  saveAnswer(1, item.id, "pick", false); // an old answer: no bank row was made
  assert.strictEqual(bankRow(item), undefined);
  await get("/api/learn");
  assert.ok(bankRow(item), "now in the bank");
});

test("the Word bank page says 'From Learn' and shows the Learn status of the word", async () => {
  const [item] = underlinable;
  const page = await get("/api/words");
  const entry = page.mine.find((e) => e.phrase === item.c1);
  assert.strictEqual(entry.from, "From Learn");
  assert.deepStrictEqual(entry.learn, { journey: "learned", correctDays: 2 });
  const owned = page.mine.find((e) => e.phrase === underlinable[1].c1);
  assert.strictEqual(owned.learn.journey, "owned");
  const never = page.mine.find((e) => e.source !== "learn");
  if (never) assert.strictEqual(never.learn, null);
});
