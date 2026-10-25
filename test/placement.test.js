// Tests for the placement rules (placement.js): pure code, no database, no AI.
const test = require("node:test");
const assert = require("node:assert");
const { loadCurriculum } = require("../curriculum");
const { getLadder } = require("../ladder");
const { planToday } = require("../today");
const { placementSkills, canTakePlacement, shownSkills, placementAttempts, placementPage, ladderShape, PLACEMENT_PREFIX } = require("../placement");

const { curriculum } = loadCurriculum();
const SKILLS = curriculum.skills;
const TOPIC = curriculum.placement.topics[0];
const TEXT = "A paragraph.";
const DAY1 = new Date(2026, 9, 12, 9).toISOString();

// An AI answer: "yes" with a quote for the given ids, "no" for every other placement skill.
function answer(yesIds) {
  return {
    skills: placementSkills(curriculum).map((s) => ({
      id: s.id,
      shown: yesIds.includes(s.id) ? "yes" : "no",
      evidence: yesIds.includes(s.id) ? "A paragraph" : "",
      reason: "A reason.",
    })),
    band: "solid B2",
    band_reason: "Why.",
    mistakes: [],
    summary: "Summary.",
  };
}

const attemptsFor = (yesIds) => placementAttempts(curriculum, answer(yesIds), { taskId: "abc", topic: TOPIC, text: TEXT, date: DAY1 });

test("placement judges the 15 skills of stages 1-3 only, in file order (13 until 22 Oct, when punctuation and abstract idea were added)", () => {
  const skills = placementSkills(curriculum);
  assert.strictEqual(skills.length, 15);
  assert.ok(skills.every((s) => s.stage <= 3));
  assert.deepStrictEqual(skills.map((s) => s.id), SKILLS.slice(0, 15).map((s) => s.id));
});

test("placement can be taken only once, and only before the ladder is started", () => {
  assert.strictEqual(canTakePlacement(null, []), true);
  assert.strictEqual(canTakePlacement({ status: "skipped" }, []), false);
  assert.strictEqual(canTakePlacement({ status: "done" }, []), false);
  assert.strictEqual(canTakePlacement(null, [{ taskId: "t" }]), false);
});

test("only a 'yes' with a quote counts as shown, and never a stage 4 or 5 skill", () => {
  const result = answer([SKILLS[0].id, SKILLS[2].id]);
  result.skills.find((s) => s.id === SKILLS[2].id).evidence = " ";
  result.skills.push({ id: SKILLS[16].id, shown: "yes", evidence: "A paragraph", reason: "Stage 4." });
  assert.deepStrictEqual(shownSkills(curriculum, result), [SKILLS[0].id]);
  assert.deepStrictEqual(shownSkills(curriculum, null), []);
});

test("each shown skill becomes one passed attempt with a placement task id", () => {
  const attempts = attemptsFor([SKILLS[0].id, SKILLS[1].id]);
  assert.strictEqual(attempts.length, 2);
  for (const a of attempts) {
    assert.strictEqual(a.passed, true);
    assert.strictEqual(a.taskId, PLACEMENT_PREFIX + "abc");
    assert.strictEqual(a.topic, TOPIC);
    assert.strictEqual(a.result.placement, true);
  }
});

test("a shown skill counts as ONE pass: passed, never secure", () => {
  const ladder = getLadder(SKILLS, attemptsFor([SKILLS[0].id]), new Date(DAY1));
  const state = ladder.skills.find((s) => s.id === SKILLS[0].id);
  assert.strictEqual(state.passed, true);
  assert.strictEqual(state.secure, false);
  assert.strictEqual(state.passDays, 1);
});

test("I start at the first skill not shown", () => {
  const ladder = getLadder(SKILLS, attemptsFor([SKILLS[0].id, SKILLS[1].id, SKILLS[3].id]), new Date(DAY1));
  assert.strictEqual(ladder.current, SKILLS[2].id);
});

test("on the placement day the current skill comes first; the next day a shown skill comes back as a review", () => {
  const attempts = attemptsFor([SKILLS[0].id, SKILLS[1].id]);
  const today = planToday(SKILLS, attempts, new Date(DAY1));
  assert.strictEqual(today.kind, "learn");
  assert.strictEqual(today.skillId, SKILLS[2].id);
  assert.strictEqual(today.open, null);

  const tomorrow = planToday(SKILLS, attempts, new Date(2026, 9, 13, 9));
  assert.strictEqual(tomorrow.kind, "review");
  assert.strictEqual(tomorrow.skillId, SKILLS[0].id);
});

test("stages 4-5 are never skipped: showing all 15 skills starts me at the first stage 4 skill", () => {
  const all = placementSkills(curriculum).map((s) => s.id);
  const ladder = getLadder(SKILLS, attemptsFor(all), new Date(DAY1));
  assert.strictEqual(ladder.current, SKILLS[15].id);
  assert.strictEqual(SKILLS[15].stage, 4);
});

test("the placement page: open, closed, skipped and done", () => {
  assert.strictEqual(placementPage(curriculum, null, []).status, "open");
  assert.strictEqual(placementPage(curriculum, null, [{ taskId: "t" }]).status, "closed");
  assert.strictEqual(placementPage(curriculum, { status: "skipped" }, []).status, "skipped");
  assert.deepStrictEqual(placementPage(curriculum, null, []).topics, curriculum.placement.topics);

  const result = answer([SKILLS[0].id]);
  const page = placementPage(curriculum, { status: "done", topic: TOPIC, result, date: DAY1 }, attemptsFor([SKILLS[0].id]));
  assert.strictEqual(page.status, "done");
  assert.strictEqual(page.band, "solid B2");
  assert.deepStrictEqual(page.shown.map((s) => s.id), [SKILLS[0].id]);
  assert.strictEqual(page.shown[0].title, SKILLS[0].title);
  assert.strictEqual(page.notShown.length, 14);
  assert.deepStrictEqual(page.start, { id: SKILLS[1].id, title: SKILLS[1].title });
});

test("the placement page carries the shape of the whole ladder, in every status, so the page can light it up", () => {
  const ladder = ladderShape(curriculum);
  assert.strictEqual(ladder.length, curriculum.stages.length);
  assert.deepStrictEqual(ladder.map((stage) => stage.name), curriculum.stages.map((stage) => stage.name));
  // Every skill once, in file order, with its id and title only (no progress in it)
  assert.deepStrictEqual(ladder.flatMap((stage) => stage.skills.map((skill) => skill.id)), curriculum.skills.map((skill) => skill.id));
  assert.deepStrictEqual(Object.keys(ladder[0].skills[0]).sort(), ["id", "title"]);
  for (const page of [
    placementPage(curriculum, null, []),
    placementPage(curriculum, null, [{ taskId: "t" }]),
    placementPage(curriculum, { status: "skipped" }, []),
    placementPage(curriculum, { status: "done", topic: TOPIC, result: answer([SKILLS[0].id]), date: DAY1 }, attemptsFor([SKILLS[0].id])),
  ]) {
    assert.deepStrictEqual(page.ladder, ladder);
  }
});
