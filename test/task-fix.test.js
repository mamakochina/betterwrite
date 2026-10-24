// Tests for task-fix.js: "What to do" for one point, written when I open it. The small model is
// always a fake here, so they cost nothing.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { getPointFix, FIX_SCHEMA } = require("../task-fix");

const writing = "My grandfather lives alone in a small village. The video calls improved his life a lot.";

// A point as the routes send it, with the given changes.
const point = (changes = {}) => ({
  kind: "item",
  skillTitle: "Give an example and say what it proves",
  point: "The example is one a reader can picture.",
  quote: "improved his life",
  reason: "'improved his life' does not say what changed for him.",
  writing,
  topic: "technology helping older people",
  idea: true,
  askQuestions: false,
  ...changes,
});

// A fake small model that answers the given replies in turn and remembers each request.
function fakeModel(...replies) {
  const calls = [];
  const askModel = async (request) => {
    calls.push(request);
    return replies[Math.min(calls.length - 1, replies.length - 1)];
  };
  askModel.calls = calls;
  return askModel;
}

const reply = (changes = {}) => ({
  how_to_fix: "Replace 'improved his life' with the one thing that changed for him after the calls.",
  example: "After the new bus line opened, my aunt could visit the market every Saturday.",
  correct: "",
  questions: [],
  ...changes,
});

test("an idea point gets what to do and an example on another topic, from the small model", async () => {
  const model = fakeModel(reply());
  const fix = await getPointFix(model, point());
  assert.deepStrictEqual(fix, { how_to_fix: reply().how_to_fix, example: reply().example, correct: "", questions: [] });
  const [request] = model.calls;
  assert.deepStrictEqual(request.schema, FIX_SCHEMA);
  assert.strictEqual(request.purpose, "task_fix_idea");
  assert.ok(request.user.includes("<writing>\n" + writing + "\n</writing>"));
  assert.ok(request.user.includes("This point is about an IDEA"));
  assert.ok(request.user.includes("Leave questions empty."));
  assert.ok(request.system.includes("completely different topic"));
});

test("questions are asked only when the point has none, and only simple ones are kept", async () => {
  const model = fakeModel(reply({ questions: ["What did he do after the first call?", "Is it good?", "Who did he talk to?"] }));
  const fix = await getPointFix(model, point({ askQuestions: true }));
  assert.ok(model.calls[0].user.includes("Write 2 or 3 questions for this point."));
  assert.deepStrictEqual(fix.questions, ["What did he do after the first call?", "Who did he talk to?"], "a yes/no question is dropped");
  // Without askQuestions any questions the model writes are ignored.
  assert.deepStrictEqual((await getPointFix(fakeModel(reply({ questions: ["Who did he talk to?"] })), point())).questions, []);
});

test("a question that copies the C1 version is dropped, my own words are fine", async () => {
  const c1Text = "The video calls gave him a sense of being close to his son again.";
  const model = fakeModel(reply({ questions: ["What made him feel close to his son?", "How do the video calls help him?"] }));
  const fix = await getPointFix(model, point({ askQuestions: true, c1Text }));
  assert.deepStrictEqual(fix.questions, ["How do the video calls help him?"]);
});

test("an example on my own topic is removed; the right words only for an other issue", async () => {
  const onMyTopic = await getPointFix(fakeModel(reply({ example: "My grandfather enjoys the video calls." })), point());
  assert.strictEqual(onMyTopic.example, "");

  const issue = point({ kind: "issue", idea: false, title: "Missing 'the'", quote: "in a small village", reason: "x" });
  const model = fakeModel(reply({ correct: "in the small village" }));
  const fix = await getPointFix(model, issue);
  assert.strictEqual(fix.correct, "in the small village");
  assert.strictEqual(model.calls[0].purpose, "task_fix_issue");
  assert.ok(model.calls[0].user.includes("This is an OTHER ISSUE"));
  // A checklist point never gets right words.
  assert.strictEqual((await getPointFix(fakeModel(reply({ correct: "gave him joy" })), point())).correct, "");
});

test("the example may share the words the skill teaches ('a case in point'), never my topic", async () => {
  const mine = "Small shops struggle online. A case in point is my uncle's bakery, which lost half its customers.";
  const example = "A case in point is the night bus, which now carries nurses home safely.";
  const asked = (skillWords) => getPointFix(fakeModel(reply({ example })), point({ writing: mine, skillWords }));
  assert.strictEqual((await asked(undefined)).example, "", "without the skill's words, 'case' and 'point' count as my topic");
  assert.strictEqual((await asked(["cas", "point", "show"])).example, example);
  const onMyTopic = "A case in point is a bakery that lost its customers.";
  assert.strictEqual((await getPointFix(fakeModel(reply({ example: onMyTopic })), point({ writing: mine, skillWords: ["cas", "point"] }))).example, "");
});

test("what to do may never hold a whole sentence of my writing: one more try, then an error", async () => {
  const giveaway = reply({ how_to_fix: "Write: 'My grandfather lives alone in a small village.' again." });
  const second = fakeModel(giveaway, reply());
  assert.strictEqual((await getPointFix(second, point())).how_to_fix, reply().how_to_fix);
  assert.strictEqual(second.calls.length, 2);

  const never = fakeModel(giveaway);
  await assert.rejects(getPointFix(never, point()), (error) => error.status === 502);
  assert.strictEqual(never.calls.length, 2);
  // An empty answer is the same.
  await assert.rejects(getPointFix(fakeModel(reply({ how_to_fix: " " })), point()), (error) => error.status === 502);
});

test("a grammar word too hard for my level is swapped for plain words", async () => {
  const fix = await getPointFix(fakeModel(reply({ how_to_fix: "Turn 'improved his life' into a participle clause." })), point({ level: "C1" }));
  assert.ok(!fix.how_to_fix.includes("participle clause"), fix.how_to_fix);
});
