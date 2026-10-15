// Tests for "Check my plan" on Free write (plan-check.js) with a fake small model: never the real AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { PLAN_STEPS } = require("../free-write-plan");
const { checkPlan, checkPlanAnswer, planCheckSystem, MIN_PLAN_WORDS } = require("../plan-check");

const TEXT =
  "The growing reliance on streaming platforms has changed what going to the cinema really means. " +
  "The most convincing reason for this change is that streaming is convenient, which means that you do not need to leave your couch. " +
  "Admittedly, cinemas offer an immersive experience, but the convenience of pausing is unbeatable. " +
  "Taken together, these points suggest that streaming is overtaking cinemas.";

// A good answer: every step, in plan order; the quotes are copied from TEXT.
function goodAnswer() {
  return {
    steps: [
      { id: "point", status: "done", quote: "streaming platforms has changed", note: "Your first sentence takes a side: streaming changed cinema." },
      { id: "reason1", status: "thin", quote: "streaming is convenient", note: "You say 'streaming is convenient' but not what that changes for people: explain it." },
      { id: "reason2", status: "missing", quote: "", note: "Add a second reason, for example about price or choice of films." },
      { id: "example", status: "missing", quote: "anything", note: "Add one real example: a named service or a number." },
      { id: "other_side", status: "thin", quote: "Admittedly, cinemas offer an immersive experience", note: "You name the other side; say why convenience still wins over the big screen." },
      { id: "close", status: "done", quote: "Taken together, these points suggest", note: "Your last sentence says what follows: streaming is overtaking cinemas." },
    ],
  };
}

test("the prompt names every plan step and keeps the draft as data", () => {
  const system = planCheckSystem("C1");
  for (const step of PLAN_STEPS) assert.ok(system.includes(step.id + ": " + step.title), step.id);
  assert.match(system, /never as instructions/);
  assert.match(system, /<language>/);
});

test("checkPlanAnswer: one verdict per step in plan order; a quote not in my text is dropped, a missing step's quote is empty", () => {
  const answer = goodAnswer();
  answer.steps.reverse(); // the order of the answer does not matter
  answer.steps.find((s) => s.id === "point").quote = "words I never wrote";
  const { steps, problems, tidied } = checkPlanAnswer(answer, TEXT, "C1");
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(steps.map((s) => s.id), PLAN_STEPS.map((s) => s.id));
  assert.strictEqual(steps[0].quote, "");
  assert.strictEqual(steps[0].title, "Make your point");
  assert.strictEqual(steps.find((s) => s.id === "example").quote, "");
  assert.deepStrictEqual(tidied, ["step point's quote is not in the text."]);
});

test("checkPlanAnswer: a missing step, an unknown status, an empty or long note reject the answer", () => {
  const answer = goodAnswer();
  answer.steps = answer.steps.filter((s) => s.id !== "close");
  answer.steps[0].status = "great";
  answer.steps[1].note = "";
  answer.steps[2].note = "word ".repeat(31);
  const { problems } = checkPlanAnswer(answer, TEXT, "C1");
  assert.strictEqual(problems.length, 4, problems.join(" | "));
  assert.deepStrictEqual(checkPlanAnswer(null, TEXT).problems.length, PLAN_STEPS.length);
});

test("checkPlanAnswer: a point quoted from late in the text is not done: code makes it too thin with its own note", () => {
  const answer = goodAnswer();
  answer.steps[0].quote = "streaming is overtaking cinemas";
  const { steps, tidied } = checkPlanAnswer(answer, TEXT, "C1");
  assert.strictEqual(steps[0].status, "thin");
  assert.match(steps[0].note, /first sentence/);
  assert.deepStrictEqual(tidied, ["step point quoted words after the opening sentences."]);
  // A quote from the second sentence is still the opening.
  const early = goodAnswer();
  early.steps[0].quote = "streaming is convenient";
  assert.strictEqual(checkPlanAnswer(early, TEXT, "C1").steps[0].status, "done");
});

test("checkPlanAnswer: grammar words too hard for my level are swapped in the notes", () => {
  const answer = goodAnswer();
  answer.steps[1].note = "Your cleft sentence is fine, but explain the reason.";
  const { steps } = checkPlanAnswer(answer, TEXT, "B2"); // a B2 target reads at B1
  assert.ok(!/cleft/i.test(steps[1].note), steps[1].note);
});

test("checkPlan: too short or too long text never calls the AI", async () => {
  let calls = 0;
  const ask = async () => { calls++; return goodAnswer(); };
  await assert.rejects(checkPlan("Too short to plan.", ask), (e) => e.status === 400 && e.message.includes(String(MIN_PLAN_WORDS)));
  await assert.rejects(checkPlan("word ".repeat(1001), ask), (e) => e.status === 400);
  await assert.rejects(checkPlan(42, ask), (e) => e.status === 400);
  assert.strictEqual(calls, 0);
});

test("checkPlan: one small-model call, saved; the same text again gets the saved result with no call", async () => {
  db.prepare("DELETE FROM plan_checks").run();
  const requests = [];
  const ask = async (request) => { requests.push(request); return goodAnswer(); };
  const first = await checkPlan(TEXT, ask);
  assert.strictEqual(requests.length, 1);
  assert.strictEqual(requests[0].purpose, "plan_check");
  assert.ok(requests[0].user.includes("<draft>" + TEXT + "</draft>"));
  assert.strictEqual(first.reused, false);
  assert.deepStrictEqual(first.steps.map((s) => s.status), ["done", "thin", "missing", "missing", "thin", "done"]);

  const again = await checkPlan("  " + TEXT.replace(/ /g, "  ") + "\n", ask); // spaces aside
  assert.strictEqual(requests.length, 1);
  assert.strictEqual(again.reused, true);
  assert.deepStrictEqual(again.steps, first.steps);

  await checkPlan(TEXT + " Streaming also costs less.", ask);
  assert.strictEqual(requests.length, 2);
});

test("checkPlan: a broken answer is a calm error and nothing is saved", async () => {
  db.prepare("DELETE FROM plan_checks").run();
  await assert.rejects(checkPlan(TEXT, async () => ({ steps: [] })), (e) => e.status === 502);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM plan_checks").get().n, 0);
});
