// Tests for the votes added on 2026-10-22 (COACHING-CHECK M3, M4 and F6): "Helpful" / "Not helpful" on
// an "I don't understand" reply (where: "explain"), on a line of the coach in "Fix it together"
// (where: "coach") and on a Think first result (where: "think"). Real server, in-memory database, no AI.
// The context always comes from the saved try or the saved thinking check, never from the browser.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { saveAttempt } = require("../task-store");
const { listUsage } = require("../usage-log");
const { loadCurriculum } = require("../curriculum");
const { buildReport, reportToMarkdown } = require("../usage-report");
const { COACH_RULES } = require("../coach");

const { curriculum } = loadCurriculum();
const SKILL = curriculum.skills.find((s) => s.id === "c1-cause-chain");
const SINCE = "2000-01-01T00:00:00.000Z";
const TEXT = "Shops want good reviews. The air is fresher.";
const TASK = "task-votes-1";
const NOTES = ["shops want reviews", "buyers trust them"];

let baseUrl;
const reports = () => listUsage(1, SINCE).filter((r) => r.kind === "report");

// A coach point as coach.js saves it: the chat of the first idea point.
const POINT_STATE = {
  stage: "ask", rung: 1, misses: 0, pool: [], asked: [], question: "", line: "", parts: null, missing: 0, directions: null, direction: "", answer: "",
  frameKind: "", anchor: null, feedback: "", explained: [], rules: COACH_RULES,
  turns: [
    { who: "coach", text: "‘The air is fresher’ does not say what exactly changes yet." },
    { who: "you", text: "I don't know." },
    { who: "coach", text: "What do people do differently after that?" },
  ],
};

test.before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
  saveAttempt(1, {
    taskId: TASK,
    skillId: SKILL.id,
    topic: "online reviews",
    text: TEXT,
    passed: false,
    result: {
      verdicts: [...SKILL.checklist.map((i) => i.id), "accuracy"].map((id) => ({
        id,
        verdict: id === "chain" ? "not_yet" : "met",
        evidence: "The air is fresher",
        reason: "'The air is fresher' does not say what exactly changes.",
        fault: "",
        questions: [],
      })),
      on_topic: { verdict: "met", reason: "On topic." },
      other_issues: [],
      small_things: [],
      explained: { "c-chain": [{ answer: "Look at 'The air is fresher': it names no change.", fallback: false }] },
      coach: { calls: 1, text: "", keepNoteShown: true, points: { "c-chain": POINT_STATE }, checked: null, extra: [], answers: 0 },
    },
  });
  db.prepare("INSERT INTO think_checks (user_id, task_id, notes, result, date) VALUES (?, ?, ?, ?, ?)").run(
    1,
    SKILL.id + "|online reviews",
    JSON.stringify(NOTES),
    JSON.stringify({
      rows: [{ index: 0, id: "start", note: NOTES[0], ok: true, reason: "" }, { index: 1, id: "then1", note: NOTES[1], ok: false, reason: "This note does not say what changes." }],
      arrows: [{ fromIndex: 0, toIndex: 1, from: NOTES[0], to: NOTES[1], status: "jump", questions: ["What happens between the two?"] }],
      ready: false,
      toFix: 1,
    }),
    new Date().toISOString()
  );
});
test.after(() => {
  server.closeAllConnections();
  server.close();
});
test.beforeEach(() => db.exec("DELETE FROM usage_log"));

async function post(body) {
  const response = await fetch(baseUrl + "/api/report", { method: "POST", body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

test("M4: a vote on a line of the coach reads the line from the saved dialogue", async () => {
  const { status } = await post({ where: "coach", vote: "not_helpful", reason: "dont_understand", taskId: TASK, itemId: "c-chain", turn: 2, why: "made up" });
  assert.strictEqual(status, 200);
  const [row] = reports();
  assert.strictEqual(row.name, "coach");
  assert.strictEqual(row.skillId, SKILL.id);
  assert.strictEqual(row.taskId, TASK);
  assert.strictEqual(row.details.why, "What do people do differently after that?");
  assert.strictEqual(row.details.turn, 2);
  assert.strictEqual(row.details.itemId, "c-chain");
  assert.strictEqual(row.details.title, SKILL.checklist[0].name);
  assert.strictEqual(row.details.text, TEXT);
  assert.strictEqual(row.details.point, ["coach", TASK, 1, "c-chain", 2].join("|"));
});

test("M4: only a line of the coach can be voted on; unknown points and turns are refused", async () => {
  assert.strictEqual((await post({ where: "coach", vote: "helpful", taskId: TASK, itemId: "c-chain", turn: 1 })).status, 400, "my own line");
  assert.strictEqual((await post({ where: "coach", vote: "helpful", taskId: TASK, itemId: "c-chain", turn: 9 })).status, 400);
  assert.strictEqual((await post({ where: "coach", vote: "helpful", taskId: TASK, itemId: "c-nope", turn: 0 })).status, 400);
  assert.strictEqual((await post({ where: "coach", vote: "helpful", taskId: TASK, itemId: "c-chain" })).status, 400);
  assert.strictEqual((await post({ where: "coach", vote: "helpful", taskId: "nope", itemId: "c-chain", turn: 0 })).status, 400);
  assert.strictEqual(reports().length, 0);
  assert.strictEqual((await post({ where: "coach", vote: "helpful", taskId: TASK, itemId: "c-chain", turn: 0 })).status, 200);
});

test("M3: a vote on an 'I don't understand' reply reads the reply from the saved try", async () => {
  const { status } = await post({ where: "explain", vote: "helpful", taskId: TASK, itemId: "c-chain", explainIndex: 0 });
  assert.strictEqual(status, 200);
  const [row] = reports();
  assert.strictEqual(row.name, "explain");
  assert.strictEqual(row.details.why, "Look at 'The air is fresher': it names no change.");
  assert.strictEqual(row.details.checkReason, "'The air is fresher' does not say what exactly changes.");
  assert.strictEqual(row.details.explainIndex, 0);
  assert.strictEqual((await post({ where: "explain", vote: "helpful", taskId: TASK, itemId: "c-chain", explainIndex: 3 })).status, 400);
  assert.strictEqual((await post({ where: "explain", vote: "helpful", taskId: TASK, itemId: "c-varied", explainIndex: 0 })).status, 400);
});

test("F6: a vote on a Think first result reads the notes and what the check said from the saved check", async () => {
  const { status } = await post({ where: "think", vote: "not_helpful", reason: "got_it_wrong", note: "It was fine.", skillId: SKILL.id, topic: "online reviews", why: "made up" });
  assert.strictEqual(status, 200);
  const [row] = reports();
  assert.strictEqual(row.name, "think");
  assert.strictEqual(row.skillId, SKILL.id);
  assert.strictEqual(row.details.quote, "shops want reviews > buyers trust them");
  assert.match(row.details.why, /^1 to fix\. Note 'buyers trust them': This note does not say what changes\./);
  assert.match(row.details.why, /jump \(What happens between the two\?\)/);
  assert.strictEqual(row.details.verdict, "not_ready");
  assert.strictEqual(row.details.topic, "online reviews");
  assert.strictEqual(row.details.reason, "got_it_wrong");
  assert.strictEqual((await post({ where: "think", vote: "helpful", skillId: SKILL.id, topic: "another topic" })).status, 400, "no check for that topic");
  assert.strictEqual((await post({ where: "think", vote: "helpful", skillId: "c1-hedging", topic: "online reviews" })).status, 400, "a skill without Think first");
});

test("M4 and F6: the report counts the new places and shows every 'Not helpful' in full", async () => {
  await post({ where: "coach", vote: "not_helpful", reason: "dont_understand", note: "Which sentence?", taskId: TASK, itemId: "c-chain", turn: 2 });
  await post({ where: "think", vote: "helpful", skillId: SKILL.id, topic: "online reviews" });
  await post({ where: "explain", vote: "helpful", taskId: TASK, itemId: "c-chain", explainIndex: 0 });
  const report = buildReport(listUsage(1, SINCE));
  const place = (where) => report.feedback.places.find((p) => p.where === where);
  assert.deepStrictEqual([place("coach").helpful, place("coach").notHelpful], [0, 1]);
  assert.deepStrictEqual([place("think").helpful, place("think").notHelpful], [1, 0]);
  assert.deepStrictEqual([place("explain").helpful, place("explain").notHelpful], [1, 0]);
  const [entry] = report.feedback.notHelpful;
  assert.strictEqual(entry.where, "coach");
  assert.strictEqual(entry.place, "Fix it together (the coach's lines)");
  assert.strictEqual(entry.coachSaid, "What do people do differently after that?");
  assert.strictEqual(entry.note, "Which sentence?");
  const markdown = reportToMarkdown(report);
  assert.match(markdown, /Fix it together \(the coach's lines\) \| 0 \| 1/);
  assert.match(markdown, /Think first results \| 1 \| 0/);
  assert.match(markdown, /What do people do differently after that\?/);
});
