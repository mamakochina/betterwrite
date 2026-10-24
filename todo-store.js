// The daily to-do on Today: saves the day's list and works out its ticks. todo.js decides everything; this file
// reads the facts it needs from the rest of the app (the ladder, the warm-up, Practice, Learn, the word bank,
// Free write, the grammar fix, the level check) and keeps one list per user, day and level in the daily_todos
// table. The list is made on the first visit of the day and stays the same all day; the ticks are worked out
// again on every visit, from what I really did. Nothing here changes progress, the ledger or the word bank, and
// nothing calls the AI.
const db = require("./db");
const { AnalysisError } = require("./analyze");
const { dayOf, getLadder, attemptsOfSkills } = require("./ladder");
const { taskState } = require("./today");
const todo = require("./todo");
const { getAttempts } = require("./task-store");
const { dailyWarmupFor } = require("./daily-warmup-store");
const { listSets } = require("./move-practice-store");
const { loadMovePractice, movesFor, MOVE_INFO } = require("./move-practice");
const { getAnswers } = require("./learn-store");
const { learnedAt, COUNTING_GAMES, ROUND_SIZE } = require("./learn-words");
const { getBank } = require("./word-bank-store");
const { todayWords, phraseStatus, phraseKey } = require("./word-bank");
const { getEvents, getAnalyses } = require("./ledger-store");
const { pickGrammarFix, fixDoneToday, finishedFixes } = require("./grammar-fix");
const { LESSONS } = require("./practice");
const { logUsage } = require("./usage-log");
const { thenNowForDay } = require("./then-now");

// BETTERWRITE_TODO=off leaves the to-do out (GET /api/today sends null, GET /api/todo answers null). Only the browser
// tests set it (playwright.config.js): on their one shared test server the list would change with the order the tests
// run in, so their own to-do tests give the page fixed lists instead.
const TODO_ON = process.env.BETTERWRITE_TODO !== "off";

const MORE_KEYS = ["more-task", "more-write", "more-learn"]; // the rows under "Want more?" (todo.js moreRows)
// Where a line can be opened from: the card on Today, the to-do under the menu on every page (todo-nav.js), or
// "Next on your to-do" at the end of an activity (todo-next.js).
const OPENED_FROM = ["card", "nav", "warmup", "task", "learn", "practice", "write", "fix", "level"];

const rowFor = (userId, day, level) => db.prepare("SELECT * FROM daily_todos WHERE user_id = ? AND day = ? AND level = ?").get(userId, day, level);
const lastOf = (list) => (list.length > 0 ? list[list.length - 1] : null);

// Everything the to-do reads, each table once: my tries of this level, my word bank, my Learn answers, my
// ledger events, my Free write checks, my practice sets and my level checks.
function readAll(userId, content) {
  return {
    attempts: attemptsOfSkills(getAttempts(userId), content.curriculum.skills),
    bank: getBank(userId),
    answers: getAnswers(userId),
    events: getEvents(userId),
    analyses: getAnalyses(userId),
    sets: listSets(userId),
    levelChecks: db.prepare("SELECT band, date FROM level_checks WHERE user_id = ? ORDER BY date, id").all(userId),
  };
}

// The words Learn knows by id, for the reasons ("2 words need their second day: substantial, ..."): the words of
// my level's list, and my Word bank phrases (Learn calls them "bank-<id>").
function wordNames(content, bank) {
  const names = {};
  for (const item of content.upgradeWords.items) names[item.id] = item.c1;
  for (const entry of bank) names["bank-" + entry.id] = entry.phrase;
  return names;
}

// The word to use in today's writing: the first "Try to use" phrase of the skill on screen this morning (the
// same phrase Today shows first under the task), or null.
function wordFor(bank, coreWords, skillId) {
  if (!skillId) return null;
  const first = todayWords(bank, coreWords, skillId).tryToUse[0];
  const entry = first ? bank.find((e) => e.id === first.id) : null;
  if (!entry) return null;
  const correctDays = new Set(entry.uses.filter((u) => u.correct).map((u) => dayOf(u.date))).size;
  return { phrase: entry.phrase, source: entry.source, correctDays, used: entry.uses.length > 0 };
}

// The facts for todo.js planDay(), as they are this morning. warmup = today's warm-up (dailyWarmupFor), or null.
function morningFacts(content, data, warmup, now) {
  const { curriculum } = content;
  const today = dayOf(now);
  // The ladder as it was at the start of the day: a try already made today does not change today's plan.
  const ladder = getLadder(curriculum.skills, data.attempts.filter((a) => dayOf(a.date) < today), now);
  const skillOf = (id) => curriculum.skills.find((s) => s.id === id);
  const reviewSkill = ladder.review ? skillOf(ladder.review) : null;
  const current = ladder.current ? skillOf(ladder.current) : null;
  const review = reviewSkill ? { skillId: reviewSkill.id, title: reviewSkill.title, stage: reviewSkill.stage, lastPassDay: ladder.skills.find((s) => s.id === reviewSkill.id).lastPassDay } : null;
  const task = current ? { skillId: current.id, title: current.title, stage: current.stage, position: curriculum.skills.indexOf(current) + 1, total: curriculum.skills.length } : null;
  const taskSkills = [review && review.skillId, task && task.skillId].filter(Boolean);
  // Practice only where the level has practice content for the move (loadMovePractice() is null without a file).
  const pick = loadMovePractice(curriculum) ? todo.pickPractice({ curriculum, attempts: data.attempts, sets: data.sets, taskSkills, now }) : null;
  const fixes = finishedFixes(data.events);
  const lastAnalysis = lastOf(data.analyses);
  const lastLevelCheck = lastOf(data.levelChecks);
  return {
    level: curriculum.level,
    today,
    warmup: warmup ? { total: warmup.total, titles: warmup.items.map((item) => (LESSONS[item.pattern] ? LESSONS[item.pattern].title : item.title)) } : null,
    review,
    task,
    ladderDone: ladder.ladderDone,
    lastLevelCheckDay: lastLevelCheck ? dayOf(lastLevelCheck.date) : null,
    practice: pick && movesFor(curriculum).includes(pick.move) ? pick : null,
    word: wordFor(data.bank, content.coreWords, review ? review.skillId : task ? task.skillId : null),
    learn: todo.learnFacts({ answers: data.answers, names: wordNames(content, data.bank), now }),
    lastFreeWriteDay: lastAnalysis ? dayOf(lastAnalysis.date) : null,
    fix: pickGrammarFix(data.events, LESSONS, now),
    lastFixDay: fixes.length > 0 ? dayOf(lastOf(fixes).date) : null,
  };
}

// What I did today, for todo.js tickDay().
function todayFacts(content, data, warmup, now) {
  const today = dayOf(now);
  const isToday = (date) => Boolean(date) && dayOf(date) === today;
  const tasks = {};
  for (const attempt of data.attempts.filter((a) => isToday(a.date))) {
    const entry = tasks[attempt.skillId] || (tasks[attempt.skillId] = { passed: false, closed: false });
    if (attempt.passed) entry.passed = true;
    const state = taskState(data.attempts, attempt.taskId);
    if (state.revealed || state.usedUp) entry.closed = true;
  }
  const skillIds = new Set(content.curriculum.skills.map((s) => s.id));
  const analysesToday = data.analyses.filter((a) => isToday(a.date));
  const levelToday = data.levelChecks.filter((c) => isToday(c.date));
  return {
    warmup: warmup ? { state: warmup.state, right: warmup.right, total: warmup.total, answered: warmup.answered } : null,
    tasks,
    practiceRuns: data.sets.filter((set) => isToday(set.finishedAt) && skillIds.has(set.skillId)).map((set) => ({ move: set.move, status: set.status })),
    wordsRight: data.bank.filter((e) => e.uses.some((u) => u.correct && isToday(u.date))).map((e) => e.phrase),
    learnTyped: Object.values(data.answers).filter((list) => list.some((a) => COUNTING_GAMES.includes(a.game) && isToday(a.date))).length,
    freeWriteBand: analysesToday.length > 0 ? lastOf(analysesToday).band : null,
    fixDone: fixDoneToday(data.events, now),
    levelBand: levelToday.length > 0 ? lastOf(levelToday).band : null,
  };
}

// "What moved today" and "Want more?", once every line is done.
function endOfDay(content, data, facts, day, now) {
  const { curriculum } = content;
  const today = dayOf(now);
  const isToday = (date) => Boolean(date) && dayOf(date) === today;
  const ladder = getLadder(curriculum.skills, data.attempts, now);
  const names = wordNames(content, data.bank);
  const passedIds = curriculum.skills.map((s) => s.id).filter((id) => facts.tasks[id] && facts.tasks[id].passed);
  const wordItem = day.items.find((item) => item.kind === "word" && item.state === "done");
  const usedEntry = wordItem
    ? data.bank.find((e) => phraseKey(e.phrase) === phraseKey(wordItem.phrase))
    : data.bank.find((e) => e.uses.some((u) => u.correct && isToday(u.date)));
  const fixToday = finishedFixes(data.events).filter((run) => isToday(run.date));
  const moved = todo.movedLines({
    level: curriculum.level,
    passed: passedIds.map((id) => ({ title: curriculum.skills.find((s) => s.id === id).title, secure: ladder.skills.find((s) => s.id === id).secure })),
    warmup: facts.warmup && facts.warmup.answered > 0 ? { right: facts.warmup.right, total: facts.warmup.total } : null,
    ready: [...new Set(facts.practiceRuns.filter((run) => run.status === "ready").map((run) => run.move))].map((move) => MOVE_INFO[move].title),
    learned: Object.entries(data.answers).filter(([id, list]) => names[id] && isToday(learnedAt(list))).map(([id]) => names[id]),
    practisedWords: facts.learnTyped,
    wordUsed: usedEntry ? { phrase: usedEntry.phrase, owned: phraseStatus(usedEntry.uses) === "owned" } : null,
    freeWriteBand: facts.freeWriteBand,
    fixTitle: fixToday.length > 0 && LESSONS[lastOf(fixToday).pattern] ? LESSONS[lastOf(fixToday).pattern].title : null,
    levelBand: facts.levelBand,
  });
  const task = day.items.find((item) => item.kind === "task");
  const next = ladder.current ? curriculum.skills.find((s) => s.id === ladder.current) : null;
  const lastAnalysis = lastOf(data.analyses);
  const more = todo.moreRows({
    onList: day.items.map((item) => item.kind),
    nextSkill: task && facts.tasks[task.skillId] && facts.tasks[task.skillId].passed && next && next.id !== task.skillId ? { title: next.title, stage: next.stage, opened: task.skillTitle } : null,
    freeWrite: { checkedToday: Boolean(facts.freeWriteBand), lastDay: lastAnalysis ? dayOf(lastAnalysis.date) : null },
    learn: { doneToday: facts.learnTyped >= ROUND_SIZE },
    today,
  });
  return { moved, more, thenNow: thenNowToday(content, data, now), passedToday: passedIds, tomorrow: tomorrowToday(content, data, day, now) };
}

// What waits tomorrow, in one sentence (todo.js tomorrowLine): the review that comes back and the skill after it, from
// the ladder as it will be tomorrow. Nothing is saved for tomorrow. A problem here only leaves the line out.
function tomorrowToday(content, data, day, now) {
  try {
    const { skills } = content.curriculum;
    const after = getLadder(skills, data.attempts, new Date(new Date(now).getTime() + 24 * 60 * 60 * 1000));
    const skillOf = (id) => (id ? skills.find((s) => s.id === id) || null : null);
    const task = skillOf(after.current);
    const onToday = new Set(day.items.filter((item) => item.skillId).map((item) => item.skillId));
    return todo.tomorrowLine({ review: skillOf(after.review), task, again: Boolean(task && onToday.has(task.id)) });
  } catch (error) {
    console.error("Could not make the tomorrow line:", error.message);
    return "";
  }
}

// "Then and now": my old sentence next to the one I passed with today (then-now.js), or null. Like the rest of
// the to-do, a problem here only leaves the card out.
function thenNowToday(content, data, now) {
  try {
    return thenNowForDay({ skills: content.curriculum.skills, attempts: data.attempts, now });
  } catch (error) {
    console.error("Could not make the then-and-now pair:", error.message);
    return null;
  }
}

// Each line is logged once when it is done ("todo_done"), and the day once when everything is ("todo_all_done"),
// so the problem log can say which lines get done and how often a whole day does.
function logProgress(userId, row, day) {
  const logged = new Set(JSON.parse(row.logged));
  const fresh = day.items.filter((item) => item.state === "done" && !logged.has(item.key));
  for (const item of fresh) {
    logged.add(item.key);
    logUsage(userId, "action", "todo_done", { key: item.key, kind: item.kind, result: item.result });
  }
  if (fresh.length > 0) db.prepare("UPDATE daily_todos SET logged = ? WHERE id = ? AND user_id = ?").run(JSON.stringify([...logged]), row.id, userId);
  if (day.allDone && !row.all_done_at) {
    const first = db.prepare("UPDATE daily_todos SET all_done_at = ? WHERE id = ? AND user_id = ? AND all_done_at IS NULL").run(new Date().toISOString(), row.id, userId);
    if (Number(first.changes) === 1) logUsage(userId, "action", "todo_all_done", { day: row.day, done: day.done, total: day.total });
  }
}

// Today's to-do as the page draws it: { day, level, items (each with state, result and next), next, done, total,
// minutesLeft, allDone, coreDone, coach, moved, more, thenNow, passedToday, tomorrow }. The list is made on the first call of the day and kept.
// warmup = today's warm-up when the caller already has it (GET /api/today); otherwise it is read here (and made,
// on the first visit of the day, like GET /api/today does).
function todoFor(userId, content, now = new Date(), warmup = undefined) {
  const day = dayOf(now);
  const level = content.curriculum.level;
  const todaysWarmup = warmup === undefined ? dailyWarmupFor(userId, now) : warmup;
  const data = readAll(userId, content);
  let row = rowFor(userId, day, level);
  if (!row) {
    const items = todo.planDay(morningFacts(content, data, todaysWarmup, now));
    const made = db
      .prepare("INSERT OR IGNORE INTO daily_todos (user_id, day, level, created_at, items) VALUES (?, ?, ?, ?, ?)")
      .run(userId, day, level, new Date(now).toISOString(), JSON.stringify(items));
    row = rowFor(userId, day, level);
    if (Number(made.changes) === 1) {
      logUsage(userId, "action", "todo_made", { day, level, items: items.map((item) => item.kind), minutes: items.reduce((sum, item) => sum + item.minutes, 0) });
    }
  }
  const facts = todayFacts(content, data, todaysWarmup, now);
  const ticked = todo.tickDay(JSON.parse(row.items), facts, JSON.parse(row.off));
  logProgress(userId, row, ticked);
  // "What moved today", "Want more?" and "Then and now" are made once the core lines are done (the coached session's
  // Day done screen), not only when the extras are done too. The card on Today shows them only when allDone.
  const end = ticked.allDone || ticked.coreDone ? endOfDay(content, data, facts, ticked, now) : { moved: [], more: [], thenNow: null, passedToday: [], tomorrow: "" };
  return {
    day: row.day,
    level: row.level,
    items: ticked.items.map((item) => ({ ...item, next: item.key === ticked.next })),
    next: ticked.next,
    done: ticked.done,
    total: ticked.total,
    minutesLeft: ticked.minutesLeft,
    allDone: ticked.allDone,
    coreDone: ticked.coreDone,
    coach: todo.coachLine(ticked),
    moved: end.moved,
    more: end.more,
    thenNow: end.thenNow,
    passedToday: end.passedToday,
    tomorrow: end.tomorrow,
  };
}

// Today's list row, or a calm error when there is none yet (the page made one when it loaded).
function todaysRow(userId, content, now) {
  const row = rowFor(userId, dayOf(now), content.curriculum.level);
  if (!row) throw new AnalysisError("There is no to-do for today yet. Reload the page.", 404);
  return row;
}

// POST /api/todo/not-today { key, back } -> the to-do again. Only an extra ("If you have time") can wait for
// another day; back: true puts it back on the list.
function setNotToday(userId, content, body, now = new Date()) {
  if (typeof body.key !== "string") throw new AnalysisError("Say which line.", 400);
  const row = todaysRow(userId, content, now);
  const item = JSON.parse(row.items).find((i) => i.key === body.key);
  if (!item || !item.extra) throw new AnalysisError("Only a line under “If you have time” can wait for another day.", 400);
  const off = new Set(JSON.parse(row.off));
  if (body.back === true) off.delete(item.key);
  else off.add(item.key);
  db.prepare("UPDATE daily_todos SET off = ? WHERE id = ? AND user_id = ?").run(JSON.stringify([...off]), row.id, userId);
  logUsage(userId, "action", body.back === true ? "todo_put_back" : "todo_not_today", { key: item.key, kind: item.kind });
  return todoFor(userId, content, now);
}

// POST /api/todo/opened { key, from } -> { ok: true }. The page says which line I opened (a line of the list, a row
// under "Want more?", or "See what moved" when everything is done: the key "all-done") and from where (OPENED_FROM;
// anything else counts as the card), so the problem log can say which lines are used and which pages hand on.
function markOpened(userId, content, body, now = new Date()) {
  if (typeof body.key !== "string") throw new AnalysisError("Say which line.", 400);
  const row = todaysRow(userId, content, now);
  const item = JSON.parse(row.items).find((i) => i.key === body.key);
  if (!item && !MORE_KEYS.includes(body.key) && body.key !== "all-done") throw new AnalysisError("That line is not on today's to-do.", 400);
  const kind = item ? item.kind : body.key === "all-done" ? "all-done" : body.key.slice("more-".length);
  const from = OPENED_FROM.includes(body.from) ? body.from : "card";
  logUsage(userId, "action", "todo_opened", { key: body.key, kind, more: !item, from });
  return { ok: true };
}

module.exports = { todoFor, setNotToday, markOpened, TODO_ON, OPENED_FROM };
