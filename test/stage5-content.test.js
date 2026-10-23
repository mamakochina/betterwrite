// The curriculum content that stage 5 (short essay) of both ladders got for Think first and Fix it together (COACH-SPREAD,
// slice 4), checked on the real files: an essay plan on all six skills, examples and fault lists on every idea item, the
// parts and words of the coach, and the fault that fits the "what follows" items.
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
const { HABITS } = require("../focus");
const { buildTaskSystemPrompt } = require("../task-prompt");

const ROOT = path.join(__dirname, "..");
const levels = { C1: loadCurriculum(ROOT, "C1").curriculum, B2: loadCurriculum(ROOT, "B2").curriculum };
const skill = (level, id) => {
  const found = levels[level].skills.find((s) => s.id === id);
  assert.ok(found, id);
  return found;
};
const STAGE5 = { C1: ["c1-essay-introduction", "c1-essay-paragraphing", "c1-essay-conclusion"], B2: ["b2-essay-intro", "b2-essay-body", "b2-essay-conclusion"] };
const ROWS = {
  "c1-essay-introduction": ["context", "thesis", "signpost", "body1", "body2", "body3"],
  "c1-essay-paragraphing": ["position", "idea1", "support1", "idea2", "support2", "idea3"],
  "c1-essay-conclusion": ["position", "main1", "main2", "answer", "final"],
  "b2-essay-intro": ["context", "view", "reasons", "body1", "body2"],
  "b2-essay-body": ["view", "idea1", "support1", "idea2", "support2"],
  "b2-essay-conclusion": ["view", "point1", "point2", "conclusion"],
};
const words = (text) => text.replace(/\*\*/g, "").split(/\s+/).filter(Boolean);

test("stage 5: the coach and an essay plan on all six skills; an optional row is the last one", () => {
  for (const level of ["C1", "B2"]) {
    for (const id of STAGE5[level]) {
      const s = skill(level, id);
      assert.strictEqual(s.stage, 5);
      assert.ok(coachModeFor(id), id + ": Fix it together");
      assert.strictEqual(s.think.relation, "plan", id);
      assert.deepStrictEqual(s.think.rows.map((r) => r.id), ROWS[id], id + ": rows");
      const needed = s.think.rows.filter((r) => !r.optional).length;
      assert.strictEqual(s.model.thinking.length, needed, id + ": a model note for each row that is not optional");
      const firstOptional = s.think.rows.findIndex((r) => r.optional);
      if (firstOptional !== -1) assert.ok(s.think.rows.slice(firstOptional).every((r) => r.optional), id + ": optional rows come last, so the model notes line up");
      assert.strictEqual(s.think.linking.length, s.think.rows.length - 1, id + ": linking words for each arrow");
    }
  }
});

test("every idea item of the six skills has exactly two examples (at most 20 words, the job marked in at most 8), a shape and a fault list", () => {
  for (const level of ["C1", "B2"]) {
    const topics = levels[level].skills.flatMap((s) => s.topics).map((t) => t.toLowerCase());
    for (const id of STAGE5[level]) {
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

test("the essay plan rows: a question that says what to write, an example on another topic, a link for every row after the first, the item each row shows", () => {
  for (const level of ["C1", "B2"]) {
    const topics = levels[level].skills.flatMap((s) => s.topics).map((t) => t.toLowerCase());
    for (const id of STAGE5[level]) {
      const s = skill(level, id);
      const ideaIds = s.checklist.filter((i) => i.kind === "idea").map((i) => i.id);
      const shown = new Set();
      s.think.rows.forEach((row, k) => {
        assert.ok(/\?/.test(row.ask) || /\.$/.test(row.ask), id + "/" + row.id + ": the ask: " + row.ask);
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
  for (const id of STAGE5.B2) {
    const text = JSON.stringify(skill("B2", id).think) + JSON.stringify(skill("B2", id).model.thinking);
    for (const term of TERMS.C1) assert.doesNotMatch(text, new RegExp("\\b" + term + "\\b", "i"), id + ": " + term);
  }
});

test("the faults of each essay plan come from its links; the Think first prompt names the job of each step", () => {
  assert.deepStrictEqual(skillFaults(skill("C1", "c1-essay-introduction")).map((f) => f.id), ["no_answer", "repeat", "no_support", "off_plan"]);
  assert.deepStrictEqual(skillFaults(skill("C1", "c1-essay-conclusion")).map((f) => f.id), ["no_support", "repeat", "no_answer", "new_argument", "no_new_ending"]);
  for (const level of ["C1", "B2"]) {
    for (const id of STAGE5[level]) {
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
  assert.strictEqual(thinkView(skill("B2", "b2-essay-body")).faults.find((f) => f.id === "repeat").name, "Same idea again");
});

test("a last sentence that only says the start again is a fault the task check may name on the three 'what follows' items, with a habit for Your focus", () => {
  const items = [["C1", "c1-developed-argument", "conclusion"], ["C1", "c1-essay-conclusion", "final-thought"], ["B2", "b2-argue-opinion", "close"]];
  for (const [level, id, itemId] of items) {
    const s = skill(level, id);
    assert.deepStrictEqual(s.checklist.find((i) => i.id === itemId).faults, ["no_new_ending"], id + "/" + itemId);
    const stage = levels[level].stages.find((st) => st.stage === s.stage);
    assert.match(buildTaskSystemPrompt(levels[level], s, stage, { targetLevel: level }), new RegExp("- " + itemId + ": no_new_ending \\(Nothing new at the end\\)"), id);
  }
  assert.strictEqual(HABITS.no_new_ending.name, "End with something new, not your first sentence again");
  // The other "what follows" items have no fault that fits, so they carry no tag (an empty list, no wrong habit).
  assert.deepStrictEqual(skill("C1", "c1-essay-conclusion").checklist.find((i) => i.id === "no-new").faults, []);
  assert.deepStrictEqual(skill("B2", "b2-essay-conclusion").checklist.find((i) => i.id === "sums-up").faults, []);
});

test("the parts of every stage 5 idea item: plain words, a question that follows the rule, a kind the coach knows; the lead line words", () => {
  for (const level of ["C1", "B2"]) {
    for (const id of STAGE5[level]) {
      for (const item of skill(level, id).checklist.filter((i) => i.kind === "idea")) {
        const parts = ITEM_PARTS[id][item.id];
        assert.ok(parts && parts.length >= 1, id + "/" + item.id + ": parts");
        for (const part of parts) {
          assert.ok(part.name && part.called && part.kinds.length > 0, id + "/" + item.id);
          for (const kind of part.kinds) assert.ok(kind in ALL_FRAMES || kind === CUT, id + "/" + item.id + ": " + kind);
          assert.strictEqual(questionProblem(part.ask), "", id + "/" + item.id + ": " + part.ask);
          assert.ok(!asksForFact(part.ask) && part.ask.split(/\s+/).length <= 12, part.ask);
          if (part.kinds.includes(CUT)) assert.match(part.cut, /^(is not one of|mixes two ideas|brings a new argument)/, part.cut);
        }
        assert.ok(ITEM_WORDS[id + "/" + item.id], id + "/" + item.id + ": a name in the lead line");
        assert.doesNotMatch(ITEM_WORDS[id + "/" + item.id], /\b(reasons|steps|views|points|ideas)$/, "singular: 'Your X works'");
      }
    }
  }
});
