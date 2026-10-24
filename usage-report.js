// The problem log report: reads the rows of the usage_log table (see usage-log.js) and sorts
// them into 7 sections, so I can see what to improve in the prompts and the curriculum.
// Pure code: no database, no AI, no files. The rows come in as a list (listUsage()).
//
//   buildReport(rows, { since, now, names }) -> the report (an object)
//   reportToMarkdown(report)                 -> the same report as Markdown text
//   draftOf(entry)                           -> a draft test-task for a "Not helpful" vote (or null)
//
// The 7 sections:
//   1 feedback  "Helpful" / "Not helpful" per place and per checklist item, every "Not helpful" in full
//   2 stuck     where I get stuck, per skill
//   3 mistakes  the most common mistake patterns, with example sentences
//   4 slips     AI slips the code caught or fixed quietly, counted by kind
//   5 errors    errors, grouped by route and message
//   6 speed     how long checks take
//   7 todo      the day's to-do: lists made and all done, per kind of line how often it was on the list, done,
//               opened, put aside and left, and where lines were opened from (the card or the end of an activity)
// names (optional) = { skills: { id: title }, items: { "skillId|itemId": name } }, see
// namesFromCurriculum(). Without it the ids are shown as they are.

const MAX_EXAMPLES = 3; // example sentences per mistake pattern or AI slip kind
const MAX_EXAMPLE_TEXT = 200; // an example is cut to this many characters
const ALL_TRIES = 5; // a task that reached this try used all its tries (MAX_TRIES_PER_TASK in today.js)

// Where a "Helpful" / "Not helpful" vote can be, in plain words (the `name` of a report row).
const PLACES = {
  feedback: "Points on Today (what to fix, what went well)",
  c1_change: "C1 version changes on Today",
  hint: "Hints on Today",
  explain: "\"I don't understand\" replies on Today",
  coach: "Fix it together (the coach's lines)",
  think: "Think first results",
  free_write_issue: "Notes on Free write",
  free_write_hint: "Hints on Free write",
  learn_game: "Games on Learn",
  learn_page: "The Learn page",
};
const TODAY_PLACES = ["feedback", "c1_change", "hint"]; // the places that can become a test task

// The reasons a "Not helpful" vote can have (report-routes.js), in plain words.
const REASONS = {
  got_it_wrong: "The coach got this wrong",
  dont_understand: "I don't understand it",
  something_else: "Something else",
  gives_away_answer: "It gives away the answer",
  unclear_or_wrong: "Something was wrong or unclear",
  too_hard: "Too hard",
  too_easy: "Too easy",
};

// The kinds of AI slip, in plain words. `quality` rows named "tidied" are split into kinds by
// noteKind(); the other names (rejected, refusal ...) are a kind of their own.
const SLIP_KINDS = {
  copied_example: "Example copied my words (example removed)",
  duplicate_issue: "Other issue was the same slip as a not-yet item (dropped)",
  c1_dropped: "C1 version broken (dropped)",
  stepup_dropped: "One-step-up version: a change, or the whole version, was dropped or cut",
  plain_word_swapped: "Grammar word swapped for plain words",
  correct_dropped: "Right words for an issue were no good (dropped)",
  phrase_use_dropped: "Word bank phrase judgement dropped",
  skill_use_dropped: "Free write skill use dropped (bad quote, unknown skill or a mistake in the quote)",
  upgrade_dropped: "Word upgrade dropped",
  question_dropped: "Thinking question dropped (not simple, gave the answer away, or not on a not-yet idea item)",
  mistake_removed: "Mistake not found in the writing (removed)",
  skill_quote_missing: "Placement quote not in the writing (skill counted as not shown)",
  evidence_removed: "Level check evidence removed",
  list_cut: "Level check list cut to the limit",
  rejected: "Whole answer rejected",
  refusal: "The AI declined",
  max_tokens: "The AI ran out of space",
  bad_json: "Answer was not valid JSON",
  hint_rejected: "Hint rejected",
  plain_words: "Grammar words swapped in a hint",
  unusable: "Small-model answer unusable",
  verdict_flip: "A checklist verdict changed on a sentence I did not change (kept when the sentences before and after it were the same too)",
  practice_item_dropped: "A practice item the AI wrote was dropped (a limit, a task topic, copied words of the open answer, or the options did not agree)",
  practice_rejected: "A practice judge line or question was rejected (asked again once, then code wording)",
  practice_set_fallback: "A practice set came from the fixed content (the AI call failed)",
  other: "Other",
};

// Which kind a "tidied" note belongs to. The wordings come from tidyTaskCheck() in
// task-validate.js and the tidy functions in level-validate.js; test/usage-report.test.js pins
// each one, so a changed wording is noticed. Anything not known is "other".
function noteKind(note) {
  const text = String(note);
  if (/: example removed, it shares words/.test(text)) return "copied_example";
  if (/^other_issues\[\d+\] dropped, the same slip/.test(text)) return "duplicate_issue";
  if (/^c1_version dropped/.test(text)) return "c1_dropped";
  if (/^step_up(\.changes\[\d+\])? dropped|^step_up: \d+ changes cut/.test(text)) return "stepup_dropped";
  if (/: grammar words swapped for plain words/.test(text)) return "plain_word_swapped";
  if (/: correct dropped:/.test(text)) return "correct_dropped";
  if (/^phrase_uses: dropped/.test(text)) return "phrase_use_dropped";
  if (/^skill_uses: dropped/.test(text)) return "skill_use_dropped";
  if (/^word_upgrade dropped/.test(text)) return "upgrade_dropped";
  if (/^(verdicts\[\d+\]|issues\[\d+\]|steps\[\w+\])\.questions: (dropped|removed)|^target_questions: (dropped|removed)/.test(text)) return "question_dropped";
  if (/^mistakes\[\d+\] removed/.test(text)) return "mistake_removed";
  if (/^skill .+: the quote is not in the writing/.test(text)) return "skill_quote_missing";
  if (/^evidence\[\d+\] removed/.test(text)) return "evidence_removed";
  if (/^(evidence|missing) cut to/.test(text)) return "list_cut";
  return "other";
}

function cut(text, max = MAX_EXAMPLE_TEXT) {
  const one = String(text === undefined || text === null ? "" : text).replace(/\s+/g, " ").trim();
  return one.length > max ? one.slice(0, max) + "…" : one;
}

// Newest first (by date, then id).
function newestFirst(a, b) {
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id - a.id;
}

function increase(map, key, by = 1) {
  map.set(key, (map.get(key) || 0) + by);
}

// The names from the curriculum: skill titles, and the short name of every checklist item.
function namesFromCurriculum(curriculum) {
  const names = { skills: {}, items: {} };
  for (const skill of curriculum.skills) {
    names.skills[skill.id] = skill.title;
    names.items[skill.id + "|accuracy"] = "Correct English";
    for (const item of skill.checklist) names.items[skill.id + "|" + item.id] = item.name;
  }
  return names;
}

// The names of every level's skills and items in one lookup (skill ids never clash between levels).
// levels = { C1: { curriculum, ... }, B2: ... }, as loadLevels() gives.
function namesFromLevels(levels) {
  const names = { skills: {}, items: {} };
  for (const content of Object.values(levels)) {
    const one = namesFromCurriculum(content.curriculum);
    Object.assign(names.skills, one.skills);
    Object.assign(names.items, one.items);
  }
  return names;
}

function skillTitle(names, skillId) {
  return (names.skills && names.skills[skillId]) || skillId || "(no skill)";
}

function itemName(names, skillId, itemId) {
  if (itemId === "on_topic" || itemId === "topic") return "On topic";
  if (/^small:/.test(itemId)) return itemId === "small:capital" ? "Capital at the start" : itemId === "small:final_punctuation" ? "Full stop at the end" : itemId;
  return (names.items && names.items[skillId + "|" + itemId]) || itemId;
}

// 1. Helpful / Not helpful. Only the newest vote for each point counts (the vote can be changed).
function feedbackSection(rows, names) {
  const newest = new Map();
  for (const row of [...rows].sort(newestFirst)) {
    if (row.kind !== "report") continue;
    const key = row.details.point || "row-" + row.id;
    if (!newest.has(key)) newest.set(key, row);
  }
  const votes = [...newest.values()];

  const places = Object.keys(PLACES).map((where) => {
    const mine = votes.filter((row) => row.name === where);
    return {
      where,
      label: PLACES[where],
      helpful: mine.filter((row) => row.details.vote === "helpful").length,
      notHelpful: mine.filter((row) => row.details.vote === "not_helpful").length,
    };
  });

  // Per checklist item (feedback votes on Today only; other issues are one group per skill).
  const items = new Map();
  for (const row of votes) {
    if (row.name !== "feedback" || !row.skillId) continue;
    const itemId = /^o-\d+$/.test(row.details.itemId) ? "other_issues" : String(row.details.itemId || "").replace(/^c-/, "");
    const key = row.skillId + "|" + itemId;
    if (!items.has(key)) {
      items.set(key, {
        skillId: row.skillId,
        skill: skillTitle(names, row.skillId),
        itemId,
        item: itemId === "other_issues" ? "Other issues" : itemName(names, row.skillId, itemId),
        helpful: 0,
        notHelpful: 0,
      });
    }
    items.get(key)[row.details.vote === "helpful" ? "helpful" : "notHelpful"] += 1;
  }

  const notHelpful = votes
    .filter((row) => row.details.vote === "not_helpful")
    .sort(newestFirst)
    .map((row) => notHelpfulEntry(row, names));

  return {
    places,
    items: [...items.values()].sort((a, b) => b.notHelpful - a.notHelpful || b.helpful - a.helpful || a.item.localeCompare(b.item)),
    notHelpful,
  };
}

// One "Not helpful" vote in full: what the coach said, my words, my reason and my note.
function notHelpfulEntry(row, names) {
  const d = row.details;
  const free = row.name === "free_write_issue" || row.name === "free_write_hint";
  const learn = row.name === "learn_game" || row.name === "learn_page";
  const entry = {
    id: row.id,
    createdAt: row.createdAt,
    where: row.name,
    place: PLACES[row.name] || row.name,
    skillId: row.skillId,
    skill: free ? "Free write" : learn ? "Learn" : skillTitle(names, row.skillId),
    taskId: row.taskId,
    topic: d.topic || (learn && Array.isArray(d.words) ? d.words.join(", ") : ""),
    tryNumber: d.tryNumber || null,
    itemId: d.itemId || null,
    changeIndex: Number.isInteger(d.changeIndex) ? d.changeIndex : null,
    item: learn ? d.game || "Learn page" : free ? d.pattern || "" : row.name === "c1_change" ? "C1 change " + (d.changeIndex + 1) : d.title || d.itemId || "",
    verdict: d.verdict || "",
    myWords: row.name === "c1_change" ? d.from || "" : d.quote || "",
    coachSaid: row.name === "c1_change" ? d.why || "" : d.why || d.explanation || "",
    howToFix: d.howToFix || "",
    changedTo: row.name === "c1_change" ? d.to || "" : "",
    hintText: d.hintText || "",
    rung: d.rung || null,
    reason: d.reason || "",
    reasonText: REASONS[d.reason] || d.reason || "",
    note: d.note || "",
    text: d.text || "",
  };
  return entry;
}

// The middle value of a list of numbers (the lower one for an even count), or null for an empty list.
function median(list) {
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

const HELP_NAMES = { example: "example", right_words: "right words", ask_yourself: "Ask yourself", hint: "hint", explain: "I don't understand", words: "words" };

// 2. Where I get stuck, per skill. Tasks are counted from the `check / task` rows, the rest from
// the actions (hints, C1 version revealed).
function stuckSection(rows, names) {
  const skills = new Map();
  const get = (skillId) => {
    if (!skills.has(skillId)) {
      skills.set(skillId, {
        skillId,
        skill: skillTitle(names, skillId),
        started: new Set(),
        passedOnTry: { 1: 0, 2: 0, 3: 0 },
        allTriesUsed: new Set(),
        revealed: 0,
        hints: 0,
        checks: 0,
        help: new Map(), // which help I opened ("help_opened" rows: example, right words, ask yourself, hint, explain)
        fixMs: [], // how long after my last try the next try came (S16)
        notYet: new Map(),
      });
    }
    return skills.get(skillId);
  };

  for (const row of rows) {
    if (!row.skillId) continue;
    if (row.kind === "check" && row.name === "task") {
      const skill = get(row.skillId);
      const d = row.details;
      skill.started.add(row.taskId || "row-" + row.id);
      skill.checks += 1;
      if (d.passed && d.try >= 1 && d.try <= 3) skill.passedOnTry[d.try] += 1;
      if (d.try >= ALL_TRIES) skill.allTriesUsed.add(row.taskId || "row-" + row.id);
      if (typeof d.sinceLastMs === "number") skill.fixMs.push(d.sinceLastMs);
      const ids = [...(d.notYet || [])];
      if (d.onTopic === false) ids.push("on_topic");
      for (const id of d.blocking || []) ids.push("small:" + id);
      for (const id of ids) increase(skill.notYet, id);
    } else if (row.kind === "action" && row.name === "help_opened") {
      increase(get(row.skillId).help, String(row.details.what || "other"));
    } else if (row.kind === "action" && row.name === "hint") {
      get(row.skillId).hints += 1;
    } else if (row.kind === "action" && row.name === "reveal") {
      get(row.skillId).revealed += 1;
    }
  }

  return [...skills.values()]
    .map((s) => ({
      skillId: s.skillId,
      skill: s.skill,
      started: s.started.size,
      checks: s.checks,
      passedTry1: s.passedOnTry[1],
      passedTry2: s.passedOnTry[2],
      passedTry3: s.passedOnTry[3],
      allTriesUsed: s.allTriesUsed.size,
      revealed: s.revealed,
      hints: s.hints,
      helpOpened: Object.fromEntries([...s.help.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
      medianFixMs: median(s.fixMs),
      notYet: [...s.notYet.entries()]
        .map(([itemId, count]) => ({ itemId, item: itemName(names, s.skillId, itemId), count }))
        .sort((a, b) => b.count - a.count || a.item.localeCompare(b.item)),
    }))
    .sort((a, b) => b.started - a.started || a.skill.localeCompare(b.skill));
}

// 3. The most common mistakes: pattern tags from the check rows, with the newest example sentences.
function mistakesSection(rows) {
  const patterns = new Map();
  for (const row of [...rows].sort(newestFirst)) {
    if (row.kind !== "check" || !Array.isArray(row.details.mistakes)) continue;
    for (const m of row.details.mistakes) {
      if (!m || !m.pattern) continue;
      if (!patterns.has(m.pattern)) patterns.set(m.pattern, { pattern: m.pattern, count: 0, examples: [] });
      const entry = patterns.get(m.pattern);
      entry.count += 1;
      const sentence = cut(m.sentence);
      if (sentence && entry.examples.length < MAX_EXAMPLES && !entry.examples.includes(sentence)) entry.examples.push(sentence);
    }
  }
  return [...patterns.values()].sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern));
}

// What to show as an example of one AI slip row (a short text, or a list of them for "tidied").
function slipExamples(row) {
  const d = row.details;
  const tag = d.purpose ? "[" + d.purpose + "] " : "";
  if (row.name === "tidied") return (d.notes || []).map((note) => ({ kind: noteKind(note), text: tag + cut(note) }));
  let text = "";
  if (row.name === "rejected" || row.name === "hint_rejected") text = (d.problems || []).join(" ");
  else if (row.name === "plain_words") text = "swapped: " + (d.swapped || []).join(", ");
  else if (row.name === "bad_json" || row.name === "unusable") text = d.raw || "";
  else if (row.name === "practice_item_dropped") text = [d.part, d.problem].filter(Boolean).join(": ");
  else if (row.name === "practice_rejected") text = (d.problems || []).join(" ");
  else if (row.name === "practice_set_fallback") text = d.message || "";
  else if (row.name === "verdict_flip") text = [d.itemId, d.from + " → " + d.to + (d.kept ? " (kept)" : ""), d.sentence].filter(Boolean).join(": ");
  const kind = SLIP_KINDS[row.name] ? row.name : "other";
  return [{ kind, text: tag + cut(text) }];
}

// 4. AI slips, counted by kind. A "tidied" row with 3 notes counts 3 times (one per kind of note);
// a plain_words row counts once per swapped word.
function slipsSection(rows) {
  const kinds = new Map();
  for (const row of [...rows].sort(newestFirst)) {
    if (row.kind !== "quality") continue;
    const swapped = row.name === "plain_words" && Array.isArray(row.details.swapped) ? row.details.swapped.length : 0;
    for (const example of slipExamples(row)) {
      if (!kinds.has(example.kind)) kinds.set(example.kind, { kind: example.kind, label: SLIP_KINDS[example.kind], count: 0, examples: [] });
      const entry = kinds.get(example.kind);
      entry.count += example.kind === "plain_words" && swapped > 0 ? swapped : 1;
      if (entry.examples.length < MAX_EXAMPLES && !entry.examples.includes(example.text)) entry.examples.push(example.text);
    }
  }
  return [...kinds.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

// 5. Errors: server routes (status + message) and the browser, grouped, with the newest date.
function errorsSection(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (row.kind !== "error") continue;
    const d = row.details;
    const route = row.name === "browser" ? "browser: " + (d.page || "(unknown page)") : d.route || "(unknown route)";
    const message = cut(d.message, 300);
    const key = route + "|" + (d.status || "") + "|" + message;
    if (!groups.has(key)) groups.set(key, { route, status: d.status || null, message, count: 0, latest: row.createdAt });
    const group = groups.get(key);
    group.count += 1;
    if (row.createdAt > group.latest) group.latest = row.createdAt;
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || (a.latest < b.latest ? 1 : -1));
}

// 6. How long checks take: average and slowest per kind of check (rows with a time only).
function speedSection(rows) {
  const kinds = new Map();
  for (const row of rows) {
    if (row.kind !== "check" || typeof row.details.ms !== "number") continue;
    if (!kinds.has(row.name)) kinds.set(row.name, { kind: row.name, count: 0, total: 0, slowestMs: 0 });
    const entry = kinds.get(row.name);
    entry.count += 1;
    entry.total += row.details.ms;
    entry.slowestMs = Math.max(entry.slowestMs, row.details.ms);
  }
  return [...kinds.values()]
    .map((e) => ({ kind: e.kind, count: e.count, averageMs: Math.round(e.total / e.count), slowestMs: e.slowestMs }))
    .sort((a, b) => a.kind.localeCompare(b.kind));
}

// The lines of the day's to-do (the kinds of todo.js) and the places a line can be opened from (OPENED_FROM in
// todo-store.js), in plain words, for section 7.
const TODO_KINDS = { warmup: "Warm-up", practice: "Practice", review: "Review", task: "Today's skill", word: "The word to use", learn: "Learn", write: "Free write", fix: "Grammar fix", level: "Level check" };
const TODO_FROM = { card: "The to-do card on Today", nav: "The to-do in the menu", warmup: "After the warm-up", task: "After a task", learn: "After a Learn round", practice: "After a practice", write: "After a Free write check", fix: "After a grammar fix", level: "After a level check" };

// 7. The to-do, from its action rows (todo-store.js): how many days had a list, and on how many everything was done;
// per kind of line how often it was on the list, done, opened, put aside ("Not today") and left (on the list but
// not done), the most often left first; and where lines were opened from.
function todoSection(rows) {
  const kinds = new Map();
  const entry = (kind) => {
    if (!kinds.has(kind)) kinds.set(kind, { kind, label: TODO_KINDS[kind] || kind, onList: 0, done: 0, opened: 0, notToday: 0 });
    return kinds.get(kind);
  };
  const from = new Map();
  let lists = 0;
  let allDone = 0;
  let lines = 0;
  for (const row of rows) {
    if (row.kind !== "action" || !String(row.name).startsWith("todo_")) continue;
    const d = row.details || {};
    if (row.name === "todo_made") {
      lists += 1;
      for (const kind of Array.isArray(d.items) ? d.items : []) {
        entry(kind).onList += 1;
        lines += 1;
      }
    } else if (row.name === "todo_done" && d.kind) {
      entry(d.kind).done += 1;
    } else if (row.name === "todo_opened") {
      if (TODO_KINDS[d.kind]) entry(d.kind).opened += 1;
      increase(from, d.from || "card");
    } else if (row.name === "todo_not_today" && d.kind) {
      entry(d.kind).notToday += 1;
    } else if (row.name === "todo_all_done") {
      allDone += 1;
    }
  }
  return {
    lists,
    allDone,
    averageLines: lists === 0 ? 0 : Math.round((lines / lists) * 10) / 10,
    kinds: [...kinds.values()]
      .map((k) => ({ ...k, left: Math.max(0, k.onList - k.done) }))
      .sort((a, b) => b.left - a.left || b.onList - a.onList || a.label.localeCompare(b.label)),
    openedFrom: [...from.entries()]
      .map(([place, count]) => ({ from: place, label: TODO_FROM[place] || place, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  };
}

// Sorts the rows into the 7 sections. since = ISO date text (rows before it are left out) or null
// for all rows. now = the date shown as "made on" (default: now).
function buildReport(rows, options = {}) {
  const { since = null, now = new Date(), names = {} } = options;
  const mine = rows.filter((row) => !since || row.createdAt >= since);
  return {
    since,
    madeOn: new Date(now).toISOString(),
    rowCount: mine.length,
    feedback: feedbackSection(mine, names),
    stuck: stuckSection(mine, names),
    mistakes: mistakesSection(mine),
    slips: slipsSection(mine),
    errors: errorsSection(mine),
    speed: speedSection(mine),
    todo: todoSection(mine),
  };
}

// A draft test-task for a "Not helpful" vote on Today, in the shape of test-tasks/*.json
// (skill, topic, expect, why, text) plus `reported`: the item the vote was about.
// expect stays "DECIDE": only a person decides what the right verdict is. Returns null for
// Free write votes (they have no skill to test).
function draftOf(entry) {
  if (!TODAY_PLACES.includes(entry.where) || !entry.skillId || !entry.text) return null;
  const why = entry.note || entry.reasonText || "Marked not helpful.";
  return {
    skill: entry.skillId,
    topic: entry.topic,
    expect: "DECIDE",
    why,
    text: entry.text,
    reported: {
      id: entry.id,
      date: entry.createdAt,
      place: entry.place,
      item: entry.item,
      itemId: entry.itemId,
      changeIndex: entry.changeIndex,
      tryNumber: entry.tryNumber,
      verdict: entry.verdict,
      myWords: entry.myWords,
      coachSaid: entry.coachSaid,
      howToFix: entry.howToFix,
      changedTo: entry.changedTo,
      hintText: entry.hintText,
      rung: entry.rung,
      reason: entry.reasonText,
      note: entry.note,
    },
  };
}

// The ISO date a report of the last `days` days starts at, or null for "all".
function sinceFor(days, now = new Date()) {
  if (days === "all") return null;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

// ---- Markdown ----

function day(iso) {
  return String(iso).slice(0, 10);
}

function seconds(ms) {
  return (ms / 1000).toFixed(1) + " s";
}

// The report as Markdown text (the file written by npm run usage-report, and the download).
function reportToMarkdown(report) {
  const out = [];
  const line = (text = "") => out.push(text);
  const quote = (text) => "“" + text + "”";

  line("# Problem log report");
  line();
  line((report.since ? "From " + day(report.since) : "All time") + ", made on " + day(report.madeOn) + ". " + report.rowCount + " log rows.");

  line();
  line("## 1. Helpful and not helpful");
  const votes = report.feedback.places.filter((p) => p.helpful + p.notHelpful > 0);
  if (votes.length === 0) {
    line();
    line("No votes yet.");
  } else {
    line();
    line("| Where | Helpful | Not helpful |");
    line("|---|---|---|");
    for (const p of votes) line("| " + p.label + " | " + p.helpful + " | " + p.notHelpful + " |");
  }
  if (report.feedback.items.length > 0) {
    line();
    line("Per checklist item (points on Today):");
    line();
    line("| Skill | Item | Helpful | Not helpful |");
    line("|---|---|---|---|");
    for (const i of report.feedback.items) line("| " + i.skill + " | " + i.item + " | " + i.helpful + " | " + i.notHelpful + " |");
  }
  if (report.feedback.notHelpful.length > 0) {
    line();
    line("### Every “Not helpful”, newest first");
    for (const n of report.feedback.notHelpful) {
      line();
      line("**" + day(n.createdAt) + " · " + n.skill + " · " + n.place + " · " + n.item + "**" + (n.topic ? " (topic: " + n.topic + ")" : ""));
      if (n.myWords) line("- My words: " + quote(cut(n.myWords, 400)));
      if (n.coachSaid) line("- The coach said: " + quote(cut(n.coachSaid, 400)));
      if (n.howToFix) line("- What to do: " + quote(cut(n.howToFix, 400)));
      if (n.changedTo) line("- C1 version: " + quote(cut(n.changedTo, 400)));
      if (n.hintText) line("- Hint " + n.rung + ": " + quote(cut(n.hintText, 400)));
      line("- Reason: " + (n.reasonText || "(none)"));
      if (n.note) line("- Note: " + quote(cut(n.note, 400)));
    }
  }

  line();
  line("## 2. Where I get stuck");
  if (report.stuck.length === 0) {
    line();
    line("No task checks yet.");
  } else {
    line();
    line("| Skill | Tasks | Passed on try 1 / 2 / 3 | All 5 tries used | C1 shown | Hints |");
    line("|---|---|---|---|---|---|");
    for (const s of report.stuck) {
      line("| " + s.skill + " | " + s.started + " | " + s.passedTry1 + " / " + s.passedTry2 + " / " + s.passedTry3 + " | " + s.allTriesUsed + " | " + s.revealed + " | " + s.hints + " |");
    }
    for (const s of report.stuck.filter((x) => x.notYet.length > 0)) {
      line();
      line("Not yet in " + s.skill + " (of " + s.checks + (s.checks === 1 ? " check" : " checks") + "): " + s.notYet.map((n) => n.item + " " + n.count).join(", "));
    }
    for (const s of report.stuck.filter((x) => Object.keys(x.helpOpened).length > 0 || x.medianFixMs !== null)) {
      line();
      const opened = Object.entries(s.helpOpened).map(([what, n]) => (HELP_NAMES[what] || what) + " " + n).join(", ");
      line("Help opened in " + s.skill + ": " + (opened || "none") + (s.medianFixMs !== null ? ". Median time to the next try: " + (s.medianFixMs / 60000).toFixed(1) + " min" : "") + ".");
    }
  }

  line();
  line("## 3. Most common mistakes");
  if (report.mistakes.length === 0) {
    line();
    line("No mistakes saved yet.");
  }
  for (const m of report.mistakes) {
    line();
    line("**" + m.pattern + "** (" + m.count + ")");
    for (const example of m.examples) line("- " + quote(example));
  }

  line();
  line("## 4. AI slips");
  if (report.slips.length === 0) {
    line();
    line("No AI slips caught.");
  }
  for (const s of report.slips) {
    line();
    line("**" + s.label + "** (" + s.count + ")");
    for (const example of s.examples) line("- " + example);
  }

  line();
  line("## 5. Errors");
  if (report.errors.length === 0) {
    line();
    line("No errors.");
  } else {
    line();
    line("| Where | Status | Message | Count | Latest |");
    line("|---|---|---|---|---|");
    for (const e of report.errors) line("| " + e.route + " | " + (e.status || "") + " | " + e.message.replace(/\|/g, "/") + " | " + e.count + " | " + day(e.latest) + " |");
  }

  line();
  line("## 6. How long checks take");
  if (report.speed.length === 0) {
    line();
    line("No timed checks yet.");
  } else {
    line();
    line("| Check | Checks | Average | Slowest |");
    line("|---|---|---|---|");
    for (const s of report.speed) line("| " + s.kind + " | " + s.count + " | " + seconds(s.averageMs) + " | " + seconds(s.slowestMs) + " |");
  }

  line();
  line("## 7. The to-do");
  const todo = report.todo;
  if (todo.lists === 0) {
    line();
    line("No to-do lists in this time.");
  } else {
    line();
    line("Lists on " + todo.lists + (todo.lists === 1 ? " day" : " days") + ", all done on " + todo.allDone + ". About " + todo.averageLines + " lines a list.");
    line();
    line("| Line | On the list | Done | Opened | Not today | Left |");
    line("|---|---|---|---|---|---|");
    for (const k of todo.kinds) line("| " + k.label + " | " + k.onList + " | " + k.done + " | " + k.opened + " | " + k.notToday + " | " + k.left + " |");
    if (todo.openedFrom.length > 0) {
      line();
      line("Opened from: " + todo.openedFrom.map((f) => f.label + " " + f.count).join(", ") + ".");
    }
  }
  line();
  return out.join("\n");
}

module.exports = {
  buildReport,
  reportToMarkdown,
  draftOf,
  noteKind,
  namesFromCurriculum,
  namesFromLevels,
  sinceFor,
  PLACES,
  SLIP_KINDS,
  MAX_EXAMPLES,
};
