// Tests for saving, exporting and importing ledger events (ledger-store.js).
// Uses a temporary in-memory database, so your real data is never touched.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { saveAnalysisEvents, pickCorrectUses, pickTaskEvents, saveTaskEvents, getLedger, exportLedger, importLedger } = require("../ledger-store");

const analysis = {
  band: "solid B1",
  mistakes: [
    { pattern: "discuss_about", sentence: "We discuss about it." },
    { pattern: "missing_article", sentence: "I saw dog." },
    { pattern: "discuss_about", sentence: "They discussed about money." },
  ],
};

function clear() {
  db.exec("DELETE FROM events");
  db.exec("DELETE FROM analyses");
}

test("each tagged mistake is saved as an error event with user_id", () => {
  clear();
  assert.strictEqual(saveAnalysisEvents(1, analysis), 3);
  const rows = db.prepare("SELECT * FROM events").all();
  assert.strictEqual(rows.length, 3);
  assert.ok(rows.every((row) => row.user_id === 1 && row.outcome === "error" && row.source === "free_writing"));
});

test("one analysis is one session; a second analysis is a different session", () => {
  clear();
  saveAnalysisEvents(1, analysis);
  saveAnalysisEvents(1, { band: "solid B1", mistakes: [{ pattern: "tense_error", sentence: "He go home." }] });
  const sessions = db.prepare("SELECT COUNT(DISTINCT session_id) AS n FROM events").get().n;
  assert.strictEqual(sessions, 2);
});

test("checking the same unfixed sentences again does not count them again", () => {
  clear();
  assert.strictEqual(saveAnalysisEvents(1, analysis), 3);
  assert.strictEqual(saveAnalysisEvents(1, analysis), 0);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM events").get().n, 3);
  // The check itself is still kept for "Your past writing".
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM analyses").get().n, 2);
  assert.strictEqual(getLedger(1).find((r) => r.pattern === "discuss_about").errors, 2);
});

test("a text with one fix and one unfixed slip counts only what is new", () => {
  clear();
  saveAnalysisEvents(1, analysis);
  const edited = {
    band: "solid B1",
    mistakes: [
      { pattern: "missing_article", sentence: "I saw dog." }, // not fixed: already counted
      { pattern: "tense_error", sentence: "He go home." }, // a new slip
    ],
  };
  assert.strictEqual(saveAnalysisEvents(1, edited), 1);
  assert.strictEqual(getLedger(1).find((r) => r.pattern === "missing_article").errors, 1);
});

test("the same slip in a new sentence still counts, and so does another user's", () => {
  clear();
  db.prepare("INSERT OR IGNORE INTO users (user_id) VALUES (2)").run();
  saveAnalysisEvents(1, analysis);
  assert.strictEqual(saveAnalysisEvents(1, { band: "solid B1", mistakes: [{ pattern: "discuss_about", sentence: "We discuss about the plan." }] }), 1);
  assert.strictEqual(saveAnalysisEvents(2, analysis), 3);
});

test("the same right use in a re-checked text is not a new session of correct use", () => {
  clear();
  const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (1, 'discuss_about', 'We discuss about it.', 'error', 'old', 'free_writing', ?)"
  ).run(old);
  const essay = { band: "solid B2", mistakes: [], correct_uses: [{ pattern: "discuss_about", sentence: "We discussed the plan." }] };
  assert.strictEqual(saveAnalysisEvents(1, essay), 1);
  assert.strictEqual(saveAnalysisEvents(1, essay), 0);
  assert.strictEqual(getLedger(1)[0].correct, 1);
});

test("an analysis with no mistakes saves nothing", () => {
  clear();
  assert.strictEqual(saveAnalysisEvents(1, { band: "solid B1", mistakes: [] }), 0);
  assert.deepStrictEqual(getLedger(1), []);
});

test("the ledger shows errors, opportunities and examples per pattern", () => {
  clear();
  saveAnalysisEvents(1, analysis);
  const rows = getLedger(1);
  const discuss = rows.find((row) => row.pattern === "discuss_about");
  assert.strictEqual(discuss.errors, 2);
  assert.strictEqual(discuss.opportunities, 2);
  assert.strictEqual(discuss.status, "Learning");
  assert.strictEqual(discuss.examples.length, 2);
  assert.deepStrictEqual(discuss.exampleIsMistake, [true, true]);
});

test("other users' events are not mixed in", () => {
  clear();
  db.prepare("INSERT OR IGNORE INTO users (user_id) VALUES (2)").run();
  saveAnalysisEvents(2, analysis);
  assert.deepStrictEqual(getLedger(1), []);
  assert.strictEqual(getLedger(2).length, 2);
});

test("export then import into an empty ledger gives the same events", () => {
  clear();
  saveAnalysisEvents(1, analysis);
  const exported = JSON.parse(JSON.stringify(exportLedger(1)));
  clear();
  assert.deepStrictEqual(importLedger(1, exported), { added: 3, skipped: 0 });
  assert.deepStrictEqual(exportLedger(1).events, exported.events);
});

test("importing the same file twice adds nothing the second time", () => {
  clear();
  saveAnalysisEvents(1, analysis);
  const exported = exportLedger(1);
  assert.deepStrictEqual(importLedger(1, exported), { added: 0, skipped: 3 });
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM events").get().n, 3);
});

test("a file with one bad event is rejected and changes nothing", () => {
  clear();
  const good = { pattern: "tense_error", sentence: "I go.", outcome: "error", sessionId: "a", source: "free_writing", date: "2026-10-01T10:00:00.000Z" };
  const bad = { ...good, outcome: "maybe" };
  assert.throws(() => importLedger(1, { app: "betterwrite", version: 1, events: [good, bad] }), /Event 2.*Unknown outcome/);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM events").get().n, 0);
});

test("unknown patterns and wrong files are rejected", () => {
  clear();
  const event = { pattern: "made_up", sentence: "x", outcome: "error", sessionId: "a", source: "free_writing", date: "2026-10-01T10:00:00.000Z" };
  assert.throws(() => importLedger(1, { app: "betterwrite", events: [event] }), /Unknown pattern/);
  assert.throws(() => importLedger(1, { hello: "world" }), /not a BetterWrite export/);
  assert.throws(() => importLedger(1, null), /not a BetterWrite export/);
});

test("imported events always belong to the importing user", () => {
  clear();
  const event = { pattern: "tense_error", sentence: "I go.", outcome: "error", sessionId: "a", source: "free_writing", date: "2026-10-01T10:00:00.000Z", user_id: 99 };
  importLedger(1, { app: "betterwrite", events: [event] });
  assert.strictEqual(db.prepare("SELECT user_id FROM events").get().user_id, 1);
});

// ---- Correct uses (the AI says I got a pattern right in free writing) ----

test("correct uses are only kept for patterns I have got wrong before or in this essay", () => {
  const kept = pickCorrectUses(
    {
      mistakes: [{ pattern: "discuss_about", sentence: "We discuss about it." }],
      correct_uses: [
        { pattern: "discuss_about", sentence: "We discussed the plan." },
        { pattern: "tense_error", sentence: "I went home." },
        { pattern: "wrong_preposition", sentence: "It depends on you." },
      ],
    },
    ["wrong_preposition"]
  );
  assert.deepStrictEqual(kept.map((k) => k.pattern), ["discuss_about", "wrong_preposition"]);
});

test("a sentence tagged as a mistake is never also a correct use of the same pattern", () => {
  const sentence = "We discuss about it.";
  const kept = pickCorrectUses(
    { mistakes: [{ pattern: "discuss_about", sentence }], correct_uses: [{ pattern: "discuss_about", sentence }] },
    []
  );
  assert.deepStrictEqual(kept, []);
});

test("at most 2 correct uses per pattern per essay, and no repeats", () => {
  const use = (sentence) => ({ pattern: "missing_article", sentence });
  const kept = pickCorrectUses(
    { mistakes: [], correct_uses: [use("A."), use("A."), use("B."), use("C.")] },
    ["missing_article"]
  );
  assert.deepStrictEqual(kept.map((k) => k.sentence), ["A.", "B."]);
});

test("an older answer with no correct_uses still saves its mistakes", () => {
  clear();
  assert.strictEqual(saveAnalysisEvents(1, analysis), 3);
});

test("correct uses in free writing can move a pattern to Improving, then Retired", () => {
  clear();
  // An old mistake, saved more than 14 days ago so it does not block Retired.
  const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (1, 'discuss_about', 'We discuss about it.', 'error', 'old', 'free_writing', ?)"
  ).run(old);
  const essay = (a, b) => ({
    band: "solid B2",
    mistakes: [],
    correct_uses: [
      { pattern: "discuss_about", sentence: a },
      { pattern: "discuss_about", sentence: b },
    ],
  });
  saveAnalysisEvents(1, essay("We discussed the plan.", "They discuss money."));
  assert.strictEqual(getLedger(1)[0].status, "Learning"); // 2 correct, 1 session
  saveAnalysisEvents(1, essay("She discussed it.", "We will discuss the rules."));
  assert.strictEqual(getLedger(1)[0].status, "Improving"); // 4 correct, 2 sessions
  saveAnalysisEvents(1, essay("He discussed the film.", "I discussed my idea."));
  const row = getLedger(1)[0];
  assert.strictEqual(row.status, "Retired"); // 6 correct, 3 sessions, no recent error
  assert.strictEqual(row.correct, 6);
  assert.strictEqual(row.opportunities, 7);
});

// ---- Task tries (the Today page, coach build step 6) ----

test("a task try saves its mistakes and correct uses as task events, in one session per task", () => {
  clear();
  const result = {
    mistakes: [{ pattern: "missing_article", sentence: "Government should act." }],
    correct_uses: [{ pattern: "missing_article", sentence: "The rise of a new class matters." }],
  };
  assert.strictEqual(saveTaskEvents(1, "task-1", result), 2);
  const rows = db.prepare("SELECT outcome, session_id, source, user_id FROM events ORDER BY id").all();
  assert.deepStrictEqual(rows.map((r) => [r.outcome, r.session_id, r.source, r.user_id]), [
    ["error", "task-1", "task", 1],
    ["correct", "task-1", "task", 1],
  ]);
  assert.strictEqual(getLedger(1)[0].errors, 1);
});

test("a mistake I did not fix in the next try is not saved twice", () => {
  clear();
  const result = { mistakes: [{ pattern: "tense_error", sentence: "I go there last year." }], correct_uses: [] };
  saveTaskEvents(1, "task-1", result);
  assert.strictEqual(saveTaskEvents(1, "task-1", result), 0);
});

test("the same sentence used again in a new task is not counted again; a new sentence with the same slip is (2026-10-22)", () => {
  clear();
  // The trees text: checked on the cause chain, then put into the example task the same morning.
  const sentence = "As result, the city will have a better air quality, leading to less respiratory ilnesses.";
  const result = {
    mistakes: [{ pattern: "missing_article", sentence, words: "As result" }, { pattern: "spelling", sentence, words: "ilnesses" }],
    correct_uses: [],
  };
  assert.strictEqual(saveTaskEvents(1, "task-1", result), 2);
  assert.strictEqual(saveTaskEvents(1, "task-2", result), 0);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM events WHERE pattern = 'missing_article'").get().n, 1);
  // A different sentence with the same slip is new writing: it counts.
  assert.strictEqual(saveTaskEvents(1, "task-3", { mistakes: [{ pattern: "missing_article", sentence: "As result, rents rise." }], correct_uses: [] }), 1);
  // A sentence already saved from Free write is not counted again in a task either.
  saveAnalysisEvents(1, { band: "solid B2", mistakes: [{ pattern: "tense_error", sentence: "I go there last year." }], correct_uses: [] });
  assert.strictEqual(saveTaskEvents(1, "task-4", { mistakes: [{ pattern: "tense_error", sentence: "I go there last year." }], correct_uses: [] }), 0);
});

test("a correct use of a pattern I got wrong earlier in the same task is not saved", () => {
  const earlier = [{ pattern: "tense_error", sentence: "I go there last year.", outcome: "error" }];
  const picked = pickTaskEvents(
    {
      mistakes: [],
      correct_uses: [
        { pattern: "tense_error", sentence: "I went there last year." },
        { pattern: "wrong_preposition", sentence: "It depends on the weather." },
      ],
    },
    ["tense_error", "wrong_preposition"],
    earlier
  );
  assert.deepStrictEqual(picked.errors, []);
  assert.deepStrictEqual(picked.corrects.map((c) => c.pattern), ["wrong_preposition"]);
});

test("task correct uses follow the essay rules, with at most 2 per pattern per task", () => {
  const use = (sentence) => ({ pattern: "missing_article", sentence });
  const earlier = [{ ...use("A."), outcome: "correct" }];
  const picked = pickTaskEvents({ mistakes: [], correct_uses: [use("A."), use("B."), use("C."), { pattern: "tense_error", sentence: "D." }] }, ["missing_article"], earlier);
  // A. is already saved, B. makes 2, C. is one too many, and tense_error was never wrong.
  assert.deepStrictEqual(picked.corrects.map((c) => c.sentence), ["B."]);
});

test("a task error makes later free-writing correct uses of that pattern count", () => {
  clear();
  saveTaskEvents(1, "task-1", { mistakes: [{ pattern: "discuss_about", sentence: "We discuss about it." }], correct_uses: [] });
  saveAnalysisEvents(1, { band: "solid B2", mistakes: [], correct_uses: [{ pattern: "discuss_about", sentence: "We discussed the plan." }] });
  assert.strictEqual(getLedger(1)[0].correct, 1);
});

test("the ledger says which example sentences are mistakes and which got the pattern right", () => {
  clear();
  saveTaskEvents(1, "task-1", { mistakes: [{ pattern: "discuss_about", sentence: "We discuss about it." }], correct_uses: [] });
  saveAnalysisEvents(1, { band: "solid B2", mistakes: [], correct_uses: [{ pattern: "discuss_about", sentence: "We discussed the plan." }] });
  const row = getLedger(1)[0];
  assert.deepStrictEqual(row.examples, ["We discuss about it.", "We discussed the plan."]);
  assert.deepStrictEqual(row.exampleIsMistake, [true, false]);
});

test("the ledger marks the exact wrong words, only when they are really in the sentence", () => {
  clear();
  saveTaskEvents(1, "task-1", {
    mistakes: [
      { pattern: "discuss_about", sentence: "We discuss about it.", words: "discuss about" },
      { pattern: "missing_article", sentence: "I saw dog.", words: "invented words" },
      { pattern: "tense_error", sentence: "He go home." },
    ],
    correct_uses: [],
  });
  const marks = Object.fromEntries(getLedger(1).map((row) => [row.pattern, row.exampleMarks]));
  assert.deepStrictEqual(marks.discuss_about, [{ start: 3, end: 16, fix: "" }]);
  // Words that are not in the sentence, or never given (older events), mean no mark.
  assert.deepStrictEqual(marks.missing_article, [null]);
  assert.deepStrictEqual(marks.tense_error, [null]);
});

test("wrong words survive an export and an import", () => {
  clear();
  saveAnalysisEvents(1, { band: "solid B1", mistakes: [{ pattern: "discuss_about", sentence: "We discuss about it.", words: "discuss about", fix: "discuss" }], correct_uses: [] });
  const file = exportLedger(1);
  assert.strictEqual(file.events[0].words, "discuss about");
  assert.strictEqual(file.events[0].fix, "discuss");
  clear();
  importLedger(1, file);
  assert.deepStrictEqual(getLedger(1)[0].exampleMarks, [{ start: 3, end: 16, fix: "discuss" }]);
});

test("one sentence is listed once, and its count says how often it counted (once in tasks, once in Free write)", () => {
  clear();
  const mistake = { pattern: "discuss_about", sentence: "We discuss about it.", words: "discuss about", fix: "discuss" };
  const result = { mistakes: [mistake], correct_uses: [] };
  saveTaskEvents(1, "task-1", result);
  saveTaskEvents(1, "task-2", result);
  for (let i = 0; i < 3; i++) saveAnalysisEvents(1, { band: "solid B1", mistakes: [mistake], correct_uses: [] });
  const row = getLedger(1)[0];
  assert.strictEqual(row.errors, 2); // the second task with the same sentence adds nothing; Free write once
  assert.deepStrictEqual(row.examples, ["We discuss about it."]);
  assert.deepStrictEqual(row.exampleCounts, [2]);
});

test("the right words are kept only with real wrong words, and only when they change something", () => {
  clear();
  saveTaskEvents(1, "task-1", {
    mistakes: [
      { pattern: "wrong_preposition", sentence: "It depends of you.", words: "depends of", fix: " depends on " },
      { pattern: "missing_article", sentence: "I saw dog.", words: "invented words", fix: "a dog" },
      { pattern: "tense_error", sentence: "He go home.", words: "go", fix: "go" },
    ],
    correct_uses: [],
  });
  const marks = Object.fromEntries(getLedger(1).map((row) => [row.pattern, row.exampleMarks[0]]));
  assert.deepStrictEqual(marks.wrong_preposition, { start: 3, end: 13, fix: "depends on" });
  assert.strictEqual(marks.missing_article, null);
  assert.deepStrictEqual(marks.tense_error, { start: 3, end: 5, fix: "" });
});
