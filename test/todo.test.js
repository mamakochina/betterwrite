// Tests for todo.js: the rules of the daily to-do on Today (which lines, in which order, when a line is done,
// what the coach says, what moved today). Pure code: no database, no AI. Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const {
  planDay, tickDay, coachLine, movedLines, moreRows, tomorrowLine, pickPractice, learnFacts, daysBetween, shortDate,
  DAY_MINUTES, MAX_EXTRAS, TASK_MINUTES, MINUTES, FREE_WRITE_GAP_DAYS, FIX_GAP_DAYS, LEARN_GAP_DAYS, LEVEL_CHECK_GAP_DAYS, PRACTICE_RECENT_DAYS,
} = require("../todo");
const { loadCurriculum } = require("../curriculum");

const TODAY = "2026-10-24";
const NOW = new Date(2026, 9, 24, 9, 0, 0); // 24 Oct 2026, 09:00 local time
const daysAgo = (n, hour = 10) => new Date(2026, 9, 24 - n, hour, 0, 0).toISOString();
const dayAgo = (n) => {
  const d = new Date(2026, 9, 24 - n);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};

// A day with nothing in it: every test changes only what it is about.
function facts(changes = {}) {
  return {
    level: "C1",
    today: TODAY,
    warmup: null,
    review: null,
    task: { skillId: "c1-example-comment", title: "Give an example, then comment on it", stage: 2, position: 9, total: 21 },
    ladderDone: false,
    lastLevelCheckDay: null,
    practice: null,
    word: null,
    learn: { waiting: [], secondDay: false, due: [], lastDay: dayAgo(1) },
    lastFreeWriteDay: dayAgo(1),
    fix: null,
    lastFixDay: null,
    ...changes,
  };
}
const kinds = (items) => items.map((item) => item.kind);
const keyOf = (items, kind) => items.find((item) => item.kind === kind);

// ---- Small helpers ----

test("daysBetween counts calendar days, and shortDate says the day like the rest of the app", () => {
  assert.strictEqual(daysBetween("2026-10-21", "2026-10-24"), 3);
  assert.strictEqual(daysBetween("2026-10-24", "2026-10-24"), 0);
  assert.strictEqual(daysBetween("2026-09-30", "2026-10-01"), 1);
  assert.strictEqual(shortDate("2026-10-21"), "21 Oct");
  assert.strictEqual(shortDate("2026-01-05"), "5 Jan");
});

// ---- Which lines, in which order ----

test("a plain day: today's skill only, with its time by stage and the reason", () => {
  const items = planDay(facts());
  assert.deepStrictEqual(kinds(items), ["task"]);
  const task = items[0];
  assert.strictEqual(task.title, "Today's skill: Give an example, then comment on it");
  assert.strictEqual(task.why, "Skill 9 of 21. One pass opens the next skill.");
  assert.strictEqual(task.minutes, TASK_MINUTES[1]);
  assert.strictEqual(task.extra, false);
  assert.deepStrictEqual(task.link, { scroll: "write-step" });
});

test("the morning of the sketch: warm-up, practice before the skill it trains, the skill, the word, then extras", () => {
  const items = planDay(facts({
    warmup: { total: 3, titles: ["articles (a, an, the)", "word partners"] },
    practice: { move: "so_what", title: "Say what your example proves", skillId: "c1-example-comment", skillTitle: "Give an example, then comment on it", stopped: 10, of: 14, forTask: true },
    word: { phrase: "mitigate the risk", source: "learn", correctDays: 0, used: false },
    learn: { waiting: ["substantial", "detrimental"], secondDay: true, due: [], lastDay: dayAgo(1) },
  }));
  assert.deepStrictEqual(kinds(items), ["warmup", "practice", "task", "word", "learn"]);
  assert.deepStrictEqual(items.map((item) => item.extra), [false, false, false, false, true]);
  assert.strictEqual(items[0].title, "Fix 3 of your old mistakes");
  assert.strictEqual(items[0].why, "They come back today: articles (a, an, the) and word partners.");
  assert.deepStrictEqual(items[0].link, { scroll: "daily-warmup" });
  assert.strictEqual(items[1].title, "Practise: Say what your example proves");
  assert.strictEqual(items[1].why, "This point stopped 10 of your 14 tries on today's skill.");
  assert.deepStrictEqual(items[1].link, { href: "practice.html" });
  assert.strictEqual(items[3].title, "Use “mitigate the risk” in your writing");
  assert.strictEqual(items[3].why, "You are learning it in Learn. Use it right on 2 days and it is yours.");
  assert.strictEqual(items[3].minutes, 0);
  assert.strictEqual(items[4].title, "Learn 5 words");
  assert.strictEqual(items[4].why, "2 words need their second day: substantial, detrimental.");
  assert.deepStrictEqual(items[4].link, { href: "learn.html" });
});

test("one mistake due: the warm-up line says one", () => {
  const items = planDay(facts({ warmup: { total: 1, titles: ["articles (a, an, the)"] } }));
  assert.strictEqual(items[0].title, "Fix one of your old mistakes");
  assert.strictEqual(items[0].why, "It comes back today: articles (a, an, the).");
});

test("a review day: the review comes before today's skill, which waits for it", () => {
  const items = planDay(facts({ review: { skillId: "c1-summary-nouns", title: "Link back with this + a noun", stage: 2, lastPassDay: "2026-10-21" } }));
  assert.deepStrictEqual(kinds(items), ["review", "task"]);
  assert.strictEqual(items[0].title, "Review: Link back with this + a noun");
  assert.strictEqual(items[0].why, "You passed it on 21 Oct. A pass today makes it secure.");
  assert.strictEqual(items[1].why, "Skill 9 of 21. It opens after the review.");
});

test("the last skill of the ladder does not promise a next skill", () => {
  const items = planDay(facts({ task: { skillId: "c1-essay-conclusion", title: "End an essay without repeating yourself", stage: 5, position: 21, total: 21 } }));
  assert.strictEqual(items[0].why, "Skill 21 of 21: the last skill on the ladder.");
  assert.strictEqual(items[0].minutes, TASK_MINUTES[4]);
});

test("practice on another skill is an extra; on today's review it comes before the review", () => {
  const other = planDay(facts({ practice: { move: "chain", title: "Each step leads to the next", skillId: "c1-cause-chain", skillTitle: "Explain a chain of causes and effects", stopped: 3, of: 5, forTask: false } }));
  assert.deepStrictEqual(kinds(other), ["task", "practice"]);
  assert.strictEqual(other[1].extra, true);
  assert.strictEqual(other[1].why, "This point stopped 3 of your 5 tries on “Explain a chain of causes and effects”.");
  const review = planDay(facts({
    review: { skillId: "c1-cause-chain", title: "Explain a chain of causes and effects", stage: 2, lastPassDay: "2026-10-20" },
    practice: { move: "chain", title: "Each step leads to the next", skillId: "c1-cause-chain", skillTitle: "Explain a chain of causes and effects", stopped: 3, of: 5, forTask: true },
  }));
  assert.deepStrictEqual(kinds(review), ["practice", "review", "task"]);
  assert.strictEqual(review[0].why, "This point stopped 3 of your 5 tries on today's review.");
});

test("the word to use comes only with something to write today", () => {
  const word = { phrase: "on numerous occasions", source: "upgrade", correctDays: 1, used: true };
  assert.deepStrictEqual(kinds(planDay(facts({ word }))), ["task", "word"]);
  assert.deepStrictEqual(kinds(planDay(facts({ word, task: null }))), []);
  const why = (changes) => keyOf(planDay(facts({ word: { ...word, ...changes } })), "word").why;
  assert.strictEqual(why({}), "Used right once. Use it right on another day and it is yours.");
  assert.strictEqual(why({ correctDays: 0, used: true }), "It was not right yet last time. Try it again.");
  assert.strictEqual(why({ correctDays: 0, used: false }), "You saved it. Use it right on 2 days and it is yours.");
  assert.strictEqual(why({ correctDays: 0, used: false, source: "learn" }), "You are learning it in Learn. Use it right on 2 days and it is yours.");
});

test("extras: at most MAX_EXTRAS, in the order practice, Learn with words waiting, Free write, grammar fix, new words", () => {
  const all = facts({
    practice: { move: "chain", title: "Each step leads to the next", skillId: "c1-cause-chain", skillTitle: "Explain a chain of causes and effects", stopped: 2, of: 4, forTask: false },
    learn: { waiting: ["substantial"], secondDay: true, due: [], lastDay: dayAgo(1) },
    lastFreeWriteDay: dayAgo(5),
    fix: { pattern: "missing_article", title: "articles (a, an, the)", errors: 21 },
  });
  assert.strictEqual(MAX_EXTRAS, 2);
  assert.deepStrictEqual(kinds(planDay(all)), ["task", "practice", "learn"]);
  assert.deepStrictEqual(kinds(planDay({ ...all, practice: null })), ["task", "learn", "write"]);
  assert.deepStrictEqual(kinds(planDay({ ...all, practice: null, learn: { waiting: [], secondDay: false, due: [], lastDay: dayAgo(1) } })), ["task", "write", "fix"]);
});

test("the day stays about DAY_MINUTES long: a long essay day has no room for extras", () => {
  assert.strictEqual(DAY_MINUTES, 30);
  const essay = facts({
    task: { skillId: "c1-essay-introduction", title: "Open an essay with a clear answer", stage: 5, position: 19, total: 21 },
    warmup: { total: 3, titles: ["articles (a, an, the)"] },
    learn: { waiting: ["substantial"], secondDay: true, due: [], lastDay: dayAgo(1) },
  });
  assert.deepStrictEqual(kinds(planDay(essay)), ["warmup", "task"]);
});

test("Free write comes back after FREE_WRITE_GAP_DAYS days without a check, or when I never free-wrote", () => {
  assert.strictEqual(FREE_WRITE_GAP_DAYS, 3);
  assert.ok(!kinds(planDay(facts({ lastFreeWriteDay: dayAgo(2) }))).includes("write"));
  const three = keyOf(planDay(facts({ lastFreeWriteDay: dayAgo(3) })), "write");
  assert.strictEqual(three.title, "Free write a paragraph");
  assert.strictEqual(three.why, "Last time: 3 days ago. Free writing shows what you really know.");
  assert.strictEqual(three.minutes, MINUTES.write);
  assert.deepStrictEqual(three.link, { href: "write.html" });
  assert.strictEqual(keyOf(planDay(facts({ lastFreeWriteDay: null })), "write").why, "You have not free-written yet. Free writing shows what you really know.");
});

test("a grammar fix comes when one is offered and none was done for FIX_GAP_DAYS days", () => {
  assert.strictEqual(FIX_GAP_DAYS, 7);
  const fix = { pattern: "missing_article", title: "articles (a, an, the)", errors: 21 };
  const item = keyOf(planDay(facts({ fix })), "fix");
  assert.strictEqual(item.title, "Grammar fix: articles (a, an, the)");
  assert.strictEqual(item.why, "You made this mistake 21 times. A short lesson and 4 questions.");
  assert.deepStrictEqual(item.link, { href: "fix.html?pattern=missing_article" });
  assert.ok(!kinds(planDay(facts({ fix, lastFixDay: dayAgo(6) }))).includes("fix"));
  assert.ok(kinds(planDay(facts({ fix, lastFixDay: dayAgo(7) }))).includes("fix"));
  assert.ok(!kinds(planDay(facts({ fix: null }))).includes("fix"));
});

test("Learn: words waiting or due come first; new words only when Learn was not played for LEARN_GAP_DAYS days", () => {
  assert.strictEqual(LEARN_GAP_DAYS, 2);
  const why = (learn) => (keyOf(planDay(facts({ learn })), "learn") || {}).why;
  assert.strictEqual(why({ waiting: ["a", "b", "c", "d"], secondDay: true, due: [], lastDay: dayAgo(1) }), "4 words need their second day: a, b, c and 1 more.");
  assert.strictEqual(why({ waiting: ["a"], secondDay: false, due: [], lastDay: dayAgo(1) }), "1 word you are learning waits for you: a.");
  assert.strictEqual(why({ waiting: [], secondDay: false, due: ["a", "b"], lastDay: dayAgo(1) }), "2 words come back for a review: a, b.");
  assert.strictEqual(why({ waiting: ["a"], secondDay: true, due: ["b"], lastDay: dayAgo(1) }), "2 words wait for you: a, b.");
  assert.strictEqual(why({ waiting: [], secondDay: false, due: [], lastDay: dayAgo(1) }), undefined);
  assert.strictEqual(why({ waiting: [], secondDay: false, due: [], lastDay: dayAgo(2) }), "Last time: 2 days ago. 5 new words for your writing.");
  assert.strictEqual(why({ waiting: [], secondDay: false, due: [], lastDay: null }), "New words for your writing. You type each one from memory.");
  // New words come after every other extra.
  const items = planDay(facts({ learn: { waiting: [], secondDay: false, due: [], lastDay: null }, lastFreeWriteDay: dayAgo(4), fix: { pattern: "spelling", title: "spelling", errors: 4 } }));
  assert.deepStrictEqual(kinds(items), ["task", "write", "fix"]);
});

test("the ladder is done: the level check every LEVEL_CHECK_GAP_DAYS days takes the place of today's skill", () => {
  assert.strictEqual(LEVEL_CHECK_GAP_DAYS, 28);
  const done = facts({ task: null, ladderDone: true, lastLevelCheckDay: null });
  const level = keyOf(planDay(done), "level");
  assert.strictEqual(level.title, "C1 level check");
  assert.strictEqual(level.why, "One essay on a new question. It shows your band.");
  assert.deepStrictEqual(level.link, { href: "level.html" });
  assert.ok(kinds(planDay({ ...done, lastLevelCheckDay: dayAgo(28) })).includes("level"));
  assert.ok(!kinds(planDay({ ...done, lastLevelCheckDay: dayAgo(27) })).includes("level"));
  assert.strictEqual(keyOf(planDay({ ...done, level: "B2" }), "level").title, "B2 level check");
});

test("nothing at all to do: an empty list", () => {
  assert.deepStrictEqual(planDay(facts({ task: null })), []);
});

test("every line is plain: a title, a one-sentence reason, a time, and a unique key", () => {
  const items = planDay(facts({
    warmup: { total: 2, titles: ["spelling"] },
    review: { skillId: "c1-summary-nouns", title: "Link back with this + a noun", stage: 2, lastPassDay: "2026-10-22" },
    practice: { move: "so_what", title: "Say what your example proves", skillId: "c1-example-comment", skillTitle: "Give an example, then comment on it", stopped: 2, of: 3, forTask: true },
    word: { phrase: "foster a sense of belonging", source: "topic", correctDays: 0, used: false },
    learn: { waiting: [], secondDay: false, due: ["a"], lastDay: dayAgo(1) },
  }));
  assert.strictEqual(new Set(items.map((item) => item.key)).size, items.length);
  for (const item of items) {
    assert.ok(item.title.length > 0 && item.title.length <= 70, item.title);
    assert.match(item.why, /^[A-Z0-9“].*[.]$/, item.why);
    assert.ok(item.why.split(" ").length <= 22, item.why);
    assert.strictEqual(typeof item.minutes, "number");
    assert.ok(item.link && (item.link.href || item.link.scroll));
  }
});

// ---- Practice: which move ----

const { curriculum } = loadCurriculum();
// A try on a skill whose saved check has these items not yet (everything else met).
function attempt(skillId, notYet, date, extra = {}) {
  const skill = curriculum.skills.find((s) => s.id === skillId);
  const verdicts = skill.checklist.map((item) => ({ id: item.id, verdict: notYet.includes(item.id) ? "not_yet" : "met" }));
  return { skillId, taskId: "t-" + skillId + "-" + date, topic: "x", passed: notYet.length === 0, date, result: { verdicts }, ...extra };
}

test("pickPractice: a point that stopped a recent try on today's skill comes before the skill", () => {
  assert.strictEqual(PRACTICE_RECENT_DAYS, 7);
  const attempts = [attempt("c1-example-comment", ["comment"], daysAgo(2)), attempt("c1-example-comment", ["comment"], daysAgo(1))];
  const pick = pickPractice({ curriculum, attempts, sets: [], taskSkills: ["c1-example-comment"], now: NOW });
  assert.strictEqual(pick.move, "so_what");
  assert.strictEqual(pick.forTask, true);
  assert.strictEqual(pick.skillId, "c1-example-comment");
  assert.strictEqual(pick.stopped, 2);
  assert.strictEqual(pick.of, 2);
  assert.strictEqual(pick.title, "Say what your example proves");
});

test("pickPractice: an old stop, a Ready practice after the stop, or a single stop on another skill give nothing", () => {
  const old = [attempt("c1-example-comment", ["comment"], daysAgo(8))];
  assert.strictEqual(pickPractice({ curriculum, attempts: old, sets: [], taskSkills: ["c1-example-comment"], now: NOW }), null);
  const recent = [attempt("c1-example-comment", ["comment"], daysAgo(2))];
  const ready = [{ move: "so_what", status: "ready", finishedAt: daysAgo(1) }];
  assert.strictEqual(pickPractice({ curriculum, attempts: recent, sets: ready, taskSkills: ["c1-example-comment"], now: NOW }), null);
  const readyBefore = [{ move: "so_what", status: "ready", finishedAt: daysAgo(3) }];
  assert.ok(pickPractice({ curriculum, attempts: recent, sets: readyBefore, taskSkills: ["c1-example-comment"], now: NOW }));
  const ended = [{ move: "so_what", status: "ended", finishedAt: daysAgo(1) }];
  assert.ok(pickPractice({ curriculum, attempts: recent, sets: ended, taskSkills: ["c1-example-comment"], now: NOW }), "a practice that did not reach Ready does not count");
  assert.strictEqual(pickPractice({ curriculum, attempts: recent, sets: [], taskSkills: ["c1-cause-chain"], now: NOW }), null, "one stop on another skill is not enough");
});

test("pickPractice: two recent stops on another skill make an extra, with the counts of all my tries", () => {
  const attempts = [
    attempt("c1-cause-chain", ["logical"], daysAgo(20)),
    attempt("c1-cause-chain", ["logical"], daysAgo(3)),
    attempt("c1-cause-chain", ["logical"], daysAgo(2)),
    attempt("c1-cause-chain", [], daysAgo(1)),
  ];
  const pick = pickPractice({ curriculum, attempts, sets: [], taskSkills: ["c1-example-comment"], now: NOW });
  assert.strictEqual(pick.move, "chain");
  assert.strictEqual(pick.forTask, false);
  assert.strictEqual(pick.stopped, 3);
  assert.strictEqual(pick.of, 4);
  assert.strictEqual(pick.skillTitle, "Explain a chain of causes and effects");
});

// ---- Learn facts ----

test("learnFacts: words I am learning that I did not type right today, and learned words due for a review", () => {
  const right = (game, date) => ({ game, correct: true, date });
  const wrong = (game, date) => ({ game, correct: false, date });
  const answers = {
    w1: [right("gap", daysAgo(1))], // one day: needs its second day
    w2: [wrong("recall", daysAgo(1))], // learning, no right day yet
    w3: [right("gap", daysAgo(1)), right("recall", daysAgo(0, 8))], // typed right today: not waiting
    w4: [right("gap", daysAgo(10)), right("gap", daysAgo(9))], // learned 9 days ago: due (3-day wait)
    w5: [right("pick", daysAgo(1))], // a choosing game only: learning, 0 days
    w6: [right("gap", daysAgo(3))], // a word of the other level: no name, left out
  };
  const names = { w1: "substantial", w2: "detrimental", w3: "mitigate", w4: "foster", w5: "exacerbate" };
  const result = learnFacts({ answers, names, now: NOW });
  assert.deepStrictEqual(result.waiting, ["substantial", "detrimental", "exacerbate"]);
  assert.strictEqual(result.secondDay, false);
  assert.deepStrictEqual(result.due, ["foster"]);
  assert.strictEqual(result.lastDay, TODAY);
  const only = learnFacts({ answers: { w1: answers.w1 }, names, now: NOW });
  assert.strictEqual(only.secondDay, true);
  assert.strictEqual(learnFacts({ answers: {}, names, now: NOW }).lastDay, null);
});

// ---- Ticking the lines ----

function morning() {
  return planDay(facts({
    warmup: { total: 3, titles: ["articles (a, an, the)"] },
    practice: { move: "so_what", title: "Say what your example proves", skillId: "c1-example-comment", skillTitle: "Give an example, then comment on it", stopped: 10, of: 14, forTask: true },
    word: { phrase: "mitigate the risk", source: "learn", correctDays: 0, used: false },
    learn: { waiting: ["substantial"], secondDay: true, due: [], lastDay: dayAgo(1) },
  }));
}
const nothing = { warmup: { state: "open", right: 0, total: 3 }, tasks: {}, practiceRuns: [], wordsRight: [], learnTyped: 0, freeWriteBand: null, fixDone: false, levelBand: null };

test("tickDay: in the morning nothing is done and the first line is next", () => {
  const day = tickDay(morning(), nothing, []);
  assert.deepStrictEqual(day.items.map((item) => item.state), ["todo", "todo", "todo", "todo", "todo"]);
  assert.strictEqual(day.next, "warmup");
  assert.strictEqual(day.done, 0);
  assert.strictEqual(day.total, 5);
  assert.strictEqual(day.minutesLeft, 2 + 5 + 8 + 5);
  assert.strictEqual(day.allDone, false);
});

test("tickDay: each line ticks itself from what I really did, and says what happened", () => {
  const day = tickDay(morning(), {
    ...nothing,
    warmup: { state: "done", right: 2, total: 3 },
    practiceRuns: [{ move: "so_what", status: "ready" }],
  }, []);
  const state = (kind) => day.items.find((item) => item.kind === kind);
  assert.strictEqual(state("warmup").state, "done");
  assert.strictEqual(state("warmup").result, "Done: 2 of 3 right");
  assert.strictEqual(state("practice").result, "Done: Ready");
  assert.strictEqual(day.next, "task");
  assert.strictEqual(day.done, 2);
  assert.strictEqual(day.minutesLeft, 8 + 5);

  const ended = tickDay(morning(), { ...nothing, practiceRuns: [{ move: "so_what", status: "ended" }] }, []);
  assert.strictEqual(ended.items[1].result, "Done: one more round tomorrow");
  const otherMove = tickDay(morning(), { ...nothing, practiceRuns: [{ move: "chain", status: "ready" }] }, []);
  assert.strictEqual(otherMove.items[1].state, "todo");
});

test("tickDay: a skipped warm-up is closed, a passed or closed task is done, the word turns missed after the writing", () => {
  const skipped = tickDay(morning(), { ...nothing, warmup: { state: "skipped", right: 0, total: 3 } }, []);
  assert.strictEqual(skipped.items[0].state, "skipped");
  assert.strictEqual(skipped.items[0].result, "Skipped today. It comes back tomorrow.");
  assert.strictEqual(skipped.next, "practice");

  const passed = tickDay(morning(), { ...nothing, tasks: { "c1-example-comment": { passed: true, closed: true } } }, []);
  assert.strictEqual(passed.items[2].result, "Done: passed");
  assert.strictEqual(passed.items[3].state, "missed");
  assert.strictEqual(passed.items[3].result, "Not used this time. Try it in your next writing.");

  const closed = tickDay(morning(), { ...nothing, tasks: { "c1-example-comment": { passed: false, closed: true } } }, []);
  assert.strictEqual(closed.items[2].state, "done");
  assert.strictEqual(closed.items[2].result, "Done: it comes back on a new topic");

  const used = tickDay(morning(), { ...nothing, wordsRight: ["Mitigate the  risk"] }, []);
  assert.strictEqual(used.items[3].state, "done");
  assert.strictEqual(used.items[3].result, "Done: used right");
});

test("tickDay: the word line is never next, and an extra I put aside is off unless I do it anyway", () => {
  const writingDone = tickDay(morning(), { ...nothing, warmup: { state: "done", right: 3, total: 3 }, practiceRuns: [{ move: "so_what", status: "ready" }], tasks: { "c1-example-comment": { passed: true, closed: true } } }, []);
  assert.strictEqual(writingDone.next, "learn");
  const off = tickDay(morning(), nothing, ["learn"]);
  assert.strictEqual(off.items[4].state, "off");
  assert.strictEqual(off.items[4].result, "Not today. The words wait for you.");
  assert.strictEqual(off.minutesLeft, 2 + 5 + 8);
  const didIt = tickDay(morning(), { ...nothing, learnTyped: 5 }, ["learn"]);
  assert.strictEqual(didIt.items[4].state, "done");
  assert.strictEqual(didIt.items[4].result, "Done: 5 words");
  const four = tickDay(morning(), { ...nothing, learnTyped: 4 }, []);
  assert.strictEqual(four.items[4].state, "todo");
});

test("tickDay: all done when every line is done, skipped, off or missed", () => {
  const all = tickDay(morning(), {
    ...nothing,
    warmup: { state: "skipped", right: 0, total: 3 },
    practiceRuns: [{ move: "so_what", status: "ended" }],
    tasks: { "c1-example-comment": { passed: true, closed: true } },
  }, ["learn"]);
  assert.strictEqual(all.allDone, true);
  assert.strictEqual(all.next, null);
  assert.strictEqual(all.done, 2);
  assert.strictEqual(tickDay([], nothing, []).allDone, false, "an empty list is never 'all done'");
});

test("tickDay: coreDone when every line that is not an extra is closed, however many extras wait", () => {
  const core = {
    ...nothing,
    warmup: { state: "done", right: 3, total: 3 },
    practiceRuns: [{ move: "so_what", status: "ready" }],
    tasks: { "c1-example-comment": { passed: true, closed: false } },
  };
  // The learn extra still waits: the whole list is not done, but the session's day is.
  const day = tickDay(morning(), core, []);
  assert.strictEqual(day.coreDone, true);
  assert.strictEqual(day.allDone, false);
  assert.strictEqual(day.items[4].state, "todo", "the extra still waits");
  // A missing core line (the task) keeps it open; a skipped warm-up and a word never used both count as closed.
  assert.strictEqual(tickDay(morning(), { ...core, tasks: {} }, []).coreDone, false);
  assert.strictEqual(tickDay(morning(), { ...core, warmup: { state: "skipped", right: 0, total: 3 } }, []).coreDone, true);
  // Nothing to do at all, or only extras: there is no day to finish.
  assert.strictEqual(tickDay([], nothing, []).coreDone, false);
  const onlyExtras = planDay(facts({ warmup: null, task: null, ladderDone: false, learn: { waiting: ["substantial"], secondDay: true, due: [], lastDay: dayAgo(1) } }));
  assert.ok(onlyExtras.length > 0 && onlyExtras.every((item) => item.extra));
  assert.strictEqual(tickDay(onlyExtras, nothing, []).coreDone, false);
  // The morning: not done.
  assert.strictEqual(tickDay(morning(), nothing, []).coreDone, false);
});

test("tomorrowLine: one plain sentence about the review and the skill that wait tomorrow, or nothing", () => {
  const review = { title: "Link back with this + a noun" };
  const task = { title: "Give an example, then comment on it" };
  assert.strictEqual(tomorrowLine({ review, task }), "Tomorrow: a quick review of “Link back with this + a noun” on a new topic, then “Give an example, then comment on it”.");
  assert.strictEqual(tomorrowLine({ review, task: null }), "Tomorrow: a quick review of “Link back with this + a noun” on a new topic.");
  assert.strictEqual(tomorrowLine({ review: null, task }), "Tomorrow: “Give an example, then comment on it”, the next skill on your ladder.");
  // The skill on today's list was not passed: it comes back, it is not "the next skill".
  assert.strictEqual(tomorrowLine({ review: null, task, again: true }), "Tomorrow: “Give an example, then comment on it” again, on a new topic.");
  assert.strictEqual(tomorrowLine({ review, task, again: true }), "Tomorrow: a quick review of “Link back with this + a noun” on a new topic, then “Give an example, then comment on it” again.");
  assert.strictEqual(tomorrowLine({ review: null, task: null }), "", "nothing to say: no line");
  assert.strictEqual(tomorrowLine({}), "");
});

test("tickDay: Free write, grammar fix and level check lines", () => {
  // The level check (20 min) leaves no room for Free write (15 min), but a grammar fix fits.
  const level = planDay(facts({ task: null, ladderDone: true, lastFreeWriteDay: null, fix: { pattern: "spelling", title: "spelling", errors: 5 } }));
  assert.deepStrictEqual(kinds(level), ["level", "fix"]);
  const levelDay = tickDay(level, { ...nothing, warmup: null, fixDone: true, levelBand: "low C1" }, []);
  assert.deepStrictEqual(levelDay.items.map((item) => [item.state, item.result]), [["done", "Done: low C1"], ["done", "Done"]]);
  assert.strictEqual(levelDay.allDone, true);
  // Every skill passed, nothing to review today: the extras are the whole list.
  const write = planDay(facts({ task: null, lastFreeWriteDay: null }));
  assert.deepStrictEqual(kinds(write), ["write"]);
  assert.strictEqual(tickDay(write, { ...nothing, warmup: null }, []).next, "write");
  const written = tickDay(write, { ...nothing, warmup: null, freeWriteBand: "solid B2" }, []);
  assert.deepStrictEqual([written.items[0].state, written.items[0].result], ["done", "Done: solid B2"]);
});

// ---- What the coach says ----

test("coachLine: one sentence about the next line, made from the lines around it", () => {
  const line = (today, off = []) => coachLine(tickDay(morning(), { ...nothing, ...today }, off));
  assert.strictEqual(line({}), "Start with 3 of your old mistakes. Then practise the point that stops you most, and use it straight away in today's skill.");
  assert.strictEqual(line({ warmup: { state: "done", right: 3, total: 3 } }), "Now practise the point that stops you most, then use it straight away in today's skill.");
  assert.strictEqual(line({ warmup: { state: "done", right: 3, total: 3 }, practiceRuns: [{ move: "so_what", status: "ready" }] }), "Now use what you just practised: write today's skill, and try “mitigate the risk” in it.");
  assert.strictEqual(line({ warmup: { state: "done", right: 3, total: 3 }, practiceRuns: [{ move: "so_what", status: "ready" }], tasks: { "c1-example-comment": { passed: true, closed: true } } }), "Today's main work is done. If you have time, learn 5 words.");
  assert.strictEqual(coachLine(tickDay(planDay(facts()), nothing, [])), "Start with today's skill.");
  // An extra put aside is not a start: the coach still says "Start with".
  const withExtra = planDay(facts({ lastFreeWriteDay: null }));
  assert.strictEqual(coachLine(tickDay(withExtra, nothing, ["write"])), "Start with today's skill.");
  assert.strictEqual(coachLine(tickDay(planDay(facts({ review: { skillId: "c1-summary-nouns", title: "Link back with this + a noun", stage: 2, lastPassDay: "2026-10-21" } })), nothing, [])), "Start with the review: pass “Link back with this + a noun” again and it is secure.");
  assert.strictEqual(coachLine(tickDay(planDay(facts({ warmup: { total: 2, titles: ["spelling"] } })), nothing, [])), "Start with 2 of your old mistakes, then today's skill.");
  const done = tickDay(morning(), { ...nothing, warmup: { state: "skipped", right: 0, total: 3 }, practiceRuns: [{ move: "so_what", status: "ended" }], tasks: { "c1-example-comment": { passed: true, closed: true } } }, ["learn"]);
  assert.strictEqual(coachLine(done), "");
});

// ---- What moved today ----

test("movedLines: only facts that moved, in a fixed order, at most four", () => {
  const lines = movedLines({
    level: "C1",
    passed: [{ title: "Give an example, then comment on it", secure: false }],
    warmup: { right: 2, total: 3 },
    ready: ["Say what your example proves"],
    learned: ["substantial"],
    practisedWords: 5,
    wordUsed: { phrase: "mitigate the risk", owned: false },
    freeWriteBand: "solid B2",
    fixTitle: null,
    levelBand: null,
  });
  assert.deepStrictEqual(lines, [
    "You passed “Give an example, then comment on it”. One more pass on another day makes it secure.",
    "Warm-up: 2 of 3 mistakes fixed. The rest come back tomorrow.",
    "You are Ready in “Say what your example proves”.",
    "Learned today: substantial.",
  ]);
  const quiet = movedLines({ level: "B2", passed: [{ title: "Join two ideas in one sentence", secure: true }], warmup: { right: 0, total: 2 }, ready: [], learned: [], practisedWords: 3, wordUsed: { phrase: "even though", owned: true }, freeWriteBand: null, fixTitle: "spelling", levelBand: "solid B2" });
  assert.deepStrictEqual(quiet, [
    "You passed “Join two ideas in one sentence”. It is secure now: passed on 2 different days.",
    "Learn: 3 words practised.",
    "“even though” is yours now: used right on 2 different days.",
    "Grammar fix done: spelling.",
  ]);
  assert.deepStrictEqual(movedLines({ level: "C1", passed: [], warmup: { right: 3, total: 3 }, ready: [], learned: [], practisedWords: 0, wordUsed: null, freeWriteBand: null, fixTitle: null, levelBand: "high B2" }), [
    "Warm-up: all 3 mistakes fixed.",
    "C1 level check: high B2.",
  ]);
});

test("moreRows: after a full day, the next skill and Free write, never a line that was already on the list", () => {
  const rows = moreRows({
    onList: ["warmup", "task", "learn"],
    nextSkill: { title: "Contrast ideas across sentences", stage: 2, opened: "Give an example, then comment on it" },
    freeWrite: { checkedToday: false, lastDay: dayAgo(8) },
    learn: { doneToday: true },
    today: TODAY,
  });
  assert.deepStrictEqual(rows.map((row) => row.kind), ["task", "write"]);
  assert.strictEqual(rows[0].title, "Next skill: Contrast ideas across sentences");
  assert.strictEqual(rows[0].why, "It opened when you passed “Give an example, then comment on it”.");
  assert.strictEqual(rows[0].minutes, TASK_MINUTES[1]);
  assert.strictEqual(rows[1].why, "Last time: 8 days ago. Free writing shows what you really know.");
  const none = moreRows({ onList: ["write", "learn"], nextSkill: null, freeWrite: { checkedToday: false, lastDay: null }, learn: { doneToday: false }, today: TODAY });
  assert.deepStrictEqual(none.map((row) => row.kind), []);
  const learnOnly = moreRows({ onList: ["task"], nextSkill: null, freeWrite: { checkedToday: true, lastDay: TODAY }, learn: { doneToday: false }, today: TODAY });
  assert.deepStrictEqual(learnOnly.map((row) => row.kind), ["learn"]);
});
