// End-to-end test of the level switch: the real server and a real (in-memory) database with a FAKE
// AI, and a small B2 fixture added next to the real C1 content (test/helpers/b2-fixture.js).
// A profile with target B2 gets the B2 ladder, words and checks; C1 -> B2 -> C1 keeps both ladders.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const { server, ai, allLevels } = require("../server");
const { loadCurriculum } = require("../curriculum");
const { checkTask, writeTaskC1, checkTaskRecords } = require("../task-check");
const { settleBackground } = require("../today-routes");
const { namesFromLevels } = require("../usage-report");
const { TASK_MODEL } = require("../config");
const { makeRoot, filler } = require("./helpers/b2-fixture");

const root = makeRoot();
const B2 = loadCurriculum(root, "B2");
const C1 = allLevels.C1;
const [B2_SKILL1] = B2.curriculum.skills;

let baseUrl;
const requests = []; // every request the fake API got (system prompt text, schema)

// The fake API, by the schema it is asked for: the fast check (everything "met", except the first item
// for a text with the word "popular"), the records, or the version of the writing. Evidence quotes are copied from the writing so the real validator accepts them.
function fakeCreateMessage(request) {
  requests.push(request);
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const firstWord = writing.split(" ")[0];
  const schema = request.output_config.format.schema;
  let answer;
  if (schema.properties.verdicts) {
    const ids = schema.properties.verdicts.items.properties.id.enum;
    answer = {
      verdicts: ids.map((id, i) => {
        const met = !(writing.includes("popular") && i === 0);
        return { id, verdict: met ? "met" : "not_yet", evidence: firstWord, reason: "A plain reason.", fault: "", questions: met ? [] : ["Which shops do you mean?"] };
      }),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [],
      summary: "One short summary.",
    };
  } else if (schema.properties.mistakes) {
    answer = { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] };
  } else {
    answer = { text: "In better words: " + writing, changes: [] };
  }
  return { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 200 }, content: [{ type: "text", text: JSON.stringify(answer) }] };
}

test.before(async () => {
  allLevels.B2 = B2; // the fixture stands in for the real B2 files
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCreateMessage(request));
  ai.writeTaskC1 = (input) => writeTaskC1(input, async (request) => fakeCreateMessage(request));
  ai.checkTaskRecords = (input) => checkTaskRecords(input, async (request) => fakeCreateMessage(request));
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}

async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

async function chooseTarget(targetLevel) {
  const response = await fetch(baseUrl + "/api/profile", { method: "PUT", body: JSON.stringify({ targetLevel, goal: "General" }) });
  assert.strictEqual(response.status, 200);
}

test("no profile yet: the C1 content, as before", async () => {
  const today = (await get("/api/today")).data;
  assert.strictEqual(today.level, "C1");
  assert.strictEqual(today.skill.id, C1.curriculum.skills[0].id);
  assert.strictEqual(today.totalSkills, C1.curriculum.skills.length);
});

test("target B2: Today, the Word bank, Learn, Free write, placement and the level check are all B2", async () => {
  await chooseTarget("B2");

  const today = (await get("/api/today")).data;
  assert.strictEqual(today.level, "B2");
  assert.strictEqual(today.skill.id, "b2-t1");
  assert.strictEqual(today.totalSkills, 5);
  assert.strictEqual(today.ladder.length, 5);
  assert.ok(B2_SKILL1.topics.includes(today.topic));
  assert.strictEqual(today.focus, null);

  const words = (await get("/api/words")).data;
  assert.strictEqual(words.level, "B2");
  assert.deepStrictEqual(words.core.map((g) => g.id), ["b2-opinion", "b2-cause"]);

  const learn = (await get("/api/learn")).data;
  assert.strictEqual(learn.level, "B2");
  assert.ok(learn.round.length > 0 && learn.round.every((w) => w.id.startsWith("b2-up-")), "the round is B2 words");
  assert.ok(learn.round.every((w) => w.sourceLine === "From the B2 word list"));
  assert.strictEqual(learn.counts.total, 30);
  assert.ok(learn.games.find((g) => g.id === "pick").about.includes("B2 word"));
  assert.ok(!learn.games.some((g) => g.about.includes("C1")));

  const free = (await get("/api/freewrite")).data;
  assert.strictEqual(free.level, "B2");
  assert.ok(free.plan.some((s) => s.id === "close" && s.title === "End clearly"));
  assert.deepStrictEqual(free.planWords, { min: 110, max: 170 });
  assert.ok(B2.curriculum.skills.flatMap((s) => s.topics).includes(free.topic));

  const placement = (await get("/api/placement")).data;
  assert.strictEqual(placement.level, "B2");
  assert.strictEqual(placement.status, "open");
  assert.deepStrictEqual(placement.topics, B2.curriculum.placement.topics);

  const levelCheck = (await get("/api/level-check")).data;
  assert.strictEqual(levelCheck.level, "B2");
  assert.deepStrictEqual(levelCheck.words, [160, 230]);
  assert.ok(B2.curriculum.levelCheck.questions.includes(levelCheck.question));
});

test("a B2 check: the AI is told B2, the pass is saved on the B2 skill, the answers say B2 version", async () => {
  await chooseTarget("B2");
  const text = filler(12);
  const before = requests.length;
  const { status, data } = await post("/api/today/check", { skillId: "b2-t1", topic: B2_SKILL1.topics[0], text });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.passed, true);
  await settleBackground();
  const system = requests.slice(before).map((r) => r.system[0].text);
  assert.ok(system.length >= 3, "the fast check, the records and the version");
  assert.ok(system.some((s) => s.includes("Level: B2") && s.includes("a B2 examiner would accept it")));
  assert.ok(system.some((s) => s.includes("Write a B2 version of THEIR writing")));
  assert.ok(system.some((s) => s.includes("working toward B2 in writing") && s.includes("You keep the records")));
  for (const s of system) assert.ok(!s.includes("C1"), "no C1 in what a B2 learner's check sends");

  // Errors say B2 version too.
  const unknown = await post("/api/today/reveal", { taskId: "nope" });
  assert.strictEqual(unknown.status, 400);
  assert.ok(unknown.data.error.includes("The B2 version comes after you have tried"));

  // The B2 skill is passed on the B2 ladder.
  const today = (await get("/api/today")).data;
  assert.strictEqual(today.ladder[0].skills[0].passed, true);
  assert.strictEqual(today.current.id, "b2-t2");
});

test("C1 -> B2 -> C1: both ladders are kept, and a try of the other level never shows", async () => {
  await chooseTarget("C1");
  const c1 = (await get("/api/today")).data;
  assert.strictEqual(c1.level, "C1");
  assert.strictEqual(c1.skill.id, C1.curriculum.skills[0].id);
  assert.ok(c1.ladder.flatMap((s) => s.skills).every((s) => !s.passed), "the B2 pass is not a C1 pass");
  assert.deepStrictEqual(c1.history, {}, "no B2 history on the C1 page");
  assert.strictEqual(c1.open, null);

  // A C1 try that is not passed: a task left open today on the C1 ladder.
  const open = await post("/api/today/check", { skillId: C1.curriculum.skills[0].id, topic: C1.curriculum.skills[0].topics[0], text: "Online shopping is popular." });
  assert.strictEqual(open.status, 200);
  await settleBackground();

  await chooseTarget("B2");
  const b2 = (await get("/api/today")).data;
  assert.strictEqual(b2.level, "B2");
  assert.strictEqual(b2.ladder[0].skills[0].passed, true, "the B2 pass is still there");
  assert.notStrictEqual(b2.kind, "done");
  assert.ok(!b2.open || b2.skill.id.startsWith("b2-"), "an open C1 task never shows on the B2 page");
  assert.ok(b2.skill.id.startsWith("b2-"));

  // A C1 task cannot be continued on the B2 page.
  const wrong = await post("/api/today/hint", { taskId: open.data.taskId, rung: 1 });
  assert.strictEqual(wrong.status, 400);

  await chooseTarget("C1");
  const back = (await get("/api/today")).data;
  assert.strictEqual(back.level, "C1");
  assert.ok(back.open, "back on C1: the open C1 task is still there");
  assert.strictEqual(back.open.taskId, open.data.taskId);
  assert.ok(back.ladder.flatMap((s) => s.skills).every((s) => !s.passed));
});

test("B1 and C2 are not choices any more: the route refuses them and the level stays as it was", async () => {
  await chooseTarget("C1");
  for (const level of ["B1", "C2"]) {
    const refused = await fetch(baseUrl + "/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ targetLevel: level, goal: "General" }) });
    assert.strictEqual(refused.status, 400, level);
  }
  assert.strictEqual((await get("/api/today")).data.level, "C1");
});

test("the Word bank and Learn keep working across levels", async () => {
  await chooseTarget("B2");
  // A B2 core phrase saved on B2, and a B2 Learn word answered right.
  const saved = await post("/api/words/save", { source: "core", id: "b2-v-in-my-view" });
  assert.strictEqual(saved.status, 200);
  const answered = await post("/api/learn/answer", { wordId: "b2-up-b", game: "recall", answer: "strongwordb" });
  assert.strictEqual(answered.status, 200);
  assert.strictEqual(answered.data.correct, true);
  assert.strictEqual((await get("/api/learn")).data.counts.learning, 1);

  await chooseTarget("C1");
  // The saved phrase still shows (its group is not in the C1 file: a plain label), nothing crashes.
  const words = await get("/api/words");
  assert.strictEqual(words.status, 200);
  assert.strictEqual(words.data.level, "C1");
  const mine = words.data.mine.find((e) => e.phrase === "In my view");
  assert.ok(mine, "my B2 phrase is still in my Word bank on C1");
  assert.strictEqual(mine.from, "Core list");
  // Learn on C1 ignores the B2 word's answers, and a B2 word id is not a C1 word.
  const learn = await get("/api/learn");
  assert.strictEqual(learn.status, 200);
  assert.strictEqual(learn.data.counts.total, C1.upgradeWords.items.length);
  assert.strictEqual(learn.data.counts.learning, 0, "the answer about a B2 word is not a C1 word answer");
  assert.ok(learn.data.round.every((w) => !w.id.startsWith("b2-up-") || w.id.startsWith("bank-")));
  const wrongList = await post("/api/learn/answer", { wordId: "b2-up-c", game: "recall", answer: "strongwordc" });
  assert.strictEqual(wrongList.status, 400);
  // The "try to use" and underline helpers also work.
  assert.strictEqual((await get("/api/learn/learned")).status, 200);

  await chooseTarget("B2");
  assert.strictEqual((await get("/api/learn")).data.counts.learning, 1, "back on B2 the answer counts again");
});

test("Think first and the coach stay on the two C1 pilot skills", async () => {
  await chooseTarget("B2");
  const think = await post("/api/today/think", { skillId: "b2-t1", topic: B2_SKILL1.topics[0], notes: ["a"] });
  assert.strictEqual(think.status, 400);
  assert.ok(think.data.error.includes("no Think first"));
  const today = (await get("/api/today")).data;
  assert.strictEqual(today.coachMode, false);
  assert.strictEqual(today.skill.think, null);
  const coach = await post("/api/today/coach", { taskId: "nope", key: "c-idea", action: "start" });
  assert.strictEqual(coach.status, 400);
});

test("the placement and the level check follow the level of the profile", async () => {
  await chooseTarget("B2");
  let seen = null;
  ai.checkLevel = async (input) => {
    seen = input;
    return { result: { band: "solid B1", band_reason: "x", evidence: [], missing: [], summary: "y" }, wordNote: null, costUsd: 0 };
  };
  const question = B2.curriculum.levelCheck.questions[0];
  const checked = await post("/api/level-check", { question, text: filler(170) });
  assert.strictEqual(checked.status, 200);
  assert.strictEqual(seen.curriculum.level, "B2");
  assert.strictEqual((await get("/api/level-check")).data.last.band, "solid B1");

  // A C1 question is not one of the B2 questions, and the B2 check is not a C1 check.
  const c1Question = C1.curriculum.levelCheck.questions[0];
  assert.strictEqual((await post("/api/level-check", { question: c1Question, text: filler(170) })).status, 400);
  await chooseTarget("C1");
  const c1Page = (await get("/api/level-check")).data;
  assert.strictEqual(c1Page.level, "C1");
  assert.strictEqual(c1Page.last, null, "my B2 check is not a C1 check");
  assert.strictEqual(c1Page.question, C1.curriculum.levelCheck.questions[0]);

  // The placement: a profile that has tries on the B2 ladder cannot take it there; on C1 (no C1 tries... except the open one) either.
  await chooseTarget("B2");
  assert.strictEqual((await get("/api/placement")).data.status, "closed");
});

test("the Free write plan check and the analysis are asked at the level", async () => {
  await chooseTarget("B2");
  let planSystem = "";
  ai.askModel = async (request) => {
    planSystem = request.system;
    return { steps: B2.curriculum.skills.length && ["point", "reason1", "reason2", "example", "other_side", "close"].map((id) => ({ id, status: "done", quote: "", note: "A note on " + id + ".", questions: [] })) };
  };
  const plan = await post("/api/freewrite/plan-check", { text: filler(60) });
  assert.strictEqual(plan.status, 200);
  assert.ok(planSystem.includes("a B2 paragraph is about 110 to 170 words"));
  assert.deepStrictEqual(plan.data.steps.map((s) => s.title), ["Make your point", "Give your first reason and explain it", "Give a second, different reason", "Give an example", "Mention the other view", "End clearly"]);

  let analyzeArgs = null;
  ai.analyze = async (...args) => {
    analyzeArgs = args;
    return { analysis: { band: "solid B1", band_evidence: "e", target_feedback: "t", target_questions: [], strengths: [], issues: [], mistakes: [], correct_uses: [], phrase_uses: [], skill_uses: [] }, costUsd: 0 };
  };
  const analysed = await post("/api/analyze", { text: filler(50) });
  assert.strictEqual(analysed.status, 200);
  assert.strictEqual(analyzeArgs[5].level, "B2", "the analysis is given the B2 curriculum");
});

test("the Problem log knows the skill names of every level", () => {
  const names = namesFromLevels(allLevels);
  assert.strictEqual(names.skills["b2-t1"], "B2 test skill 1");
  assert.strictEqual(names.skills[C1.curriculum.skills[0].id], C1.curriculum.skills[0].title);
  assert.strictEqual(names.items["b2-t1|idea"], "A real idea");
  assert.strictEqual(names.items["b2-t1|accuracy"], "Correct English");
});
