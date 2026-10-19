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

test("checkPlanAnswer: a missing step, an unknown status or an empty note reject the answer", () => {
  const answer = goodAnswer();
  answer.steps = answer.steps.filter((s) => s.id !== "close");
  answer.steps[0].status = "great";
  answer.steps[1].note = "";
  const { problems } = checkPlanAnswer(answer, TEXT, "C1");
  assert.strictEqual(problems.length, 3, problems.join(" | "));
  assert.deepStrictEqual(checkPlanAnswer(null, TEXT).problems.length, PLAN_STEPS.length);
});

// A note of 38 words in 3 sentences, as the real model wrote them.
const LONG_NOTE =
  "You name the objection but do not answer it. Say why your side still wins against it: what is actually true about the cost of the lanes? " +
  "Think about who pays, who benefits and how long the lanes last before you write the answer.";

test("checkPlanAnswer: a note over 30 words is cut to whole sentences, never rejected, and the cut is noted", () => {
  const answer = goodAnswer();
  answer.steps[4].note = LONG_NOTE;
  const { steps, problems, tidied } = checkPlanAnswer(answer, TEXT, "C1");
  assert.deepStrictEqual(problems, []);
  // The first two sentences fit (25 words); the third would make it 38.
  assert.strictEqual(steps[4].note, "You name the objection but do not answer it. Say why your side still wins against it: what is actually true about the cost of the lanes?");
  assert.deepStrictEqual(tidied, ["step other_side's note was longer than 30 words and was cut to whole sentences."]);
});

test("checkPlanAnswer: when the first sentence alone is too long it is kept whole, not cut in the middle", () => {
  const answer = goodAnswer();
  answer.steps[2].note = "You give a second reason but it only repeats the first one in other words, so a reader learns nothing new from it and still does not know what else could be said. Add one.";
  const { steps, problems } = checkPlanAnswer(answer, TEXT, "C1");
  assert.deepStrictEqual(problems, []);
  assert.strictEqual(steps[2].note, "You give a second reason but it only repeats the first one in other words, so a reader learns nothing new from it and still does not know what else could be said.");
});

test("checkPlan: a long note does not fail the check and is written to the problem log", async () => {
  const { listUsage } = require("../usage-log");
  db.prepare("DELETE FROM plan_checks").run();
  db.exec("DELETE FROM usage_log");
  const answer = goodAnswer();
  answer.steps[4].note = LONG_NOTE;
  const result = await checkPlan(TEXT, async () => answer, 1);
  assert.strictEqual(result.steps[4].note.split(" ").length <= 30, true);
  const row = listUsage(1, "2000-01-01T00:00:00.000Z").find((r) => r.name === "tidied");
  assert.strictEqual(row.kind, "quality");
  assert.strictEqual(row.details.purpose, "plan_check");
  assert.deepStrictEqual(row.details.notes, ["step other_side's note was longer than 30 words and was cut to whole sentences."]);
});

test("checkPlanAnswer: only a thin or missing step has questions, 1 or 2, each following the question rule", () => {
  const answer = goodAnswer();
  answer.steps[0].questions = ["Which side do you take?"]; // a done step: none
  answer.steps[1].questions = ["What does that change for people?", "Why does it matter to them?", "Who feels it most?"]; // thin: at most 2
  answer.steps[2].questions = ["Is there another reason?", "Which other reason could you give?"]; // missing: the yes/no one is dropped
  answer.steps[3].questions = ["Which service or film shows this at home? And what number?"]; // two in one: dropped
  const { steps, problems, tidied } = checkPlanAnswer(answer, TEXT, "C1");
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(steps.map((s) => s.questions), [
    [],
    ["What does that change for people?", "Why does it matter to them?"],
    ["Which other reason could you give?"],
    [],
    [],
    [],
  ]);
  assert.strictEqual(tidied.length, 3, tidied.join(" | "));
  assert.ok(tidied.every((note) => note.startsWith("steps[")));
});

test("checkPlanAnswer: a missing or broken questions field is an empty list, and a grammar word is swapped", () => {
  const answer = goodAnswer(); // no questions field at all
  answer.steps[1].questions = "Why?"; // not a list
  answer.steps[4].questions = ["Which clause answers the objection?"];
  const { steps, problems } = checkPlanAnswer(answer, TEXT, "C1");
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(steps[0].questions, []);
  assert.deepStrictEqual(steps[1].questions, []);
  assert.deepStrictEqual(steps[4].questions, ["Which part of the sentence answers the objection?"]);
});

test("the plan check prompt has the question rule for steps, and asks for questions in the schema", () => {
  const system = planCheckSystem("C1");
  assert.ok(system.includes("At most 12 words (aim for 6 to 10"));
  assert.ok(system.includes("the step becomes done"));
  assert.ok(system.includes("Ask 1 or 2 questions"));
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
