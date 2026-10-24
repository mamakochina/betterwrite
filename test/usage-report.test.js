// Tests for usage-report.js: fake log rows go in, the 6 sections come out. No database, no AI.
const test = require("node:test");
const assert = require("node:assert");
const { buildReport, reportToMarkdown, draftOf, noteKind, namesFromCurriculum, SLIP_KINDS } = require("../usage-report");

let nextId = 1;
function row(kind, name, details = {}, extra = {}) {
  const { skillId = null, taskId = null, createdAt = "2026-10-10T10:00:00.000Z" } = extra;
  return { id: nextId++, userId: 1, createdAt, kind, name, skillId, taskId, details };
}

const NAMES = {
  skills: { "c1-hedging": "Make careful claims" },
  items: { "c1-hedging|hedged": "Careful claim", "c1-hedging|accuracy": "Correct English" },
};

// A "Today" vote row, like report-routes.js saves it.
function vote(name, details, extra = {}) {
  return row("report", name, { topic: "online shopping", text: "People buys a lot.", tryNumber: 1, ...details }, { skillId: "c1-hedging", taskId: "t1", ...extra });
}

// ---- noteKind: one test per known wording (a changed wording must be noticed) ----

test("noteKind groups the tidy notes by their known wording", () => {
  const known = [
    ['verdicts[0]: example removed, it shares words with the writing: shops, people', "copied_example"],
    ['other_issues[1]: example removed, it shares words with the writing: town', "copied_example"],
    ['other_issues[0] dropped, the same slip as hedged: "people buys"', "duplicate_issue"],
    ["c1_version dropped: A change's from is not in the writing.", "c1_dropped"],
    ["step_up dropped: sentences: 1 became 2", "stepup_dropped"],
    ["step_up.changes[1] dropped: from is not in the learner's text", "stepup_dropped"],
    ["step_up: 5 changes cut to 4", "stepup_dropped"],
    ["verdicts[2].reason: grammar words swapped for plain words: noun phrase", "plain_word_swapped"],
    ['other_issues[0]: correct dropped: "a very long answer"', "correct_dropped"],
    ['phrase_uses: dropped {"phrase":"x","use":"maybe"}', "phrase_use_dropped"],
    ['skill_uses: dropped {"id":"x"} (the quote is not in the text)', "skill_use_dropped"],
    ['word_upgrade dropped: {"from":"a lot"}', "upgrade_dropped"],
    ['verdicts[1].questions: dropped, more than 12 words: "Why?"', "question_dropped"],
    ['verdicts[0].questions: removed, only a not-yet idea item has questions: ["Why?"]', "question_dropped"],
    ['issues[1].questions: removed, only an idea issue (tag other) has questions: ["Why?"]', "question_dropped"],
    ['issues[0].questions: dropped, not an open question: "Is it big?"', "question_dropped"],
    ['target_questions: dropped, more than 12 words: "Why?"', "question_dropped"],
    ['steps[example].questions: dropped, not exactly one question: "Why? How?"', "question_dropped"],
    ["mistakes[2] removed: not in the writing.", "mistake_removed"],
    ["skill c1-hedging: the quote is not in the writing, so it counts as not shown.", "skill_quote_missing"],
    ["evidence[1] removed: the quote is not in the writing or has no point.", "evidence_removed"],
    ["evidence cut to 4.", "list_cut"],
    ["missing cut to 3.", "list_cut"],
  ];
  for (const [note, kind] of known) assert.strictEqual(noteKind(note), kind, note);
});

test("noteKind falls back to other, and every kind has a plain label", () => {
  assert.strictEqual(noteKind("something nobody wrote yet"), "other");
  assert.strictEqual(noteKind(""), "other");
  assert.strictEqual(noteKind(undefined), "other");
  for (const kind of ["copied_example", "duplicate_issue", "c1_dropped", "stepup_dropped", "plain_word_swapped", "correct_dropped", "phrase_use_dropped", "skill_use_dropped", "upgrade_dropped", "question_dropped", "mistake_removed", "skill_quote_missing", "evidence_removed", "list_cut", "other"]) {
    assert.ok(SLIP_KINDS[kind], kind);
  }
});

// ---- 1. Helpful / not helpful ----

test("section 1: the newest vote for a point counts, per place and per checklist item", () => {
  const point = "feedback|t1|1|c-hedged";
  const rows = [
    vote("feedback", { vote: "not_helpful", reason: "got_it_wrong", itemId: "c-hedged", title: "Careful claim", verdict: "not_yet", quote: "People buys", why: "Wrong.", howToFix: "Fix it.", point }, { createdAt: "2026-10-10T10:00:00.000Z" }),
    vote("feedback", { vote: "helpful", itemId: "c-hedged", title: "Careful claim", point }, { createdAt: "2026-10-10T10:05:00.000Z" }), // changed the vote
    vote("feedback", { vote: "not_helpful", reason: "dont_understand", note: "What is a clause?", itemId: "c-accuracy", title: "Correct English", verdict: "not_yet", quote: "buys", why: "Subject and verb do not agree.", howToFix: "Change buys.", point: "feedback|t1|1|c-accuracy" }),
    vote("hint", { vote: "not_helpful", reason: "gives_away_answer", itemId: "c-hedged", title: "Careful claim", rung: 3, hintText: "Write 'People buy'.", point: "hint|t1|1|c-hedged|3" }),
    vote("c1_change", { vote: "helpful", changeIndex: 0, from: "a lot", to: "many", why: "Stronger.", point: "c1_change|t1|1|0" }),
    vote("feedback", { vote: "not_helpful", reason: "something_else", itemId: "o-0", title: "Missing comma", verdict: "not_yet", quote: "However", why: "Add a comma.", howToFix: "Add one.", point: "feedback|t1|1|o-0" }),
    row("report", "free_write_issue", { vote: "not_helpful", reason: "got_it_wrong", pattern: "article", quote: "a apple", explanation: "Use an.", sentence: "I ate a apple.", text: "I ate a apple.", point: "free_write_issue|article|a apple|x" }),
  ];
  const { feedback } = buildReport(rows, { names: NAMES });

  const place = (where) => feedback.places.find((p) => p.where === where);
  assert.deepStrictEqual([place("feedback").helpful, place("feedback").notHelpful], [1, 2]); // hedged now helpful
  assert.deepStrictEqual([place("hint").helpful, place("hint").notHelpful], [0, 1]);
  assert.deepStrictEqual([place("c1_change").helpful, place("c1_change").notHelpful], [1, 0]);
  assert.deepStrictEqual([place("free_write_issue").helpful, place("free_write_issue").notHelpful], [0, 1]);
  assert.deepStrictEqual([place("free_write_hint").helpful, place("free_write_hint").notHelpful], [0, 0]);

  const item = (id) => feedback.items.find((i) => i.itemId === id);
  assert.strictEqual(item("hedged").item, "Careful claim");
  assert.strictEqual(item("hedged").skill, "Make careful claims");
  assert.deepStrictEqual([item("hedged").helpful, item("hedged").notHelpful], [1, 0]);
  assert.deepStrictEqual([item("accuracy").helpful, item("accuracy").notHelpful], [0, 1]);
  assert.strictEqual(item("other_issues").item, "Other issues");
  assert.strictEqual(feedback.items[0].notHelpful, 1); // not-helpful items come first
});

test("section 1: every Not helpful is listed in full, newest first", () => {
  const rows = [
    vote("feedback", { vote: "not_helpful", reason: "dont_understand", note: "What is a clause?", itemId: "c-accuracy", title: "Correct English", verdict: "not_yet", quote: "buys", why: "Subject and verb do not agree.", howToFix: "Change buys.", point: "p1" }, { createdAt: "2026-10-09T10:00:00.000Z" }),
    vote("c1_change", { vote: "not_helpful", reason: "got_it_wrong", changeIndex: 1, from: "a lot", to: "numerous", why: "Stronger.", point: "p2" }, { createdAt: "2026-10-11T10:00:00.000Z" }),
    vote("hint", { vote: "helpful", itemId: "c-hedged", point: "p3" }),
  ];
  const { notHelpful } = buildReport(rows, { names: NAMES }).feedback;
  assert.strictEqual(notHelpful.length, 2);
  assert.strictEqual(notHelpful[0].where, "c1_change"); // newest first
  assert.strictEqual(notHelpful[0].item, "C1 change 2");
  assert.strictEqual(notHelpful[0].myWords, "a lot");
  assert.strictEqual(notHelpful[0].changedTo, "numerous");
  assert.strictEqual(notHelpful[0].reasonText, "The coach got this wrong");
  const full = notHelpful[1];
  assert.strictEqual(full.skill, "Make careful claims");
  assert.strictEqual(full.item, "Correct English");
  assert.strictEqual(full.myWords, "buys");
  assert.strictEqual(full.coachSaid, "Subject and verb do not agree.");
  assert.strictEqual(full.reasonText, "I don't understand it");
  assert.strictEqual(full.note, "What is a clause?");
  assert.strictEqual(full.topic, "online shopping");
});

test("section 1: a vote changed to Helpful is no longer listed as Not helpful", () => {
  const rows = [
    vote("feedback", { vote: "not_helpful", reason: "got_it_wrong", itemId: "c-hedged", point: "same" }, { createdAt: "2026-10-10T10:00:00.000Z" }),
    vote("feedback", { vote: "helpful", itemId: "c-hedged", point: "same" }, { createdAt: "2026-10-10T11:00:00.000Z" }),
  ];
  assert.strictEqual(buildReport(rows).feedback.notHelpful.length, 0);
});

// ---- 2. Where I get stuck ----

test("section 2: tasks, passes by try, all tries used, reveals, hints and not-yet items per skill", () => {
  const check = (taskId, details) => row("check", "task", { kind: "learn", words: 20, ms: 1000, ...details }, { skillId: "c1-hedging", taskId });
  const rows = [
    check("a", { try: 1, passed: true, notYet: [], onTopic: true, blocking: [] }),
    check("b", { try: 1, passed: false, notYet: ["hedged"], onTopic: true, blocking: [] }),
    check("b", { try: 2, passed: true, notYet: [], onTopic: true, blocking: [] }),
    check("c", { try: 1, passed: false, notYet: ["hedged", "accuracy"], onTopic: false, blocking: ["capital"] }),
    check("c", { try: 2, passed: false, notYet: ["hedged"], onTopic: true, blocking: [] }),
    check("c", { try: 3, passed: false, notYet: ["hedged"], onTopic: true, blocking: [] }),
    check("c", { try: 4, passed: false, notYet: ["hedged"], onTopic: true, blocking: [] }),
    check("c", { try: 5, passed: false, notYet: ["hedged"], onTopic: true, blocking: [] }),
    row("action", "hint", { itemId: "hedged", rung: 1 }, { skillId: "c1-hedging", taskId: "c" }),
    row("action", "hint", { itemId: "hedged", rung: 2 }, { skillId: "c1-hedging", taskId: "c" }),
    row("action", "reveal", { when: "after_last_try" }, { skillId: "c1-hedging", taskId: "c" }),
    row("action", "topic_changed", { where: "today" }, { skillId: "c1-hedging" }),
    row("check", "free_write", { band: "solid B2", mistakes: [], words: 100, ms: 5000 }),
  ];
  const { stuck } = buildReport(rows, { names: NAMES });
  assert.strictEqual(stuck.length, 1);
  const s = stuck[0];
  assert.strictEqual(s.skill, "Make careful claims");
  assert.strictEqual(s.started, 3);
  assert.strictEqual(s.checks, 8);
  assert.deepStrictEqual([s.passedTry1, s.passedTry2, s.passedTry3], [1, 1, 0]);
  assert.strictEqual(s.allTriesUsed, 1);
  assert.strictEqual(s.revealed, 1);
  assert.strictEqual(s.hints, 2);
  const count = (id) => s.notYet.find((n) => n.itemId === id).count;
  assert.strictEqual(count("hedged"), 6);
  assert.strictEqual(count("accuracy"), 1);
  assert.strictEqual(count("on_topic"), 1);
  assert.strictEqual(count("small:capital"), 1);
  assert.strictEqual(s.notYet[0].itemId, "hedged"); // most often first
  assert.strictEqual(s.notYet[0].item, "Careful claim");
  assert.strictEqual(s.notYet.find((n) => n.itemId === "accuracy").item, "Correct English");
});

test("section 2: which help was opened and the median time to the next try (COACHING-CHECK S16)", () => {
  const check = (taskId, details) => row("check", "task", { kind: "learn", words: 20, ms: 1000, ...details }, { skillId: "c1-hedging", taskId });
  const help = (what) => row("action", "help_opened", { itemId: "c-hedged", what }, { skillId: "c1-hedging", taskId: "a" });
  const rows = [
    check("a", { try: 1, passed: false, notYet: ["hedged"], onTopic: true, blocking: [] }),
    check("a", { try: 2, passed: false, notYet: ["hedged"], onTopic: true, blocking: [], sinceLastMs: 60000 }),
    check("a", { try: 3, passed: true, notYet: [], onTopic: true, blocking: [], sinceLastMs: 240000 }),
    check("a", { try: 4, passed: true, notYet: [], onTopic: true, blocking: [], sinceLastMs: 120000 }),
    help("example"), help("example"), help("explain"), help("right_words"),
  ];
  const { stuck } = buildReport(rows, { names: NAMES });
  assert.deepStrictEqual(stuck[0].helpOpened, { example: 2, explain: 1, right_words: 1 });
  assert.strictEqual(stuck[0].medianFixMs, 120000);
  const md = reportToMarkdown(buildReport(rows, { names: NAMES }));
  assert.ok(md.includes("Help opened in Make careful claims: example 2, I don't understand 1, right words 1. Median time to the next try: 2.0 min."));
  // No such rows: nothing is invented.
  assert.strictEqual(buildReport([check("b", { try: 1, passed: true, notYet: [], onTopic: true, blocking: [] })]).stuck[0].medianFixMs, null);
});

// ---- 3. Mistakes ----

test("section 3: pattern counts with at most 3 different example sentences, newest first", () => {
  const rows = [
    row("check", "task", { try: 1, mistakes: [{ pattern: "subject_verb", sentence: "He go home." }, { pattern: "article", sentence: "I ate a apple." }] }, { createdAt: "2026-10-01T10:00:00.000Z" }),
    row("check", "task", { try: 1, mistakes: [{ pattern: "subject_verb", sentence: "She do it." }] }, { createdAt: "2026-10-02T10:00:00.000Z" }),
    row("check", "free_write", { mistakes: [{ pattern: "subject_verb", sentence: "They was late." }, { pattern: "subject_verb", sentence: "They was late." }] }, { createdAt: "2026-10-03T10:00:00.000Z" }),
    row("check", "free_write", { mistakes: [{ pattern: "subject_verb", sentence: "It are fine." }] }, { createdAt: "2026-10-04T10:00:00.000Z" }),
    row("check", "level_check", { band: "high B2" }), // no mistakes list: ignored
  ];
  const { mistakes } = buildReport(rows);
  assert.strictEqual(mistakes[0].pattern, "subject_verb");
  assert.strictEqual(mistakes[0].count, 5);
  assert.deepStrictEqual(mistakes[0].examples, ["It are fine.", "They was late.", "She do it."]); // newest first, no repeat, only 3
  assert.strictEqual(mistakes[1].pattern, "article");
  assert.strictEqual(mistakes[1].count, 1);
});

// ---- 4. AI slips ----

test("section 4: slips are counted by kind, a tidied row counts once per note, with examples", () => {
  const rows = [
    row("quality", "tidied", { purpose: "task_check", notes: ["verdicts[0]: example removed, it shares words with the writing: shops", "c1_version dropped: A from is not in the writing.", "something new"] }, { skillId: "c1-hedging" }),
    row("quality", "tidied", { purpose: "task_check", notes: ["verdicts[1]: example removed, it shares words with the writing: town"] }),
    row("quality", "tidied", { purpose: "level_check", notes: ["evidence cut to 4."] }),
    row("quality", "rejected", { purpose: "task_check", problems: ["verdict for hedged missing"], raw: "{}" }),
    row("quality", "hint_rejected", { purpose: "task_hint", rung: 2, attempt: 1, problems: ["contains my sentence"], hint: "x" }),
    row("quality", "plain_words", { purpose: "task_hint", rung: 1, swapped: ["noun phrase", "clause"] }),
    row("quality", "bad_json", { purpose: "task_check", raw: "not json" }),
    row("quality", "refusal", { purpose: "task_check" }),
    row("quality", "max_tokens", { purpose: "task_check" }),
    row("quality", "unusable", { purpose: "task_rewrite", raw: "[]" }),
    row("quality", "some_future_name", { purpose: "x" }),
    row("error", "route", { route: "/api/x", status: 500, message: "no" }), // not a slip
  ];
  const { slips } = buildReport(rows);
  const get = (kind) => slips.find((s) => s.kind === kind);
  assert.strictEqual(get("copied_example").count, 2);
  assert.strictEqual(get("copied_example").examples.length, 2);
  assert.ok(get("copied_example").examples[0].includes("[task_check]"));
  assert.strictEqual(get("c1_dropped").count, 1);
  assert.strictEqual(get("other").count, 2); // "something new" and the unknown name
  assert.strictEqual(get("list_cut").count, 1);
  assert.strictEqual(get("rejected").count, 1);
  assert.ok(get("rejected").examples[0].includes("verdict for hedged missing"));
  assert.strictEqual(get("hint_rejected").count, 1);
  assert.strictEqual(get("plain_words").count, 2); // one per swapped word
  assert.ok(get("plain_words").examples[0].includes("noun phrase, clause"));
  assert.strictEqual(get("bad_json").count, 1);
  assert.strictEqual(get("refusal").count, 1);
  assert.strictEqual(get("max_tokens").count, 1);
  assert.strictEqual(get("unusable").count, 1);
  assert.strictEqual(slips[0].kind, "copied_example"); // biggest count first
  assert.strictEqual(get("copied_example").label, SLIP_KINDS.copied_example);
});

test("section 4: a verdict flip on a sentence I did not change is its own kind (COACHING-CHECK M2)", () => {
  const rows = [
    row("quality", "verdict_flip", { itemId: "chain", from: "met", to: "not_yet", kept: true, tryNumber: 2, sentence: "Shopswantgoodreviews." }, { skillId: "c1-cause-chain" }),
    row("quality", "verdict_flip", { itemId: "logical", from: "not_yet", to: "met", kept: false, tryNumber: 3, sentence: "Buyersbuy." }, { skillId: "c1-cause-chain" }),
  ];
  const { slips } = buildReport(rows);
  assert.strictEqual(slips.length, 1);
  assert.strictEqual(slips[0].kind, "verdict_flip");
  assert.strictEqual(slips[0].count, 2);
  assert.strictEqual(slips[0].label, SLIP_KINDS.verdict_flip);
  assert.ok(slips[0].examples.includes("chain: met → not_yet (kept): Shopswantgoodreviews."));
  assert.ok(slips[0].examples.includes("logical: not_yet → met: Buyersbuy."));
});

test("section 4: the practice slips are their own kinds, each with a readable example", () => {
  const rows = [
    row("quality", "practice_item_dropped", { move: "so_what", part: "spot", index: 1, problem: "the check did not agree on the right option" }, { skillId: "c1-example-comment" }),
    row("quality", "practice_item_dropped", { move: "so_what", part: "see", index: 0, problem: "it has 26 words (at most 20)" }, { skillId: "c1-example-comment" }),
    row("quality", "practice_rejected", { purpose: "practice_judge", problems: ["the line: it is not one sentence"] }),
    row("quality", "practice_set_fallback", { move: "chain", message: "The AI service had a problem." }),
  ];
  const { slips } = buildReport(rows);
  const get = (kind) => slips.find((s) => s.kind === kind);
  assert.strictEqual(get("practice_item_dropped").count, 2);
  assert.ok(get("practice_item_dropped").examples.includes("spot: the check did not agree on the right option"));
  assert.strictEqual(get("practice_rejected").label, SLIP_KINDS.practice_rejected);
  assert.ok(get("practice_rejected").examples.some((e) => e.includes("the line: it is not one sentence")));
  assert.ok(get("practice_set_fallback").examples.includes("The AI service had a problem."));
  assert.ok(!slips.some((s) => s.kind === "other"), "none of them falls into Other");
});

test("section 4: at most 3 examples per kind, and an example is cut", () => {
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push(row("quality", "rejected", { purpose: "task_check", problems: ["problem " + i + " " + "x".repeat(400)] }));
  const [rejected] = buildReport(rows).slips;
  assert.strictEqual(rejected.count, 6);
  assert.strictEqual(rejected.examples.length, 3);
  assert.ok(rejected.examples.every((e) => e.length < 260));
});

// ---- 5. Errors ----

test("section 5: errors are grouped by route and message with a count and the latest date", () => {
  const rows = [
    row("error", "route", { route: "/api/today/check", status: 502, message: "The AI's answer was not valid JSON." }, { createdAt: "2026-10-01T10:00:00.000Z" }),
    row("error", "route", { route: "/api/today/check", status: 502, message: "The AI's answer was not valid JSON." }, { createdAt: "2026-10-05T10:00:00.000Z" }),
    row("error", "route", { route: "/api/today/check", status: 429, message: "Wait." }, { createdAt: "2026-10-02T10:00:00.000Z" }),
    row("error", "browser", { message: "x is not defined", page: "/index.html", line: 12 }, { createdAt: "2026-10-03T10:00:00.000Z" }),
  ];
  const { errors } = buildReport(rows);
  assert.strictEqual(errors.length, 3);
  assert.deepStrictEqual([errors[0].route, errors[0].status, errors[0].count, errors[0].latest], ["/api/today/check", 502, 2, "2026-10-05T10:00:00.000Z"]);
  assert.ok(errors.some((e) => e.route === "browser: /index.html" && e.message === "x is not defined"));
  assert.ok(errors.some((e) => e.status === 429));
});

// ---- 6. Speed ----

test("section 6: average and slowest per kind of check; rows without a time are left out", () => {
  const rows = [
    row("check", "task", { ms: 10000 }, { skillId: "s", taskId: "a" }),
    row("check", "task", { ms: 20000 }, { skillId: "s", taskId: "b" }),
    row("check", "task", { backfilled: true }, { skillId: "s", taskId: "c" }), // backfilled: no ms
    row("check", "free_write", { ms: 30000 }),
  ];
  const { speed } = buildReport(rows);
  assert.deepStrictEqual(speed, [
    { kind: "free_write", count: 1, averageMs: 30000, slowestMs: 30000 },
    { kind: "task", count: 2, averageMs: 15000, slowestMs: 20000 },
  ]);
});

// ---- the whole report ----

test("since leaves out older rows, and an empty list gives six empty sections", () => {
  const old = row("error", "route", { route: "/old", status: 500, message: "old" }, { createdAt: "2026-01-01T00:00:00.000Z" });
  const fresh = row("error", "route", { route: "/new", status: 500, message: "new" }, { createdAt: "2026-10-10T00:00:00.000Z" });
  const report = buildReport([old, fresh], { since: "2026-10-01T00:00:00.000Z", now: new Date("2026-10-15T08:00:00Z") });
  assert.strictEqual(report.rowCount, 1);
  assert.deepStrictEqual(report.errors.map((e) => e.route), ["/new"]);
  assert.strictEqual(report.madeOn, "2026-10-15T08:00:00.000Z");

  const empty = buildReport([]);
  assert.strictEqual(empty.rowCount, 0);
  assert.deepStrictEqual(empty.feedback.notHelpful, []);
  assert.deepStrictEqual([empty.stuck, empty.mistakes, empty.slips, empty.errors, empty.speed], [[], [], [], [], []]);
  assert.ok(empty.feedback.places.every((p) => p.helpful === 0 && p.notHelpful === 0));
});

test("namesFromCurriculum gives skill titles and checklist item names", () => {
  const names = namesFromCurriculum({ skills: [{ id: "s1", title: "Skill one", checklist: [{ id: "i1", name: "Item one" }] }] });
  assert.strictEqual(names.skills.s1, "Skill one");
  assert.strictEqual(names.items["s1|i1"], "Item one");
  assert.strictEqual(names.items["s1|accuracy"], "Correct English");
});

test("the Markdown has the 6 sections, and says so when a section is empty", () => {
  const empty = reportToMarkdown(buildReport([], { now: new Date("2026-10-15T08:00:00Z") }));
  for (const heading of ["## 1. Helpful and not helpful", "## 2. Where I get stuck", "## 3. Most common mistakes", "## 4. AI slips", "## 5. Errors", "## 6. How long checks take"]) {
    assert.ok(empty.includes(heading), heading);
  }
  assert.ok(empty.includes("All time, made on 2026-10-15"));
  assert.ok(empty.includes("No votes yet."));

  const rows = [
    vote("feedback", { vote: "not_helpful", reason: "got_it_wrong", note: "It is fine.", itemId: "c-hedged", title: "Careful claim", verdict: "not_yet", quote: "People buys", why: "Wrong verb.", howToFix: "Fix it.", point: "p" }),
    row("check", "task", { try: 1, passed: false, notYet: ["hedged"], onTopic: true, blocking: [], mistakes: [{ pattern: "subject_verb", sentence: "People buys a lot." }], ms: 21000 }, { skillId: "c1-hedging", taskId: "t1" }),
    row("quality", "tidied", { purpose: "task_check", notes: ["c1_version dropped: x"] }),
    row("error", "route", { route: "/api/today/check", status: 502, message: "bad | pipe" }),
  ];
  const md = reportToMarkdown(buildReport(rows, { since: "2026-10-01T00:00:00.000Z", names: NAMES }));
  assert.ok(md.includes("From 2026-10-01"));
  assert.ok(md.includes("It is fine."));
  assert.ok(md.includes("People buys"));
  assert.ok(md.includes("Make careful claims"));
  assert.ok(md.includes("**subject_verb** (1)"));
  assert.ok(md.includes("C1 version broken (dropped)"));
  assert.ok(md.includes("bad / pipe")); // a pipe would break the table
  assert.ok(md.includes("21.0 s"));
});

// ---- drafts ----

test("draftOf: a Today Not helpful vote becomes a draft in the shape of test-tasks, with expect DECIDE", () => {
  const rows = [
    vote("feedback", { vote: "not_helpful", reason: "got_it_wrong", note: "My sentence is fine.", itemId: "c-hedged", title: "Careful claim", verdict: "not_yet", quote: "People buys", why: "Wrong verb.", howToFix: "Fix it.", point: "p" }),
    vote("hint", { vote: "not_helpful", reason: "gives_away_answer", itemId: "c-hedged", title: "Careful claim", rung: 3, hintText: "Say 'People buy'.", point: "q" }),
    row("report", "free_write_issue", { vote: "not_helpful", pattern: "article", quote: "a apple", explanation: "x", sentence: "x", text: "I ate a apple.", point: "r" }),
  ];
  const entries = buildReport(rows, { names: NAMES }).feedback.notHelpful;
  const drafts = entries.map(draftOf);
  assert.strictEqual(drafts.filter((d) => d === null).length, 1); // Free write has no skill to test
  const draft = drafts.find((d) => d && d.reported.item === "Careful claim" && d.reported.coachSaid);
  assert.deepStrictEqual(Object.keys(draft).slice(0, 5), ["skill", "topic", "expect", "why", "text"]);
  assert.strictEqual(draft.skill, "c1-hedging");
  assert.strictEqual(draft.topic, "online shopping");
  assert.strictEqual(draft.expect, "DECIDE");
  assert.strictEqual(draft.why, "My sentence is fine."); // the note
  assert.strictEqual(draft.text, "People buys a lot.");
  assert.strictEqual(draft.reported.myWords, "People buys");
  assert.strictEqual(draft.reported.coachSaid, "Wrong verb.");
  assert.strictEqual(draft.reported.verdict, "not_yet");
  const hint = drafts.find((d) => d && d.reported.hintText);
  assert.strictEqual(hint.why, "It gives away the answer"); // no note: the reason
  assert.strictEqual(hint.reported.rung, 3);
});

// ---- run-usage-report.js (writes the files; the database is not opened here) ----

test("run-usage-report: --days values", () => {
  const { parseDays, sinceFor } = require("../run-usage-report");
  assert.strictEqual(parseDays([]), 30);
  assert.strictEqual(parseDays(["--days", "7"]), 7);
  assert.strictEqual(parseDays(["--days", "all"]), "all");
  assert.throws(() => parseDays(["--days", "0"]), /whole number/);
  assert.throws(() => parseDays(["--days"]), /whole number/);
  assert.strictEqual(sinceFor("all"), null);
  assert.strictEqual(sinceFor(7, new Date("2026-10-15T00:00:00Z")), "2026-10-08T00:00:00.000Z");
});

test("run-usage-report: writes the report file and one draft per Today Not helpful vote", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { writeReport } = require("../run-usage-report");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "usage-report-"));
  try {
    const rows = [
      vote("feedback", { vote: "not_helpful", reason: "got_it_wrong", note: "Fine to me.", itemId: "c-hedged", title: "Careful claim", verdict: "not_yet", quote: "People buys", why: "Wrong.", howToFix: "Fix.", point: "a" }, { createdAt: "2026-10-14T10:00:00.000Z" }),
      row("report", "free_write_issue", { vote: "not_helpful", pattern: "article", quote: "a apple", explanation: "x", sentence: "x", text: "t", point: "b" }, { createdAt: "2026-10-14T10:00:00.000Z" }),
      row("error", "route", { route: "/old", status: 500, message: "old" }, { createdAt: "2026-01-01T00:00:00.000Z" }),
    ];
    const now = new Date(2026, 9, 15, 12, 0, 0); // 15 October 2026, local time
    const { file, drafts } = writeReport(rows, { days: 30, folder, now, names: NAMES });
    assert.strictEqual(path.basename(file), "usage_2026-10-15.md");
    const md = fs.readFileSync(file, "utf8");
    assert.ok(md.includes("Fine to me."));
    assert.ok(!md.includes("/old")); // older than 30 days
    assert.strictEqual(drafts.length, 1); // the Free write vote has no draft
    const draft = JSON.parse(fs.readFileSync(drafts[0], "utf8"));
    assert.strictEqual(path.basename(drafts[0]), rows[0].id + ".json");
    assert.deepStrictEqual([draft.skill, draft.expect, draft.why, draft.text], ["c1-hedging", "DECIDE", "Fine to me.", "People buys a lot."]);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("section 7, the to-do: lists, all done, each kind of line, and where lines were opened from", () => {
  const rows = [
    row("action", "todo_made", { day: "2026-10-10", level: "C1", items: ["warmup", "task", "word", "learn"], minutes: 12 }),
    row("action", "todo_made", { day: "2026-10-11", level: "C1", items: ["task", "write"], minutes: 23 }),
    row("action", "todo_done", { key: "warmup", kind: "warmup", result: "Done: 2 of 3 right" }),
    row("action", "todo_done", { key: "task", kind: "task", result: "Done: passed" }),
    row("action", "todo_done", { key: "task", kind: "task", result: "Done: passed" }),
    row("action", "todo_opened", { key: "learn", kind: "learn", more: false, from: "card" }),
    row("action", "todo_opened", { key: "write", kind: "write", more: false, from: "learn" }),
    row("action", "todo_opened", { key: "all-done", kind: "all-done", more: true, from: "practice" }),
    row("action", "todo_opened", { key: "task", kind: "task", more: false }), // an older row without "from": the card
    row("action", "todo_not_today", { key: "learn", kind: "learn" }),
    row("action", "todo_all_done", { day: "2026-10-11", done: 2, total: 2 }),
    row("action", "reused", { where: "level_check" }), // not a to-do row
  ];
  const report = buildReport(rows);
  const todo = report.todo;
  assert.deepStrictEqual([todo.lists, todo.allDone, todo.averageLines], [2, 1, 3]);
  // The line left most often first; then the line on more lists; then by name.
  assert.deepStrictEqual(todo.kinds.map((k) => [k.label, k.onList, k.done, k.opened, k.notToday, k.left]), [
    ["Free write", 1, 0, 1, 0, 1],
    ["Learn", 1, 0, 1, 1, 1],
    ["The word to use", 1, 0, 0, 0, 1],
    ["Today's skill", 2, 2, 1, 0, 0],
    ["Warm-up", 1, 1, 0, 0, 0],
  ]);
  assert.deepStrictEqual(todo.openedFrom.map((f) => [f.label, f.count]), [["The to-do card on Today", 2], ["After a Learn round", 1], ["After a practice", 1]]);
  const md = reportToMarkdown(report);
  assert.ok(md.includes("## 7. The to-do"));
  assert.ok(md.includes("Lists on 2 days, all done on 1. About 3 lines a list."));
  assert.ok(md.includes("| Today's skill | 2 | 2 | 1 | 0 | 0 |"));
  assert.ok(md.includes("Opened from: The to-do card on Today 2, After a Learn round 1, After a practice 1."));
  const empty = buildReport([]);
  assert.deepStrictEqual([empty.todo.lists, empty.todo.kinds, empty.todo.openedFrom], [0, [], []]);
  assert.ok(reportToMarkdown(empty).includes("No to-do lists in this time."));
});
