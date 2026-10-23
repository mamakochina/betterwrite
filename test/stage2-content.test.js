// The curriculum content that stage 2 of both ladders got for Think first and Fix it together (COACH-SPREAD,
// slice 1), checked on the real files: examples on every idea item of the 7 skills, Think first only on the four
// skills that train a thinking move (not on summary nouns, punctuation or refer back), the model notes, and the Think
// first prompt of the contrast and add skills.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { loadCurriculum, checkCurriculum } = require("../curriculum");
const { thinkView, skillFaults, skillMoves } = require("../reasoning");
const { thinkSystem, thinkSchema, filledNotes, checkThinkAnswer } = require("../think-check");
const { coachModeFor, COACH_SKILLS } = require("../today");

const ROOT = path.join(__dirname, "..");
const levels = { C1: loadCurriculum(ROOT, "C1").curriculum, B2: loadCurriculum(ROOT, "B2").curriculum };
const skill = (level, id) => {
  const found = levels[level].skills.find((s) => s.id === id);
  assert.ok(found, id + " exists");
  return found;
};

// The 7 skills and their idea items (the owner's list).
const EXAMPLE_ITEMS = {
  C1: { "c1-summary-nouns": ["moves-forward"], "c1-contrast-linkers": ["contrast"], "c1-punctuation": ["point"] },
  B2: {
    "b2-add-contrast": ["relationship"],
    "b2-example": ["point", "specific-example", "shows"],
    "b2-cause-result": ["cause-result", "exact-result"],
    "b2-refer-back": ["moves-on"],
  },
};
const THINK_SKILLS = { C1: ["c1-cause-chain", "c1-example-comment", "c1-contrast-linkers"], B2: ["b2-add-contrast", "b2-example", "b2-cause-result"] };
const words = (text) => text.replace(/\*\*/g, "").split(/\s+/).filter(Boolean);

test("every idea item of the 7 skills has exactly two examples: at most 20 words, the job marked in at most 8 words, not on a task topic", () => {
  for (const level of ["C1", "B2"]) {
    const topics = levels[level].skills.flatMap((s) => s.topics).map((t) => t.toLowerCase());
    for (const [skillId, itemIds] of Object.entries(EXAMPLE_ITEMS[level])) {
      const s = skill(level, skillId);
      // Every idea item of the skill is on the list, so no idea item is left without examples.
      assert.deepStrictEqual(s.checklist.filter((i) => i.kind === "idea").map((i) => i.id), itemIds, skillId + ": the idea items");
      for (const id of itemIds) {
        const item = s.checklist.find((i) => i.id === id);
        assert.strictEqual(item.examples.length, 2, skillId + "/" + id);
        assert.ok(typeof item.exampleShape === "string" && words(item.exampleShape).length <= 20, skillId + "/" + id + ": a shape in plain words");
        for (const example of item.examples) {
          const where = skillId + "/" + id + ": " + example;
          assert.ok(words(example).length <= 20, "at most 20 words: " + where);
          const bold = [...example.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
          assert.ok(bold.length >= 1 && bold.every((b) => words(b).length >= 1 && words(b).length <= 8), "the job is marked, in at most 8 words: " + where);
          assert.strictEqual(topics.find((t) => example.toLowerCase().includes(t)), undefined, "not on a task topic: " + where);
          assert.ok(!/\bC1\b/.test(example), where);
        }
      }
    }
  }
});

test("Think first rows are on the four skills that train a thinking move, and not on summary nouns, punctuation or refer back", () => {
  for (const level of ["C1", "B2"]) {
    for (const s of levels[level].skills.filter((x) => x.stage === 2)) {
      const expected = THINK_SKILLS[level].includes(s.id);
      assert.strictEqual(Boolean(s.think), expected, s.id + ": think rows");
      assert.strictEqual(Boolean(s.model.thinking), expected, s.id + ": model thinking notes");
    }
  }
  for (const id of ["c1-summary-nouns", "c1-punctuation"]) assert.strictEqual(skill("C1", id).think, undefined);
  assert.strictEqual(skill("B2", "b2-refer-back").think, undefined);
});

test("the Think first rows: a question that says what to write, an example on another topic, B2 rows in plain words, the move of the row", () => {
  for (const level of ["C1", "B2"]) {
    const topics = levels[level].skills.flatMap((s) => s.topics).map((t) => t.toLowerCase());
    for (const id of THINK_SKILLS[level]) {
      const s = skill(level, id);
      const rows = s.think.rows;
      assert.ok(rows.length >= 2 && rows.length <= 4, id + ": 2 to 4 rows");
      const needed = rows.filter((r) => !r.optional).length;
      assert.ok(s.model.thinking.length >= needed && s.model.thinking.length <= rows.length, id + ": a model note for each row that is not optional");
      for (const row of rows) {
        assert.ok(/\?$/.test(row.ask) || /\?\s*\(optional\)$/.test(row.ask), id + "/" + row.id + ": the ask is a question: " + row.ask);
        assert.strictEqual(topics.find((t) => row.example.toLowerCase().includes(t)), undefined, id + "/" + row.id + ": the example is on a task topic");
        assert.ok(row.example.length < 100 && row.ask.length < 100, id + "/" + row.id + ": short");
      }
      // The model notes are one short note each, "Label: text".
      for (const note of s.model.thinking) assert.match(note, /^[A-Za-z' ()]+: .+/, id + ": " + note);
      // A row that carries a move names the move of one of the skill's items.
      for (const row of rows.filter((r) => r.move)) assert.ok(skillMoves(s).includes(row.move), id + "/" + row.id);
    }
  }
  // The new skills copy the shape of the pilots.
  const exampleRows = skill("B2", "b2-example").think.rows;
  assert.deepStrictEqual(exampleRows.map((r) => [r.id, Boolean(r.backToPoint), Boolean(r.needsChange)]), [["point", false, false], ["example", false, false], ["shows", false, true], ["link", true, false]]);
  const causeRows = skill("B2", "b2-cause-result").think.rows;
  assert.deepStrictEqual(causeRows.map((r) => [r.id, Boolean(r.needsChange), Boolean(r.optional)]), [["start", true, false], ["then1", true, false], ["then2", true, false], ["then3", true, true]]);
  assert.strictEqual(skill("B2", "b2-cause-result").think.arrow, "how exactly?");
  // The B2 rows are in plain words: no word of the C1 grammar terms.
  const { TERMS } = require("../reader-level");
  for (const id of THINK_SKILLS.B2) {
    const text = JSON.stringify(skill("B2", id).think) + JSON.stringify(skill("B2", id).model.thinking);
    for (const term of TERMS.C1) assert.doesNotMatch(text, new RegExp("\\b" + term + "\\b", "i"), id + ": " + term);
  }
});

test("the contrast and add skills carry their own relation, faults, tests and linking words", () => {
  const contrast = skill("C1", "c1-contrast-linkers").think;
  assert.deepStrictEqual([contrast.relation, contrast.faults], ["contrast", ["no_contrast", "repeat"]]);
  const add = skill("B2", "b2-add-contrast").think;
  assert.deepStrictEqual([add.relation, add.faults], ["add", ["no_link", "repeat"]]);
  const view = thinkView(skill("C1", "c1-contrast-linkers"));
  assert.deepStrictEqual(view.faults.map((f) => f.id), ["no_contrast", "repeat"]);
  assert.strictEqual(view.faults[0].plain, "These two notes do not go against each other. Say what goes the other way, or what limits the first one.");
  assert.deepStrictEqual(view.tests, [{ move: "other_side", name: "Other side", tests: contrast.tests }]);
  assert.deepStrictEqual(view.linking, [["However, ...", "That said, ...", "Even so, ..."]]);
  const addView = thinkView(skill("B2", "b2-add-contrast"));
  assert.strictEqual(addView.linking.length, 2, "an arrow for each pair of rows");
  assert.deepStrictEqual(addView.linking[1], addView.linking[0]);
  // The pilots and the other two new skills keep the tests and linking of their moves.
  assert.deepStrictEqual(thinkView(skill("C1", "c1-cause-chain")).linking[0], ["As a result, ...", "..., which means that ..."]);
  assert.deepStrictEqual(skillFaults(skill("B2", "b2-cause-result")).map((f) => f.id), ["jump", "repeat", "wrong_direction"]);
});

test("the Think first prompt of the contrast and add skills asks about the two sides, not about causes", () => {
  const contrastPrompt = thinkSystem(skill("C1", "c1-contrast-linkers"), { targetLevel: "C1" }, "C1");
  assert.match(contrastPrompt, /effect: "goes_against" if the second note goes against the first or limits it/);
  assert.match(contrastPrompt, /effect "adds_to" or "unrelated" means "no_contrast"/);
  assert.match(contrastPrompt, /- no_contrast: the second note does not go against the first or limit it/);
  assert.match(contrastPrompt, /- repeat: /);
  assert.doesNotMatch(contrastPrompt, /wrong_direction|a jump|more_likely|adds no new result/);
  assert.match(contrastPrompt, /Pull test \(Would a reader put 'but' between the two notes\?\)/);
  assert.doesNotMatch(contrastPrompt, /Fair test|Answer test/, "the tests of the skill, not the ones of an argument");
  const addPrompt = thinkSystem(skill("B2", "b2-add-contrast"), { targetLevel: "B2" }, "B2");
  assert.match(addPrompt, /moving from B1 to B2/);
  assert.match(addPrompt, /effect "unrelated" means "no_link"/);
  assert.match(addPrompt, /A new point on the same topic is clear/);
  assert.doesNotMatch(addPrompt, /\bC1\b|wrong_direction|more_likely|adds no new result|a jump/);
  // The schema: the effect values of a cause chain for the cause skills, the two sides for the others.
  assert.deepStrictEqual(thinkSchema(skill("C1", "c1-contrast-linkers")).properties.arrows.items.properties.effect.enum, ["goes_against", "adds_to", "unrelated"]);
  assert.deepStrictEqual(thinkSchema(skill("B2", "b2-cause-result")).properties.arrows.items.properties.effect.enum, ["more_likely", "less_likely", "unrelated"]);
  assert.deepStrictEqual(thinkSchema(skill("B2", "b2-add-contrast")).properties.arrows.items.properties.status.enum, ["clear", "no_link", "repeat"]);
  // The cause skills' prompt is the cause chain prompt with the skill's own rows (b2-cause-result).
  const cause = thinkSystem(skill("B2", "b2-cause-result"), { targetLevel: "B2" }, "B2");
  assert.match(cause, /effect: "more_likely" if the first note really makes the second more likely/);
  assert.match(cause, /For a jump, ask what happens/);
  assert.match(cause, /The B2 bar\./);
});

test("the Think first check reads a contrast plan: a fault of the skill is kept, a fault of another skill is dropped, ready needs the needed rows", () => {
  const s = skill("C1", "c1-contrast-linkers");
  const filled = filledNotes(s, ["Open offices help people talk.", "Open offices help people share ideas."]);
  const answer = {
    rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }],
    arrows: [{ from: 1, to: 2, new_in_second: "nothing new", effect: "adds_to", status: "no_contrast", questions: ["What goes against the idea that talking is easy?", "What do workers lose in an open room?"] }],
  };
  const result = checkThinkAnswer(answer, s, filled, { targetLevel: "C1" });
  assert.strictEqual(result.ready, false);
  assert.strictEqual(result.toFix, 1);
  assert.strictEqual(result.arrows[0].status, "no_contrast");
  assert.strictEqual(result.arrows[0].questions.length, 2);
  // A fault of a cause chain is not a fault of this skill: the arrow is dropped and the plan is not ready.
  const wrong = checkThinkAnswer({ ...answer, arrows: [{ ...answer.arrows[0], status: "jump" }] }, s, filled, { targetLevel: "C1" });
  assert.strictEqual(wrong.arrows.length, 0);
  assert.ok(wrong.problems.length > 0, "no arrow could be read");
  // Two clear notes are ready: the second row is the only row that is needed after the first.
  const clear = checkThinkAnswer({ ...answer, arrows: [{ ...answer.arrows[0], effect: "goes_against", status: "clear", questions: [] }] }, s, filled, { targetLevel: "C1" });
  assert.strictEqual(clear.ready, true);
  // The B2 add skill needs two of its three rows (the third is optional).
  const a = skill("B2", "b2-add-contrast");
  const two = checkThinkAnswer(
    { rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }], arrows: [{ from: 1, to: 2, new_in_second: "a new point", effect: "adds_to", status: "clear", questions: [] }] },
    a,
    filledNotes(a, ["Libraries give a quiet place to study.", "They are free, so anyone can use them."]),
    { targetLevel: "B2" }
  );
  assert.strictEqual(two.ready, true);
});

// The stages that have Fix it together so far (stage 1 stays on the normal feedback). Slices 2 to 4 add 3, 4 and 5.
const STAGES_WITH_COACH = [2, 3, 4, 5];
test("the coach switch: the pilots and stages 2 to 5 of both ladders; never stage 1", () => {
  for (const id of ["c1-cause-chain", "c1-example-comment", "b2-example", "c1-contrast-linkers", "c1-controlling-idea", "b2-pros-cons"]) assert.ok(COACH_SKILLS.includes(id), id);
  for (const level of ["C1", "B2"]) {
    for (const s of levels[level].skills) assert.strictEqual(coachModeFor(s.id), STAGES_WITH_COACH.includes(s.stage), s.id + " (stage " + s.stage + ")");
  }
});

test("the loader refuses broken Think first fields, in plain words", () => {
  const broken = (change) => {
    const copy = JSON.parse(JSON.stringify(levels.B2));
    change(copy.skills.find((s) => s.id === "b2-add-contrast"));
    return checkCurriculum(copy, "B2");
  };
  assert.deepStrictEqual(broken(() => {}), []);
  assert.match(broken((s) => (s.think.relation = "sideways")).join("\n"), /think "relation" should be one of cause, contrast, add/);
  assert.match(broken((s) => (s.think.faults = ["no_link", "made_up"])).join("\n"), /think fault "made_up" is not a fault in reasoning.js/);
  assert.match(broken((s) => (s.think.faults = [])).join("\n"), /think "faults" should be a list of fault ids/);
  assert.match(broken((s) => (s.think.tests = [{ name: "x" }])).join("\n"), /think "tests" should be a list of \{ name, ask \}/);
  assert.match(broken((s) => (s.think.linking = [["a"], ["b"], ["c"]])).join("\n"), /think "linking" should be one list of linking words for each arrow \(at most 2\)/);
  assert.match(broken((s) => (s.think.linking = [[]])).join("\n"), /think "linking"/);
  assert.match(broken((s) => (s.think.rows[1].move = "weigh")).join("\n"), /the move "weigh" is not the move of any checklist item of the skill/);
  assert.match(broken((s) => (s.think.rows[1].move = "nonsense")).join("\n"), /"move" "nonsense" is not a thinking move/);
  assert.match(broken((s) => (s.think.rows[0].example = "I love electric scooters.")).join("\n"), /the example is on a task topic \("electric scooters"\)/);
  assert.match(broken((s) => s.checklist.find((i) => i.id === "relationship").examples.push("A third **example**.")).join("\n"), /"examples" should list 2 short examples/);
  assert.match(broken((s) => (s.checklist.find((i) => i.id === "linker").examples = ["a **b**", "c **d**"])).join("\n"), /only an idea item has "examples"/);
});

test("the contrast items carry no thinking-fault tag: the task check never tags them 'unanswered' (it would feed the wrong habit to Your focus)", () => {
  const { faultsForItem } = require("../reasoning");
  const { buildTaskSystemPrompt } = require("../task-prompt");
  const { tidyTaskCheck } = require("../task-validate");
  for (const [level, id, itemId] of [["C1", "c1-contrast-linkers", "contrast"], ["B2", "b2-add-contrast", "relationship"]]) {
    const s = skill(level, id);
    const item = s.checklist.find((i) => i.id === itemId);
    assert.deepStrictEqual(item.faults, []);
    assert.deepStrictEqual(faultsForItem(item), []);
    const stage = levels[level].stages.find((st) => st.stage === s.stage);
    const prompt = buildTaskSystemPrompt(levels[level], s, stage, { targetLevel: level });
    assert.doesNotMatch(prompt, /Thinking faults \(for a not_yet idea item, pick the one that fits\)/, id + ": no fault block for a skill whose only idea item has none");
  }
  // Another skill with the same move keeps its tag list (concession: unanswered).
  assert.deepStrictEqual(faultsForItem(skill("C1", "c1-concession").checklist.find((i) => i.id === "concedes")).map((f) => f.id), ["unanswered"]);
  // The two plan-only faults are never offered to the task check.
  assert.ok(!/no_contrast|no_link/.test(buildTaskSystemPrompt(levels.C1, skill("C1", "c1-concession"), levels.C1.stages[0], { targetLevel: "C1" })));
  assert.strictEqual(typeof tidyTaskCheck, "function");
});
