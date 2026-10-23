// The curriculum content that stage 3 (short paragraph) of both ladders got for Think first and Fix it together
// (COACH-SPREAD, slice 2), checked on the real files: examples on every idea item, Think first plans, the model notes, the
// links of the plan rows and the Think first prompt.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { loadCurriculum, checkCurriculum } = require("../curriculum");
const { thinkView, skillFaults, PLAN_LINKS, isPlanLink } = require("../reasoning");
const { thinkSystem, thinkSchema, filledNotes, checkThinkAnswer } = require("../think-check");
const { coachModeFor } = require("../today");
const { TERMS } = require("../reader-level");

const ROOT = path.join(__dirname, "..");
const levels = { C1: loadCurriculum(ROOT, "C1").curriculum, B2: loadCurriculum(ROOT, "B2").curriculum };
const skill = (level, id) => {
  const found = levels[level].skills.find((s) => s.id === id);
  assert.ok(found, id);
  return found;
};
const STAGE3 = { C1: ["c1-controlling-idea", "c1-counterargument", "c1-problem-solution", "c1-abstract-idea"], B2: ["b2-main-idea", "b2-pros-cons", "b2-problem-solution"] };
const ROWS = {
  "c1-controlling-idea": ["point", "support1", "support2"],
  "c1-counterargument": ["other", "reason", "answer"],
  "c1-problem-solution": ["problem", "cause", "solution", "evaluation"],
  "c1-abstract-idea": ["define", "differs", "case", "point"],
  "b2-main-idea": ["idea", "support1", "support2"],
  "b2-pros-cons": ["advantage", "disadvantage", "judgement"],
  "b2-problem-solution": ["problem", "cause", "solution", "result"],
};
const words = (text) => text.replace(/\*\*/g, "").split(/\s+/).filter(Boolean);

test("stage 3: the coach is on for all seven skills and Think first has a plan on each", () => {
  for (const level of ["C1", "B2"]) {
    for (const id of STAGE3[level]) {
      const s = skill(level, id);
      assert.strictEqual(s.stage, 3);
      assert.ok(coachModeFor(id), id + ": Fix it together");
      assert.strictEqual(s.think.relation, "plan", id);
      assert.deepStrictEqual(s.think.rows.map((r) => r.id), ROWS[id], id + ": rows");
      assert.strictEqual(s.model.thinking.length, s.think.rows.length, id + ": a model note for each row");
      assert.strictEqual(s.think.linking.length, s.think.rows.length - 1, id + ": linking words for each arrow");
    }
  }
});

test("every idea item of the seven skills has exactly two examples (at most 20 words, the job marked in at most 8), a shape, and a fault list", () => {
  for (const level of ["C1", "B2"]) {
    const topics = levels[level].skills.flatMap((s) => s.topics).map((t) => t.toLowerCase());
    for (const id of STAGE3[level]) {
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

test("the plan rows: a plain question that says what to write, an example on another topic, a link for every row after the first, and the item each row shows", () => {
  for (const level of ["C1", "B2"]) {
    const topics = levels[level].skills.flatMap((s) => s.topics).map((t) => t.toLowerCase());
    for (const id of STAGE3[level]) {
      const s = skill(level, id);
      const ideaIds = s.checklist.filter((i) => i.kind === "idea").map((i) => i.id);
      const shown = new Set();
      s.think.rows.forEach((row, k) => {
        assert.ok(/\?$/.test(row.ask) || /\?\s*\(optional\)$/.test(row.ask) || /\.$/.test(row.ask), id + "/" + row.id + ": the ask: " + row.ask);
        assert.ok(row.ask.length < 100 && row.example.length < 100, id + "/" + row.id + ": short");
        assert.strictEqual(topics.find((t) => row.example.toLowerCase().includes(t)), undefined, id + "/" + row.id + ": the example is on a task topic");
        if (k === 0) assert.strictEqual(row.link, undefined, id + ": the first row has no link");
        else assert.ok(isPlanLink(row.link), id + "/" + row.id + ": link " + row.link);
        if (row.item) for (const itemId of [].concat(row.item)) { assert.ok(ideaIds.includes(itemId), id + "/" + row.id + ": item " + itemId); shown.add(itemId); }
      });
      // Every idea item has a model note to show ("See the move").
      assert.deepStrictEqual([...shown].sort(), [...ideaIds].sort(), id + ": every idea item has a row");
      for (const note of s.model.thinking) assert.match(note, /^[A-Za-z' ()]+: .+/, id + ": " + note);
    }
  }
  // The B2 plans are in plain words.
  for (const id of STAGE3.B2) {
    const text = JSON.stringify(skill("B2", id).think) + JSON.stringify(skill("B2", id).model.thinking);
    for (const term of TERMS.C1) assert.doesNotMatch(text, new RegExp("\\b" + term + "\\b", "i"), id + ": " + term);
  }
});

test("the links of a plan: each has a job and faults the check may name; a plan skill's faults come from its links", () => {
  for (const [name, link] of Object.entries(PLAN_LINKS)) {
    assert.ok(link.job.length > 20 && link.faults.length >= 1, name);
  }
  assert.deepStrictEqual(skillFaults(skill("C1", "c1-counterargument")).map((f) => f.id), ["no_support", "repeat", "unanswered"]);
  assert.deepStrictEqual(skillFaults(skill("C1", "c1-problem-solution")).map((f) => f.id), ["no_reason", "repeat", "no_fit", "no_evaluation"]);
  assert.deepStrictEqual(skillFaults(skill("B2", "b2-problem-solution")).map((f) => f.id), ["no_reason", "repeat", "no_fit", "jump", "wrong_direction"]);
  const view = thinkView(skill("C1", "c1-abstract-idea"));
  assert.deepStrictEqual(view.rows.map((r) => r.id), ["define", "differs", "case", "point"]);
  assert.strictEqual(view.faults.find((f) => f.id === "no_difference").plain, "This does not say how the idea is different from the similar one. Say what is different, and why.");
  assert.strictEqual(view.arrow, "does it fit?");
});

test("the Think first prompt of a plan: the job of each step and the faults that fit it; the schema's effect values", () => {
  for (const level of ["C1", "B2"]) {
    for (const id of STAGE3[level]) {
      const s = skill(level, id);
      const prompt = thinkSystem(s, { targetLevel: level }, level);
      for (const row of s.think.rows.slice(1)) {
        const link = PLAN_LINKS[row.link];
        assert.ok(prompt.includes("- [" + row.label + "]: the note " + link.job + ". Faults that can fit this step: " + link.faults.join(", ") + "."), id + "/" + row.id);
      }
      assert.match(prompt, new RegExp("The " + level + " bar\\."));
      assert.doesNotMatch(prompt, level === "B2" ? /\bC1\b/ : /\bB2 examiner\b/);
      assert.deepStrictEqual(thinkSchema(s).properties.arrows.items.properties.effect.enum, ["does_its_job", "repeats", "other_job"]);
      assert.deepStrictEqual(thinkSchema(s).properties.arrows.items.properties.status.enum, ["clear", ...skillFaults(s).map((f) => f.id)]);
    }
  }
  // Only the problem-solution plans tell the model how to ask about a jump.
  assert.match(thinkSystem(skill("B2", "b2-problem-solution"), { targetLevel: "B2" }, "B2"), /For a jump \(in the steps of how a solution would help\)/);
  assert.doesNotMatch(thinkSystem(skill("C1", "c1-counterargument"), { targetLevel: "C1" }, "C1"), /For a jump/);
});

test("the Think first check reads a plan: a fault of the skill is kept, a fault of another skill is dropped, ready needs the needed rows", () => {
  const s = skill("C1", "c1-problem-solution");
  const filled = filledNotes(s, ["Nurses cannot get home safely.", "Buses stop at midnight.", "Run a cheap minibus after midnight.", "It needs the hospital to pay."]);
  const answer = (statuses) => ({
    rows: [1, 2, 3, 4].map((n) => ({ n, verdict: "ok", reason: "" })),
    arrows: statuses.map((status, i) => ({ from: i + 1, to: i + 2, new_in_second: "a thing", effect: status === "clear" ? "does_its_job" : "other_job", status, questions: status === "clear" ? [] : ["What would the minibus change about midnight buses?"] })),
  });
  const ok = checkThinkAnswer(answer(["clear", "clear", "clear"]), s, filled, { targetLevel: "C1" });
  assert.strictEqual(ok.ready, true);
  const bad = checkThinkAnswer(answer(["clear", "no_fit", "clear"]), s, filled, { targetLevel: "C1" });
  assert.strictEqual(bad.ready, false);
  assert.strictEqual(bad.toFix, 1);
  assert.strictEqual(bad.arrows[1].status, "no_fit");
  // 'no_decision' belongs to another skill: the arrow is dropped, so the plan is not ready (and with no arrow at all it is refused).
  const other = checkThinkAnswer(answer(["clear", "no_decision", "clear"]), s, filled, { targetLevel: "C1" });
  assert.strictEqual(other.arrows.length, 2);
  assert.strictEqual(other.ready, false);
  // The needed rows: the problem and the cause alone are not enough for this plan.
  const short = checkThinkAnswer({ rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }], arrows: [{ from: 1, to: 2, new_in_second: "a cause", effect: "does_its_job", status: "clear", questions: [] }] }, s, filledNotes(s, ["Nurses cannot get home safely.", "Buses stop at midnight.", "", ""]), { targetLevel: "C1" });
  assert.strictEqual(short.ready, false);
});

test("the loader refuses a plan without links, a link on a plan that is not one, and a row item that is not an idea item", () => {
  const broken = (change) => {
    const copy = JSON.parse(JSON.stringify(levels.B2));
    change(copy.skills.find((s) => s.id === "b2-pros-cons"));
    return checkCurriculum(copy, "B2");
  };
  assert.deepStrictEqual(broken(() => {}), []);
  assert.match(broken((s) => delete s.think.rows[1].link).join("\n"), /a plan row after the first needs a "link"/);
  assert.match(broken((s) => (s.think.rows[2].link = "sideways")).join("\n"), /a plan row after the first needs a "link"/);
  assert.match(broken((s) => (s.think.relation = "add")).join("\n"), /only the rows of a "plan" skill have a "link"/);
  assert.match(broken((s) => (s.think.rows[0].item = "signals")).join("\n"), /"item" should name an idea item of the skill/);
  assert.match(broken((s) => (s.think.rows[0].item = "nothing")).join("\n"), /"item" should name an idea item of the skill/);
});
