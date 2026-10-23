// The fair bar (23 Oct): the Today task check passes an item at the LOWEST band of the level, and the help
// that is shown is one small step above the learner. Prompts and curriculum text only: the AI is not called
// here (the real-AI proof is `npm run test-tasks -- example-comment`).
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { loadCurriculum, loadLevels } = require("../curriculum");
const { buildTaskSystemPrompt, buildC1SystemPrompt } = require("../task-prompt");
const { thinkSystem } = require("../think-check");
const { makeRoot } = require("./helpers/b2-fixture");
const fs = require("node:fs");

const { curriculum } = loadCurriculum();
const EXAMPLE = curriculum.skills.find((s) => s.id === "c1-example-comment");
const stageOf = (skill) => curriculum.stages.find((s) => s.stage === skill.stage);
const fast = buildTaskSystemPrompt(curriculum, EXAMPLE, stageOf(EXAMPLE), { targetLevel: "C1" });
const version = buildC1SystemPrompt(curriculum, EXAMPLE, stageOf(EXAMPLE), { targetLevel: "C1" });

test("the verdict bar is the lowest band: 'when in doubt, not_yet' is gone", () => {
  assert.ok(!fast.includes("When in doubt"), "the strict tie-break is gone");
  assert.ok(!fast.includes("must be earned"));
  assert.match(fast, /"met" when a C1 examiner would give the item a pass: the lowest C1 band is enough \(low, solid and high C1 all pass\)/);
  assert.match(fast, /Judge each item at its minimum, never by what a stronger writer would add/);
  assert.match(fast, /"not_yet" only when the move is missing, broken or clearly below C1/);
  assert.match(fast, /When the move is there and a reader understands it, it is "met", even if it could be sharper/);
  // Hard rule 6 has the same calibration and keeps the line that weak writing is never passed to be kind.
  assert.match(fast, /6\. Be honest, and judge at the lowest C1 band\./);
  assert.match(fast, /Do not pass weak writing to be kind, and do not fail good writing for being simple, or less sharp than a stronger writer's/);
});

test("idea items: meaning the reader did not have is not a repeat; only the same idea again is; the whole text is read", () => {
  assert.match(fast, /a meaning the reader did not have before \(a more exact lesson, what changed for a person, a reason\)/);
  assert.match(fast, /A sentence that adds such meaning is not a repeat, even without 'because'/);
  assert.match(fast, /Only a sentence that says the same idea again, with no new meaning, is "not_yet"/);
  assert.match(fast, /Read the whole writing for an idea item: what the item needs may come in any later sentence/);
});

test("the hidden answer is the learner's own sentence plus the smallest change, in plain words (B2 words for C1)", () => {
  assert.match(fast, /ONE sentence, the learner's OWN sentence with the smallest change that makes this item met \(when the item is about a link between two of their sentences, change only the one that needs it\)\. Keep their words: add or replace at most 12 words, and only in plain words a B2 learner knows \(no rare or showy words\)/);
  assert.match(fast, /Only when the part is missing entirely \(for example nothing after the example comments on it\): ONE new sentence of at most 20 plain words/);
  assert.ok(!fast.includes("at most 35 words"), "the showcase size is gone");
  assert.ok(!fast.includes("natural C1 English, honest"));
  // The example of "answer, then questions" in the prompt follows the same size (a new sentence of at most 20 words).
  const example = fast.match(/Answer: '([^']+)' Questions:/)[1];
  assert.ok(example.split(/\s+/).length <= 20, example);
});

test("the C1 version keeps the learner's words and adds only words a B2 learner can learn; one optional change after a pass", () => {
  assert.match(version, /Keep their ideas, their topic, their own words and roughly their length/);
  assert.match(version, /Add a new word only when the skill or the level needs it, and only a word a B2 learner can learn: no rare, literary or showy words/);
  assert.match(version, /When the check says every point is "met", the writing already passes: change only what is wrong, and you may add at most ONE change that shows the skill's stronger move \(for example a reason with 'because' after a comment\); that change has adds_idea true and its "why" starts with "Optional:"/);
  assert.match(version, /adds_idea: for every change, true when it adds an idea the learner never wrote \(the check said a thought was missing and you wrote it, or it is the one optional change above\)/);
});

test("B2 gets the same bar at its own level: low B2 passes, and the help is in plain B1 words; no C1 anywhere", () => {
  const root = makeRoot();
  try {
    const b2 = loadLevels(root).B2.curriculum;
    const skill = b2.skills[0];
    const stage = b2.stages[0];
    const b2Fast = buildTaskSystemPrompt(b2, skill, stage, { targetLevel: "B2" });
    const b2Version = buildC1SystemPrompt(b2, skill, stage, { targetLevel: "B2" });
    assert.match(b2Fast, /the lowest B2 band is enough \(low, solid and high B2 all pass\)/);
    assert.match(b2Fast, /plain words a B1 learner knows/);
    assert.match(b2Fast, /6\. Be honest, and judge at the lowest B2 band\./);
    assert.match(b2Version, /only a word a B1 learner can learn/);
    assert.ok(!b2Fast.includes("C1") && !b2Version.includes("C1"), "no C1 in a B2 prompt");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("c1-example-comment: a more exact lesson with no 'because' is met; only the same point again, or no comment, is not yet", () => {
  const comment = EXAMPLE.checklist.find((i) => i.id === "comment");
  assert.match(comment.text, /a sentence says what the example shows for the first point, in words that add something the first sentence did not say: a more exact lesson, what changed for the person, or a reason/);
  assert.match(comment.text, /'because' or 'once' makes it stronger but is not required, so a more exact lesson with no 'because' is met/);
  // One comment is enough: a later sentence that only repeats the point (a weak ending) is not a missing comment.
  // The live check flipped on this (23 Oct): it took the last, repeating sentence as THE comment.
  assert.match(comment.text, /Look at every sentence after the example: one such comment is enough, even when a later sentence \(often the last\) only repeats the first point, because a weak ending is not a missing comment/);
  assert.match(comment.text, /not_yet only when every sentence after the example just says the first point again with no new meaning/);
  assert.match(comment.text, /or when nothing after the example comments on it/);
  assert.ok(!/AND why or how/.test(comment.text), "the 'and why' is no longer demanded");
  // What was kept: the questions line, the move, the examples and their shape.
  assert.match(comment.text, /Questions for this item ask what the example proves for the point and why, never for more detail about the example\./);
  assert.strictEqual(comment.move, "so_what");
  assert.strictEqual(comment.examples.length, 2);
  assert.ok(comment.exampleShape);
});

test("c1-example-comment: a fact the writer noticed at a real moment is a picturable example, not a general fact", () => {
  const example = EXAMPLE.checklist.find((i) => i.id === "specific-example");
  assert.match(example.text, /What the writer noticed may itself be a general fact/);
  assert.match(example.text, /is met \(the writer, a place, a time and what they noticed\)/);
  assert.match(example.text, /do not call it a general fact/);
  // The other parts of the item are as they were.
  assert.match(example.text, /Met does not need every detail: one person \(named or typical\) in a place or moment a reader can picture/);
  assert.match(example.text, /Never ask for a real name, number or date they would have to know or look up\./);
});

test("Think first: 'Ready' means the plan passes at the lowest band, and a comment that adds meaning is not a repeat", () => {
  const system = thinkSystem(EXAMPLE, { targetLevel: "C1" });
  // The bar is the skill's own item text, so it follows the new comment rule.
  assert.ok(system.includes("- Say what it proves, and why: " + EXAMPLE.checklist.find((i) => i.id === "comment").text));
  assert.match(system, /The examiner passes at the lowest C1 band \(low, solid and high C1 all pass\) and judges each point at its minimum/);
  assert.match(system, /A step that is there and that a reader understands is "clear", even if it could be sharper/);
  assert.match(system, /restates_point: the second note says the point again in other words and adds no new meaning \(no more exact lesson, no change for a person, no reason\)/);
  assert.ok(!system.includes("with no reason why or how"), "the old strict meaning is gone");
  assert.match(system, /One person \(the writer, or a typical person\) in a place or at a moment, doing or noticing something, is enough/);
});
