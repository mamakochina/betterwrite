// End-to-end test of the daily warm-up on Today: real routes, real (in-memory) database, FAKE AI.
// The real AI is never called. Flow: GET /api/today brings the warm-up -> answers (code first, then the
// small model) -> the next days -> skip. Run with: npm test
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { server, ai } = require("../server");
const warmupAi = require("../warmup-ai");
const { AnalysisError } = require("../analyze");
const { getEvents } = require("../ledger-store");
const { listUsage } = require("../usage-log");
const { dailyWarmupFor, markShown, answerItem, skipWarmup, checkByCode, CANNOT_CHECK, SAME_SENTENCE } = require("../daily-warmup-store");
const { loadCurriculum } = require("../curriculum");
const { dayOf } = require("../ladder");
const LESSONS = require("../lessons.json");

const DAY = 24 * 60 * 60 * 1000;
const { curriculum } = loadCurriculum();
const ARTICLES = { title: "Articles (a, an, the)", rule: LESSONS.missing_article.warmup.rule, find: LESSONS.missing_article.warmup.find };
const PREPOSITIONS = { title: "Fixed prepositions", rule: LESSONS.wrong_preposition.warmup.rule, find: LESSONS.wrong_preposition.warmup.find };
let baseUrl;

// The fake AI. warmupAi.judgeAnswers judges an old sentence, ai.askModel judges "write a new sentence".
// Both record what they were asked and answer from a script the tests change.
const calls = { judge: [], ask: [] };
let judgeWith = () => [{ correct: false, note: "A fake note." }];
let askWith = () => ({ verdict: "correct", comment: "A fake comment." });
test.before(async () => {
  warmupAi.judgeAnswers = async (exercises, answers) => {
    calls.judge.push({ exercises, answers });
    return judgeWith(exercises, answers);
  };
  ai.askModel = async (request) => {
    calls.ask.push(request);
    return askWith(request);
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => {
  server.closeAllConnections();
  server.close();
});
// The same two functions, for the store functions that tests call without the web server.
const fakeAi = { judgeAnswers: (...args) => warmupAi.judgeAnswers(...args), askModel: (...args) => ai.askModel(...args) };

async function get(path) {
  const response = await fetch(baseUrl + path);
  return { status: response.status, data: await response.json() };
}
async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}
const answer = (id, n, text) => post("/api/today/warmup/answer", { id, n, answer: text });

// The same moment, n calendar days later (not n x 24 hours: the clocks change twice a year).
function dayPlus(n) {
  const date = new Date();
  date.setDate(date.getDate() + n);
  return date;
}

// A mistake of mine in real writing, `daysAgo` days ago (of profile 1 unless another is given).
function addError(pattern, sentence, daysAgo, words = "", fix = "", userId = 1) {
  db.prepare("INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date, words, fix) VALUES (?, ?, ?, 'error', ?, 'task', ?, ?, ?)").run(
    userId, pattern, sentence, "s-" + pattern + "-" + sentence, new Date(Date.now() - daysAgo * DAY).toISOString(), words, fix
  );
}
const usage = (name, userId = 1) => listUsage(userId, "2000-01-01T00:00:00.000Z").filter((row) => row.name === name);
const practiceEvents = () => getEvents(1).filter((e) => e.source === "practice");

test("the Today page has the card right after the journey card, and loads its script before today.js", async () => {
  const html = await (await fetch(baseUrl + "/")).text();
  const at = (text) => html.indexOf(text);
  assert.ok(at('id="ladder"') >= 0 && at('id="ladder"') < at('id="daily-warmup"'));
  assert.ok(at('id="daily-warmup"') < at('id="grid"'));
  assert.ok(at('src="daily-warmup.js"') >= 0 && at('src="daily-warmup.js"') < at('src="today.js"'));
  assert.strictEqual((await fetch(baseUrl + "/daily-warmup.js")).status, 200);
});

test("an empty ledger: no warm-up and nothing saved", async () => {
  const { status, data } = await get("/api/today");
  assert.strictEqual(status, 200);
  assert.strictEqual(data.warmup, null);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM daily_warmups").get().n, 0);
});

let warmup;

test("the Today page brings today's warm-up: my own old sentences, the slip named but not where it is", async () => {
  addError("missing_article", "She bought car yesterday.", 4, "car", "a car"); // a rule: no words are shown
  addError("missing_article", "He saw dog in the park.", 3); // old: nothing saved about the wrong words
  addError("wrong_preposition", "She is good in tennis.", 6);
  addError("wrong_preposition", "I depend of my family.", 5, "depend of", "depend on"); // a rote form: shown the first time

  const { status, data } = await get("/api/today");
  assert.strictEqual(status, 200);
  warmup = data.warmup;
  // The card's top row has no pattern: every item has its own title, rule and pattern.
  assert.deepStrictEqual(
    { state: warmup.state, shown: warmup.shown, total: warmup.total, answered: warmup.answered, right: warmup.right },
    { state: "open", shown: false, total: 3, answered: 0, right: 0 }
  );
  assert.ok(!("pattern" in warmup) && !("title" in warmup) && !("rule" in warmup));
  // The first pattern (most errors, newest mistake) first, then the next pattern fills the day.
  assert.deepStrictEqual(warmup.items[0], { n: 1, kind: "find", pattern: "missing_article", ...ARTICLES, answered: false, sentence: "He saw dog in the park." });
  assert.deepStrictEqual(warmup.items[1], { n: 2, kind: "find", pattern: "missing_article", ...ARTICLES, answered: false, sentence: "She bought car yesterday." });
  // A rote form shows where the wrong words are and the right words, this first time only.
  assert.deepStrictEqual(warmup.items[2], {
    n: 3, kind: "find", pattern: "wrong_preposition", ...PREPOSITIONS, answered: false, showFix: true, sentence: "I depend of my family.", mark: { start: 2, end: 11 }, fix: "depend on",
  });
  // Nothing else gives the slip away: the right words of the article sentence are not in the answer.
  assert.ok(!JSON.stringify(warmup).includes("a car"));
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM daily_warmups").get().n, 1);
  // Asking for the page made the warm-up but does not say it was shown: any page that asks (Progress too) would.
  assert.strictEqual(usage("warmup_shown").length, 0);
});

test("asking again the same day (the Progress page does) gives the same warm-up and logs nothing", async () => {
  const again = await get("/api/today");
  assert.strictEqual(again.data.warmup.id, warmup.id);
  assert.deepStrictEqual(again.data.warmup.items, warmup.items);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM daily_warmups").get().n, 1);
  assert.strictEqual(usage("warmup_shown").length, 0);
});

test("the Today page says it drew the card: warmup_shown is logged once per warm-up, by that call only", async () => {
  assert.deepStrictEqual((await post("/api/today/warmup/seen", { id: "no-such-id" })).status, 404);
  assert.strictEqual((await post("/api/today/warmup/seen", "not json")).status, 400);
  assert.strictEqual(usage("warmup_shown").length, 0);

  const first = await post("/api/today/warmup/seen", { id: warmup.id });
  assert.deepStrictEqual([first.status, first.data], [200, { ok: true }]);
  const shown = usage("warmup_shown");
  assert.strictEqual(shown.length, 1);
  assert.deepStrictEqual(
    { items: shown[0].details.items, patterns: shown[0].details.patterns, own: shown[0].details.own, showFix: shown[0].details.showFix },
    { items: 3, patterns: ["missing_article", "wrong_preposition"], own: 0, showFix: 1 }
  );
  // Again, and the page loading again: nothing more is logged, and the page now sees shown: true.
  assert.strictEqual((await post("/api/today/warmup/seen", { id: warmup.id })).status, 200);
  assert.strictEqual(usage("warmup_shown").length, 1);
  assert.strictEqual((await get("/api/today")).data.warmup.shown, true);
  warmup = (await get("/api/today")).data.warmup;
});

test("bad answers are refused and save nothing", async () => {
  const before = getEvents(1).length;
  assert.strictEqual((await answer("no-such-id", 1, "x")).status, 404);
  assert.strictEqual((await answer(warmup.id, 0, "x")).status, 404);
  assert.strictEqual((await answer(warmup.id, 4, "x")).status, 404);
  assert.strictEqual((await answer(warmup.id, "one", "x")).status, 404);
  const empty = await answer(warmup.id, 1, "   ");
  assert.deepStrictEqual([empty.status, empty.data.error], [400, "Type your sentence first."]);
  assert.strictEqual((await answer(warmup.id, 1, 42)).status, 400);
  assert.strictEqual((await answer(warmup.id, 1, "x".repeat(500))).status, 400);
  assert.strictEqual((await post("/api/today/warmup/answer", "not json")).status, 400);
  assert.strictEqual((await post("/api/today/warmup/answer", "[1]")).status, 400);
  assert.strictEqual((await post("/api/today/warmup/skip", { id: "no-such-id" })).status, 404);
  assert.strictEqual(getEvents(1).length, before);
  assert.strictEqual(calls.judge.length, 0);
});

test("code first: the right sentence is right with no AI call; capitals, spaces and the full stop do not matter", async () => {
  const { status, data } = await answer(warmup.id, 2, "  she bought  a car yesterday ");
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(data.item, {
    n: 2, kind: "find", pattern: "missing_article", ...ARTICLES, answered: true, sentence: "She bought car yesterday.",
    answer: "she bought  a car yesterday", correct: true, note: "", rightVersion: "She bought a car yesterday.", rightMarks: [{ start: 11, end: 16 }],
    rightBefore: 0, // a new sentence: no right answers on earlier days (the page says "it's sticking" when there were)
  });
  assert.deepStrictEqual([data.warmup.state, data.warmup.answered, data.warmup.right], ["open", 1, 1]);
  assert.strictEqual(calls.judge.length, 0);

  // One practice event, in the session of this warm-up; the ledger rules did not change.
  const events = practiceEvents();
  assert.strictEqual(events.length, 1);
  assert.deepStrictEqual(
    { pattern: events[0].pattern, outcome: events[0].outcome, source: events[0].source, sessionId: events[0].sessionId, sentence: events[0].sentence },
    { pattern: "missing_article", outcome: "correct", source: "practice", sessionId: "warmup-" + warmup.id, sentence: "she bought  a car yesterday" }
  );
});

test("a sentence can only be answered once", async () => {
  const again = await answer(warmup.id, 2, "She bought a car yesterday.");
  assert.strictEqual(again.status, 409);
  assert.strictEqual(practiceEvents().length, 1);
});

test("anything else goes to the small model, which sees my old sentence and my answer", async () => {
  judgeWith = () => [{ correct: false, note: "'dog' still needs a word like a or the before it." }];
  const { status, data } = await answer(warmup.id, 1, "He saw dog in a park.");
  assert.strictEqual(status, 200);
  assert.strictEqual(data.item.correct, false);
  assert.strictEqual(data.item.note, "'dog' still needs a word like a or the before it.");
  assert.strictEqual(data.item.rightVersion, undefined); // no right words were saved for this one: the note is all there is
  // No wrong or right words were saved for this one, so the judge gets none (it gets them when they are known).
  assert.deepStrictEqual(calls.judge, [{ exercises: [{ pattern: "missing_article", sentence: "He saw dog in the park.", words: "", fix: "" }], answers: ["He saw dog in a park."] }]);
  assert.strictEqual(practiceEvents().at(-1).outcome, "error");
});

test("a check the AI could not do is never a wrong answer: nothing is saved, and the answer can be sent again", async () => {
  const before = { events: getEvents(1).length, judged: calls.judge.length };
  judgeWith = () => {
    throw new AnalysisError("The AI service had a problem. Wait a moment and try again.", 502);
  };
  const failed = await answer(warmup.id, 3, "I rely on my family.");
  assert.deepStrictEqual([failed.status, failed.data.error], [502, CANNOT_CHECK]);
  assert.strictEqual(getEvents(1).length, before.events);
  assert.strictEqual(usage("warmup_judge").length, 1); // in the problem log
  assert.strictEqual((await get("/api/today")).data.warmup.items[2].answered, false);

  judgeWith = () => [{ correct: true, note: "'rely on' is a good way to say it." }];
  const { status, data } = await answer(warmup.id, 3, "I rely on my family.");
  assert.strictEqual(status, 200);
  assert.strictEqual(data.item.correct, true);
  assert.strictEqual(calls.judge.length, before.judged + 2);
  // The right version is shown when the right words are known, whatever the AI said.
  assert.strictEqual(data.item.rightVersion, "I depend on my family.");
});

test("all items answered: the warm-up is done, with the right count; the answers are logged", async () => {
  const { data } = await get("/api/today");
  assert.deepStrictEqual([data.warmup.state, data.warmup.answered, data.warmup.right, data.warmup.total], ["done", 3, 2, 3]);
  assert.deepStrictEqual(practiceEvents().map((e) => e.outcome), ["correct", "error", "correct"]);
  assert.ok(practiceEvents().every((e) => e.sessionId === "warmup-" + warmup.id));
  assert.deepStrictEqual(
    usage("warmup_answered").map((row) => [row.details.n, row.details.correct, row.details.by, row.details.answered, row.details.right, row.details.total]),
    [[2, true, "code", 1, 1, 3], [1, false, "ai", 2, 1, 3], [3, true, "ai", 3, 2, 3]]
  );
  // For the research question "is a rote form recalled once its words are not shown": was the fix shown
  // (only the preposition, the first time), and how many times was this sentence answered.
  assert.deepStrictEqual(usage("warmup_answered").map((row) => [row.details.pattern, row.details.showFix, row.details.appearance]), [
    ["missing_article", false, 1],
    ["missing_article", false, 1],
    ["wrong_preposition", true, 1],
  ]);
});

test("the next day: a wrong sentence comes back in 1 day, a right one in 3; the 'write a new sentence' item comes on the 2nd warm-up", async () => {
  const tomorrow = dayPlus(1);
  const next = dailyWarmupFor(1, tomorrow);
  assert.notStrictEqual(next.id, warmup.id);
  assert.strictEqual(next.state, "open");
  // Wrong yesterday (he saw dog) and a sentence never asked (good in tennis) come; the two right ones wait.
  assert.deepStrictEqual(
    next.items.map((item) => [item.n, item.kind, item.pattern, item.sentence]),
    [
      [1, "find", "missing_article", "He saw dog in the park."],
      [2, "find", "wrong_preposition", "She is good in tennis."],
      [3, "own", "missing_article", undefined],
    ]
  );
  assert.strictEqual(next.items[2].prompt, LESSONS.missing_article.quiz.own);
  assert.strictEqual(next.items[2].sentence, undefined);
  // The page tells the server it drew this one too: a second warm-up, a second row.
  markShown(1, { id: next.id }, tomorrow);
  assert.strictEqual(usage("warmup_shown").length, 2);
  assert.strictEqual(usage("warmup_shown")[1].details.own, 1);

  // The unchanged old sentence is wrong without an AI call.
  const judgedBefore = calls.judge.length;
  const same = await answerItem(1, { id: next.id, n: 1, answer: "He saw dog in the park." }, fakeAi, tomorrow);
  assert.deepStrictEqual([same.item.correct, same.item.note], [false, SAME_SENTENCE]);
  assert.strictEqual(calls.judge.length, judgedBefore);
  assert.strictEqual(usage("warmup_answered").at(-1).details.appearance, 2); // the 2nd time this sentence was answered

  // A new sentence that does not use the rule can be tried again; nothing is saved for it.
  const eventsBefore = getEvents(1).length;
  askWith = () => ({ verdict: "not_used", comment: "The sentence needs a noun with a, an or the." });
  const avoided = await answerItem(1, { id: next.id, n: 3, answer: "I like to walk every morning." }, fakeAi, tomorrow);
  assert.strictEqual(avoided.avoided, true);
  assert.match(avoided.note, /does not use the pattern/);
  assert.strictEqual(avoided.item.answered, false);
  assert.strictEqual(getEvents(1).length, eventsBefore);

  askWith = () => ({ verdict: "correct", comment: "'a laptop' uses the article well." });
  const own = await answerItem(1, { id: next.id, n: 3, answer: "I bought a laptop last week." }, fakeAi, tomorrow);
  assert.deepStrictEqual([own.item.correct, own.item.note, own.item.rightVersion], [true, "'a laptop' uses the article well.", undefined]);
  assert.strictEqual(calls.ask.at(-1).purpose, "practice_judge");
  assert.match(calls.ask.at(-1).user, /I bought a laptop last week\./);
  assert.strictEqual(practiceEvents().at(-1).sentence, "I bought a laptop last week.");
});

test("an own sentence that is too short is refused, and does not use a try or the AI", async () => {
  const day = dayPlus(5);
  // Seed a warm-up with an own item directly (a pattern's 2nd warm-up).
  db.prepare("INSERT INTO daily_warmups (id, user_id, day, created_at, items) VALUES ('own-1', 1, ?, ?, ?)").run(
    dayOf(day), day.toISOString(), JSON.stringify([{ n: 1, kind: "own", pattern: "missing_article" }])
  );
  const asked = calls.ask.length;
  const error = await answerItem(1, { id: "own-1", n: 1, answer: "Hello" }, fakeAi, day).catch((e) => e);
  assert.deepStrictEqual([error.status, error.message], [400, "Write a full sentence."]);
  assert.strictEqual(calls.ask.length, asked);
});

test("Skip today folds the warm-up; it stays skipped, and the sentences come back the next day", async () => {
  const tomorrow = dayPlus(1);
  const current = dailyWarmupFor(1, tomorrow);
  assert.strictEqual(current.state, "open"); // 1 and 3 answered, 2 not yet
  const eventsBefore = getEvents(1).length;
  const { warmup: skipped } = skipWarmup(1, { id: current.id }, tomorrow);
  assert.deepStrictEqual([skipped.state, skipped.answered, skipped.right], ["skipped", 2, 1]);
  assert.strictEqual(dailyWarmupFor(1, tomorrow).state, "skipped");
  assert.strictEqual(getEvents(1).length, eventsBefore);
  const logged = usage("warmup_skipped");
  assert.strictEqual(logged.length, 1);
  assert.deepStrictEqual([logged[0].details.answered, logged[0].details.right, logged[0].details.total], [2, 1, 3]);

  const stale = await answerItem(1, { id: current.id, n: 2, answer: "She is good at tennis." }, fakeAi, tomorrow).catch((e) => e);
  assert.strictEqual(stale.status, 409);
  // Skipping again changes nothing and logs nothing.
  assert.strictEqual(skipWarmup(1, { id: current.id }, tomorrow).warmup.state, "skipped");
  assert.strictEqual(usage("warmup_skipped").length, 1);

  // Two days from now: the sentence answered wrong the day before is due again, and the sentence that was
  // skipped, never answered, is still new. Articles have had 2 warm-ups (even): no 'write a new sentence'
  // item for them. Prepositions have had one (only the first day's sentence was answered): this is their
  // 2nd warm-up, so the new sentence is about the preposition rule.
  const later = dailyWarmupFor(1, dayPlus(2));
  assert.deepStrictEqual(later.items.map((item) => [item.kind, item.pattern, item.sentence]), [
    ["find", "missing_article", "He saw dog in the park."],
    ["find", "wrong_preposition", "She is good in tennis."],
    ["own", "wrong_preposition", undefined],
  ]);
});

test("a finished warm-up cannot be skipped", () => {
  const day = dayPlus(9);
  db.prepare("INSERT INTO daily_warmups (id, user_id, day, created_at, items) VALUES ('done-1', 1, ?, ?, ?)").run(
    dayOf(day), day.toISOString(),
    JSON.stringify([{ n: 1, kind: "find", pattern: "missing_article", eventId: 1, sentence: "He saw dog.", words: "", fix: "", showFix: false, answer: "He saw a dog.", correct: true, answeredAt: day.toISOString() }])
  );
  const { warmup: result } = skipWarmup(1, { id: "done-1" }, day);
  assert.strictEqual(result.state, "done");
  assert.strictEqual(db.prepare("SELECT skipped_at FROM daily_warmups WHERE id = 'done-1'").get().skipped_at, null);
});

test("another profile never sees or answers my warm-up", async () => {
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)");
  assert.strictEqual(dailyWarmupFor(2, new Date()), null); // no mistakes of its own
  const stolen = await answerItem(2, { id: warmup.id, n: 1, answer: "x" }, fakeAi).catch((e) => e);
  assert.strictEqual(stolen.status, 404);
  assert.throws(() => skipWarmup(2, { id: warmup.id }), /not found/);
});

test("a practice task has no warm-up", async () => {
  const skill = curriculum.skills[0];
  db.prepare("INSERT INTO task_attempts (user_id, task_id, skill_id, topic, text, passed, result, date) VALUES (1, 'passed-task', ?, 'a topic', 'text', 1, NULL, ?)").run(skill.id, new Date().toISOString());
  const practice = await get("/api/today?skill=" + skill.id);
  assert.strictEqual(practice.status, 200);
  assert.strictEqual(practice.data.kind, "practice");
  assert.strictEqual(practice.data.warmup, null);
  assert.ok((await get("/api/today")).data.warmup); // today's task still has it
});

test("a broken warm-up never stops the Today page from loading", async () => {
  const saved = db.prepare("SELECT items FROM daily_warmups WHERE id = ?").get(warmup.id).items;
  db.prepare("UPDATE daily_warmups SET items = 'not json' WHERE id = ?").run(warmup.id);
  const { status, data } = await get("/api/today");
  db.prepare("UPDATE daily_warmups SET items = ? WHERE id = ?").run(saved, warmup.id);
  assert.strictEqual(status, 200);
  assert.strictEqual(data.warmup, null);
  assert.ok(data.skill);
  assert.ok(usage("warmup").length >= 1);
});

// Two mistakes tagged on one sentence: the right version fixes both, and code accepts an answer that fixes both or
// only this item's mistake. Another tagged mistake with no saved fix gets a quiet line.
test("a sentence with more than one tagged mistake: the right version fixes every saved one, either fix is accepted, moreSlips says what is left", async () => {
  db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (3)");
  const S1 = "He go to the shop and buy informations about prices.";
  const S2 = "She bought car yesterday.";
  addError("subject_verb_agreement", S1, 4, "He go", "He goes", 3);
  addError("uncountable_noun", S1, 3, "informations", "information", 3);
  addError("missing_article", S2, 2, "car", "a car", 3); // another tagged mistake on S2 with no right words saved:
  addError("word_order", S2, 5, "", "", 3);
  const made = dailyWarmupFor(3, new Date());
  // Each sentence comes once, under the tag that comes first (the newer mistake).
  assert.deepStrictEqual(made.items.map((item) => [item.pattern, item.sentence]), [["missing_article", S2], ["uncountable_noun", S1]]);
  // Before the answer nothing gives the other fix or the other slip away.
  assert.ok(!JSON.stringify(made).includes("He goes") && !JSON.stringify(made).includes("moreSlips"));

  const judged = calls.judge.length;
  // S1: only this item's mistake fixed. Code accepts it, and the right version shows both fixes.
  const one = await answerItem(3, { id: made.id, n: 2, answer: "He go to the shop and buy information about prices." }, fakeAi, new Date());
  assert.deepStrictEqual([one.item.correct, one.item.note], [true, ""]);
  assert.strictEqual(one.item.rightVersion, "He goes to the shop and buy information about prices.");
  assert.deepStrictEqual(one.item.rightMarks.map((m) => one.item.rightVersion.slice(m.start, m.end)), ["He goes", "information"]);
  assert.strictEqual(one.item.moreSlips, undefined);
  // S2: the one saved fix, and the line that another slip is not fixed here.
  const two = await answerItem(3, { id: made.id, n: 1, answer: "She bought a car yesterday." }, fakeAi, new Date());
  assert.deepStrictEqual([two.item.correct, two.item.rightVersion, two.item.moreSlips], [true, "She bought a car yesterday.", true]);
  assert.strictEqual(calls.judge.length, judged); // both by code: no AI call
});

test("checkByCode with another fix in the sentence: the sentence with every fix, or with only this item's fix, is right", () => {
  const item = { sentence: "He go to the shop and buy informations about prices.", words: "informations", fix: "information", others: [{ words: "He go", fix: "He goes" }], moreSlips: false };
  const right = { correct: true, note: "", by: "code" };
  assert.deepStrictEqual(checkByCode(item, "He goes to the shop and buy information about prices"), right); // every fix
  assert.deepStrictEqual(checkByCode(item, "he go to the shop and buy information about prices."), right); // only this item's
  // Only the other mistake fixed, this item's mistake still there: not for code to decide, the judge looks at it.
  assert.strictEqual(checkByCode(item, "He goes to the shop and buy informations about prices."), null);
  assert.deepStrictEqual(checkByCode(item, item.sentence), { correct: false, note: SAME_SENTENCE, by: "code" });
});

test("checkByCode: right, still the old sentence, or not for code to decide", () => {
  const item = { sentence: "I depend of my family.", words: "depend of", fix: "depend on" };
  assert.deepStrictEqual(checkByCode(item, "i depend on my family"), { correct: true, note: "", by: "code" });
  assert.deepStrictEqual(checkByCode(item, "I depend of my family"), { correct: false, note: SAME_SENTENCE, by: "code" });
  assert.strictEqual(checkByCode(item, "I rely on my family."), null);
  // No right words saved: only the unchanged sentence is code's to decide.
  const old = { sentence: "He saw dog in the park.", words: "", fix: "" };
  assert.strictEqual(checkByCode(old, "He saw a dog in the park."), null);
  assert.strictEqual(checkByCode(old, "He saw dog in the park.").correct, false);
});
