// The thinking tags of Free write (2026-10-23): every note about an idea gets a `move` and a `fault` (reasoning.js)
// in the same AI call; code tidies them quietly (validate.js tidyThinking()), saves them as reasoning_events with the
// source "free_write" (reasoning-store.js), and "Your focus" counts them next to the task faults (focus.js).
// The AI is a fake. A Free write tag is evidence only: it never changes passed, secure or the ledger.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-not-real";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { ANALYSIS_SCHEMA, SYSTEM_PROMPT, MOVE_IDS, FAULT_IDS } = require("../prompt");
const { validateAnalysis, tidyAnalysisQuestions, tidyThinking } = require("../validate");
const { analyzeEssay, getClient } = require("../analyze");
const { MOVES, FAULTS, THINK_FAULTS } = require("../reasoning");
const { pickFreeWriteThinking, thinkingFixOffer } = require("../reasoning-ledger");
const { saveFreeWriteThinking, saveTaskFaults, getReasoningEvents } = require("../reasoning-store");
const { focusView, leadingFault, recentFreeWrites, RECENT_FREE_WRITES } = require("../focus");
const { resetUserData } = require("../reset");
const { listUsage } = require("../usage-log");
const { loadCurriculum } = require("../curriculum");

const TEXT =
  "Cities should build many more cycle lanes. Cycling is good for a city because it is a healthy and cheap way to travel. " +
  "Some people think that cycle lanes are dangerous, but this is not always true. In conclusion, cities should build many more cycle lanes.";

// An analysis the way the AI returns it (before the tidy): one idea note, one grammar note, the target about ideas.
function analysis(over = {}) {
  return {
    band: "solid B1",
    band_evidence: "Short, accurate sentences.",
    target_feedback: "To move toward B2, give a reason after 'but this is not always true'.",
    target_questions: ["Why is it not always true?", "Which lanes are safe?"],
    target_move: "because",
    target_fault: "no_reason",
    target_quote: "but this is not always true",
    strengths: ["'Some people think' gives the other side."],
    issues: [
      { pattern: "other", quote: "Cycling is good", explanation: "A reader still wonders for whom.", questions: ["Who is it good for?", "In what way?"], move: "picture", fault: "vague_example" },
      { pattern: "tense_error", quote: "should build", explanation: "Wrong tense.", questions: [], move: "", fault: "" },
    ],
    mistakes: [],
    correct_uses: [],
    phrase_uses: [],
    skill_uses: [],
    ...over,
  };
}

// The tidy as analyzeEssay() runs it: the questions first, then the thinking tags.
function tidy(a, text = TEXT) {
  const notes = [];
  tidyAnalysisQuestions(a, text, null, notes);
  tidyThinking(a, text, notes);
  return { a, notes };
}

// ---- The prompt and the schema ----

test("the schema asks for move and fault on every issue and for target_move, target_fault and target_quote", () => {
  const issue = ANALYSIS_SCHEMA.properties.issues.items;
  assert.ok(issue.required.includes("move") && issue.required.includes("fault"));
  assert.deepStrictEqual(issue.properties.move.enum, ["", ...MOVES.map((m) => m.id)]);
  assert.deepStrictEqual(issue.properties.fault.enum, ["", ...FAULTS.map((f) => f.id)]);
  for (const name of ["target_move", "target_fault", "target_quote"]) assert.ok(ANALYSIS_SCHEMA.required.includes(name), name);
  assert.deepStrictEqual(ANALYSIS_SCHEMA.properties.target_move.enum, issue.properties.move.enum);
  assert.deepStrictEqual(MOVE_IDS, MOVES.map((m) => m.id));
  assert.deepStrictEqual(FAULT_IDS, FAULTS.map((f) => f.id));
});

test("the prompt lists every move and every fault the task check uses, and none that only Think first uses", () => {
  for (const move of MOVES) assert.ok(SYSTEM_PROMPT.includes("- " + move.id + ": "), move.id);
  for (const fault of FAULTS) assert.ok(SYSTEM_PROMPT.includes(fault.id + " ("), fault.id);
  for (const fault of THINK_FAULTS) assert.ok(!SYSTEM_PROMPT.includes(fault.id), fault.id + " belongs to Think first only");
  assert.ok(SYSTEM_PROMPT.includes("move and fault: for an idea problem"));
  assert.ok(SYSTEM_PROMPT.includes("target_move, target_fault and target_quote"));
});

test("the band calibration and the rest of the prompt are untouched by the tags", () => {
  assert.ok(SYSTEM_PROMPT.includes("Check the band before you answer (calibration)."));
  assert.ok(SYSTEM_PROMPT.includes("8. For the band:"));
});

test("an old saved analysis without tags is still valid", () => {
  const old = analysis();
  delete old.target_move;
  delete old.target_fault;
  delete old.target_quote;
  old.issues.forEach((issue) => { delete issue.move; delete issue.fault; });
  assert.deepStrictEqual(validateAnalysis(old, TEXT), []);
});

// ---- The tidy ----

test("tidy: a note about an idea keeps its move and fault; a grammar note keeps none", () => {
  const { a, notes } = tidy(analysis());
  assert.strictEqual(a.issues[0].move, "picture");
  assert.strictEqual(a.issues[0].fault, "vague_example");
  assert.strictEqual(a.issues[1].move, "");
  assert.strictEqual(a.issues[1].fault, "");
  assert.deepStrictEqual(notes, []);
});

test("tidy: a grammar note that came with tags loses them, with a note", () => {
  const raw = analysis();
  raw.issues[1].move = "chain";
  raw.issues[1].fault = "jump";
  const { a, notes } = tidy(raw);
  assert.deepStrictEqual([a.issues[1].move, a.issues[1].fault], ["", ""]);
  assert.ok(notes.some((n) => n.startsWith("issues[1]: tags dropped")));
});

test("tidy: an idea note whose questions were all dropped is a plain note and keeps no tags", () => {
  const raw = analysis();
  raw.issues[0].questions = ["Is that so?"]; // a yes/no question: dropped by the question rule
  const { a, notes } = tidy(raw);
  assert.deepStrictEqual(a.issues[0].questions, []);
  assert.deepStrictEqual([a.issues[0].move, a.issues[0].fault], ["", ""]);
  assert.ok(notes.some((n) => n.startsWith("issues[0]: tags dropped")));
});

test("tidy: an unknown move or fault becomes empty, quietly, and never rejects the check", () => {
  const raw = analysis();
  raw.issues[0].move = "persuade";
  raw.issues[0].fault = "boring";
  const { a, notes } = tidy(raw);
  assert.deepStrictEqual([a.issues[0].move, a.issues[0].fault], ["", ""]);
  assert.ok(notes.some((n) => n.includes("issues[0].move: dropped unknown")));
  assert.ok(notes.some((n) => n.includes("issues[0].fault: dropped unknown")));
  assert.deepStrictEqual(validateAnalysis(a, TEXT), []);
});

test("tidy: a fault only Think first knows is unknown here", () => {
  const raw = analysis();
  raw.issues[0].move = "other_side";
  raw.issues[0].fault = "no_contrast";
  const { a } = tidy(raw);
  assert.deepStrictEqual([a.issues[0].move, a.issues[0].fault], ["other_side", ""]);
});

test("tidy: a fault with no move gets the move it belongs to", () => {
  const raw = analysis();
  raw.issues[0].move = "";
  raw.issues[0].fault = "restates_point";
  const { a } = tidy(raw);
  assert.deepStrictEqual([a.issues[0].move, a.issues[0].fault], ["so_what", "restates_point"]);
});

test("tidy: a fault that belongs to another move is dropped, the move stays (the Practice offer reads the move)", () => {
  const raw = analysis();
  raw.issues[0].move = "picture";
  raw.issues[0].fault = "jump";
  const { a, notes } = tidy(raw);
  assert.deepStrictEqual([a.issues[0].move, a.issues[0].fault], ["picture", ""]);
  assert.ok(notes.some((n) => n.includes("belongs to move chain")));
});

test("tidy: a move with no fault tag (what_follows) stays", () => {
  const raw = analysis();
  raw.issues[0].move = "what_follows";
  raw.issues[0].fault = "";
  const { a, notes } = tidy(raw);
  assert.deepStrictEqual([a.issues[0].move, a.issues[0].fault], ["what_follows", ""]);
  assert.deepStrictEqual(notes, []);
});

test("tidy: the target keeps its tags and quote when it is about ideas and the quote is in the text", () => {
  const { a } = tidy(analysis());
  assert.deepStrictEqual([a.target_move, a.target_fault, a.target_quote], ["because", "no_reason", "but this is not always true"]);
});

test("tidy: the target loses all three tags when its quote is not in the text, or it asked no questions", () => {
  const away = analysis({ target_quote: "a sentence that is not there" });
  const { a, notes } = tidy(away);
  assert.deepStrictEqual([a.target_move, a.target_fault, a.target_quote], ["", "", ""]);
  assert.ok(notes.some((n) => n.startsWith("target: tags dropped, target_quote is not in the text")));

  const grammar = analysis({ target_questions: [] });
  const second = tidy(grammar);
  assert.deepStrictEqual([second.a.target_move, second.a.target_fault, second.a.target_quote], ["", "", ""]);
  assert.ok(second.notes.some((n) => n.startsWith("target: tags dropped, it is not an idea note")));
});

test("tidy: a quote that differs only in spaces still counts, and it is saved with single spaces", () => {
  const { a } = tidy(analysis({ target_quote: "but  this is not\nalways true" }));
  assert.strictEqual(a.target_quote, "but this is not always true");
});

test("tidy: a result with no tags at all (an old model answer) gets empty tags and adds no note", () => {
  const raw = analysis();
  delete raw.target_move;
  delete raw.target_fault;
  delete raw.target_quote;
  raw.issues.forEach((issue) => { delete issue.move; delete issue.fault; });
  const { a, notes } = tidy(raw);
  assert.deepStrictEqual([a.target_move, a.target_fault, a.target_quote], ["", "", ""]);
  assert.deepStrictEqual(a.issues.map((i) => [i.move, i.fault]), [["", ""], ["", ""]]);
  assert.deepStrictEqual(notes, []);
});

test("tidy: broken fields never throw (numbers, null, no issues)", () => {
  const raw = { issues: [null, { pattern: "other", questions: ["Why is it so?"], move: 5, fault: null, quote: "x" }], target_feedback: 7, target_questions: "no", target_move: {}, target_quote: [] };
  assert.doesNotThrow(() => tidyThinking(raw, TEXT, []));
  assert.doesNotThrow(() => tidyThinking({}, TEXT, []));
});

test("analyzeEssay keeps the tidy tags on the analysis and logs what it dropped", async () => {
  db.exec("DELETE FROM usage_log");
  const essay = TEXT + " " + Array.from({ length: 100 }, (_, i) => "word" + i).join(" ");
  const answer = analysis();
  answer.issues[0].fault = "jump"; // belongs to chain, not picture
  answer.target_quote = "not in the essay at all";
  getClient().beta.messages.create = async () => ({
    model: "claude-opus-5-5",
    usage: { input_tokens: 1, output_tokens: 1 },
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify(answer) }],
  });
  const { analysis: kept } = await analyzeEssay(essay);
  assert.deepStrictEqual([kept.issues[0].move, kept.issues[0].fault], ["picture", ""]);
  assert.deepStrictEqual([kept.target_move, kept.target_fault, kept.target_quote], ["", "", ""]);
  const row = listUsage(1, "2000-01-01T00:00:00.000Z").find((r) => r.name === "tidied");
  assert.ok(row.details.notes.some((n) => n.includes("issues[0].fault: dropped")));
  assert.ok(row.details.notes.some((n) => n.startsWith("target: tags dropped")));
});

// ---- Saving ----

const countEvents = (source) => db.prepare("SELECT COUNT(*) AS n FROM reasoning_events WHERE source = ?").get(source).n;

test("pickFreeWriteThinking: idea notes with a move, and the target with a move and its words", () => {
  const { a } = tidy(analysis());
  assert.deepStrictEqual(pickFreeWriteThinking(a), [
    { itemId: "note-1", move: "picture", fault: "vague_example", quote: "Cycling is good" },
    { itemId: "target", move: "because", fault: "no_reason", quote: "but this is not always true" },
  ]);
});

test("pickFreeWriteThinking: no move, no event; the same tags on the same words twice is one; a known one is skipped", () => {
  const { a } = tidy(analysis());
  a.issues.push({ ...a.issues[0] });
  a.issues[1] = { ...a.issues[1], move: "" };
  assert.strictEqual(pickFreeWriteThinking(a).filter((p) => p.itemId.startsWith("note")).length, 1);
  const known = (move, fault, quote) => move === "picture" && quote === "Cycling is good";
  assert.deepStrictEqual(pickFreeWriteThinking(a, known).map((p) => p.itemId), ["target"]);
  assert.deepStrictEqual(pickFreeWriteThinking({ issues: [], target_move: "because", target_quote: "" }), []);
});

test("saveFreeWriteThinking saves one row per tag with the source free_write, the session as task id and a user id", () => {
  db.exec("DELETE FROM reasoning_events");
  const { a } = tidy(analysis());
  assert.strictEqual(saveFreeWriteThinking(1, "session-a", a), 2);
  const rows = getReasoningEvents(1);
  assert.deepStrictEqual(rows.map((r) => [r.source, r.taskId, r.move, r.fault, r.quote, r.skillId, r.itemId]), [
    ["free_write", "session-a", "picture", "vague_example", "Cycling is good", "free_write", "note-1"],
    ["free_write", "session-a", "because", "no_reason", "but this is not always true", "free_write", "target"],
  ]);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM reasoning_events WHERE user_id = 1").get().n, 2);
});

test("a re-checked text saves nothing again: the same tags on the same words, in the same or a slightly edited text", () => {
  db.exec("DELETE FROM reasoning_events");
  const { a } = tidy(analysis());
  assert.strictEqual(saveFreeWriteThinking(1, "session-a", a), 2);
  assert.strictEqual(saveFreeWriteThinking(1, "session-b", a), 0);
  assert.strictEqual(countEvents("free_write"), 2);
  // A new sentence with the same weakness is new writing: it counts.
  const other = tidy(analysis({ issues: [{ ...analysis().issues[0], quote: "Cycling is good for a city" }, analysis().issues[1]] })).a;
  assert.strictEqual(saveFreeWriteThinking(1, "session-c", other), 1);
  // Another profile has its own rows.
  db.prepare("INSERT OR IGNORE INTO users (user_id) VALUES (2)").run();
  assert.strictEqual(saveFreeWriteThinking(2, "session-d", a), 2);
});

test("a move with no fault tag is saved with an empty fault; the thinking fix offer ignores it", () => {
  db.exec("DELETE FROM reasoning_events");
  const raw = analysis({ target_move: "", target_fault: "", target_quote: "", target_questions: [] });
  raw.issues[0].move = "what_follows";
  raw.issues[0].fault = "";
  const { a } = tidy(raw);
  assert.strictEqual(saveFreeWriteThinking(1, "s1", a), 1);
  const rows = getReasoningEvents(1);
  assert.strictEqual(rows[0].fault, "");
  const events = [1, 2, 3].map((n) => ({ fault: "", move: "what_follows", taskId: "t" + n }));
  assert.strictEqual(thinkingFixOffer(events), null);
});

test("Free write tags do not touch the ledger, the tries or the task faults", () => {
  db.exec("DELETE FROM reasoning_events");
  const before = [db.prepare("SELECT COUNT(*) AS n FROM events").get().n, db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n];
  saveFreeWriteThinking(1, "s1", tidy(analysis()).a);
  assert.deepStrictEqual([db.prepare("SELECT COUNT(*) AS n FROM events").get().n, db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n], before);
  assert.strictEqual(countEvents("task"), 0);
});

test("Reset all my data empties the Free write tags too", () => {
  db.exec("DELETE FROM reasoning_events");
  saveFreeWriteThinking(1, "s1", tidy(analysis()).a);
  assert.strictEqual(countEvents("free_write"), 2);
  resetUserData(1);
  assert.strictEqual(countEvents("free_write"), 0);
});

// ---- Your focus counts Free write ----

const ev = (source, taskId, fault) => ({ source, taskId, fault, move: "picture", skillId: "x", itemId: "y", quote: "q", date: "2026-10-01" });

test("recentFreeWrites: the newest checks that left tags, each once, at most RECENT_FREE_WRITES", () => {
  const events = [];
  for (let n = 1; n <= RECENT_FREE_WRITES + 2; n++) events.push(ev("free_write", "fw" + n, "vague_example"), ev("free_write", "fw" + n, "jump"));
  events.push(ev("task", "t1", "jump"));
  const ids = recentFreeWrites(events);
  assert.strictEqual(ids.length, RECENT_FREE_WRITES);
  assert.deepStrictEqual(ids, ["fw7", "fw6", "fw5", "fw4", "fw3"]);
});

// A curriculum and 6 tries (a focus needs 5), every one stopped by an idea point with no tagged fault in the events.
const { curriculum } = loadCurriculum();
function tries(n) {
  const skill = curriculum.skills.find((s) => s.id === "c1-example-comment");
  const idea = skill.checklist.find((c) => c.kind === "idea");
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    taskId: "task-" + (i + 1),
    skillId: skill.id,
    topic: "t",
    text: "Some text.",
    date: "2026-10-0" + ((i % 8) + 1) + "T10:00:00.000Z",
    passed: false,
    result: { verdicts: [{ id: idea.id, verdict: "not_yet", evidence: "Some text", reason: "x", fault: "", questions: [] }] },
  }));
}

test("a habit led by task faults and Free write faults together is named; neither alone reaches 3 tasks", () => {
  const attempts = tries(6);
  const taskOnly = [ev("task", "task-1", "vague_example"), ev("task", "task-2", "vague_example")];
  const freeOnly = [ev("free_write", "fw1", "vague_example"), ev("free_write", "fw2", "vague_example")];
  assert.strictEqual(focusView(curriculum, attempts, taskOnly, [], {}).habit.kind, "idea");
  assert.strictEqual(focusView(curriculum, attempts, freeOnly, [], {}).habit.kind, "idea");
  const both = focusView(curriculum, attempts, [...taskOnly, ...freeOnly], [], {});
  assert.strictEqual(both.habit.kind, "fault");
  assert.strictEqual(both.habit.fault, "vague_example");
});

test("the Free write evidence only names the habit: the count and the pairs are about task tries", () => {
  const attempts = tries(6);
  const events = [ev("free_write", "fw1", "restates_point"), ev("free_write", "fw2", "restates_point"), ev("free_write", "fw3", "restates_point")];
  const view = focusView(curriculum, attempts, events, [], {});
  assert.strictEqual(view.habit.fault, "restates_point");
  assert.strictEqual(view.stopped, 6);
  assert.strictEqual(view.of, 6);
  assert.deepStrictEqual(view.pairs, []);
  // With only five tries and no Free write there is a focus; with Free write events but no tries there is still none.
  assert.strictEqual(focusView(curriculum, [], events, [], {}), null);
});

test("only the newest Free write checks count; older ones do not make a habit", () => {
  const attempts = tries(6);
  const old = [ev("free_write", "old1", "jump"), ev("free_write", "old2", "jump"), ev("free_write", "old3", "jump")];
  const recent = Array.from({ length: RECENT_FREE_WRITES }, (_, n) => ev("free_write", "new" + n, "no_reason"));
  // jump is in 3 old checks but they are outside the newest five; no_reason is in five checks
  assert.strictEqual(leadingFault([...old, ...recent], new Set(recentFreeWrites([...old, ...recent]))), "no_reason");
  assert.strictEqual(focusView(curriculum, attempts, [...old, ...recent], [], {}).habit.fault, "no_reason");
});

test("a tie between a task fault and a Free write fault names no habit; a move with no fault tag counts for nothing", () => {
  const attempts = tries(6);
  const tie = [ev("task", "task-1", "jump"), ev("task", "task-2", "jump"), ev("task", "task-3", "jump"), ev("free_write", "fw1", "no_reason"), ev("free_write", "fw2", "no_reason"), ev("free_write", "fw3", "no_reason")];
  assert.strictEqual(focusView(curriculum, attempts, tie, [], {}).habit.kind, "idea");
  const noFault = [1, 2, 3].map((n) => ev("free_write", "fw" + n, ""));
  assert.strictEqual(focusView(curriculum, attempts, noFault, [], {}).habit.kind, "idea");
});

test("a Free write fault never changes the tries, the ledger or what is passed", () => {
  const attempts = tries(6);
  const copy = JSON.stringify(attempts);
  focusView(curriculum, attempts, [ev("free_write", "fw1", "jump")], [], {});
  assert.strictEqual(JSON.stringify(attempts), copy);
});
