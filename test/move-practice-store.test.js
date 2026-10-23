// Tests for saving practice sets and my answers (move-practice-store.js). In-memory database. A set that
// is not mine is never returned, and a run can be rebuilt from the saved answers (move-practice.js).
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const store = require("../move-practice-store");
const mp = require("../move-practice");

db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");

const SET = {
  move: "so_what", source: "fixed",
  see: { examples: ["a **b**.", "c **d**."], pair: null },
  spot: [{ point: "P.", example: "E.", options: [{ text: "One.", kind: "move" }, { text: "Two.", kind: "repeat" }, { text: "Three.", kind: "general" }] }],
  finish: [{ point: "P1.", example: "E1." }], fix: [], write: [{ point: "P2.", example: "E2." }], hints: [],
};
const make = (userId, over = {}) => store.createSet(userId, { move: "so_what", skillId: "c1-example-comment", itemId: "comment", source: "fixed", set: SET, date: "2026-10-23T09:00:00.000Z", ...over });

test("a set is saved with its items and comes back as it was", () => {
  const id = make(1, { taskId: "t1", pointKey: "c-comment", source: "tailored" });
  const saved = store.getSet(1, id);
  assert.deepStrictEqual(saved.set, SET);
  assert.deepStrictEqual(
    { move: saved.move, skillId: saved.skillId, itemId: saved.itemId, taskId: saved.taskId, pointKey: saved.pointKey, source: saved.source, status: saved.status, finishedAt: saved.finishedAt },
    { move: "so_what", skillId: "c1-example-comment", itemId: "comment", taskId: "t1", pointKey: "c-comment", source: "tailored", status: "started", finishedAt: null }
  );
  assert.strictEqual(store.getSet(1, 999999), null);
});

test("a set that is not mine is never returned, listed or changed", () => {
  const id = make(1);
  assert.strictEqual(store.getSet(2, id), null);
  assert.ok(!store.listSets(2).some((s) => s.id === id));
  store.saveStatus(2, id, "ready");
  assert.strictEqual(store.getSet(1, id).status, "started", "another user cannot change my set");
  store.saveAnswer(1, id, { step: "spot", itemIndex: 0, easier: false, answer: "1", verdict: "right", line: "x" });
  assert.deepStrictEqual(store.getAnswers(2, id), []);
});

test("the sets are listed newest first, without their items", () => {
  const a = make(2, { date: "2026-10-20T09:00:00.000Z" });
  const b = make(2, { date: "2026-10-22T09:00:00.000Z" });
  const c = make(2, { date: "2026-10-21T09:00:00.000Z" });
  const listed = store.listSets(2).map((s) => s.id);
  assert.deepStrictEqual(listed.slice(0, 3), [b, c, a]);
  assert.ok(!("set" in store.listSets(2)[0]));
});

test("my answers are saved in order, with the verdict and the line the page showed", () => {
  const id = make(1);
  store.saveAnswer(1, id, { step: "spot", itemIndex: 0, easier: false, answer: "2", verdict: "wrong", line: "That says the point again.", date: "2026-10-23T09:01:00.000Z" });
  store.saveAnswer(1, id, { step: "finish", itemIndex: 0, easier: false, answer: "a book calms the mind", verdict: "right", line: "That works.", date: "2026-10-23T09:02:00.000Z" });
  store.saveAnswer(1, id, { step: "finish", itemIndex: 1, easier: true, answer: "3", verdict: "wrong", line: "x", question: "What changed for you?", date: "2026-10-23T09:03:00.000Z" });
  const answers = store.getAnswers(1, id);
  assert.deepStrictEqual(answers.map((a) => [a.step, a.itemIndex, a.easier, a.correct]), [["spot", 0, false, false], ["finish", 0, false, true], ["finish", 1, true, false]]);
  assert.strictEqual(answers[1].answer, "a book calms the mind");
  assert.strictEqual(answers[0].line, "That says the point again.");
  assert.deepStrictEqual(answers.map((a) => a.question), ["", "", "What changed for you?"], "the question the judge asked comes back after a reload");
  assert.deepStrictEqual(Object.keys(store.getAnswersBySet(1)).includes(String(id)), true);
  assert.strictEqual(store.getAnswersBySet(1)[id].length, 3);
});

test("a run is rebuilt from the saved answers: the server holds no run in memory", () => {
  const id = make(1);
  const answers = [["spot", true], ["finish", true], ["write", true]];
  for (const [step, correct] of answers) store.saveAnswer(1, id, { step, itemIndex: 0, easier: false, answer: "x", verdict: correct ? "right" : "wrong", line: "x" });
  const saved = store.getSet(1, id);
  const run = mp.replay(saved.set, store.getAnswers(1, id));
  assert.deepStrictEqual([run.step, run.ended, run.ready, run.rights], ["done", true, true, 2], "no fix items: Ready needs 2 right answers");
  store.saveStatus(1, id, mp.setStatus(run), "2026-10-23T09:10:00.000Z");
  assert.deepStrictEqual([store.getSet(1, id).status, store.getSet(1, id).finishedAt], ["ready", "2026-10-23T09:10:00.000Z"]);
  store.saveStatus(1, id, "started");
  assert.strictEqual(store.getSet(1, id).finishedAt, null, "a set that goes back to started has no finish date");
});

test("a coach point starts its practice once: the newest set for the point is found again", () => {
  assert.strictEqual(store.setForPoint(1, "task-x", "c-comment"), null);
  const first = make(1, { taskId: "task-x", pointKey: "c-comment" });
  assert.strictEqual(store.setForPoint(1, "task-x", "c-comment").id, first);
  const second = make(1, { taskId: "task-x", pointKey: "c-comment" });
  assert.strictEqual(store.setForPoint(1, "task-x", "c-comment").id, second);
  assert.strictEqual(store.setForPoint(2, "task-x", "c-comment"), null);
  assert.strictEqual(store.setForPoint(1, "task-x", "c-other"), null);
});
