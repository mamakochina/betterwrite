// Tests for the C1 level check rules (level-check.js): pure code, no database, no AI.
const test = require("node:test");
const assert = require("node:assert");
const { nextQuestion, levelTask, levelHistory } = require("../level-check");
const { loadCurriculum } = require("../curriculum");
const { BANDS } = require("../config");

const QUESTIONS = ["Q1?", "Q2?", "Q3?"];
const at = (day) => new Date(2026, 9, day, 9).toISOString();

test("the first level check gets the first question", () => {
  assert.strictEqual(nextQuestion(QUESTIONS, []), "Q1?");
});

test("questions I have answered come after the new ones", () => {
  assert.strictEqual(nextQuestion(QUESTIONS, [{ question: "Q1?", date: at(1) }]), "Q2?");
  assert.strictEqual(nextQuestion(QUESTIONS, [{ question: "Q2?", date: at(1) }, { question: "Q1?", date: at(2) }]), "Q3?");
});

test("when every question is answered, the one answered longest ago comes back", () => {
  const checks = [
    { question: "Q2?", date: at(1) },
    { question: "Q1?", date: at(2) },
    { question: "Q3?", date: at(3) },
    { question: "Q2?", date: at(4) },
  ];
  assert.strictEqual(nextQuestion(QUESTIONS, checks), "Q1?");
});

test("the task text has the question in it", () => {
  const { curriculum } = loadCurriculum();
  const question = curriculum.levelCheck.questions[0];
  assert.ok(levelTask(curriculum, question).includes(question));
  assert.ok(!levelTask(curriculum, question).includes("{topic}"));
});

test("band history: the placement band and the level checks, oldest first, with their place on the scale", () => {
  const placement = { status: "done", date: at(1), result: { band: "solid B2" } };
  const history = levelHistory(placement, [
    { band: "low C1", date: at(9) },
    { band: "high B2", date: at(5) },
  ]);
  assert.deepStrictEqual(history.map((h) => [h.band, h.kind]), [
    ["solid B2", "placement"],
    ["high B2", "level_check"],
    ["low C1", "level_check"],
  ]);
  assert.strictEqual(history[2].level, BANDS.indexOf("low C1"));
});

test("a skipped placement has no band", () => {
  assert.deepStrictEqual(levelHistory({ status: "skipped", date: at(1), result: null }, []), []);
  assert.deepStrictEqual(levelHistory(null, []), []);
});
