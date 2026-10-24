// Tests for the reasoning ledger: counting thinking faults (reasoning-ledger.js, reasoning-store.js)
// and the fault tag on a task check (task-prompt.js, task-validate.js). No AI, in-memory database.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { loadCurriculum } = require("../curriculum");
const { pickTaskFaults, countByFault, countByMove, thinkingFixOffer, THINKING_FIX_MIN_TASKS } = require("../reasoning-ledger");
const { saveTaskFaults, getReasoningEvents } = require("../reasoning-store");
const { buildTaskSystemPrompt, buildTaskSchema } = require("../task-prompt");
const { tidyTaskCheck } = require("../task-validate");

const { curriculum } = loadCurriculum();
const chain = curriculum.skills.find((s) => s.id === "c1-cause-chain"); // chain (idea, chain), varied (language), logical (idea, chain)
const hedging = curriculum.skills.find((s) => s.id === "c1-hedging");
const stage = curriculum.stages[chain.stage - 1];

const verdict = (id, v, fault = "", evidence = "so shops want reviews") => ({ id, verdict: v, evidence, reason: "r", how_to_fix: "", example: "", fault, questions: [] });

test("pickTaskFaults: a fault on a not-yet item is picked, with the item's move", () => {
  const result = { verdicts: [verdict("chain", "not_yet", "jump"), verdict("varied", "met"), verdict("logical", "met")] };
  assert.deepStrictEqual(pickTaskFaults(result, chain), [{ itemId: "chain", move: "chain", fault: "jump", quote: "so shops want reviews" }]);
});

test("pickTaskFaults: met items, no fault and unknown faults add nothing; the same fault on the same item is saved once", () => {
  const result = {
    verdicts: [verdict("chain", "met", "jump"), verdict("varied", "not_yet", ""), verdict("logical", "not_yet", "made_up"), verdict("logical", "not_yet", "repeat"), verdict("logical", "not_yet", "repeat")],
  };
  assert.deepStrictEqual(pickTaskFaults(result, chain).map((f) => f.fault), ["repeat"]);
  assert.deepStrictEqual(pickTaskFaults(result, chain, [{ itemId: "logical", fault: "repeat" }]), [], "already saved for this task");
});

test("counts per fault and per move", () => {
  const events = [
    { fault: "jump", move: "chain", taskId: "a" },
    { fault: "jump", move: "chain", taskId: "b" },
    { fault: "vague_example", move: "picture", taskId: "c" },
  ];
  assert.deepStrictEqual(countByFault(events), { jump: 2, vague_example: 1 });
  assert.deepStrictEqual(countByMove(events), { chain: 2, picture: 1 });
});

test("thinkingFixOffer: a fault in 3 different tasks, the most events first; the same task three times is not enough", () => {
  assert.strictEqual(THINKING_FIX_MIN_TASKS, 3);
  const e = (fault, taskId, move = "chain") => ({ fault, move, taskId });
  assert.strictEqual(thinkingFixOffer([]), null);
  assert.strictEqual(thinkingFixOffer([e("jump", "a"), e("jump", "a"), e("jump", "a"), e("repeat", "a"), e("repeat", "b")]), null);
  const offer = thinkingFixOffer([e("jump", "a"), e("jump", "b"), e("jump", "c"), e("repeat", "a"), e("repeat", "b"), e("repeat", "c"), e("repeat", "d")]);
  assert.deepStrictEqual(offer, { fault: "repeat", move: "chain", events: 4, tasks: 4 });
});

test("saveTaskFaults: saved per task once, kept per user, read back", () => {
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");
  const result = { verdicts: [verdict("chain", "not_yet", "jump")] };
  assert.strictEqual(saveTaskFaults(1, "t1", chain, result), 1);
  assert.strictEqual(saveTaskFaults(1, "t1", chain, result), 0, "the same unfixed fault, the same task");
  assert.strictEqual(saveTaskFaults(1, "t2", chain, result), 1, "another task counts");
  assert.strictEqual(saveTaskFaults(2, "t1", chain, result), 1, "another user");
  const mine = getReasoningEvents(1);
  assert.deepStrictEqual(mine.map((x) => x.taskId), ["t1", "t2"]);
  assert.strictEqual(mine[0].skillId, "c1-cause-chain");
  assert.strictEqual(mine[0].source, "task");
});

test("the schema and prompt ask for a fault; the prompt lists the faults of each idea item", () => {
  const schema = buildTaskSchema(chain);
  assert.ok(schema.properties.verdicts.items.required.includes("fault"));
  assert.ok(schema.properties.verdicts.items.properties.fault.enum.includes("jump"));
  const system = buildTaskSystemPrompt(curriculum, chain, stage, undefined);
  assert.ok(/Thinking faults/.test(system) && /- chain: jump \(/.test(system));
  assert.ok(/INSIDE the learner's own steps/.test(system));
});

test("tidy: a fault is kept on a not-yet idea item only when its move can show it; otherwise dropped quietly", () => {
  const text = "Online reviews are important because people read them. So shops want reviews.";
  const run = (make) => {
    const answer = {
      verdicts: [verdict("chain", "not_yet", "jump", "So shops want reviews"), verdict("varied", "not_yet", "", "because"), verdict("logical", "met", "", "So shops"), verdict("accuracy", "met", "", "Online reviews")],
      on_topic: { verdict: "met", reason: "r" },
      other_issues: [],
      mistakes: [],
      c1_version: null,
    };
    make(answer);
    const notes = tidyTaskCheck(answer, text, undefined, chain);
    return { answer, notes };
  };
  const ok = run(() => {});
  assert.strictEqual(ok.answer.verdicts[0].fault, "jump");
  const wrongMove = run((a) => (a.verdicts[0].fault = "vague_example")); // a picture fault on a chain item
  assert.strictEqual(wrongMove.answer.verdicts[0].fault, "");
  assert.ok(wrongMove.notes.some((n) => /fault: dropped/.test(n)));
  const language = run((a) => (a.verdicts[1].fault = "jump")); // a language item
  assert.strictEqual(language.answer.verdicts[1].fault, "");
  const met = run((a) => (a.verdicts[2].fault = "jump")); // a met item
  assert.strictEqual(met.answer.verdicts[2].fault, "");
  const missing = run((a) => delete a.verdicts[0].fault); // no field at all is fine
  assert.strictEqual(missing.notes.some((n) => /fault/.test(n)), false);
});

test("a skill with no idea item with a move: an idea item without a move may use any fault", () => {
  // Every real idea item has a move since 22 Oct (S11), so the move is taken off a copy: an older or test skill.
  const noMove = { ...hedging, checklist: hedging.checklist.map(({ move, ...item }) => item) };
  const idea = noMove.checklist.find((i) => i.kind === "idea");
  assert.ok(idea && !idea.move);
  const answer = {
    verdicts: [{ id: idea.id, verdict: "not_yet", evidence: "Cities", reason: "r", how_to_fix: "", example: "", fault: "no_reason", questions: [] }],
    on_topic: { verdict: "met", reason: "r" },
    other_issues: [],
    mistakes: [],
    c1_version: null,
  };
  tidyTaskCheck(answer, "Cities are loud.", undefined, noMove);
  assert.strictEqual(answer.verdicts[0].fault, "no_reason");
  // With its move ("point"), only a fault of that move fits.
  const withMove = { ...answer, verdicts: [{ ...answer.verdicts[0], fault: "no_reason" }] };
  tidyTaskCheck(withMove, "Cities are loud.", undefined, hedging);
  assert.strictEqual(withMove.verdicts[0].fault, "");
});

test("tidy: a 'same thing again' fault on an item that allows exactly one other of them is read as that one (2026-10-24, real check)", () => {
  const essay = curriculum.skills.find((s) => s.id === "c1-essay-conclusion"); // final-thought allows only no_new_ending
  const text = "Cooking should be taught at school. That is why I believe that cooking should be taught at school.";
  const run = (fault) => {
    const answer = {
      verdicts: essay.checklist.map((item) => verdict(item.id, item.id === "final-thought" ? "not_yet" : "met", item.id === "final-thought" ? fault : "", "That is why I believe")),
      on_topic: { verdict: "met", reason: "r" },
      other_issues: [],
      mistakes: [],
      c1_version: null,
    };
    answer.verdicts.push(verdict("accuracy", "met", "", "Cooking should"));
    const notes = tidyTaskCheck(answer, text, undefined, essay);
    return { fault: answer.verdicts.find((v) => v.id === "final-thought").fault, notes };
  };
  const repeat = run("repeat");
  assert.strictEqual(repeat.fault, "no_new_ending");
  assert.ok(repeat.notes.some((n) => n.includes('"repeat" read as "no_new_ending"')));
  assert.strictEqual(run("restates_point").fault, "no_new_ending");
  assert.strictEqual(run("no_new_ending").fault, "no_new_ending");
  assert.strictEqual(run("jump").fault, "", "a fault that is not 'the same again' is still dropped");
  // A chain step that only says the point again is the chain's own "same thing again": repeat.
  const chainText = "Online reviews are important because people read them. So shops want reviews.";
  const answer = { verdicts: [verdict("chain", "not_yet", "restates_point", "So shops want reviews"), verdict("varied", "met", "", "because"), verdict("logical", "met", "", "So shops"), verdict("accuracy", "met", "", "Online reviews")], on_topic: { verdict: "met", reason: "r" }, other_issues: [], mistakes: [], c1_version: null };
  tidyTaskCheck(answer, chainText, undefined, chain);
  assert.strictEqual(answer.verdicts[0].fault, "repeat");
});
