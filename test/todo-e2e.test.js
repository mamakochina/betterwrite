// End-to-end test of the daily to-do on Today: real routes, real (in-memory) database, no AI at all (the to-do
// never calls it). Flow: GET /api/today brings the list -> lines tick themselves from what I really do -> "Not
// today" -> all done -> the next day. Run with: npm test
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server } = require("../server");
const { todoFor } = require("../todo-store");
const { saveAttempt } = require("../task-store");
const { saveAnswer } = require("../learn-store");
const { savePhrase, savePhraseUses } = require("../word-bank-store");
const { createSet, saveStatus } = require("../move-practice-store");
const { listUsage } = require("../usage-log");
const { loadCurriculum } = require("../curriculum");
const { dayOf } = require("../ladder");

const DAY = 24 * 60 * 60 * 1000;
const C1 = loadCurriculum();
const B2 = loadCurriculum(undefined, "B2");
const skills = C1.curriculum.skills;
let baseUrl;

test.before(async () => {
  // Profiles 2 to 5 (profile 1 is made by the database itself): each test below that calls todo-store.js
  // directly uses its own, so their days do not mix.
  for (const userId of [2, 3, 4, 5]) db.prepare("INSERT OR IGNORE INTO users (user_id) VALUES (?)").run(userId);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => {
  server.closeAllConnections();
  server.close();
});

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}
async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}
const usage = (name, userId = 1) => listUsage(userId, "2000-01-01T00:00:00.000Z").filter((row) => row.name === name);
const kinds = (todo) => todo.items.map((item) => item.kind);
const line = (todo, kind) => todo.items.find((item) => item.kind === kind);

// The same moment, n calendar days later.
function dayPlus(n) {
  const date = new Date();
  date.setDate(date.getDate() + n);
  return date;
}

// A check of one try: every item of the skill met, except the ids in notYet.
function result(skill, notYet = []) {
  return { verdicts: [...skill.checklist.map((item) => ({ id: item.id, verdict: notYet.includes(item.id) ? "not_yet" : "met" })), { id: "accuracy", verdict: "met" }], on_topic: { verdict: "met" } };
}
let tasks = 0;
function addTry(userId, skillId, { passed, notYet = [], date = new Date(), taskId } = {}) {
  const skill = skills.find((s) => s.id === skillId);
  const id = taskId || "task-" + ++tasks;
  saveAttempt(userId, { taskId: id, skillId, topic: skill.topics[0], text: "Some writing.", passed, result: result(skill, notYet), date: new Date(date).toISOString() });
  return id;
}

test("a first day: today's skill, then the two extras that fit (Free write and new words); made once and kept", async () => {
  const { status, data } = await get("/api/today");
  assert.strictEqual(status, 200);
  const todo = data.todo;
  assert.deepStrictEqual(kinds(todo), ["task", "write", "learn"]);
  assert.strictEqual(line(todo, "task").title, "Today's skill: " + skills[0].title);
  assert.strictEqual(line(todo, "task").why, "Skill 1 of 21. One pass opens the next skill.");
  assert.deepStrictEqual(todo.items.map((item) => [item.state, item.next]), [["todo", true], ["todo", false], ["todo", false]]);
  assert.deepStrictEqual({ next: todo.next, done: todo.done, total: todo.total, minutesLeft: todo.minutesLeft, allDone: todo.allDone, coreDone: todo.coreDone }, { next: "task", done: 0, total: 3, minutesLeft: 5 + 15 + 5, allDone: false, coreDone: false });
  assert.strictEqual(todo.coach, "Start with today's skill.");
  assert.strictEqual(todo.day, dayOf(new Date()));
  assert.strictEqual(todo.level, "C1");
  assert.deepStrictEqual(todo.moved, []);
  assert.deepStrictEqual(todo.more, []);
  assert.deepStrictEqual([todo.passedToday, todo.tomorrow], [[], ""], "nothing to say before the core lines are done");

  const again = await get("/api/todo");
  assert.strictEqual(again.status, 200);
  assert.deepStrictEqual(again.data.items, todo.items);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM daily_todos WHERE user_id = 1").get().n, 1);
  const made = usage("todo_made");
  assert.strictEqual(made.length, 1);
  assert.deepStrictEqual(made[0].details.items, ["task", "write", "learn"]);
});

test("a practice task from the ladder has no to-do, like it has no warm-up", async () => {
  addTry(1, skills[0].id, { passed: true, date: Date.now() - 3 * DAY });
  const { status, data } = await get("/api/today?skill=" + skills[0].id);
  assert.strictEqual(status, 200);
  assert.strictEqual(data.todo, null);
  assert.strictEqual(data.warmup, null);
});

test("a line ticks itself when I really did it, and is logged once", async () => {
  // Today's list was made this morning: the pass three days ago (added above) does not change it.
  addTry(1, skills[0].id, { passed: true });
  const first = (await get("/api/todo")).data;
  assert.strictEqual(line(first, "task").state, "done");
  assert.strictEqual(line(first, "task").result, "Done: passed");
  assert.strictEqual(first.next, "write");
  assert.strictEqual(first.coach, "Today's main work is done. If you have time, free write a paragraph.");
  await get("/api/todo");
  const done = usage("todo_done");
  assert.strictEqual(done.length, 1);
  assert.deepStrictEqual([done[0].details.key, done[0].details.result], ["task", "Done: passed"]);
});

test("Not today: only an extra can wait, and it can come back", async () => {
  const off = await post("/api/todo/not-today", { key: "write" });
  assert.strictEqual(off.status, 200);
  assert.deepStrictEqual([line(off.data, "write").state, line(off.data, "write").result], ["off", "Not today. Your writing waits for you."]);
  assert.strictEqual(off.data.next, "learn");
  assert.strictEqual(off.data.minutesLeft, 5);
  const back = await post("/api/todo/not-today", { key: "write", back: true });
  assert.strictEqual(line(back.data, "write").state, "todo");
  assert.strictEqual(back.data.next, "write");
  assert.deepStrictEqual([usage("todo_not_today").length, usage("todo_put_back").length], [1, 1]);

  const bad = [
    [{ key: "task" }, 400, "Only a line under “If you have time” can wait for another day."],
    [{ key: "nothing" }, 400, "Only a line under “If you have time” can wait for another day."],
    [{}, 400, "Say which line."],
    ["[1]", 400, "Send a JSON object."],
    ["not json", 400, "That request was not valid JSON."],
  ];
  for (const [body, status, error] of bad) {
    const answer = await post("/api/todo/not-today", body);
    assert.deepStrictEqual([answer.status, answer.data.error], [status, error], JSON.stringify(body));
  }
});

test("opening a line is logged, a row under Want more? too; anything else is refused", async () => {
  assert.deepStrictEqual((await post("/api/todo/opened", { key: "learn" })).data, { ok: true });
  assert.deepStrictEqual((await post("/api/todo/opened", { key: "more-write" })).data, { ok: true });
  const opened = usage("todo_opened");
  assert.deepStrictEqual(opened.map((row) => [row.details.key, row.details.kind, row.details.more]), [["learn", "learn", false], ["more-write", "write", true]]);
  const refused = await post("/api/todo/opened", { key: "more-nonsense" });
  assert.deepStrictEqual([refused.status, refused.data.error], [400, "That line is not on today's to-do."]);
});

test("all done: what moved today, and Want more? with the skill my pass opened", async () => {
  db.prepare("INSERT INTO analyses (user_id, session_id, band, date) VALUES (1, 'fw-1', 'solid B2', ?)").run(new Date().toISOString());
  for (const id of ["up-substantial", "up-mitigate", "up-foster", "up-exacerbate", "up-detrimental"]) saveAnswer(1, id, "gap", true);
  const { data } = await get("/api/todo");
  assert.strictEqual(data.allDone, true);
  assert.strictEqual(data.coreDone, true);
  assert.strictEqual(data.next, null);
  assert.strictEqual(data.coach, "");
  assert.deepStrictEqual(data.items.map((item) => item.result), ["Done: passed", "Done: solid B2", "Done: 5 words"]);
  assert.deepStrictEqual(data.moved, [
    "You passed “" + skills[0].title + "”. It is secure now: passed on 2 different days.",
    "Learn: 5 words practised.",
    "Free write checked: solid B2.",
  ]);
  assert.deepStrictEqual(data.more.map((row) => [row.key, row.title, row.why]), [
    ["more-task", "Next skill: " + skills[1].title, "It opened when you passed “" + skills[0].title + "”."],
  ]);
  await get("/api/todo");
  assert.strictEqual(usage("todo_all_done").length, 1);
  assert.strictEqual(usage("todo_done").length, 3);
});

test("the next day has a new list, made from where I am then", () => {
  const tomorrow = todoFor(1, C1, dayPlus(1));
  assert.strictEqual(tomorrow.day, dayOf(dayPlus(1)));
  // Skill 1 is secure, so skill 2 is today's skill; the 5 words typed right today need their second day.
  assert.deepStrictEqual(kinds(tomorrow), ["task", "learn"]);
  assert.strictEqual(line(tomorrow, "task").title, "Today's skill: " + skills[1].title);
  assert.strictEqual(line(tomorrow, "task").state, "todo");
  assert.match(line(tomorrow, "learn").why, /^5 words need their second day: substantial, .+ and 2 more\.$/);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM daily_todos WHERE user_id = 1").get().n, 2);
});

test("a skill passed once comes back as a review the next day, before today's skill", () => {
  addTry(2, skills[0].id, { passed: true, date: Date.now() - 1 * DAY });
  const todo = todoFor(2, C1, new Date());
  assert.deepStrictEqual(kinds(todo).slice(0, 2), ["review", "task"]);
  assert.strictEqual(line(todo, "review").title, "Review: " + skills[0].title);
  assert.match(line(todo, "review").why, /^You passed it on \d{1,2} [A-Z][a-z]{2}\. A pass today makes it secure\.$/);
  assert.strictEqual(line(todo, "task").why, "Skill 2 of 21. It opens after the review.");
  assert.strictEqual(todo.coach, "Start with the review: pass “" + skills[0].title + "” again and it is secure.");
});

test("the warm-up, a stuck point, the word to use and its tick", () => {
  const userId = 3;
  // Skills 1-8 secure (passed on 2 different days), so skill 9 (example and comment) is today's skill.
  for (const skill of skills.slice(0, 8)) {
    addTry(userId, skill.id, { passed: true, date: Date.now() - 5 * DAY });
    addTry(userId, skill.id, { passed: true, date: Date.now() - 4 * DAY });
  }
  addTry(userId, "c1-example-comment", { passed: false, notYet: ["comment"], date: Date.now() - 2 * DAY });
  addTry(userId, "c1-example-comment", { passed: false, notYet: ["comment"], date: Date.now() - 1 * DAY });
  // A mistake from yesterday: the warm-up brings it back today.
  db.prepare("INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date, words, fix) VALUES (?, 'missing_article', 'She bought car yesterday.', 'error', 's-1', 'task', ?, 'car', 'a car')").run(userId, new Date(Date.now() - DAY).toISOString());
  // A word from Learn, saved in my bank, not used yet.
  savePhrase(userId, { phrase: "mitigate the risk", meaning: "make the danger smaller", source: "learn" });

  const todo = todoFor(userId, C1, new Date());
  assert.deepStrictEqual(kinds(todo).slice(0, 4), ["warmup", "practice", "task", "word"]);
  assert.strictEqual(line(todo, "warmup").title, "Fix one of your old mistakes");
  assert.strictEqual(line(todo, "warmup").why, "It comes back today: articles (a, an, the).");
  assert.strictEqual(line(todo, "practice").title, "Practise: Say what your example proves");
  assert.strictEqual(line(todo, "practice").why, "This point stopped 2 of your 2 tries on today's skill.");
  assert.strictEqual(line(todo, "task").title, "Today's skill: Give an example, then comment on it");
  assert.strictEqual(line(todo, "word").title, "Use “mitigate the risk” in your writing");
  assert.strictEqual(todo.coach, "Start with one of your old mistakes. Then practise the point that stops you most, and use it straight away in today's skill.");

  // The practice ends Ready, and the word is used right in a task: both lines tick.
  const setId = createSet(userId, { move: "so_what", skillId: "c1-example-comment", itemId: "comment", source: "fixed", set: {} });
  saveStatus(userId, setId, "ready");
  const bank = db.prepare("SELECT id FROM word_bank WHERE user_id = ?").get(userId);
  savePhraseUses(userId, "task-x", "task", [{ phraseId: bank.id, sentence: "We must mitigate the risk.", correct: true }]);
  const later = todoFor(userId, C1, new Date());
  assert.deepStrictEqual([line(later, "practice").result, line(later, "word").result], ["Done: Ready", "Done: used right"]);
  assert.strictEqual(later.next, "warmup");
});

test("each level keeps its own list: switching to B2 makes a B2 list the same day", () => {
  const userId = 4;
  const c1 = todoFor(userId, C1, new Date());
  const b2 = todoFor(userId, B2, new Date());
  assert.strictEqual(c1.level, "C1");
  assert.strictEqual(b2.level, "B2");
  assert.strictEqual(line(b2, "task").title, "Today's skill: " + B2.curriculum.skills[0].title);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM daily_todos WHERE user_id = ?").get(userId).n, 2);
  assert.deepStrictEqual(todoFor(userId, C1, new Date()).items, c1.items, "back on C1: the same C1 list");
});

test("a broken to-do never stops the Today page: it loads with no to-do and the problem is logged", async () => {
  const day = dayOf(new Date());
  const saved = db.prepare("SELECT items FROM daily_todos WHERE user_id = 1 AND day = ?").get(day).items;
  db.prepare("UPDATE daily_todos SET items = 'not json' WHERE user_id = 1 AND day = ?").run(day);
  const { status, data } = await get("/api/today");
  assert.strictEqual(status, 200);
  assert.strictEqual(data.todo, null);
  assert.ok(data.skill, "the rest of Today is there");
  assert.strictEqual(listUsage(1, "2000-01-01T00:00:00.000Z").filter((row) => row.kind === "error" && row.name === "todo").length, 1);
  db.prepare("UPDATE daily_todos SET items = ? WHERE user_id = 1 AND day = ?").run(saved, day);
});

test("opening a line says where from: the card or the end of an activity; See what moved too", async () => {
  assert.deepStrictEqual((await post("/api/todo/opened", { key: "learn", from: "learn" })).data, { ok: true });
  assert.deepStrictEqual((await post("/api/todo/opened", { key: "all-done", from: "practice" })).data, { ok: true });
  assert.deepStrictEqual((await post("/api/todo/opened", { key: "write", from: "somewhere" })).data, { ok: true });
  const rows = usage("todo_opened").slice(-3);
  assert.deepStrictEqual(rows.map((r) => [r.details.key, r.details.kind, r.details.from]), [["learn", "learn", "learn"], ["all-done", "all-done", "practice"], ["write", "write", "card"]]);
});

test("a line opened from the to-do under the menu is logged as from nav", async () => {
  assert.deepStrictEqual((await post("/api/todo/opened", { key: "learn", from: "nav" })).data, { ok: true });
  assert.strictEqual(usage("todo_opened").slice(-1)[0].details.from, "nav");
});

test("core lines done while an extra still waits: coreDone, with what moved and Want more?, but not allDone", () => {
  const userId = 5;
  addTry(userId, skills[0].id, { passed: true });
  const todo = todoFor(userId, C1, new Date());
  assert.deepStrictEqual(kinds(todo), ["task", "write", "learn"]);
  assert.deepStrictEqual(todo.items.map((item) => item.state), ["done", "todo", "todo"]);
  assert.strictEqual(todo.coreDone, true);
  assert.strictEqual(todo.allDone, false, "the extras still wait, so the whole list is not done");
  assert.deepStrictEqual(todo.moved, ["You passed “" + skills[0].title + "”. One more pass on another day makes it secure."]);
  assert.deepStrictEqual(todo.more.map((row) => row.key), ["more-task"], "Free write and Learn are already on the list, so only the next skill is new");
  // For the Day done screen: the skill passed today lights up on the ladder, and one sentence says what waits tomorrow
  // (skill 1 was passed once today, so it is not secure: it comes back as a review, then skill 2).
  assert.deepStrictEqual(todo.passedToday, [skills[0].id]);
  assert.strictEqual(todo.tomorrow, "Tomorrow: a quick review of “" + skills[0].title + "” on a new topic, then “" + skills[1].title + "”.");
});
