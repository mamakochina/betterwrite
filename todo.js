// The daily to-do on Today: the coach's short list of what to do today, in the order to do it (TODO-PLAN.md,
// approved sketch design/todo-sketch.html). Pure code: no database, no AI. todo-store.js gathers the facts from
// the rest of the app and saves the day's list; this file only decides.
//
// Golden rule 1: code owns what comes next. The list is made from what the app already knows (the ladder, the
// warm-up, Practice, Learn, Free write, the grammar fix, the word bank). It never changes progress, the ledger or
// the word bank, and a line ticks itself when I have really done it: I never tick anything by hand.
//
// The list (planDay):
//   Must do, in this order: the warm-up, the review, today's skill (or the level check once the ladder is done)
//   and one word to use in my writing (no extra time: it goes inside the task). A practice that trains the point
//   that stopped me on today's review or skill comes right before it: practise the move, then use it at once.
//   If you have time: at most MAX_EXTRAS extras, while the day stays about DAY_MINUTES long, in this order:
//   practice on another skill, Learn with words waiting, Free write, a grammar fix, new words in Learn.
// The list is made once a day and stays the same all day; only the ticks change (tickDay).
const { dayOf } = require("./ladder");
const { stoppedRows, PRACTICE_MOVES, MIN_STOPPED, MOVE_INFO } = require("./move-practice");
const { wordStatus, dueForReview, COUNTING_GAMES, ROUND_SIZE } = require("./learn-words");
const { phraseKey } = require("./word-bank");

const DAY_MINUTES = 30; // the extras are added while the whole day stays about this long
const MAX_EXTRAS = 2; // "If you have time": at most this many lines
// A task by stage: sentence, linked sentences, short paragraph, full paragraph, essay. A first guess: change it
// from real use (the usage log has when each try was checked).
const TASK_MINUTES = [5, 8, 12, 18, 25];
const MINUTES = { warmup: 2, practice: 5, learn: 5, fix: 5, write: 15, level: 20, word: 0 };
const PRACTICE_RECENT_DAYS = 7; // a point that stopped one of my tries this many days ago or less
const LEARN_GAP_DAYS = 2; // new words in Learn when I have not played for this many days
const FREE_WRITE_GAP_DAYS = 3; // Free write when I have not checked a text for this many days
const FIX_GAP_DAYS = 7; // a grammar fix when I have not finished one for this many days
const LEVEL_CHECK_GAP_DAYS = 28; // the level check, once the ladder is done
const MAX_NAMES = 3; // words named in one reason
const MAX_MOVED = 4; // lines under "What moved today"
const MAX_MORE = 2; // rows under "Want more?"

// ---- Small helpers ----

// Whole calendar days from one day to another ("2026-10-21" -> "2026-10-24" = 3).
function daysBetween(from, to) {
  const utc = (day) => {
    const [y, m, d] = String(day).split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
  };
  return utc(to) - utc(from);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "2026-10-21" -> "21 Oct", the way the rest of the app writes a day.
function shortDate(day) {
  const [, m, d] = String(day).split("-").map(Number);
  return d + " " + MONTHS[m - 1];
}

const taskMinutes = (stage) => TASK_MINUTES[Math.min(Math.max(Number(stage) || 1, 1), TASK_MINUTES.length) - 1];
const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

// "a and b", "a, b and c".
function joinAnd(parts) {
  if (parts.length <= 1) return parts.join("");
  return parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
}

// "a, b", "a, b, c and 2 more": the words a reason names.
function names(list) {
  const shown = list.slice(0, MAX_NAMES).join(", ");
  return list.length > MAX_NAMES ? shown + " and " + (list.length - MAX_NAMES) + " more" : shown;
}

const lastTime = (days) => (days === 1 ? "Last time: yesterday." : "Last time: " + days + " days ago.");
const freeWriteWhy = (lastDay, today) =>
  lastDay ? lastTime(daysBetween(lastDay, today)) + " Free writing shows what you really know." : "You have not free-written yet. Free writing shows what you really know.";

// ---- The lines ----

function warmupItem(warmup) {
  const total = warmup.total;
  const titles = [...new Set(warmup.titles || [])];
  return {
    key: "warmup",
    kind: "warmup",
    count: total,
    title: total === 1 ? "Fix one of your old mistakes" : "Fix " + total + " of your old mistakes",
    why: (total === 1 ? "It comes back today" : "They come back today") + (titles.length > 0 ? ": " + joinAnd(titles) : "") + ".",
    minutes: MINUTES.warmup,
    link: { scroll: "daily-warmup" },
  };
}

// where = "task" or "review" (it comes right before that line) or "other" (an extra).
function practiceItem(practice, where) {
  const on = where === "task" ? "today's skill" : where === "review" ? "today's review" : "“" + practice.skillTitle + "”";
  const stopped = practice.of === 1 ? "This point stopped your one try on " + on + "." : "This point stopped " + practice.stopped + " of your " + practice.of + " tries on " + on + ".";
  return {
    key: "practice",
    kind: "practice",
    move: practice.move,
    skillId: practice.skillId,
    forWhat: where,
    title: "Practise: " + practice.title,
    why: stopped,
    minutes: MINUTES.practice,
    link: { href: "practice.html" },
  };
}

function reviewItem(review) {
  return {
    key: "review",
    kind: "review",
    skillId: review.skillId,
    skillTitle: review.title,
    title: "Review: " + review.title,
    why: (review.lastPassDay ? "You passed it on " + shortDate(review.lastPassDay) + ". " : "") + "A pass today makes it secure.",
    minutes: taskMinutes(review.stage),
    link: { scroll: "write-step" },
  };
}

function taskItem(task, afterReview) {
  const where = "Skill " + task.position + " of " + task.total;
  const why = afterReview ? where + ". It opens after the review." : task.position < task.total ? where + ". One pass opens the next skill." : where + ": the last skill on the ladder.";
  return {
    key: "task",
    kind: "task",
    skillId: task.skillId,
    skillTitle: task.title,
    title: "Today's skill: " + task.title,
    why,
    minutes: taskMinutes(task.stage),
    link: { scroll: "write-step" },
  };
}

function levelItem(level) {
  return { key: "level", kind: "level", title: level + " level check", why: "One essay on a new question. It shows your band.", minutes: MINUTES.level, link: { href: "level.html" } };
}

// word = { phrase, source, correctDays (days I used it right), used (any use, right or not) }
function wordWhy(word) {
  if (word.correctDays === 1) return "Used right once. Use it right on another day and it is yours.";
  if (word.correctDays > 1) return "Used right before. One more right use in new writing and it is yours.";
  if (word.used) return "It was not right yet last time. Try it again.";
  if (word.source === "learn") return "You are learning it in Learn. Use it right on 2 days and it is yours.";
  return "You saved it. Use it right on 2 days and it is yours.";
}

function wordItem(word) {
  return { key: "word", kind: "word", phrase: word.phrase, title: "Use “" + word.phrase + "” in your writing", why: wordWhy(word), minutes: MINUTES.word, link: { scroll: "write-step" } };
}

const learnItem = (why) => ({ key: "learn", kind: "learn", title: "Learn " + ROUND_SIZE + " words", why, minutes: MINUTES.learn, link: { href: "learn.html" } });

// learn = { waiting, secondDay, due } from learnFacts(): the reason when words wait for me, or "" when none do.
function learnDueWhy(learn) {
  const waiting = learn.waiting || [];
  const due = learn.due || [];
  if (waiting.length > 0 && due.length > 0) return waiting.length + due.length + " words wait for you: " + names([...waiting, ...due]) + ".";
  if (waiting.length > 0 && learn.secondDay) return (waiting.length === 1 ? "1 word needs its second day: " : waiting.length + " words need their second day: ") + names(waiting) + ".";
  if (waiting.length > 0) return (waiting.length === 1 ? "1 word you are learning waits for you: " : waiting.length + " words you are learning wait for you: ") + names(waiting) + ".";
  if (due.length > 0) return (due.length === 1 ? "1 word comes back for a review: " : due.length + " words come back for a review: ") + names(due) + ".";
  return "";
}

function writeItem(lastDay, today) {
  return { key: "write", kind: "write", title: "Free write a paragraph", why: freeWriteWhy(lastDay, today), minutes: MINUTES.write, link: { href: "write.html" } };
}

function fixItem(fix) {
  return {
    key: "fix",
    kind: "fix",
    pattern: fix.pattern,
    fixTitle: fix.title,
    title: "Grammar fix: " + fix.title,
    why: "You made this mistake " + fix.errors + " times. A short lesson and 4 questions.",
    minutes: MINUTES.fix,
    link: { href: "fix.html?pattern=" + encodeURIComponent(fix.pattern) },
  };
}

// The day's list from the facts todo-store.js gathers in the morning:
// facts = {
//   level ("C1" or "B2"), today ("YYYY-MM-DD"),
//   warmup: { total, titles } or null (nothing due),
//   review: { skillId, title, stage, lastPassDay } or null,
//   task: { skillId, title, stage, position, total } or null (every skill passed, or nothing to learn today),
//   ladderDone, lastLevelCheckDay,
//   practice: pickPractice() or null,
//   word: { phrase, source, correctDays, used } or null (the first "Try to use" phrase),
//   learn: learnFacts(), lastFreeWriteDay, fix: { pattern, title, errors } or null (the grammar fix on offer), lastFixDay,
// }
// Returns the lines in order: [{ key, kind, title, why, minutes, extra, link: { scroll } or { href }, ... }].
function planDay(facts) {
  const today = facts.today;
  const practice = facts.practice;
  const before = (skillId) => Boolean(practice && practice.forTask && practice.skillId === skillId);
  const core = [];

  if (facts.warmup && facts.warmup.total > 0) core.push(warmupItem(facts.warmup));
  if (facts.review) {
    if (before(facts.review.skillId)) core.push(practiceItem(practice, "review"));
    core.push(reviewItem(facts.review));
  }
  if (facts.task) {
    if (before(facts.task.skillId) && !core.some((item) => item.kind === "practice")) core.push(practiceItem(practice, "task"));
    core.push(taskItem(facts.task, Boolean(facts.review)));
  } else if (facts.ladderDone && (!facts.lastLevelCheckDay || daysBetween(facts.lastLevelCheckDay, today) >= LEVEL_CHECK_GAP_DAYS)) {
    core.push(levelItem(facts.level));
  }
  if (facts.word && (facts.task || facts.review)) core.push(wordItem(facts.word));

  // The extras, in order of how much they help today.
  const learn = facts.learn || { waiting: [], due: [], lastDay: null };
  const learnWhy = learnDueWhy(learn);
  const candidates = [];
  if (practice && !core.some((item) => item.kind === "practice") && practice.stopped >= MIN_STOPPED) candidates.push(practiceItem(practice, "other"));
  if (learnWhy) candidates.push(learnItem(learnWhy));
  if (!facts.lastFreeWriteDay || daysBetween(facts.lastFreeWriteDay, today) >= FREE_WRITE_GAP_DAYS) candidates.push(writeItem(facts.lastFreeWriteDay, today));
  if (facts.fix && (!facts.lastFixDay || daysBetween(facts.lastFixDay, today) >= FIX_GAP_DAYS)) candidates.push(fixItem(facts.fix));
  if (!learnWhy && !learn.lastDay) candidates.push(learnItem("New words for your writing. You type each one from memory."));
  else if (!learnWhy && daysBetween(learn.lastDay, today) >= LEARN_GAP_DAYS) candidates.push(learnItem(lastTime(daysBetween(learn.lastDay, today)) + " " + ROUND_SIZE + " new words for your writing."));

  let minutes = core.reduce((sum, item) => sum + item.minutes, 0);
  const extras = [];
  for (const item of candidates) {
    if (extras.length >= MAX_EXTRAS) break;
    if (minutes + item.minutes > DAY_MINUTES) continue;
    extras.push(item);
    minutes += item.minutes;
  }
  return [...core.map((item) => ({ ...item, extra: false })), ...extras.map((item) => ({ ...item, extra: true }))];
}

// ---- Practice: which move ----

// The practice for the to-do, or null: a thinking point that stopped one of my tries in the last
// PRACTICE_RECENT_DAYS days and that I have not practised to Ready since. On today's review or skill one stop is
// enough (it then comes right before that line); on another skill it takes MIN_STOPPED stops (it is then an extra).
// The counts it says are of all my tries on that skill, like the Practice page.
// attempts = my tries of THIS level (oldest first); sets = my practice sets ({ move, status, finishedAt });
// taskSkills = the skill ids of today's review and today's skill.
// Returns { move, title, skillId, skillTitle, itemId, stopped, of, forTask }.
function pickPractice({ curriculum, attempts, sets, taskSkills, now = new Date() }) {
  const today = dayOf(now);
  const recent = attempts.filter((a) => daysBetween(dayOf(a.date), today) <= PRACTICE_RECENT_DAYS);
  const stoppedBy = (row) => (a) => a.skillId === row.skillId && a.result && Array.isArray(a.result.verdicts) && a.result.verdicts.some((v) => v.id === row.itemId && v.verdict === "not_yet");
  const lastStop = (row) => attempts.filter(stoppedBy(row)).reduce((latest, a) => (a.date > latest ? a.date : latest), "");
  const readySince = (row) => (sets || []).some((set) => set.move === row.move && set.status === "ready" && set.finishedAt && set.finishedAt > lastStop(row));
  const usable = stoppedRows(curriculum, recent).filter((row) => row.stopped > 0 && PRACTICE_MOVES.includes(row.move) && !readySince(row));
  const top = (rows) => rows.reduce((best, row) => (!best || row.stopped > best.stopped ? row : best), null);
  const forTask = top(usable.filter((row) => taskSkills.includes(row.skillId)));
  const pick = forTask || top(usable.filter((row) => !taskSkills.includes(row.skillId) && row.stopped >= MIN_STOPPED));
  if (!pick) return null;
  const all = stoppedRows(curriculum, attempts).find((row) => row.skillId === pick.skillId && row.itemId === pick.itemId);
  return { move: pick.move, title: MOVE_INFO[pick.move].title, skillId: pick.skillId, skillTitle: pick.skillTitle, itemId: pick.itemId, stopped: all.stopped, of: all.of, forTask: Boolean(forTask) };
}

// ---- Learn: which words wait for me ----

// answers = { wordId: [{ game, correct, date }] } (learn-store.js); names = { wordId: the word } for the words of
// my level's list and my word bank (a word with no name is left out). Returns
// { waiting: words I am learning and did not type right today, secondDay: true when each of them was typed right
// on exactly one day, due: learned words due for a review, lastDay: the day of my last Learn answer or null }.
function learnFacts({ answers, names: nameOf, now = new Date() }) {
  const today = dayOf(now);
  const waiting = [];
  const due = [];
  let secondDay = true;
  let lastDay = null;
  for (const [id, list] of Object.entries(answers || {})) {
    for (const answer of list) {
      const day = dayOf(answer.date);
      if (!lastDay || day > lastDay) lastDay = day;
    }
    const name = nameOf[id];
    if (!name) continue;
    const { status, correctDays } = wordStatus(list);
    const typedToday = list.some((a) => a.correct && COUNTING_GAMES.includes(a.game) && dayOf(a.date) === today);
    if (status === "learning" && !typedToday) {
      waiting.push(name);
      if (correctDays !== 1) secondDay = false;
    } else if (status === "learned" && dueForReview(list, now)) {
      due.push(name);
    }
  }
  return { waiting, secondDay: waiting.length > 0 && secondDay, due, lastDay };
}

// ---- Ticking the lines ----

const OFF_LINES = {
  learn: "Not today. The words wait for you.",
  write: "Not today. Your writing waits for you.",
  fix: "Not today. The lesson waits for you.",
  practice: "Not today. It waits for you.",
};
const CLOSED = ["done", "skipped", "off", "missed"]; // a line in one of these states does not wait for me any more

// What I did today, gathered by todo-store.js:
// today = { warmup: { state, right, total } or null, tasks: { skillId: { passed, closed } } (my tasks with a try
//   today), practiceRuns: [{ move, status }] (runs that ended today), wordsRight: [phrases used right today],
//   learnTyped: different words I typed in Learn today, freeWriteBand, fixDone, levelBand }
// off = the keys of the extras I put aside with "Not today".
// Each line gets a state ("todo", "done", "skipped" (the warm-up), "off", "missed" (the word, once the writing is
// over)) and a short result. Returns { items, next (the key of the first line still to do, never the word: it
// goes inside the writing), done, total, minutesLeft, allDone, coreDone }.
function tickDay(items, today, off) {
  const offKeys = new Set(off || []);
  const tasks = today.tasks || {};
  const runs = today.practiceRuns || [];
  const wordsRight = new Set((today.wordsRight || []).map(phraseKey));
  const writing = items.filter((item) => item.kind === "review" || item.kind === "task");
  const writingOver = writing.length > 0 && writing.every((item) => tasks[item.skillId] && (tasks[item.skillId].passed || tasks[item.skillId].closed));
  const done = (result) => ({ state: "done", result });

  function stateOf(item) {
    if (item.kind === "warmup" && today.warmup && today.warmup.state === "done") return done("Done: " + today.warmup.right + " of " + today.warmup.total + " right");
    if (item.kind === "warmup" && today.warmup && today.warmup.state === "skipped") return { state: "skipped", result: "Skipped today. It comes back tomorrow." };
    if (item.kind === "practice" && runs.some((run) => run.move === item.move && run.status === "ready")) return done("Done: Ready");
    if (item.kind === "practice" && runs.some((run) => run.move === item.move)) return done("Done: one more round tomorrow");
    if ((item.kind === "review" || item.kind === "task") && tasks[item.skillId]) {
      if (tasks[item.skillId].passed) return done("Done: passed");
      if (tasks[item.skillId].closed) return done("Done: it comes back on a new topic");
    }
    if (item.kind === "level" && today.levelBand) return done("Done: " + today.levelBand);
    if (item.kind === "word" && wordsRight.has(phraseKey(item.phrase))) return done("Done: used right");
    if (item.kind === "word" && writingOver) return { state: "missed", result: "Not used this time. Try it in your next writing." };
    if (item.kind === "learn" && (today.learnTyped || 0) >= ROUND_SIZE) return done("Done: " + ROUND_SIZE + " words");
    if (item.kind === "write" && today.freeWriteBand) return done("Done: " + today.freeWriteBand);
    if (item.kind === "fix" && today.fixDone) return done("Done");
    if (item.extra && offKeys.has(item.key)) return { state: "off", result: OFF_LINES[item.kind] || "Not today." };
    return { state: "todo", result: "" };
  }

  const ticked = items.map((item) => ({ ...item, ...stateOf(item) }));
  const next = ticked.find((item) => item.state === "todo" && item.kind !== "word");
  const core = ticked.filter((item) => !item.extra);
  return {
    items: ticked,
    next: next ? next.key : null,
    done: ticked.filter((item) => item.state === "done").length,
    total: ticked.length,
    minutesLeft: ticked.filter((item) => item.state === "todo").reduce((sum, item) => sum + item.minutes, 0),
    allDone: ticked.length > 0 && ticked.every((item) => CLOSED.includes(item.state)),
    // The coached session's "Day done!": every line that is not under "If you have time" is closed. The extras
    // are optional, so they never hold the day back (allDone still waits for them). A list with no core line
    // has no day to finish.
    coreDone: core.length > 0 && core.every((item) => CLOSED.includes(item.state)),
  };
}

// ---- What the coach says ----

const EXTRA_WORDS = {
  learn: () => "learn " + ROUND_SIZE + " words",
  write: () => "free write a paragraph",
  fix: (item) => "do the grammar fix on " + item.fixTitle,
  practice: () => "practise the point that stops you most",
};

// One sentence on top of the list, about the next line (code templates, plain words). "" when nothing is left.
// day = tickDay().
function coachLine(day) {
  const next = day.items.find((item) => item.key === day.next);
  if (!next) return "";
  // Something done (or the warm-up skipped) makes the coach say "Now ...". An extra put aside is not a start.
  const started = day.items.some((item) => item.state === "done" || item.state === "skipped");
  const word = day.items.find((item) => item.kind === "word" && item.state === "todo");
  const hasTask = day.items.some((item) => item.kind === "task");
  if (next.extra) return "Today's main work is done. If you have time, " + EXTRA_WORDS[next.kind](next) + ".";
  if (next.kind === "warmup") {
    const mistakes = next.count === 1 ? "one of your old mistakes" : next.count + " of your old mistakes";
    const then = day.items.slice(day.items.indexOf(next) + 1).find((item) => !item.extra && item.kind !== "word");
    if (!then) return "Start with " + mistakes + ".";
    if (then.kind === "practice") return "Start with " + mistakes + ". Then practise the point that stops you most, and use it straight away in " + (then.forWhat === "review" ? "today's review" : "today's skill") + ".";
    if (then.kind === "review") return "Start with " + mistakes + ", then the review" + (hasTask ? " and today's skill." : ".");
    if (then.kind === "level") return "Start with " + mistakes + ", then the level check.";
    return "Start with " + mistakes + ", then today's skill.";
  }
  if (next.kind === "practice") return (started ? "Now practise" : "Start by practising") + " the point that stops you most, then use it straight away in " + (next.forWhat === "review" ? "today's review." : "today's skill.");
  if (next.kind === "review") return (started ? "Now the review" : "Start with the review") + ": pass “" + next.skillTitle + "” again and it is secure.";
  if (next.kind === "level") return (started ? "Now the level check" : "Start with the level check") + ": one essay on a new question.";
  const practised = day.items.some((item) => item.kind === "practice" && !item.extra && item.state === "done");
  const line = practised ? "Now use what you just practised: write today's skill" : started ? "Now today's skill" : "Start with today's skill";
  return line + (word ? ", and try “" + word.phrase + "” in it." : ".");
}

// ---- Tomorrow ----

// One plain sentence about tomorrow, for the Day done screen: the review that waits and the skill that follows it
// (facts made by todo-store.js from the ladder as it will be tomorrow). again = the skill was on today's list and
// is not passed, so it comes back instead of "the next skill". "" when there is nothing to say.
function tomorrowLine({ review, task, again } = {}) {
  const quote = (title) => "“" + title + "”";
  if (review && task) return "Tomorrow: a quick review of " + quote(review.title) + " on a new topic, then " + quote(task.title) + (again ? " again." : ".");
  if (review) return "Tomorrow: a quick review of " + quote(review.title) + " on a new topic.";
  if (task) return again ? "Tomorrow: " + quote(task.title) + " again, on a new topic." : "Tomorrow: " + quote(task.title) + ", the next skill on your ladder.";
  return "";
}

// ---- When everything is done ----

// "What moved today": only facts, at most MAX_MOVED, in this order. moved = { level, passed: [{ title, secure }],
// warmup: { right, total } or null, ready: [move titles], learned: [words], practisedWords, wordUsed: { phrase,
// owned } or null, freeWriteBand, fixTitle, levelBand }.
function movedLines(moved) {
  const lines = [];
  for (const skill of moved.passed || []) {
    lines.push("You passed “" + skill.title + "”. " + (skill.secure ? "It is secure now: passed on 2 different days." : "One more pass on another day makes it secure."));
  }
  const warmup = moved.warmup;
  if (warmup && warmup.right > 0) {
    if (warmup.right < warmup.total) lines.push("Warm-up: " + warmup.right + " of " + warmup.total + " mistakes fixed. The rest come back tomorrow.");
    else lines.push(warmup.total === 1 ? "Warm-up: your old mistake is fixed." : "Warm-up: all " + warmup.total + " mistakes fixed.");
  }
  for (const move of moved.ready || []) lines.push("You are Ready in “" + move + "”.");
  if ((moved.learned || []).length > 0) lines.push("Learned today: " + names(moved.learned) + ".");
  else if (moved.practisedWords > 0) lines.push("Learn: " + plural(moved.practisedWords, "word", "words") + " practised.");
  if (moved.wordUsed) {
    lines.push(moved.wordUsed.owned ? "“" + moved.wordUsed.phrase + "” is yours now: used right on 2 different days." : "“" + moved.wordUsed.phrase + "”: used right today. One more day and it is yours.");
  }
  if (moved.freeWriteBand) lines.push("Free write checked: " + moved.freeWriteBand + ".");
  if (moved.fixTitle) lines.push("Grammar fix done: " + moved.fixTitle + ".");
  if (moved.levelBand) lines.push(moved.level + " level check: " + moved.levelBand + ".");
  return lines.slice(0, MAX_MOVED);
}

// "Want more?": up to MAX_MORE rows that are not on the list (they are offered, never added to it).
// facts = { onList: [kinds], nextSkill: { title, stage, opened } or null (a pass today opened it), freeWrite:
// { checkedToday, lastDay }, learn: { doneToday }, today }.
function moreRows(facts) {
  const rows = [];
  const onList = facts.onList || [];
  if (facts.nextSkill) {
    rows.push({ key: "more-task", kind: "task", title: "Next skill: " + facts.nextSkill.title, why: "It opened when you passed “" + facts.nextSkill.opened + "”.", minutes: taskMinutes(facts.nextSkill.stage), link: { scroll: "write-step" } });
  }
  if (!onList.includes("write") && !facts.freeWrite.checkedToday) {
    rows.push({ key: "more-write", kind: "write", title: "Free write a paragraph", why: freeWriteWhy(facts.freeWrite.lastDay, facts.today), minutes: MINUTES.write, link: { href: "write.html" } });
  }
  if (!onList.includes("learn") && !facts.learn.doneToday) {
    rows.push({ key: "more-learn", kind: "learn", title: "Learn " + ROUND_SIZE + " words", why: "You type each word from memory.", minutes: MINUTES.learn, link: { href: "learn.html" } });
  }
  return rows.slice(0, MAX_MORE);
}

module.exports = {
  planDay,
  tickDay,
  coachLine,
  movedLines,
  moreRows,
  tomorrowLine,
  pickPractice,
  learnFacts,
  daysBetween,
  shortDate,
  DAY_MINUTES,
  MAX_EXTRAS,
  TASK_MINUTES,
  MINUTES,
  PRACTICE_RECENT_DAYS,
  LEARN_GAP_DAYS,
  FREE_WRITE_GAP_DAYS,
  FIX_GAP_DAYS,
  LEVEL_CHECK_GAP_DAYS,
  MAX_MOVED,
  MAX_MORE,
};
