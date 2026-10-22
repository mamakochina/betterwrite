// Tests for Think first (think-check.js): the prompt, the validation of the small model's answer
// and the saved checks. A fake small model is used, so no real AI is called.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { loadCurriculum } = require("../curriculum");
const { checkThinking, checkThinkAnswer, filledNotes, labelOnly, thinkSystem, thinkSchema, handleThink, getLastThinkCheck, MAX_THINK_CHECKS_PER_TASK } = require("../think-check");
const { saveAttempt } = require("../task-store");

const { curriculum } = loadCurriculum();
const CHAIN = curriculum.skills.find((s) => s.id === "c1-cause-chain");
const EXAMPLE = curriculum.skills.find((s) => s.id === "c1-example-comment");
const HEDGING = curriculum.skills.find((s) => s.id === "c1-hedging");
const NOTES = ["people sleep less", "tired brain, more mistakes at work", "mistakes cost the company money, so it cuts jobs", ""];
const level = { targetLevel: "C1", goal: "General" };

// A fake small model. answer = what it returns; calls = the requests it got.
function fakeModel(answer) {
  const calls = [];
  const ask = async (request) => {
    calls.push(request);
    return typeof answer === "function" ? answer(request) : answer;
  };
  ask.calls = calls;
  return ask;
}

const okRows = (n) => Array.from({ length: n }, (_, i) => ({ n: i + 1, verdict: "ok", reason: "" }));
const clear = (from) => ({ from, to: from + 1, status: "clear", questions: [] });

test("filledNotes keeps only the notes with words, with their row number", () => {
  const filled = filledNotes(CHAIN, ["a", "  ", "  b  c ", ""]);
  assert.deepStrictEqual(filled.map((f) => [f.index, f.note]), [[0, "a"], [2, "b c"]]);
});

test("the prompt lists only the faults of the skill's moves and keeps the notes inside tags", async () => {
  const system = thinkSystem(CHAIN, level);
  assert.ok(system.includes("jump:") && system.includes("repeat:") && system.includes("wrong_direction:"));
  assert.ok(!system.includes("vague_example:"));
  assert.ok(system.includes("never grammar"));
  assert.ok(system.includes("BETWEEN THESE TWO NOTES"));
  const schema = thinkSchema(CHAIN);
  assert.deepStrictEqual(schema.properties.arrows.items.properties.status.enum, ["clear", "jump", "repeat", "wrong_direction"]);
  const ask = fakeModel({ rows: okRows(3), arrows: [clear(1), clear(2)] });
  await checkThinking({ skill: CHAIN, topic: "people sleeping less", notes: NOTES, level }, ask, 1);
  assert.ok(ask.calls[0].user.includes("<notes>\n1. [Where it starts] people sleep less"));
  assert.strictEqual(ask.calls[0].purpose, "think_check");
});

test("the prompt judges the notes on the skill's idea points, the same words the task check uses", () => {
  const system = thinkSystem(CHAIN, level);
  for (const item of CHAIN.checklist.filter((i) => i.kind === "idea")) assert.ok(system.includes("- " + item.name + ": " + item.text), item.id);
  const language = CHAIN.checklist.find((i) => i.kind === "language");
  assert.ok(!system.includes(language.text), "a language point is not part of the bar for notes");
  assert.ok(system.includes("Your check must agree with that examiner"));
  assert.ok(!system.includes("Do not demand a perfect chain"), "the old leniency is gone");
  assert.ok(system.includes("would the second happen just the same without the first?"));
  assert.ok(system.includes("not a label or an opinion"));
  const example = thinkSystem(EXAMPLE, level);
  assert.ok(example.includes("- Say what it proves, and why: "));
});

test("all arrows clear: ready", async () => {
  const ask = fakeModel({ rows: okRows(3), arrows: [clear(1), clear(2)] });
  const result = await checkThinking({ skill: CHAIN, topic: "t", notes: NOTES, level }, ask, 1);
  assert.strictEqual(result.ready, true);
  assert.strictEqual(result.toFix, 0);
  assert.deepStrictEqual(result.arrows.map((a) => [a.fromIndex, a.toIndex, a.status]), [[0, 1, "clear"], [1, 2, "clear"]]);
  assert.strictEqual(result.arrows[0].from, "people sleep less");
});

test("a jump: not ready, one to fix, and only good questions are kept", async () => {
  const ask = fakeModel({
    rows: okRows(3),
    arrows: [clear(1), { from: 2, to: 3, status: "jump", questions: ["What do the mistakes cost the company?", "Do mistakes cost money?", "When the company counts every mistake over a whole year, which cost is the biggest one?"] }],
  });
  const result = await checkThinking({ skill: CHAIN, topic: "t", notes: ["people sleep less", "tired brain, more mistakes at work", "companies cut jobs"], level }, ask, 1);
  assert.strictEqual(result.ready, false);
  assert.strictEqual(result.toFix, 1);
  assert.strictEqual(result.arrows[1].status, "jump");
  assert.deepStrictEqual(result.arrows[1].questions, ["What do the mistakes cost the company?"]);
});

test("a clear arrow never keeps questions, and a fault of another skill is dropped", () => {
  const filled = filledNotes(CHAIN, NOTES);
  const answer = { rows: okRows(3), arrows: [{ from: 1, to: 2, status: "clear", questions: ["Why?"] }, { from: 2, to: 3, status: "vague_example", questions: ["What happened?"] }] };
  const out = checkThinkAnswer(answer, CHAIN, filled, level);
  assert.deepStrictEqual(out.arrows[0].questions, []);
  assert.strictEqual(out.arrows.length, 1, "the unknown status is dropped");
  assert.strictEqual(out.ready, false, "an arrow without a verdict is not clear");
  assert.ok(out.tidied.some((t) => t.includes("unknown status")));
});

test("an unclear row stops ready, with a plain reason", () => {
  const filled = filledNotes(CHAIN, NOTES);
  const answer = { rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "unclear", reason: "" }, { n: 3, verdict: "ok", reason: "" }], arrows: [clear(1), clear(2)] };
  const out = checkThinkAnswer(answer, CHAIN, filled, level);
  assert.strictEqual(out.ready, false);
  assert.strictEqual(out.toFix, 1);
  assert.ok(out.rows[1].reason.length > 0);
});

test("a label where a change is needed is unclear by code, even when the model said ok (22 Oct: the trees plan was Ready, the check said not yet)", () => {
  const trees = ["planting trees in the city enhances the urban environment", "as a result, the city will have a better air quality", "leading to less respiratory ilnesses", ""];
  const filled = filledNotes(CHAIN, trees);
  // The real answer of 22 Oct: every row ok, every arrow clear.
  const out = checkThinkAnswer({ rows: okRows(3), arrows: [clear(1), clear(2)] }, CHAIN, filled, level);
  assert.strictEqual(out.ready, false);
  assert.strictEqual(out.toFix, 1);
  assert.strictEqual(out.rows[0].ok, false);
  assert.strictEqual(out.rows[0].reason, "‘enhances the urban environment’ only says it gets better or worse. Say what exactly changes: what people do, have or feel.");
  assert.ok(out.tidied.some((t) => t.includes("a label where a change is needed")));
  // A real change is never a label, and the point and back-to-point rows may be general.
  assert.strictEqual(labelOnly("the city plants more trees, which give shade"), "");
  assert.strictEqual(labelOnly("apps help people find jobs"), "");
  assert.strictEqual(labelOnly("so technology has improved their life"), "improved their life");
  const grandfather = ["technology has improved the quality of life for older people", "my grandfather can call his son in the USA", "before, he went years without hearing his voice, so the calls end his loneliness", "so technology has improved their life"];
  const kept = checkThinkAnswer({ rows: okRows(4), arrows: [clear(1), clear(2), clear(3)] }, EXAMPLE, filledNotes(EXAMPLE, grandfather), level);
  assert.strictEqual(kept.ready, true, "the point and the point-again rows are not change rows");
});

test("toFix counts notes: an arrow fault and an unclear row on the same note are one note to fix", () => {
  const filled = filledNotes(CHAIN, NOTES);
  const answer = { rows: [{ n: 1, verdict: "ok", reason: "" }, { n: 2, verdict: "ok", reason: "" }, { n: 3, verdict: "unclear", reason: "Too general." }], arrows: [clear(1), { from: 2, to: 3, status: "jump", questions: [] }] };
  const out = checkThinkAnswer(answer, CHAIN, filled, level);
  assert.strictEqual(out.toFix, 1);
  assert.strictEqual(out.ready, false);
});

test("two steps are not enough for the cause chain: it needs the three required rows", () => {
  const filled = filledNotes(CHAIN, ["people sleep less", "more mistakes", "", ""]);
  const out = checkThinkAnswer({ rows: okRows(2), arrows: [clear(1)] }, CHAIN, filled, level);
  assert.strictEqual(out.ready, false);
});

test("the optional 4th row can be filled and checked", () => {
  const filled = filledNotes(CHAIN, [...NOTES.slice(0, 3), "families spend less"]);
  const out = checkThinkAnswer({ rows: okRows(4), arrows: [clear(1), clear(2), clear(3)] }, CHAIN, filled, level);
  assert.strictEqual(out.ready, true);
  assert.strictEqual(out.arrows.length, 3);
});

test("an answer with no readable arrow is rejected; a broken answer never crashes", async () => {
  for (const answer of [{ rows: okRows(3), arrows: [] }, null, "nope", { rows: "x", arrows: 5 }]) {
    await assert.rejects(checkThinking({ skill: CHAIN, topic: "t", notes: NOTES, level }, fakeModel(answer), 1), (e) => e.status === 502);
  }
});

test("fewer than two notes: refused, no call", async () => {
  const ask = fakeModel({ rows: [], arrows: [] });
  await assert.rejects(checkThinking({ skill: CHAIN, topic: "t", notes: ["only one", "", "", ""], level }, ask, 1), (e) => e.status === 400);
  assert.strictEqual(ask.calls.length, 0);
});

test("a skill without Think first is refused", async () => {
  await assert.rejects(checkThinking({ skill: HEDGING, topic: "t", notes: ["a", "b"], level }, fakeModel({}), 1), (e) => e.status === 400);
});

test("the example skill judges its own faults", async () => {
  const system = thinkSystem(EXAMPLE, level);
  assert.ok(system.includes("vague_example:") && system.includes("restates_point:") && system.includes("off_point:") && !system.includes("jump:"));
  assert.ok(thinkSchema(EXAMPLE).properties.arrows.items.properties.status.enum.includes("off_point"));
  const notes = ["libraries do more than lend books", "a library runs a coding club", "it helps people other services miss", "so a library fills gaps"];
  const ask = fakeModel({ rows: okRows(4), arrows: [clear(1), clear(2), clear(3)] });
  const result = await checkThinking({ skill: EXAMPLE, topic: "t", notes, level }, ask, 1);
  assert.strictEqual(result.ready, true);
});

test("a comment that does not prove the point is 'off_point': not ready", () => {
  const filled = filledNotes(EXAMPLE, ["failure builds perseverance", "a player rewatches his lost final", "because he sees what went wrong", "so failure builds perseverance"]);
  const answer = { rows: okRows(4), arrows: [clear(1), { from: 2, to: 3, status: "off_point", questions: ["What does he keep doing after that?"] }, clear(3)] };
  const out = checkThinkAnswer(answer, EXAMPLE, filled, level);
  assert.strictEqual(out.arrows[1].status, "off_point");
  assert.deepStrictEqual(out.arrows[1].questions, ["What does he keep doing after that?"]);
  assert.strictEqual(out.ready, false);
});

test("the back-to-point note may say the point again: never 'repeats your point'; drifting is a row problem", () => {
  const system = thinkSystem(EXAMPLE, level);
  assert.ok(system.includes("Your point again: What is your point again, in a few words? (this note SHOULD say the point of note 1 again"));
  const filled = filledNotes(EXAMPLE, ["learning from failure builds perseverance", "a named player watches his lost final", "because he sees what went wrong", "that's why failures are important"]);
  const answer = { rows: okRows(4), arrows: [clear(1), clear(2), { from: 3, to: 4, status: "restates_point", questions: ["How does that link to perseverance?"] }] };
  const out = checkThinkAnswer(answer, EXAMPLE, filled, level);
  assert.strictEqual(out.arrows[2].status, "clear");
  assert.deepStrictEqual(out.arrows[2].questions, []);
  assert.ok(out.tidied.some((t) => t.includes("back-to-point")));
  // restates_point is still a fault on the arrow into "Why it proves your point".
  const into3 = checkThinkAnswer({ rows: okRows(4), arrows: [clear(1), { from: 2, to: 3, status: "restates_point", questions: [] }, clear(3)] }, EXAMPLE, filled, level);
  assert.strictEqual(into3.arrows[1].status, "restates_point");
});

// ---- the route's part: saved checks ----

test("the same notes give the saved result with no call; a change calls again; the 6th call is refused", async () => {
  const ask = fakeModel({ rows: okRows(3), arrows: [clear(1), clear(2)] });
  const body = (notes) => ({ skillId: CHAIN.id, topic: "Sleep", notes });
  const first = await handleThink(body(NOTES), curriculum, ask, 1);
  assert.strictEqual(first.reused, false);
  assert.strictEqual(first.checksLeft, MAX_THINK_CHECKS_PER_TASK - 1);
  const again = await handleThink(body(["People sleep less ", ...NOTES.slice(1)]), curriculum, ask, 1);
  assert.strictEqual(again.reused, true, "capitals and spaces aside, the same notes");
  assert.strictEqual(ask.calls.length, 1);
  for (let i = 2; i <= MAX_THINK_CHECKS_PER_TASK; i++) await handleThink(body(["a" + i, "b" + i, "c" + i, ""]), curriculum, ask, 1);
  assert.strictEqual(ask.calls.length, MAX_THINK_CHECKS_PER_TASK);
  await assert.rejects(handleThink(body(["x", "y", "z", ""]), curriculum, ask, 1), (e) => e.status === 429 && /thinking checks/.test(e.message));
  assert.strictEqual(ask.calls.length, MAX_THINK_CHECKS_PER_TASK, "no call after the limit");
  // The same notes as the last check still show the saved result after the limit.
  const last = await handleThink(body(["a5", "b5", "c5", ""]), curriculum, ask, 1);
  assert.strictEqual(last.reused, true);
  assert.deepStrictEqual(getLastThinkCheck(1, CHAIN.id, "Sleep", null).notes, ["a5", "b5", "c5", ""]);
});

test("another topic is another task, and a task id joins the checks of its topic", async () => {
  const ask = fakeModel({ rows: okRows(3), arrows: [clear(1), clear(2)] });
  await handleThink({ skillId: CHAIN.id, topic: "Other topic", notes: NOTES }, curriculum, ask, 1);
  assert.strictEqual(getLastThinkCheck(1, CHAIN.id, "Fresh topic", null), null);
  saveAttempt(1, { taskId: "task-x", skillId: CHAIN.id, topic: "Other topic", text: "t", passed: false, result: {} });
  const last = getLastThinkCheck(1, CHAIN.id, "Other topic", "task-x");
  assert.deepStrictEqual(last.notes, NOTES);
  // A task id that is not mine is ignored (the pending key is used).
  const sent = await handleThink({ skillId: CHAIN.id, topic: "Other topic", taskId: "not-mine", notes: NOTES }, curriculum, ask, 1);
  assert.strictEqual(sent.reused, true);
});

test("bad requests are refused without a call", async () => {
  const ask = fakeModel({});
  for (const body of [
    { skillId: "nope", topic: "t", notes: [] },
    { skillId: HEDGING.id, topic: "t", notes: ["a", "b"] },
    { skillId: CHAIN.id, topic: "", notes: ["a", "b"] },
    { skillId: CHAIN.id, topic: "t", notes: "not a list" },
    { skillId: CHAIN.id, topic: "t", notes: ["1", "2", "3", "4", "5"] },
  ]) {
    await assert.rejects(handleThink(body, curriculum, ask, 1), (e) => e.status === 400);
  }
  assert.strictEqual(ask.calls.length, 0);
});

test("the table is in the reset list", () => {
  const { TABLES } = require("../reset");
  assert.ok(TABLES.includes("think_checks"));
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM think_checks").get().n > 0);
});
