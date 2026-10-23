// Think first and Fix it together follow the level of the curriculum: for a B2 learner the prompts and the
// lines the coach writes name B2 (never C1), the level below is B1, and the bar is "the lowest B2 band".
// A C1 learner sees what they always saw: test/coach-pins.test.js pins that byte for byte.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { tour, COMMENT, CHAIN, realCurriculum } = require("./helpers/coach-tour");
const { thinkSystem, handleThink } = require("../think-check");
const { coachView, RUNG_NAMES, FRAME_LEADS } = require("../coach");
const { loadCurriculum } = require("../curriculum");
const path = require("node:path");

const B2_READER = { targetLevel: "B2" };
// The real B2 curriculum with the two C1 pilot skills: the coach needs the level, the stages and the practice file
// from the curriculum, so any "C1" left in what a B2 learner sees would come from the code.
const { curriculum: b2Curriculum } = loadCurriculum(path.join(__dirname, ".."), "B2");

test("the Think first prompt names B2 for a B2 learner: the level below is B1, the bar is the lowest B2 band", () => {
  for (const skill of [CHAIN, COMMENT]) {
    const system = thinkSystem(skill, B2_READER, "B2");
    assert.match(system, /moving from B1 to B2 in English writing/);
    assert.match(system, /The B2 bar\. After this check the learner writes each note as a sentence, and a B2 examiner judges/);
    assert.match(system, /passes at the lowest B2 band \(low, solid and high B2 all pass\)/);
    assert.match(system, /clearly below B2\./);
    assert.match(system, /Judge like the B2 examiner above/);
    assert.match(system, /Ask only for what the B2 bar needs/);
    assert.doesNotMatch(system, /\bC1\b/, "no C1 in the Think first prompt of " + skill.id);
  }
  // Without a level the prompt is the C1 one.
  assert.match(thinkSystem(CHAIN, { targetLevel: "C1" }), /moving from B2 to C1 in English writing/);
  assert.match(thinkSystem(CHAIN, { targetLevel: "C1" }, "C1"), /The C1 bar\./);
});

test("the Think first route judges notes against the level of the curriculum the skill is in", async () => {
  let seen = "";
  const askModel = async (request) => {
    seen = request.system;
    return { rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }], arrows: [{ from: 1, to: 2, new_in_second: "a new result", effect: "more_likely", status: "clear", questions: [] }] };
  };
  const body = { skillId: CHAIN.id, topic: "a topic of my own", notes: ["The town library closes.", "Children have no quiet place to study."] };
  // handleThink only reads the skill and the level: the C1 skills with the level set to B2 are enough here.
  await handleThink(body, { ...realCurriculum, level: "B2" }, askModel, 1);
  assert.match(seen, /moving from B1 to B2/);
  assert.doesNotMatch(seen, /\bC1\b/);
  await handleThink({ ...body, topic: "another topic of my own" }, realCurriculum, askModel, 1);
  assert.match(seen, /moving from B2 to C1/);
});

test("the whole coach tour for a B2 learner never says C1: prompts, lines, errors and the page data", async () => {
  const { requests, runs } = await tour(b2Curriculum, B2_READER);
  assert.ok(requests.length > 10, "the tour sent the coach's requests");
  const prompts = requests.map((r) => r.system + "\n" + r.user);
  prompts.forEach((text, i) => assert.doesNotMatch(text, /\bC1\b/, "request " + i + " (" + requests[i].purpose + ") names C1 for a B2 learner"));
  const shown = JSON.stringify(runs);
  // The only "C1" left is in the skills' own curriculum texts (they are C1 skills in this tour).
  const lines = [];
  for (const run of Object.values(runs)) {
    for (const step of run.steps) {
      if (step.error) lines.push(step.error);
      if (step.reply && step.reply.answer) lines.push(typeof step.reply.answer === "string" ? step.reply.answer : step.reply.answer.sentence + " " + (step.reply.answer.where || ""));
    }
    for (const point of run.view.points) for (const turn of point.turns) lines.push(turn.text);
    lines.push(JSON.stringify(run.view.rungNames), JSON.stringify(run.view.frameLeads));
  }
  lines.forEach((text) => assert.doesNotMatch(text, /\bC1\b/, "a line names C1 for a B2 learner: " + text));
  assert.match(shown, /You can see the B2 version now/);
  assert.match(shown, /Press “Show me a B2 version” to see it/);
  assert.ok(requests.some((r) => /for a B2 examiner \(the lowest B2 band is enough\)/.test(r.system) && /plain words a B1 learner knows/.test(r.system)), "the shown-answer prompt names B2 and the level below, B1");
  assert.ok(requests.some((r) => /at B2 level, on a topic/.test(r.system)), "the See it done prompt names B2");
  assert.ok(requests.some((r) => /The point \(what B2 writing does\)/.test(r.user)), "the point lines name B2");
  assert.ok(requests.every((r) => !/<language>/.test(r.system) || /B2 versions/.test(r.system)), "the language block says B2 versions");
});

test("the page data names the level: rung names and frame leads for B2, the C1 tables for C1", () => {
  const point = { verdicts: [{ id: "comment", verdict: "not_yet", evidence: "x", reason: "y", questions: [] }], on_topic: { verdict: "met", reason: "ok" } };
  const b2 = coachView({ skill: COMMENT, curriculum: b2Curriculum, result: point });
  assert.strictEqual(b2.rungNames[4], "The B2 version");
  assert.strictEqual(b2.frameLeads.feeling, "B2 writers often name a feeling with:");
  const c1 = coachView({ skill: COMMENT, curriculum: realCurriculum, result: point });
  assert.deepStrictEqual(c1.rungNames, RUNG_NAMES);
  assert.deepStrictEqual(c1.frameLeads, FRAME_LEADS);
  assert.strictEqual(RUNG_NAMES[4], "The C1 version");
});

test("the real B2 files load (the level-aware code reads the B2 curriculum without a problem)", () => {
  const { curriculum } = loadCurriculum(path.join(__dirname, ".."), "B2");
  assert.strictEqual(curriculum.level, "B2");
});
