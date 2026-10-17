// Tests for POST /api/report (report-routes.js): my "Helpful" / "Not helpful" votes. Real server,
// in-memory database, no AI. The Today context must come from the saved try, never from the browser.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { saveAttempt } = require("../task-store");
const { listUsage, MAX_REPORTS_PER_DAY, MAX_TEXT } = require("../usage-log");
const { loadCurriculum } = require("../curriculum");

const { curriculum } = loadCurriculum();
const SKILL = curriculum.skills[0];
const [FIRST, SECOND, THIRD] = SKILL.checklist.map((item) => item.id);
const SINCE = "2000-01-01T00:00:00.000Z";
const TEXT = "Online shopping is popular and people like it.";
const TASK = "task-report-1";

let baseUrl;
const reports = () => listUsage(1, SINCE).filter((r) => r.kind === "report");

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
  // One saved try of a task: the first item "not yet", one other issue, a C1 version with 2 changes.
  saveAttempt(1, {
    taskId: TASK,
    skillId: SKILL.id,
    topic: "online shopping",
    text: TEXT,
    passed: false,
    result: {
      verdicts: [FIRST, SECOND, THIRD, "accuracy"].map((id, i) => ({
        id,
        verdict: i === 0 ? "not_yet" : "met",
        evidence: "Online shopping",
        reason: "Reason for " + id + ".",
        how_to_fix: i === 0 ? "Do this to fix " + id + "." : "",
        example: "",
      })),
      on_topic: { verdict: "met", reason: "You stay on the topic." },
      other_issues: [{ title: "Missing comma", pattern: "punctuation", quote: "popular and", explanation: "Add a comma.", how_to_fix: "Put a comma.", example: "" }],
      c1_version: {
        text: "Online shopping is widespread and people favour it.",
        changes: [
          { from: "popular", to: "widespread", why: "A stronger word." },
          { from: "like", to: "favour", why: "More formal." },
        ],
      },
    },
  });
});
test.after(() => {
  server.closeAllConnections();
  server.close();
});
test.beforeEach(() => db.exec("DELETE FROM usage_log"));

async function post(body) {
  const response = await fetch(baseUrl + "/api/report", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

test("a vote on a 'What to fix' item gets its context from the saved try", async () => {
  // The browser sends only the ids: a made-up skill, text or quote is ignored.
  const { status, data } = await post({ where: "feedback", vote: "not_helpful", reason: "got_it_wrong", note: " It is fine. ", taskId: TASK, itemId: "c-" + FIRST, skillId: "made-up", text: "made up" });
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(data, { saved: true });
  const [row] = reports();
  assert.strictEqual(row.name, "feedback");
  assert.strictEqual(row.skillId, SKILL.id);
  assert.strictEqual(row.taskId, TASK);
  assert.deepStrictEqual(row.details, {
    vote: "not_helpful",
    reason: "got_it_wrong",
    note: "It is fine.",
    topic: "online shopping",
    text: TEXT,
    tryNumber: 1,
    itemId: "c-" + FIRST,
    itemKind: "checklist",
    title: SKILL.checklist[0].name,
    verdict: "not_yet",
    quote: "Online shopping",
    why: "Reason for " + FIRST + ".",
    howToFix: "Do this to fix " + FIRST + ".",
    point: ["feedback", TASK, 1, "c-" + FIRST].join("|"),
  });
});

test("met points, the accuracy line, on topic and other issues can be voted on too", async () => {
  await post({ where: "feedback", vote: "helpful", taskId: TASK, itemId: "c-" + SECOND });
  await post({ where: "feedback", vote: "helpful", taskId: TASK, itemId: "accuracy" }); // the bare checklist id works as well
  await post({ where: "feedback", vote: "helpful", taskId: TASK, itemId: "topic" });
  await post({ where: "feedback", vote: "not_helpful", reason: "dont_understand", taskId: TASK, itemId: "o-0" });
  const [met, accuracy, topic, other] = reports().map((r) => r.details);
  assert.deepStrictEqual([met.itemKind, met.verdict, met.vote], ["checklist", "met", "helpful"]);
  assert.deepStrictEqual([accuracy.itemId, accuracy.itemKind], ["c-accuracy", "accuracy"]);
  assert.deepStrictEqual([topic.itemId, topic.itemKind, topic.why], ["topic", "on_topic", "You stay on the topic."]);
  assert.deepStrictEqual([other.itemKind, other.title, other.pattern, other.quote, other.why, other.howToFix], ["other_issue", "Missing comma", "punctuation", "popular and", "Add a comma.", "Put a comma."]);
  assert.strictEqual(met.reason, undefined);
});

test("a vote on a numbered C1 change", async () => {
  await post({ where: "c1_change", vote: "not_helpful", reason: "something_else", taskId: TASK, changeIndex: 1 });
  const [row] = reports();
  assert.strictEqual(row.name, "c1_change");
  assert.deepStrictEqual(row.details, {
    vote: "not_helpful", reason: "something_else", topic: "online shopping", text: TEXT, tryNumber: 1,
    changeIndex: 1, from: "like", to: "favour", why: "More formal.", point: ["c1_change", TASK, 1, 1].join("|"),
  });
});

test("a vote on a hint, with the reason only hints have", async () => {
  const hint = { where: "hint", taskId: TASK, itemId: FIRST, rung: 2, hintText: "H".repeat(MAX_TEXT + 500) };
  const { status } = await post({ ...hint, vote: "not_helpful", reason: "gives_away_answer" });
  assert.strictEqual(status, 200);
  const [row] = reports();
  assert.strictEqual(row.name, "hint");
  assert.strictEqual(row.details.reason, "gives_away_answer");
  assert.strictEqual(row.details.itemId, "c-" + FIRST);
  assert.strictEqual(row.details.rung, 2);
  assert.ok(row.details.hintText.startsWith("HHH") && row.details.hintText.length <= MAX_TEXT + 1);
  assert.strictEqual(row.details.point, ["hint", TASK, 1, "c-" + FIRST, 2].join("|"));
  // The other places have no "gives away the answer" reason.
  const other = await post({ where: "feedback", vote: "not_helpful", reason: "gives_away_answer", taskId: TASK, itemId: FIRST });
  assert.strictEqual(other.status, 400);
});

test("an unknown task, item, change or hint is refused and saves nothing", async () => {
  const vote = { vote: "helpful" };
  const bad = [
    { where: "feedback", taskId: "nope", itemId: FIRST },
    { where: "feedback", itemId: FIRST },
    { where: "feedback", taskId: TASK, itemId: "c-nope" },
    { where: "feedback", taskId: TASK, itemId: "o-5" },
    { where: "feedback", taskId: TASK },
    { where: "c1_change", taskId: TASK, changeIndex: 2 },
    { where: "c1_change", taskId: TASK, changeIndex: "0" },
    { where: "c1_change", taskId: "nope", changeIndex: 0 },
    { where: "hint", taskId: TASK, itemId: FIRST, rung: 5, hintText: "x" },
    { where: "hint", taskId: TASK, itemId: FIRST, rung: 1 },
    { where: "hint", taskId: TASK, itemId: "c-nope", rung: 1, hintText: "x" },
    { where: "somewhere", taskId: TASK, itemId: FIRST },
  ];
  for (const body of bad) assert.strictEqual((await post({ ...vote, ...body })).status, 400, JSON.stringify(body));
  assert.strictEqual(reports().length, 0);
});

test("a bad vote, reason or request is refused", async () => {
  const where = { where: "feedback", taskId: TASK, itemId: FIRST };
  assert.strictEqual((await post({ ...where, vote: "maybe" })).status, 400);
  assert.strictEqual((await post({ ...where })).status, 400);
  assert.strictEqual((await post({ ...where, vote: "helpful", reason: "got_it_wrong" })).status, 400); // a reason only goes with "not helpful"
  assert.strictEqual((await post({ ...where, vote: "helpful", note: "hello" })).status, 400);
  assert.strictEqual((await post({ ...where, vote: "not_helpful", reason: "because" })).status, 400);
  assert.strictEqual((await post("{not json")).status, 400);
  assert.strictEqual((await post([1, 2])).status, 400);
  assert.strictEqual(reports().length, 0);
});

test("a note is cut to 300 characters", async () => {
  await post({ where: "feedback", vote: "not_helpful", reason: "something_else", note: "n".repeat(900), taskId: TASK, itemId: FIRST });
  assert.strictEqual(reports()[0].details.note.length, 300);
});

test("Free write: the browser's context is saved, each part cut to size", async () => {
  const issue = { pattern: "word_order", quote: "q".repeat(900), explanation: "e".repeat(900), sentence: "A sentence.", extra: "ignored" };
  const essay = "My essay. ".repeat(500);
  const first = await post({ where: "free_write_issue", vote: "not_helpful", reason: "got_it_wrong", issue, text: essay });
  assert.strictEqual(first.status, 200);
  const hint = await post({ where: "free_write_hint", vote: "not_helpful", reason: "gives_away_answer", issue, rung: 3, hintText: "Try this." });
  assert.strictEqual(hint.status, 200);
  const [one, two] = reports();
  assert.strictEqual(one.name, "free_write_issue");
  assert.strictEqual(one.skillId, null);
  assert.strictEqual(one.taskId, null);
  assert.strictEqual(one.details.pattern, "word_order");
  assert.strictEqual(one.details.quote.length, 600);
  assert.strictEqual(one.details.explanation.length, 600);
  assert.strictEqual(one.details.sentence, "A sentence.");
  assert.strictEqual(one.details.text.length, MAX_TEXT);
  assert.strictEqual(one.details.extra, undefined);
  assert.match(one.details.point, /^free_write_issue\|word_order\|q+\|[0-9a-f]{8}$/);
  assert.strictEqual(two.name, "free_write_hint");
  assert.deepStrictEqual([two.details.rung, two.details.hintText, two.details.reason], [3, "Try this.", "gives_away_answer"]);
  assert.strictEqual(two.details.text, undefined);
});

test("Free write: an issue without a pattern and quote is refused", async () => {
  const vote = { where: "free_write_issue", vote: "helpful", text: "x" };
  assert.strictEqual((await post(vote)).status, 400);
  assert.strictEqual((await post({ ...vote, issue: { pattern: "word_order" } })).status, 400);
  assert.strictEqual((await post({ ...vote, issue: "word_order" })).status, 400);
  assert.strictEqual((await post({ where: "free_write_hint", vote: "helpful", issue: { pattern: "a", quote: "b" }, rung: 0, hintText: "x" })).status, 400);
  assert.strictEqual(reports().length, 0);
});

test("changing a vote saves a newer row for the same point", async () => {
  const body = { where: "feedback", taskId: TASK, itemId: "c-" + FIRST };
  await post({ ...body, vote: "helpful" });
  await post({ ...body, vote: "not_helpful", reason: "got_it_wrong" });
  const [older, newer] = reports();
  assert.strictEqual(older.details.vote, "helpful");
  assert.strictEqual(newer.details.vote, "not_helpful");
  assert.strictEqual(older.details.point, newer.details.point); // the report keeps the newest row of a point
  assert.ok(newer.id > older.id);
});

test("only MAX_REPORTS_PER_DAY votes are kept a day; yesterday's do not count", async () => {
  assert.strictEqual(MAX_REPORTS_PER_DAY, 100);
  const insert = db.prepare("INSERT INTO usage_log (user_id, created_at, kind, name, details) VALUES (1, ?, 'report', 'feedback', '{}')");
  const yesterday = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
  for (let i = 0; i < 5; i++) insert.run(yesterday);
  const now = new Date().toISOString();
  for (let i = 0; i < MAX_REPORTS_PER_DAY - 1; i++) insert.run(now);
  const body = { where: "feedback", vote: "helpful", taskId: TASK, itemId: FIRST };
  assert.strictEqual((await post(body)).status, 200); // the last one that fits
  const over = await post(body);
  assert.strictEqual(over.status, 429);
  assert.match(over.data.error, /tomorrow/);
  assert.strictEqual(reports().length, 5 + MAX_REPORTS_PER_DAY);
});

test("a vote never changes the result, the ladder, the ledger or the saved tries", async () => {
  const snapshot = async () => ({
    today: await (await fetch(baseUrl + "/api/today")).json(),
    attempts: db.prepare("SELECT task_id, skill_id, text, passed, result FROM task_attempts").all(),
    events: db.prepare("SELECT COUNT(*) AS n FROM events").get().n,
    phrases: db.prepare("SELECT COUNT(*) AS n FROM phrase_uses").get().n,
  });
  const before = await snapshot();
  await post({ where: "feedback", vote: "not_helpful", reason: "got_it_wrong", note: "Wrong!", taskId: TASK, itemId: "c-" + FIRST });
  await post({ where: "feedback", vote: "helpful", taskId: TASK, itemId: "c-" + SECOND });
  await post({ where: "c1_change", vote: "helpful", taskId: TASK, changeIndex: 0 });
  await post({ where: "free_write_issue", vote: "not_helpful", reason: "got_it_wrong", issue: { pattern: "word_order", quote: "a b" }, text: "a b c" });
  assert.strictEqual(reports().length, 4);
  assert.deepStrictEqual(await snapshot(), before);
});

test("a failed report is logged as an error row, like any route", async () => {
  await post({ where: "feedback", vote: "helpful", taskId: "nope", itemId: FIRST });
  const errors = listUsage(1, SINCE).filter((r) => r.kind === "error" && r.name === "route");
  assert.strictEqual(errors.length, 1);
  assert.deepStrictEqual([errors[0].details.route, errors[0].details.status], ["/api/report", 400]);
});

test("Learn: a vote on a game and on the page is saved with the round's words, never my writing", async () => {
  const game = await post({ where: "learn_game", vote: "not_helpful", reason: "too_hard", note: "Too fast.", gameId: "gap", words: ["substantial", "x".repeat(100)], text: "made up" });
  assert.deepStrictEqual(game, { status: 200, data: { saved: true } });
  const page = await post({ where: "learn_page", vote: "helpful", words: ["substantial"] });
  assert.strictEqual(page.status, 200);
  const [g, p] = reports();
  assert.strictEqual(g.name, "learn_game");
  assert.deepStrictEqual(g.details, {
    vote: "not_helpful", reason: "too_hard", note: "Too fast.", gameId: "gap", game: "Fill the gap",
    words: ["substantial", "x".repeat(40)], point: "learn_game|gap",
  });
  assert.deepStrictEqual([p.name, p.details.point, p.details.vote], ["learn_page", "learn_page", "helpful"]);
});

test("Learn: an unknown game or a Today reason is refused", async () => {
  assert.strictEqual((await post({ where: "learn_game", vote: "helpful", gameId: "nope" })).status, 400);
  assert.strictEqual((await post({ where: "learn_game", vote: "not_helpful", reason: "got_it_wrong", gameId: "gap" })).status, 400);
  assert.strictEqual((await post({ where: "learn_page", vote: "not_helpful", reason: "gives_away_answer" })).status, 400);
  assert.strictEqual(reports().length, 0);
});
