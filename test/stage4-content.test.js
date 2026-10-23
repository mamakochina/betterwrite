// The curriculum content that stage 4 (full paragraph) of both ladders got for Think first and Fix it together
// (COACH-SPREAD, slice 3), checked on the real files: Think first plans on the four skills that train thinking moves, none
// on the two formal-style skills (wording skills: Fix it together only), examples and fault lists on every idea item, the
// parts and words of the coach.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { loadCurriculum } = require("../curriculum");
const { thinkView, skillFaults, PLAN_LINKS, isPlanLink } = require("../reasoning");
const { thinkSystem, thinkSchema } = require("../think-check");
const { coachModeFor } = require("../today");
const { TERMS } = require("../reader-level");
const { ITEM_PARTS, ITEM_WORDS, ALL_FRAMES, CUT } = require("../coach");
const { questionProblem, asksForFact } = require("../think-questions");

const ROOT = path.join(__dirname, "..");
const levels = { C1: loadCurriculum(ROOT, "C1").curriculum, B2: loadCurriculum(ROOT, "B2").curriculum };
const skill = (level, id) => {
  const found = levels[level].skills.find((s) => s.id === id);
  assert.ok(found, id);
  return found;
};
const STAGE4 = { C1: ["c1-developed-argument", "c1-formal-register", "c1-weigh-and-judge"], B2: ["b2-argue-opinion", "b2-other-view", "b2-formal-style"] };
const WORDING = ["c1-formal-register", "b2-formal-style"];
const ROWS = {
  "c1-developed-argument": ["position", "reason1", "reason2", "objection", "answer", "ending"],
  "c1-weigh-and-judge": ["viewA", "viewB", "compare", "judge"],
  "b2-argue-opinion": ["position", "reason1", "reason2", "example", "close"],
  "b2-other-view": ["position", "otherview", "answer"],
};
const words = (text) => text.replace(/\*\*/g, "").split(/\s+/).filter(Boolean);

test("stage 4: the coach is on for all six skills; Think first has a plan on four, none on the two formal-style skills", () => {
  for (const level of ["C1", "B2"]) {
    for (const id of STAGE4[level]) {
      const s = skill(level, id);
      assert.strictEqual(s.stage, 4);
      assert.ok(coachModeFor(id), id + ": Fix it together");
      if (WORDING.includes(id)) {
        assert.strictEqual(s.think, undefined, id + ": no Think first (a wording skill)");
        assert.strictEqual(s.model.thinking, undefined, id);
        continue;
      }
      assert.strictEqual(s.think.relation, "plan", id);
      assert.deepStrictEqual(s.think.rows.map((r) => r.id), ROWS[id], id + ": rows");
      assert.strictEqual(s.model.thinking.length, s.think.rows.length, id + ": a model note for each row");
      assert.strictEqual(s.think.linking.length, s.think.rows.length - 1, id + ": linking words for each arrow");
    }
  }
});

test("every idea item of the six skills has exactly two examples (at most 20 words, the job marked in at most 8), a shape and a fault list", () => {
  for (const level of ["C1", "B2"]) {
    const topics = levels[level].skills.flatMap((s) => s.topics).map((t) => t.toLowerCase());
    for (const id of STAGE4[level]) {
      for (const item of skill(level, id).checklist) {
        if (item.kind !== "idea") {
          assert.strictEqual(item.examples, undefined, id + "/" + item.id + ": a language item has none");
          continue;
        }
        assert.strictEqual(item.examples.length, 2, id + "/" + item.id);
        assert.ok(typeof item.exampleShape === "string" && words(item.exampleShape).length <= 20, id + "/" + item.id + ": the shape");
        assert.ok(Array.isArray(item.faults), id + "/" + item.id + ": the faults were looked at");
        for (const example of item.examples) {
          assert.ok(words(example).length <= 20, "at most 20 words: " + example);
          const bold = [...example.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
          assert.ok(bold.length >= 1 && bold.every((b) => words(b).length <= 8), "the job is marked, in at most 8 words: " + example);
          assert.strictEqual(topics.find((t) => example.toLowerCase().includes(t)), undefined, "not on a task topic: " + example);
          assert.doesNotMatch(example, /\bC1\b|\bB2\b/);
        }
      }
    }
  }
});

test("the plan rows: a question that says what to write, an example on another topic, a link for every row after the first, the item each row shows", () => {
  for (const level of ["C1", "B2"]) {
    const topics = levels[level].skills.flatMap((s) => s.topics).map((t) => t.toLowerCase());
    for (const id of STAGE4[level].filter((x) => !WORDING.includes(x))) {
      const s = skill(level, id);
      const ideaIds = s.checklist.filter((i) => i.kind === "idea").map((i) => i.id);
      const shown = new Set();
      s.think.rows.forEach((row, k) => {
        assert.ok(/\?$/.test(row.ask) || /\.$/.test(row.ask), id + "/" + row.id + ": the ask: " + row.ask);
        assert.ok(row.ask.length < 100 && row.example.length < 100, id + "/" + row.id + ": short");
        assert.strictEqual(topics.find((t) => row.example.toLowerCase().includes(t)), undefined, id + "/" + row.id + ": the example is on a task topic");
        if (k === 0) assert.strictEqual(row.link, undefined, id + ": the first row has no link");
        else assert.ok(isPlanLink(row.link), id + "/" + row.id + ": link " + row.link);
        if (row.item) for (const itemId of [].concat(row.item)) { assert.ok(ideaIds.includes(itemId), id + "/" + row.id + ": item " + itemId); shown.add(itemId); }
      });
      assert.deepStrictEqual([...shown].sort(), [...ideaIds].sort(), id + ": every idea item has a row");
      for (const note of s.model.thinking) assert.match(note, /^[A-Za-z' ()]+: .+/, id + ": " + note);
    }
  }
  for (const id of ["b2-argue-opinion", "b2-other-view"]) {
    const text = JSON.stringify(skill("B2", id).think) + JSON.stringify(skill("B2", id).model.thinking);
    for (const term of TERMS.C1) assert.doesNotMatch(text, new RegExp("\\b" + term + "\\b", "i"), id + ": " + term);
  }
});

test("the faults of each plan come from its links, and the fault lists of the items keep a wrong habit out of Your focus", () => {
  assert.deepStrictEqual(skillFaults(skill("C1", "c1-developed-argument")).map((f) => f.id), ["no_support", "repeat", "no_contrast", "unanswered", "no_new_ending", "new_argument"]);
  assert.deepStrictEqual(skillFaults(skill("C1", "c1-weigh-and-judge")).map((f) => f.id), ["no_contrast", "repeat", "no_comparison", "no_decision"]);
  assert.deepStrictEqual(skillFaults(skill("B2", "b2-argue-opinion")).map((f) => f.id), ["no_support", "repeat", "vague_example", "no_answer", "new_argument"]);
  // The conclusion item of the developed argument has no fault tag (its move has no fault in the task check): the prompt has no empty line for it.
  const { buildTaskSystemPrompt } = require("../task-prompt");
  const prompt = buildTaskSystemPrompt(levels.C1, skill("C1", "c1-developed-argument"), levels.C1.stages[3], { targetLevel: "C1" });
  assert.doesNotMatch(prompt, /- conclusion: *\n/);
  assert.match(prompt, /- two-reasons: no_reason \(No reason\), vague_example \(Too general\)/);
  const view = thinkView(skill("C1", "c1-developed-argument"));
  assert.strictEqual(view.faults.find((f) => f.id === "no_new_ending").plain, "Nothing new happens here. Say what follows from your plan: an effect, a recommendation or a wider view.");
});

test("the Think first prompt of a stage 4 plan: the job of each step and the faults that fit it", () => {
  for (const level of ["C1", "B2"]) {
    for (const id of STAGE4[level].filter((x) => !WORDING.includes(x))) {
      const s = skill(level, id);
      const prompt = thinkSystem(s, { targetLevel: level }, level);
      for (const row of s.think.rows.slice(1)) {
        const link = PLAN_LINKS[row.link];
        assert.ok(prompt.includes("- [" + row.label + "]: the note " + link.job + ". Faults that can fit this step: " + link.faults.join(", ") + "."), id + "/" + row.id);
      }
      assert.doesNotMatch(prompt, level === "B2" ? /\bC1\b/ : /\bB2 examiner\b/);
      assert.deepStrictEqual(thinkSchema(s).properties.arrows.items.properties.status.enum, ["clear", ...skillFaults(s).map((f) => f.id)]);
    }
  }
});

test("the parts of every stage 4 idea item: plain words, a question that follows the rule, a kind the coach knows; the lead line words", () => {
  for (const level of ["C1", "B2"]) {
    for (const id of STAGE4[level]) {
      for (const item of skill(level, id).checklist.filter((i) => i.kind === "idea")) {
        const parts = ITEM_PARTS[id][item.id];
        assert.ok(parts && parts.length >= 1, id + "/" + item.id + ": parts");
        for (const part of parts) {
          assert.ok(part.name && part.called && part.kinds.length > 0, id + "/" + item.id);
          for (const kind of part.kinds) assert.ok(kind in ALL_FRAMES || kind === CUT, id + "/" + item.id + ": " + kind);
          assert.strictEqual(questionProblem(part.ask), "", id + "/" + item.id + ": " + part.ask);
          assert.ok(!asksForFact(part.ask) && part.ask.split(/\s+/).length <= 12, part.ask);
        }
        assert.ok(ITEM_WORDS[id + "/" + item.id], id + "/" + item.id + ": a name in the lead line");
        assert.doesNotMatch(ITEM_WORDS[id + "/" + item.id], /s$/, "singular: 'Your X works'");
      }
    }
  }
});
