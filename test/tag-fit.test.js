// The tag of a mistake must fit its fix, and the warm-up judge judges the learner's own words (2026-10-24).
// Live bug: '20 rounds the stadium' was saved as an a/an/the mistake with the fix '20 rounds of the stadium',
// the warm-up said "This sentence has a mistake with a, an or the", and the judge said "'20 rounds the stadium'
// is still wrong" under the answer '20 rounds around the stadium'. The AI is a fake: no real call.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-not-real";

const test = require("node:test");
const assert = require("node:assert");
const { DatabaseSync } = require("node:sqlite");
const { changedWords, fitTag, tagFitsChange } = require("../patterns");
const { applyRetagFix, NAME } = require("../retag-fix");
const db = require("../db");
const { saveTaskEvents, saveAnalysisEvents } = require("../ledger-store");
const { warmupSources } = require("../daily-warmup");
const { judgeAnswers, firstQuote, quotesOtherWords, itemText } = require("../warmup-ai");
const { getClient } = require("../analyze");
const { listUsage } = require("../usage-log");

const STADIUM = "For instance, when I was a student at school, the PE teacher asked us to run 20 rounds the stadium, and after that I felt like i'am ready to tackle more lessons.";
const ANSWER = "For instance, when I was a student at school, the PE teacher asked us to run 20 rounds around the stadium, and after that I felt like i'am ready to tackle more lessons.";

// ---- Which words changed, and which tag fits ----

test("changedWords leaves out the same words at the start and the end", () => {
  assert.deepStrictEqual(changedWords("20 rounds the stadium", "20 rounds of the stadium"), { removed: [], added: ["of"] });
  assert.deepStrictEqual(changedWords("in USA", "in the USA"), { removed: [], added: ["the"] });
  assert.deepStrictEqual(changedWords("depend of", "depend on"), { removed: ["of"], added: ["on"] });
  assert.deepStrictEqual(changedWords("He go", "He goes"), { removed: ["go"], added: ["goes"] });
  assert.deepStrictEqual(changedWords("same", "Same"), { removed: [], added: [] });
});

test("fitTag: an a/an/the mistake whose fix only changes a preposition is a preposition mistake, and the other way round", () => {
  assert.strictEqual(fitTag("missing_article", "20 rounds the stadium", "20 rounds of the stadium"), "wrong_preposition");
  assert.strictEqual(fitTag("wrong_preposition", "go to cinema", "go to the cinema"), "missing_article");
  // A fix that fits keeps its tag.
  assert.strictEqual(fitTag("missing_article", "in USA", "in the USA"), "missing_article");
  assert.strictEqual(fitTag("wrong_preposition", "depend of", "depend on"), "wrong_preposition");
  // A change of other words too, an unknown fix, or another tag: the tag stays.
  assert.strictEqual(fitTag("missing_article", "the most of people", "most people"), "missing_article");
  assert.strictEqual(fitTag("missing_article", "20 rounds the stadium", ""), "missing_article");
  assert.strictEqual(fitTag("tense_error", "go to", "went to"), "tense_error");
  assert.strictEqual(fitTag("spelling", "of", "off"), "spelling");
});

test("tagFitsChange: false only when the change surely has no word of the tag's kind", () => {
  assert.strictEqual(tagFitsChange("missing_article", "rounds the stadium", "laps around the stadium"), false);
  assert.strictEqual(tagFitsChange("missing_article", "in USA", "in the USA"), true);
  assert.strictEqual(tagFitsChange("missing_article", "the most of people", "most people"), true);
  assert.strictEqual(tagFitsChange("wrong_preposition", "go cinema", "go the cinema"), false);
  assert.strictEqual(tagFitsChange("missing_article", "car", ""), true); // fix not known
  assert.strictEqual(tagFitsChange("word_form", "i'am", "I am"), true);
});

// ---- The one-time fix of saved mistakes ----

function oldDatabase() {
  const old = new DatabaseSync(":memory:");
  old.exec("CREATE TABLE migrations (name TEXT PRIMARY KEY, done_at TEXT NOT NULL DEFAULT (datetime('now')))");
  old.exec("CREATE TABLE events (id INTEGER PRIMARY KEY, user_id INTEGER, pattern TEXT, sentence TEXT, outcome TEXT, words TEXT NOT NULL DEFAULT '', fix TEXT NOT NULL DEFAULT '')");
  const insert = old.prepare("INSERT INTO events (user_id, pattern, sentence, outcome, words, fix) VALUES (1, ?, ?, ?, ?, ?)");
  insert.run("missing_article", STADIUM, "error", "20 rounds the stadium", "20 rounds of the stadium");
  insert.run("missing_article", "My grandfather can call his son in USA.", "error", "in USA", "in the USA");
  insert.run("missing_article", "I saw dog.", "error", "", "");
  insert.run("missing_article", "We went to the cinema.", "correct", "", "");
  return old;
}

test("the one-time fix gives saved mistakes the tag their fix shows, once", () => {
  const old = oldDatabase();
  assert.strictEqual(applyRetagFix(old), 1);
  const patterns = old.prepare("SELECT pattern FROM events ORDER BY id").all().map((row) => row.pattern);
  assert.deepStrictEqual(patterns, ["wrong_preposition", "missing_article", "missing_article", "missing_article"]);
  assert.ok(old.prepare("SELECT 1 FROM migrations WHERE name = ?").get(NAME));
  assert.strictEqual(applyRetagFix(old), -1, "it never runs twice");
});

// ---- New mistakes are saved with the tag that fits ----

test("a task try saves '20 rounds the stadium' as a preposition mistake", () => {
  db.exec("DELETE FROM events");
  saveTaskEvents(1, "task-stadium", {
    mistakes: [
      { pattern: "missing_article", sentence: STADIUM, words: "20 rounds the stadium", fix: "20 rounds of the stadium" },
      { pattern: "word_form", sentence: STADIUM, words: "i'am", fix: "I am" },
    ],
  });
  const rows = db.prepare("SELECT pattern, words FROM events ORDER BY id").all().map((row) => ({ ...row }));
  assert.deepStrictEqual(rows, [
    { pattern: "wrong_preposition", words: "20 rounds the stadium" },
    { pattern: "word_form", words: "i'am" },
  ]);
});

test("a Free write check does the same, and keeps a fix that fits", () => {
  db.exec("DELETE FROM events");
  db.exec("DELETE FROM analyses");
  saveAnalysisEvents(1, {
    band: "solid B2",
    mistakes: [
      { pattern: "missing_article", sentence: STADIUM, words: "20 rounds the stadium", fix: "20 rounds of the stadium" },
      { pattern: "missing_article", sentence: "My grandfather can call his son in USA.", words: "in USA", fix: "in the USA" },
    ],
  });
  const patterns = db.prepare("SELECT pattern FROM events ORDER BY id").all().map((row) => row.pattern);
  assert.deepStrictEqual(patterns, ["wrong_preposition", "missing_article"]);
});

// ---- The warm-up leaves out a sentence whose tag its fix shows is wrong ----

test("the warm-up never asks for an a/an/the mistake in a sentence whose fix changes no a, an or the", () => {
  const event = (id, pattern, sentence, words, fix) => ({ id, pattern, sentence, outcome: "error", source: "task", date: "2026-10-23T11:45:39.965Z", sessionId: "t", words, fix });
  const sources = warmupSources([
    event(1, "missing_article", STADIUM, "rounds the stadium", "laps around the stadium"),
    event(2, "missing_article", "My grandfather can now call his son in USA every week.", "in USA", "in the USA"),
  ]);
  assert.deepStrictEqual(sources.map((source) => source.id), [2]);
});

// ---- The judge ----

test("the judge reads the wrong words and one right way, and is told any other right fix counts", () => {
  const text = itemText({ pattern: "wrong_preposition", sentence: STADIUM, words: "20 rounds the stadium", fix: "20 rounds of the stadium" }, ANSWER, 1);
  assert.match(text, /wrong words: '20 rounds the stadium'/);
  assert.match(text, /one right way to fix them: '20 rounds of the stadium'/);
  assert.match(text, /<answer>For instance.*around the stadium.*<\/answer>/);
  // An exercise with no known words (the old Warm-up page) reads as before.
  assert.doesNotMatch(itemText({ pattern: "tense_error", sentence: "He go home." }, "He goes home.", 1), /wrong words/);
});

test("firstQuote and quotesOtherWords: a note that quotes words the learner did not write", () => {
  assert.strictEqual(firstQuote("'20 rounds the stadium' is still wrong. You need 'around'."), "20 rounds the stadium");
  assert.strictEqual(firstQuote("'i'am' is wrong."), "i'am");
  assert.strictEqual(firstQuote("No quote here."), null);
  assert.strictEqual(quotesOtherWords({ correct: false, note: "'20 rounds the stadium' is still wrong." }, ANSWER), true);
  assert.strictEqual(quotesOtherWords({ correct: false, note: "'I felt like i'am' is wrong." }, ANSWER), false);
  assert.strictEqual(quotesOtherWords({ correct: true, note: "'20 rounds of the stadium' is right." }, ANSWER), false);
});

function fakeJudge(...answers) {
  const calls = [];
  getClient().messages.create = async (request) => {
    calls.push(request);
    const results = answers[Math.min(calls.length - 1, answers.length - 1)];
    return { model: "claude-haiku-4-5", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: JSON.stringify({ results }) }] };
  };
  return calls;
}

test("a not-yet note about the old sentence is asked once more, told so, and the second verdict counts", async () => {
  db.exec("DELETE FROM usage_log");
  const calls = fakeJudge(
    [{ correct: false, note: "'20 rounds the stadium' is still wrong. You need a preposition, not an article." }],
    [{ correct: true, note: "'20 rounds around the stadium' is now right." }]
  );
  const [result] = await judgeAnswers([{ pattern: "wrong_preposition", sentence: STADIUM, words: "20 rounds the stadium", fix: "20 rounds of the stadium" }], [ANSWER]);
  assert.deepStrictEqual(result, { correct: true, note: "'20 rounds around the stadium' is now right." });
  assert.strictEqual(calls.length, 2);
  assert.match(calls[0].system, /any other correct fix counts too/);
  assert.match(calls[0].messages[0].content, /wrong words: '20 rounds the stadium'/);
  assert.match(calls[1].messages[0].content, /quoted '20 rounds the stadium', but the learner did not write those words/);
  const row = listUsage(1, "2000-01-01T00:00:00.000Z").find((r) => r.name === "warmup_judge_requote");
  assert.deepStrictEqual(row.details.stillOff, 0);
});

test("a not-yet note that quotes the learner's own words is kept with one call", async () => {
  const calls = fakeJudge([{ correct: false, note: "'20 rounds the stadium' still needs a word before 'the'." }]);
  const answer = STADIUM; // the old words are really still there
  const [result] = await judgeAnswers([{ pattern: "wrong_preposition", sentence: STADIUM, words: "20 rounds the stadium", fix: "20 rounds of the stadium" }], [answer]);
  assert.strictEqual(result.correct, false);
  assert.strictEqual(calls.length, 1);
});
