// End-to-end test of the Today page routes: real server, real database (in memory), the real
// task check with a FAKE API underneath, so it never calls the AI.
// Flow: load today -> change topic -> check (not yet) -> check again (meets C1) -> next skill.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const { checkTask, writeTaskC1, checkTaskRecords } = require("../task-check");
const { settleBackground } = require("../today-routes");
const { TASK_MODEL } = require("../config");
const { DAILY_CHECK_LIMIT, DAILY_LIMIT_ON } = require("../cost-guard");
const { loadCurriculum } = require("../curriculum");

const { curriculum } = loadCurriculum();
const [SKILL1, SKILL2] = curriculum.skills;
const GOOD = "The rapid growth of online shopping has forced many small shops to close.";
const WEAK = "Online shopping is popular and people like it.";

let baseUrl;
let apiCalls = 0; // fast checks only (the calls the page waits for)
let extraCalls = 0; // the C1 version and the records for the ledger

// The C1 version the fake API writes for a text.
const coachVersion = (writing) => "In a coach's words: " + writing;

// The fake API, by the schema it is asked for: the fast check (every item "met" for GOOD, the first
// checklist item "not yet" otherwise), the records for the ledger, or the C1 version.
// Evidence quotes are copied from the writing, so the real validator accepts them.
function fakeCreateMessage(request) {
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const firstWord = writing.split(" ")[0];
  const schema = request.output_config.format.schema;
  let answer;
  if (schema.properties.verdicts) {
    apiCalls++;
    const ids = schema.properties.verdicts.items.properties.id.enum;
    answer = {
      verdicts: ids.map((id, i) => {
        const met = writing === GOOD || i > 0;
        return { id, verdict: met ? "met" : "not_yet", evidence: firstWord, reason: "A plain reason.", fault: "", questions: met ? [] : ["Which shops do you mean?"] };
      }),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [],
      summary: "One short summary.",
    };
  } else if (schema.properties.mistakes) {
    extraCalls++;
    // A "discuss about" text gets one tagged mistake, so the ledger saving can be tested. The records also
    // carry the word upgrade (none here), as in real use.
    answer = { mistakes: writing.includes("discuss about") ? [{ pattern: "discuss_about", sentence: writing, words: "", fix: "" }] : [], correct_uses: [], phrase_uses: [], word_upgrade: [] };
  } else {
    extraCalls++;
    answer = { text: coachVersion(writing), changes: [] };
  }
  return {
    model: TASK_MODEL,
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 200 },
    content: [{ type: "text", text: JSON.stringify(answer) }],
  };
}

test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCreateMessage(request));
  ai.writeTaskC1 = (input) => writeTaskC1(input, async (request) => fakeCreateMessage(request));
  ai.checkTaskRecords = (input) => checkTaskRecords(input, async (request) => fakeCreateMessage(request));
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});

test.after(() => server.close());

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}

async function post(path, body) {
  const response = await fetch(baseUrl + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test("the home page is the Today page", async () => {
  const page = await (await fetch(baseUrl + "/")).text();
  assert.ok(page.includes("today.js"));
  const font = await fetch(baseUrl + "/fonts/literata.woff2");
  assert.strictEqual(font.status, 200);
  assert.strictEqual(font.headers.get("content-type"), "font/woff2");
});

test("first day: skill 1 with its first topic, no AI call", async () => {
  const { status, data } = await get("/api/today");
  assert.strictEqual(status, 200);
  assert.strictEqual(data.kind, "learn");
  assert.strictEqual(data.skill.id, SKILL1.id);
  assert.strictEqual(data.topic, SKILL1.topics[0]);
  assert.strictEqual(data.open, null);
  // "Your focus" needs 5 tries first (focus.js), so there is none yet.
  assert.ok("focus" in data);
  assert.strictEqual(data.focus, null);
  assert.strictEqual(apiCalls, 0);
});

test("Different topic gives the next topic, and own topics are cleaned up and limited", async () => {
  const next = await post("/api/today/topic", { skillId: SKILL1.id, current: SKILL1.topics[0] });
  assert.strictEqual(next.data.topic, SKILL1.topics[1]);
  assert.ok(next.data.taskText.includes(SKILL1.topics[1]));

  const own = await post("/api/today/topic", { skillId: SKILL1.id, own: "  my   city's buses " });
  assert.strictEqual(own.data.topic, "my city's buses");

  const tooLong = await post("/api/today/topic", { skillId: SKILL1.id, own: "x".repeat(81) });
  assert.strictEqual(tooLong.status, 400);
  assert.match(tooLong.data.error, /under 80 characters/);

  const unknown = await post("/api/today/topic", { skillId: "nope" });
  assert.strictEqual(unknown.status, 400);
});

test("empty text is refused without calling the AI", async () => {
  const { status, data } = await post("/api/today/check", { skillId: SKILL1.id, topic: SKILL1.topics[0], text: "   " });
  assert.strictEqual(status, 400);
  assert.strictEqual(data.error, "Write something first.");
  assert.strictEqual(apiCalls, 0);
});

test("a skill that is not today's task cannot be checked", async () => {
  const { status } = await post("/api/today/check", { skillId: SKILL2.id, topic: SKILL2.topics[0], text: GOOD });
  assert.strictEqual(status, 409);
  assert.strictEqual(apiCalls, 0);
});

let taskId;

test("first try: not yet, saved, and the task stays open with its topic after a reload", async () => {
  const { status, data } = await post("/api/today/check", { skillId: SKILL1.id, topic: "my city's buses", text: WEAK });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.passed, false);
  assert.strictEqual(data.tries, 1);
  assert.strictEqual(data.passDays, 0);
  assert.strictEqual(data.result.verdicts[0].verdict, "not_yet");
  assert.ok(data.taskId);
  taskId = data.taskId;
  // The C1 version is kept on the server until I may see it.
  assert.strictEqual(data.result.c1_version, undefined);
  assert.strictEqual(data.c1Available, true);

  const reload = await get("/api/today");
  assert.strictEqual(reload.data.topic, "my city's buses");
  assert.strictEqual(reload.data.open.taskId, taskId);
  assert.strictEqual(reload.data.open.text, WEAK);
  assert.strictEqual(reload.data.open.result.verdicts[0].verdict, "not_yet");
  assert.strictEqual(reload.data.open.result.c1_version, undefined);
});

test("the same text again: the saved result comes back, with no AI call and no try used", async () => {
  const callsBefore = apiCalls;
  const { status, data } = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: "my city's buses", text: "  " + WEAK + "\n" });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.reused, true);
  assert.deepStrictEqual([data.tries, data.triesLeft, data.passed], [1, 4, false]);
  assert.strictEqual(data.result.verdicts[0].verdict, "not_yet");
  assert.strictEqual(apiCalls, callsBefore);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n, 1);
});

test("the daily limit: no AI call once today's checks are used, for tasks and Free write", { skip: !DAILY_LIMIT_ON && "the daily limit is off" }, async () => {
  const insert = db.prepare("INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success) VALUES (1, 'task_check', 'fake', 1, 1, 0, 1)");
  for (let i = 0; i < DAILY_CHECK_LIMIT; i++) insert.run();
  const callsBefore = apiCalls;
  let essays = 0;
  const savedAnalyze = ai.analyze;
  ai.analyze = async () => { essays++; return { analysis: {}, costUsd: 0 }; };

  const task = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: "my city's buses", text: GOOD });
  const essay = await post("/api/analyze", { text: GOOD });
  ai.analyze = savedAnalyze;
  db.exec("DELETE FROM ai_calls WHERE model = 'fake'");

  assert.strictEqual(task.status, 429);
  assert.match(task.data.error, /today's 20 checks/);
  assert.strictEqual(essay.status, 429);
  assert.deepStrictEqual([apiCalls, essays], [callsBefore, 0]);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n, 1);
});

test("a retry cannot change the topic", async () => {
  const { status, data } = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: SKILL1.topics[2], text: GOOD });
  assert.strictEqual(status, 400);
  assert.match(data.error, /cannot change/);
});

test("second try: meets C1 (decided by code), and the next skill opens", async () => {
  const { data } = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: "my city's buses", text: GOOD });
  assert.strictEqual(data.passed, true);
  assert.strictEqual(data.tries, 2);
  assert.strictEqual(data.passDays, 1);
  assert.strictEqual(data.secure, false);
  // After a pass the C1 version is written in its own call (started at once, in the background),
  // and the page asks for it.
  assert.strictEqual(data.result.c1_version, undefined);
  const c1 = await post("/api/today/c1", { taskId });
  assert.strictEqual(c1.status, 200);
  assert.strictEqual(c1.data.c1Version.text, coachVersion(GOOD));
  await settleBackground();
  const saved = JSON.parse(db.prepare("SELECT result FROM task_attempts ORDER BY id DESC").get().result);
  assert.strictEqual(saved.c1_version.text, coachVersion(GOOD), "saved with the try, for the history");

  const rows = db.prepare("SELECT task_id, passed FROM task_attempts ORDER BY id").all();
  assert.deepStrictEqual(rows.map((r) => [r.task_id, r.passed]), [[taskId, 0], [taskId, 1]]);

  const again = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: "my city's buses", text: GOOD });
  assert.strictEqual(again.status, 409);

  const next = await get("/api/today");
  assert.strictEqual(next.data.skill.id, SKILL2.id);
  assert.strictEqual(next.data.position, 2);
  assert.strictEqual(next.data.ladder[0].skills[0].passed, true);
});

test("a failed AI call saves nothing", async () => {
  const before = db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n;
  const saved = ai.checkTask;
  const broken = { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "not json" }] };
  ai.checkTask = (input) => checkTask(input, async () => broken);
  const { status, data } = await post("/api/today/check", { skillId: SKILL2.id, topic: SKILL2.topics[0], text: GOOD });
  ai.checkTask = saved;
  assert.strictEqual(status, 502);
  assert.match(data.error, /not valid JSON/);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n, before);
});

// ---- "Show me a C1 version" (golden rule 3) ----

test("a reveal before any check is refused", async () => {
  assert.strictEqual((await post("/api/today/reveal", {})).status, 400);
  const { status, data } = await post("/api/today/reveal", { taskId: "never-checked" });
  assert.strictEqual(status, 400);
  assert.match(data.error, /Check your writing first/);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_reveals").get().n, 0);
});

test("a reveal closes the task: no more checks or hints, and the skill comes back on a new topic", async () => {
  const first = await post("/api/today/check", { skillId: SKILL2.id, topic: SKILL2.topics[0], text: WEAK });
  assert.strictEqual(first.data.passed, false);
  assert.strictEqual(first.data.result.c1_version, undefined);
  const id = first.data.taskId;

  // Rewrite feedback only comes once the C1 version may be seen.
  const early = await post("/api/today/rewrite", { taskId: id, text: "My new version of it." });
  assert.strictEqual(early.status, 409);

  const shown = await post("/api/today/reveal", { taskId: id });
  assert.strictEqual(shown.status, 200);
  assert.deepStrictEqual(shown.data, { taskId: id, c1Version: { text: coachVersion(WEAK), changes: [] }, closed: true });

  // The task is closed: a check (even with good writing) and a hint are refused, with no AI call.
  const callsBefore = apiCalls;
  const again = await post("/api/today/check", { taskId: id, skillId: SKILL2.id, topic: SKILL2.topics[0], text: GOOD });
  assert.strictEqual(again.status, 409);
  assert.match(again.data.error, /seen the C1 version/);
  assert.strictEqual((await post("/api/today/hint", { taskId: id, rung: 1 })).status, 409);
  assert.strictEqual(apiCalls, callsBefore);

  // "Rewrite it yourself": brief feedback from the small model. Empty text, the checked text
  // or an unknown task get no AI call. Nothing is saved: no try, no ledger event.
  const asked = [];
  ai.askModel = async (request) => {
    asked.push(request);
    return { good: " You now name the shops. ", fix: "" };
  };
  const counts = () => ["task_attempts", "events"].map((t) => db.prepare("SELECT COUNT(*) AS n FROM " + t).get().n);
  const before = counts();
  assert.strictEqual((await post("/api/today/rewrite", { taskId: id, text: "  " })).status, 400);
  assert.strictEqual((await post("/api/today/rewrite", { taskId: id, text: WEAK + "\n" })).status, 400);
  assert.strictEqual((await post("/api/today/rewrite", { taskId: "nope", text: "Anything new." })).status, 400);
  assert.strictEqual(asked.length, 0);
  const feedback = await post("/api/today/rewrite", { taskId: id, text: "Online shopping has forced small shops to close." });
  assert.strictEqual(feedback.status, 200);
  assert.deepStrictEqual(feedback.data, { good: "You now name the shops.", fix: "" });
  assert.strictEqual(asked[0].purpose, "task_rewrite");
  assert.ok(asked[0].user.includes("<rewrite>\nOnline shopping has forced small shops to close.\n</rewrite>"));
  assert.ok(asked[0].user.includes(coachVersion(WEAK)));
  assert.deepStrictEqual(counts(), before);

  // The same skill, as a new task, on another topic. The revealed task stays not passed.
  const next = await get("/api/today");
  assert.deepStrictEqual([next.data.kind, next.data.skill.id, next.data.open], ["learn", SKILL2.id, null]);
  assert.notStrictEqual(next.data.topic, SKILL2.topics[0]);
  assert.strictEqual(next.data.ladder[0].skills[1].passed, false);

  // A pass still needs my own writing: the coach's C1 version is refused on the new task too.
  const copied = await post("/api/today/check", { skillId: SKILL2.id, topic: next.data.topic, text: coachVersion(WEAK) });
  assert.strictEqual(copied.status, 409);
  assert.match(copied.data.error, /coach's C1 version/);
  // A near-copy (one word changed) is refused too, and a refusal never uses a try.
  const attemptsBefore = db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n;
  const nearCopy = await post("/api/today/check", { skillId: SKILL2.id, topic: next.data.topic, text: coachVersion(WEAK).replace("like", "love") });
  assert.strictEqual(nearCopy.status, 409);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_attempts").get().n, attemptsBefore);
  assert.strictEqual(apiCalls, callsBefore);
});

// ---- Hints and the 5-try limit (build step 5) ----

test("hints, then 5 tries: the fifth not yet closes the task, a 6th try is refused, the same skill comes back on a new topic", async () => {
  const hintCalls = [];
  ai.askModel = async (request) => {
    hintCalls.push(request);
    return { hint: "Which part of the shopping do you mean?" };
  };
  const firstItem = SKILL2.checklist[0];
  const body = { skillId: SKILL2.id, topic: SKILL2.topics[0], text: WEAK };

  // Try 1: not yet. The hints are about the first not-yet item (the fake fails the first one).
  const one = await post("/api/today/check", body);
  assert.strictEqual(one.status, 200);
  assert.deepStrictEqual([one.data.tries, one.data.triesLeft, one.data.hintItem], [1, 4, firstItem.id]);
  const id = one.data.taskId;

  const hint = await post("/api/today/hint", { taskId: id, rung: 1 });
  assert.strictEqual(hint.status, 200);
  // The first item of hedging ("claim") is an idea item: it gets the thinking ladder, and its
  // first hint is a new question (not the one the check asked).
  assert.strictEqual(firstItem.kind, "idea");
  assert.deepStrictEqual(hint.data, { rung: 1, hint: "Which part of the shopping do you mean?", lastRung: false, name: "Ask yourself", itemId: firstItem.id });
  assert.ok(hintCalls[0].user.includes(firstItem.text), "the hint prompt holds the checklist text written for the AI");
  assert.ok(hintCalls[0].user.includes(WEAK));
  assert.ok(hintCalls[0].user.includes("Questions already asked (do not ask these again):\n- Which shops do you mean?"));
  assert.ok(hintCalls[0].user.includes("HINT 1, ASK YOURSELF"));

  // The check kept the question on the not-yet idea item, and the page gets it.
  assert.deepStrictEqual(one.data.result.verdicts[0].questions, ["Which shops do you mean?"]);
  assert.deepStrictEqual(one.data.result.verdicts[1].questions, []);

  // The first question never ends in an error: when the small model only writes questions that are too
  // long, the check's own question comes instead (and the plain move question if the check had none).
  const normalAsk = ai.askModel;
  ai.askModel = async () => ({ hint: "When the shops close because of online shopping, which kind of shop and which street do you mean exactly?" });
  const fallback = await post("/api/today/hint", { taskId: id, rung: 1 });
  assert.strictEqual(fallback.status, 200);
  assert.deepStrictEqual(fallback.data, { rung: 1, hint: "Which shops do you mean?", lastRung: false, name: "Ask yourself", fallback: true, itemId: firstItem.id });
  ai.askModel = normalAsk;

  assert.strictEqual((await post("/api/today/hint", { taskId: id, rung: 9 })).status, 400);
  assert.strictEqual((await post("/api/today/hint", { taskId: "nope", rung: 1 })).status, 400);

  // A reload keeps the hint item and the tries left.
  const reload = await get("/api/today");
  assert.deepStrictEqual([reload.data.open.triesLeft, reload.data.open.hintItem, reload.data.maxTries], [4, firstItem.id, 5]);

  // Tries 2 to 5 (new texts, each with a tagged mistake): still not yet. After the fifth
  // there are no tries and no hints left.
  const two = await post("/api/today/check", { ...body, taskId: id, text: "We discuss about online shopping." });
  const three = await post("/api/today/check", { ...body, taskId: id, text: "We discuss about online shopping a lot." });
  const fourth = await post("/api/today/check", { ...body, taskId: id, text: "We discuss about online shopping a lot today." });
  const five = await post("/api/today/check", { ...body, taskId: id, text: "We discuss about online shopping a lot of days." });
  assert.strictEqual(two.data.tries, 2);
  assert.deepStrictEqual([three.data.tries, three.data.triesLeft, three.data.passed], [3, 2, false]);
  assert.deepStrictEqual([fourth.data.tries, fourth.data.triesLeft], [4, 1]);
  assert.deepStrictEqual([five.data.tries, five.data.triesLeft, five.data.hintItem, five.data.passed], [5, 0, null, false]);
  // After the last try, the page may ask for the C1 version (not before).
  assert.strictEqual(fourth.data.result.c1_version, undefined);
  assert.strictEqual((await post("/api/today/c1", { taskId: id })).data.c1Version.text, coachVersion("We discuss about online shopping a lot of days."));

  // Their mistakes went to the ledger as task events (the records call, in the background), all in
  // the session of this task.
  await settleBackground();
  const events = db.prepare("SELECT pattern, sentence, outcome, session_id, source FROM events ORDER BY id").all();
  assert.deepStrictEqual(events.map((e) => [e.pattern, e.outcome, e.session_id, e.source]), [
    ["discuss_about", "error", id, "task"],
    ["discuss_about", "error", id, "task"],
    ["discuss_about", "error", id, "task"],
    ["discuss_about", "error", id, "task"],
  ]);
  const ledger = await get("/api/ledger");
  assert.strictEqual(ledger.data[0].errors, 4);
  assert.strictEqual((await post("/api/today/hint", { taskId: id, rung: 2 })).status, 409);

  // A 6th try is refused before the AI is called.
  const callsBefore = apiCalls;
  const six = await post("/api/today/check", { ...body, taskId: id, text: "A sixth text." });
  assert.strictEqual(six.status, 409);
  assert.match(six.data.error, /used your 5 tries/);
  assert.strictEqual(apiCalls, callsBefore);

  // The page moves on at once: the same skill again as a new task on a new topic, and the old task stays not passed.
  const after = await get("/api/today");
  assert.deepStrictEqual([after.data.kind, after.data.skill.id, after.data.open], ["learn", SKILL2.id, null]);
  assert.notStrictEqual(after.data.topic, SKILL2.topics[0]);
  assert.strictEqual(after.data.ladder[0].skills[1].passed, false);
});

test("GET /api/costs: today's and this month's cost, and today's checks", async () => {
  const { status, data } = await get("/api/costs");
  assert.strictEqual(status, 200);
  const checks = db.prepare("SELECT COUNT(*) AS n FROM ai_calls WHERE purpose = 'task_check'").get().n;
  assert.strictEqual(data.checksToday, checks);
  assert.strictEqual(data.dailyLimit, DAILY_LIMIT_ON ? DAILY_CHECK_LIMIT : null);
  assert.ok(data.todayUsd > 0);
  assert.ok(data.monthUsd >= data.todayUsd);
});

test("practise a passed skill from the ladder: its own task, it never takes over today's task", async () => {
  // Only a passed skill can be practised.
  const notPassed = await get("/api/today?skill=" + SKILL2.id);
  assert.strictEqual(notPassed.status, 400);
  assert.match(notPassed.data.error, /once you have passed it/);
  const refused = await post("/api/today/check", { skillId: SKILL2.id, topic: SKILL2.topics[0], text: WEAK, practice: true });
  assert.strictEqual(refused.status, 400);

  // Skill 1 was passed, so it can be practised, even when nothing else is left today.
  const page = await get("/api/today?skill=" + SKILL1.id);
  assert.strictEqual(page.status, 200);
  assert.strictEqual(page.data.kind, "practice");
  assert.strictEqual(page.data.skill.id, SKILL1.id);
  assert.strictEqual(page.data.open, null);
  assert.strictEqual(page.data.ladder[0].skills[0].title, SKILL1.title);

  // Without "practice", skill 1 is not today's task.
  const plain = await post("/api/today/check", { skillId: SKILL1.id, topic: page.data.topic, text: WEAK });
  assert.strictEqual(plain.status, 409);

  const first = await post("/api/today/check", { skillId: SKILL1.id, topic: page.data.topic, text: WEAK, practice: true });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.data.passed, false);
  const id = first.data.taskId;

  // Today's page is unchanged; picking skill 1 again brings the practice task back as I left it.
  const today = await get("/api/today");
  assert.deepStrictEqual([today.data.kind, today.data.skill.id, today.data.open], ["learn", SKILL2.id, null]);
  const again = await get("/api/today?skill=" + SKILL1.id);
  assert.strictEqual(again.data.open.taskId, id);
  assert.strictEqual(again.data.open.tries, 1);

  // A pass counts like any pass, but a second pass on the same day does not make it secure.
  const second = await post("/api/today/check", { taskId: id, skillId: SKILL1.id, topic: page.data.topic, text: GOOD });
  assert.strictEqual(second.data.passed, true);
  assert.deepStrictEqual([second.data.passDays, second.data.secure], [1, false]);
});

test("grammar fix: offered after 3 errors in real writing, gone once a fix is finished today", async () => {
  db.exec("DELETE FROM events");
  assert.strictEqual((await get("/api/today")).data.grammarFix, null);

  const insert = db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (1, ?, ?, 'error', ?, 'task', ?)"
  );
  ["2026-10-01", "2026-10-02", "2026-10-03"].forEach((d, i) =>
    insert.run("comma_splice", "Prices rose, people bought less.", "t" + i, d + "T10:00:00Z")
  );
  const offered = (await get("/api/today")).data.grammarFix;
  assert.deepStrictEqual(offered, { pattern: "comma_splice", title: "joining two sentences (no comma splice)", errors: 3 });

  // The fix is the quiz: one answer for each of the 4 steps in one run (the "own" step is judged by a fake small model).
  const realAskModel = ai.askModel;
  ai.askModel = async () => ({ verdict: "correct", comment: "Clear." });
  try {
    const run = { pattern: "comma_splice", quizId: "fix1" };
    await post("/api/practice", { ...run, step: "pick", item: 0, answer: 1 });
    await post("/api/practice", { ...run, step: "fill", item: 0, answer: "so" });
    await post("/api/practice", { ...run, step: "rewrite", item: 0, answer: "My phone died. I could not call you." });
    assert.notStrictEqual((await get("/api/today")).data.grammarFix, null, "a half-finished fix is still offered");
    const own = await post("/api/practice", { ...run, step: "own", answer: "The trains were late, so we took a taxi." });
    assert.strictEqual(own.status, 200);
  } finally {
    ai.askModel = realAskModel;
  }
  assert.strictEqual((await get("/api/today")).data.grammarFix, null);
  db.exec("DELETE FROM events");
});

// ---- The problem log (usage-log.js): AI slips and errors ----

const { listUsage } = require("../usage-log");
const SINCE = "2000-01-01T00:00:00.000Z";
const usage = (kind) => listUsage(1, SINCE).filter((row) => row.kind === kind);

// A practice task for skill 1 (a passed skill, so it can always be started), checked once with WEAK.
async function startPractice(text = WEAK) {
  const page = await get("/api/today?skill=" + SKILL1.id);
  const first = await post("/api/today/check", { skillId: SKILL1.id, topic: page.data.topic, text, practice: true });
  assert.strictEqual(first.status, 200);
  return { taskId: first.data.taskId, topic: page.data.topic };
}

test("a rejected AI answer: the page gets a 502, and the log gets a quality row and an error row", async () => {
  db.exec("DELETE FROM usage_log");
  const saved = ai.checkTask;
  ai.checkTask = (input) =>
    checkTask(input, async (request) => {
      const response = fakeCreateMessage(request);
      const answer = JSON.parse(response.content[0].text);
      answer.verdicts[0].evidence = "a quote the AI made up";
      response.content[0].text = JSON.stringify(answer);
      return response;
    });
  const page = await get("/api/today?skill=" + SKILL1.id);
  const { status } = await post("/api/today/check", { skillId: SKILL1.id, topic: page.data.topic, text: WEAK, practice: true });
  ai.checkTask = saved;
  assert.strictEqual(status, 502);

  const [slip] = usage("quality");
  assert.strictEqual(slip.name, "rejected");
  assert.strictEqual(slip.skillId, SKILL1.id);
  assert.ok(slip.details.problems.length > 0);
  const [error] = usage("error");
  assert.strictEqual(error.name, "route");
  assert.strictEqual(error.details.route, "/api/today/check");
  assert.strictEqual(error.details.status, 502);
  assert.match(error.details.message, /did not pass our checks/);
});

test("a failed route logs an error row; a bad JSON request is a 400 error row", async () => {
  db.exec("DELETE FROM usage_log");
  assert.strictEqual((await post("/api/today/hint", { taskId: "nope", rung: 1 })).status, 400);
  const response = await fetch(baseUrl + "/api/today/check", { method: "POST", body: "{not json" });
  assert.strictEqual(response.status, 400);
  assert.deepStrictEqual(usage("error").map((row) => [row.details.route, row.details.status]), [
    ["/api/today/hint", 400],
    ["/api/today/check", 400],
  ]);
});

test("a hint with a grammar word swapped for plain words writes a plain_words row", async () => {
  const { taskId } = await startPractice();
  db.exec("DELETE FROM usage_log");
  const saved = ai.askModel;
  ai.askModel = async () => ({ hint: "Look at the cleft in your first sentence." });
  const hint = await post("/api/today/hint", { taskId, rung: 2 });
  ai.askModel = saved;
  assert.strictEqual(hint.status, 200);
  assert.ok(!hint.data.hint.includes("cleft"));
  const [row] = usage("quality");
  assert.strictEqual(row.name, "plain_words");
  assert.strictEqual(row.skillId, SKILL1.id);
  assert.deepStrictEqual(row.details.swapped, ["cleft"]);
});

// ---- The problem log: check summaries and actions ----

const actions = (name) => usage("action").filter((row) => row.name === name);

test("a check writes one check row with the try, the kind, what was not yet and the time", async () => {
  db.exec("DELETE FROM usage_log");
  const { taskId } = await startPractice(); // try 1 of a practice task, WEAK
  const two = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic: (await get("/api/today?skill=" + SKILL1.id)).data.open.topic, text: GOOD });
  assert.strictEqual(two.status, 200);

  const rows = usage("check").filter((r) => r.name === "task"); // the records calls write "task_records" rows
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual(rows.map((r) => [r.name, r.skillId, r.taskId]), [["task", SKILL1.id, taskId], ["task", SKILL1.id, taskId]]);
  const [one, passed] = rows.map((r) => r.details);
  assert.deepStrictEqual([one.try, one.kind, one.passed], [1, "practice", false]);
  assert.deepStrictEqual(one.notYet, [SKILL1.checklist[0].id]); // the fake fails the first item of WEAK
  assert.strictEqual(one.onTopic, true);
  assert.strictEqual(one.words, WEAK.split(" ").length);
  assert.ok(Number.isInteger(one.ms) && one.ms >= 0);
  assert.deepStrictEqual([passed.try, passed.passed, passed.notYet], [2, true, []]);
  assert.ok(!JSON.stringify(rows).includes(GOOD), "the log keeps no writing, only mistake sentences");
});

test("a mistake in the writing is logged with its tag and sentence", async () => {
  db.exec("DELETE FROM usage_log");
  const page = await get("/api/today?skill=" + SKILL1.id);
  const text = "I want to discuss about the plan.";
  await post("/api/today/check", { skillId: SKILL1.id, topic: page.data.topic, text, practice: true });
  await settleBackground();
  const row = usage("check").find((r) => r.name === "task_records");
  assert.deepStrictEqual(row.details.mistakes, [{ pattern: "discuss_about", sentence: text }]);
});

test("a hint, a topic swap, an own topic and a rewrite check each write an action row", async () => {
  const { taskId } = await startPractice();
  db.exec("DELETE FROM usage_log");
  const savedAsk = ai.askModel;
  ai.askModel = async () => ({ hint: "Look at the start of your sentence." });
  const hint = await post("/api/today/hint", { taskId, rung: 1 });
  ai.askModel = savedAsk;
  const [hintRow] = actions("hint");
  assert.deepStrictEqual([hintRow.skillId, hintRow.taskId, hintRow.details.itemId, hintRow.details.rung], [SKILL1.id, taskId, hint.data.itemId, hint.data.rung]);

  await post("/api/today/topic", { skillId: SKILL1.id, current: SKILL1.topics[0] });
  await post("/api/today/topic", { skillId: SKILL1.id, own: "Space travel" });
  assert.deepStrictEqual(actions("topic_changed").map((r) => [r.skillId, r.details]), [
    [SKILL1.id, { where: "today", how: "swap" }],
    [SKILL1.id, { where: "today", how: "own", topic: "Space travel" }],
  ]);

  // The C1 version may be seen after the reveal; then "Rewrite it yourself" is checked.
  await post("/api/today/reveal", { taskId });
  ai.askModel = async () => ({ good: "You make a clear claim now.", fix: "" });
  const rewrite = await post("/api/today/rewrite", { taskId, text: "Online shopping has forced many shops to close down." });
  ai.askModel = savedAsk;
  assert.strictEqual(rewrite.status, 200);
  assert.deepStrictEqual(actions("rewrite_checked").map((r) => [r.skillId, r.taskId]), [[SKILL1.id, taskId]]);
});

test("a reveal writes an action row: open task, after a pass, after the last try", async () => {
  // 1. Open task.
  const open = await startPractice();
  db.exec("DELETE FROM usage_log");
  assert.strictEqual((await post("/api/today/reveal", { taskId: open.taskId })).data.closed, true);
  // 2. After a pass.
  const page = await get("/api/today?skill=" + SKILL1.id);
  const pass = await post("/api/today/check", { skillId: SKILL1.id, topic: page.data.topic, text: GOOD, practice: true });
  assert.strictEqual(pass.data.passed, true);
  await post("/api/today/reveal", { taskId: pass.data.taskId });
  // 3. After the last try (5 tries, all not yet).
  const body = { skillId: SKILL1.id, topic: (await get("/api/today?skill=" + SKILL1.id)).data.topic, text: WEAK, practice: true };
  const first = await post("/api/today/check", body);
  const topic = body.topic;
  await post("/api/today/check", { ...body, taskId: first.data.taskId, text: WEAK + " Second." });
  await post("/api/today/check", { ...body, taskId: first.data.taskId, text: WEAK + " Third.", topic });
  await post("/api/today/check", { ...body, taskId: first.data.taskId, text: WEAK + " Fourth.", topic });
  await post("/api/today/check", { ...body, taskId: first.data.taskId, text: WEAK + " Fifth.", topic });
  await post("/api/today/reveal", { taskId: first.data.taskId });

  assert.deepStrictEqual(actions("reveal").map((r) => r.details.when), ["open", "after_pass", "after_last_try"]);
});

test("the same text again writes a 'reused' action and no second check row", async () => {
  const { taskId } = await startPractice();
  db.exec("DELETE FROM usage_log");
  const topic = (await get("/api/today?skill=" + SKILL1.id)).data.open.topic;
  const again = await post("/api/today/check", { taskId, skillId: SKILL1.id, topic, text: WEAK });
  assert.strictEqual(again.data.reused, true);
  assert.deepStrictEqual(actions("reused").map((r) => [r.taskId, r.details.where]), [[taskId, "task"]]);
  assert.strictEqual(usage("check").length, 0);
});

test("a copy of the C1 version is refused and written as a 'copy_refused' action", async () => {
  const { taskId } = await startPractice();
  const topic = (await get("/api/today?skill=" + SKILL1.id)).data.open.topic;
  const c1 = (await post("/api/today/reveal", { taskId })).data.c1Version.text;
  db.exec("DELETE FROM usage_log");
  const copy = await post("/api/today/check", { skillId: SKILL1.id, topic, text: c1, practice: true });
  assert.strictEqual(copy.status, 409);
  assert.deepStrictEqual(actions("copy_refused").map((r) => r.skillId), [SKILL1.id]);
  assert.strictEqual(usage("check").length, 0);
});

// ---- Think first (pilot skills) ----

test("GET /api/today sends no Think first for a normal skill, and no think check", async () => {
  const { data } = await get("/api/today");
  assert.strictEqual(data.skill.think, null);
  assert.strictEqual(data.thinkCheck, null);
});

test("POST /api/today/think checks my notes with the small model, saves them and reuses the same notes", async () => {
  const chain = curriculum.skills.find((s) => s.id === "c1-cause-chain");
  const original = ai.askModel;
  let calls = 0;
  ai.askModel = async () => {
    calls++;
    return { rows: [1, 2, 3].map((n) => ({ n, verdict: "ok", reason: "" })), arrows: [{ from: 1, to: 2, status: "clear", questions: [] }, { from: 2, to: 3, status: "jump", questions: ["What do the mistakes cost the company?"] }] };
  };
  try {
    const notes = ["people sleep less", "tired brain, more mistakes at work", "companies cut jobs", ""];
    const first = await post("/api/today/think", { skillId: chain.id, topic: "Sleep", notes });
    assert.strictEqual(first.status, 200);
    assert.strictEqual(first.data.ready, false);
    assert.strictEqual(first.data.toFix, 1);
    assert.deepStrictEqual(first.data.arrows[1].questions, ["What do the mistakes cost the company?"]);
    const again = await post("/api/today/think", { skillId: chain.id, topic: "Sleep", notes });
    assert.strictEqual(again.data.reused, true);
    assert.strictEqual(calls, 1);
    // A normal skill has no Think first.
    const normal = await post("/api/today/think", { skillId: curriculum.skills[0].id, topic: "Sleep", notes });
    assert.strictEqual(normal.status, 400);
    // The call is logged with its purpose by the real small-model function; here only the route is tested.
    assert.strictEqual((await post("/api/today/think", { skillId: chain.id, topic: "Sleep", notes: "x" })).status, 400);
  } finally {
    ai.askModel = original;
  }
});

// ---- The split check (COACH-MODE.md, "Speed"): what to do on demand, the C1 version on its own ----

test("POST /api/today/fix: what to do for one point, written once when I open it, then saved", async () => {
  const { taskId } = await startPractice(); // WEAK: the first checklist item is not yet
  const itemId = SKILL1.checklist[0].id;
  const original = ai.askModel;
  const asked = [];
  ai.askModel = async (request) => {
    asked.push(request);
    return { how_to_fix: "Put a describing word and a change in front of 'Online'.", example: "The steady decline of local cinemas has left villages without a meeting place.", correct: "", questions: ["Which change do you mean?"] };
  };
  try {
    const first = await post("/api/today/fix", { taskId, key: "c-" + itemId });
    assert.strictEqual(first.status, 200);
    assert.strictEqual(first.data.how_to_fix, "Put a describing word and a change in front of 'Online'.");
    assert.ok(first.data.example.startsWith("The steady decline"));
    assert.strictEqual(asked.length, 1);
    // A language point never has questions (only an idea point without questions gets some).
    assert.ok(asked[0].user.includes("Leave questions empty."));
    assert.deepStrictEqual(first.data.questions, []);

    // Opening it again (or after a reload) costs nothing: it is saved with the try.
    const again = await post("/api/today/fix", { taskId, key: "c-" + itemId });
    assert.deepStrictEqual(again.data, first.data);
    assert.strictEqual(asked.length, 1);
    const reload = await get("/api/today?skill=" + SKILL1.id);
    assert.strictEqual(reload.data.open.result.verdicts[0].how_to_fix, first.data.how_to_fix);

    // A met point, an unknown point or an unknown task has nothing to fix.
    assert.strictEqual((await post("/api/today/fix", { taskId, key: "c-accuracy" })).status, 400);
    assert.strictEqual((await post("/api/today/fix", { taskId, key: "o-0" })).status, 400);
    assert.strictEqual((await post("/api/today/fix", { taskId: "nope", key: "c-" + itemId })).status, 400);
  } finally {
    ai.askModel = original;
  }
});

test("POST /api/today/fix: the example may share a word the skill teaches ('a lack of'), never a word of my topic", async () => {
  assert.ok(SKILL1.usefulLanguage.includes("a lack of ..."), "the first skill teaches 'a lack of ...'");
  const original = ai.askModel;
  const fixWith = async (example) => {
    const { taskId } = await startPractice("Online shopping keeps growing, and a lack of shops hurts towns.");
    ai.askModel = async () => ({ how_to_fix: "Start with the change as one idea.", example, correct: "", questions: [] });
    return (await post("/api/today/fix", { taskId, key: "c-" + SKILL1.checklist[0].id })).data.example;
  };
  try {
    assert.strictEqual(await fixWith("A lack of buses leaves villages cut off."), "A lack of buses leaves villages cut off.");
    assert.strictEqual(await fixWith("A lack of shops leaves villages cut off."), "", "'shops' is a word of my topic");
  } finally {
    ai.askModel = original;
  }
});

test("the C1 version is only written when I may see it, and a failed one leaves the task open", async () => {
  const { taskId } = await startPractice();
  // Not passed and tries left: no C1 version yet.
  assert.strictEqual((await post("/api/today/c1", { taskId })).status, 409);
  await settleBackground();
  const saved = () => JSON.parse(db.prepare("SELECT result FROM task_attempts WHERE task_id = ? ORDER BY id DESC").get(taskId).result);
  assert.strictEqual(saved().c1_version, undefined, "a not-yet try gets no C1 version written");

  // "Show me a C1 version" writes it; if that fails, the task stays open and nothing is saved.
  const original = ai.writeTaskC1;
  ai.writeTaskC1 = async () => {
    throw Object.assign(new Error("The C1 version did not come out right. Try again."), { status: 502 });
  };
  const failed = await post("/api/today/reveal", { taskId });
  ai.writeTaskC1 = original;
  assert.strictEqual(failed.status, 502);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM task_reveals WHERE task_id = ?").get(taskId).n, 0);

  const shown = await post("/api/today/reveal", { taskId });
  assert.strictEqual(shown.status, 200);
  assert.strictEqual(shown.data.closed, true);
  assert.strictEqual(shown.data.c1Version.text, coachVersion(WEAK));
  assert.strictEqual(saved().c1_version.text, coachVersion(WEAK));
  // Asking again gives the same saved version, with no new call.
  const calls = extraCalls;
  const again = await post("/api/today/c1", { taskId });
  assert.strictEqual(again.data.c1Version.text, coachVersion(WEAK));
  assert.strictEqual(extraCalls, calls);
});
