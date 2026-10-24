const MIN_WORDS = 1; // any text is fine
const MAX_WORDS = 1000; // a cost cap, same as config.js

const essayBox = document.getElementById("essay");
const wordCountText = document.getElementById("word-count");

// Split the text on spaces/new lines and count the pieces that are not empty.
function countWords(text) {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

function updateWordCount() {
  const count = countWords(essayBox.value);
  wordCountText.textContent = count + (count === 1 ? " word" : " words");
  // Tells plan-check.js, so the length line under the count always follows the same text.
  essayBox.dispatchEvent(new Event("wordcount"));
}

// Run every time the text changes.
// Typing clears a hint like "Write something first." (I am doing what it says), but not a
// failed check: that stays until the next check, so I can finish reading it.
essayBox.addEventListener("input", function () {
  updateWordCount();
  if (!messageIsError) showMessage("");
});

const submitButton = document.getElementById("submit");
const SUBMIT_LABEL = submitButton.textContent; // "Check my writing": back on the button after a check
const messageText = document.getElementById("message");
const waitNote = document.getElementById("wait-note");
// While the strong model reads the text: the step it is on and a bar that fills (wait-bar.js).
const waitBar = makeWaitBar(document.getElementById("wait"), {
  steps: () => [
    { from: 0, text: "Reading your writing" },
    { from: 8, text: levelName("Judging it against C1", pageLevel) },
    { from: 20, text: "Finding what to fix" },
    { from: 35, text: "Writing your notes" },
    { from: 50, text: "Nearly there" },
  ],
  hint: "Usually 30 to 60 seconds",
  slowAfter: 70,
  speed: 25,
  announce: waitNote,
  announceText: "Checking your writing. This can take up to a minute.",
});
let messageIsError = false;

// Shows a message in the soft panel at the foot of the writing card ("" hides it).
// isError = a failed check (kept while I type); otherwise a hint (gone when I type).
function showMessage(text, isError = false) {
  messageText.textContent = text;
  messageIsError = isError;
}

// What a failed check says: what to do next in one sentence, then that nothing was lost.
// status 0 = no answer at all. The server's own words can be about the set-up (a missing
// key, the server window), so they go to the console, not on the page. Only the "wait"
// answers (429: too many checks, today's limit, the monthly budget) are written for me,
// so those are shown as they are.
const STILL_HERE = "Your writing is still here.";
function failedCheckText(status, serverText) {
  if (status === 429 && serverText) {
    return /your writing/i.test(serverText) ? serverText : serverText + " " + STILL_HERE;
  }
  let next = "The check did not finish. Wait a moment, then press Check my writing again.";
  if (status === 0) next = "The app could not be reached. Check your connection, then press Check my writing again.";
  else if (status === 413) next = "This text is too long to check in one go. Make it shorter, then press Check my writing again.";
  else if (status >= 400 && status < 500) next = "This text could not be checked. Change it a little, then press Check my writing again.";
  return next + " " + STILL_HERE;
}

const resultBox = document.getElementById("result");

// The plain lesson titles, loaded once ("subject-verb agreement"). Until they load, or for a
// tag with no lesson, patternTitle() falls back to the tag in words.
let lessonTitles = null;
fetch("/api/lessons")
  .then((response) => (response.ok ? response.json() : null))
  .then((lessons) => { lessonTitles = lessons; })
  .catch(() => {});

function patternLabel(id) {
  // A note on one slip that fits no group: "Other mistakes" would read like a whole list.
  if (id === OTHER) return "Another slip (fits no group)";
  return patternTitle(id, lessonTitles);
}

// Finds a quote in the text I checked. A line break in my text counts as a space, as in the
// server's check. Returns { start, end }, or null if it is not found (the text may have changed).
function findQuote(text, quote) {
  const parts = quote.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const match = new RegExp(parts.join("\\s+")).exec(text);
  return match ? { start: match.index, end: match.index + match[0].length } : null;
}

// The notes are numbered in the order their words come in my text. A note whose words cannot
// be found goes last. Each note keeps its place in the AI's list (index), where the most
// important issue comes first: only the top 2 get a guided fix.
function orderNotes(issues, text) {
  const notes = issues.map((issue, index) => ({ issue, index, spot: findQuote(text, issue.quote) }));
  const found = notes.filter((note) => note.spot).sort((a, b) => a.spot.start - b.spot.start);
  return [...found, ...notes.filter((note) => !note.spot)];
}

const lessMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- The band meter: three groups (B1, B2, C1) of low / solid / high, filled up to the band ----
// It only draws the band word (aria-hidden); it is not a score. A band that is not in the list
// hides the meter; the word is still shown.
const BANDS = ["low B1", "solid B1", "high B1", "low B2", "solid B2", "high B2", "low C1", "solid C1", "high C1"];

function drawMeter(el, band) {
  const key = String(band || "").trim().replace(/\s+/g, " ").toLowerCase();
  const at = BANDS.findIndex((name) => name.toLowerCase() === key);
  el.replaceChildren();
  el.hidden = at < 0;
  if (at < 0) return;
  ["B1", "B2", "C1"].forEach((level, g) => {
    const group = document.createElement("span");
    group.className = "band-group";
    const segs = document.createElement("span");
    segs.className = "band-segs";
    for (let step = 0; step < 3; step++) {
      const seg = document.createElement("i");
      seg.className = g * 3 + step <= at ? "seg on" : "seg";
      segs.append(seg);
    }
    const name = document.createElement("span");
    name.className = "band-level";
    name.textContent = level;
    group.append(segs, name);
    el.append(group);
  });
}

// ---- The result's tabs: Notes N / What worked / Ledger. A tab with nothing in it is not there ----
let resultTabs = [];

function showTab(key) {
  const picked = resultTabs.find((tab) => tab.key === key);
  if (!picked) return;
  for (const tab of resultTabs) {
    tab.button.setAttribute("aria-selected", String(tab === picked));
    tab.button.tabIndex = tab === picked ? 0 : -1;
    tab.panel.hidden = tab !== picked;
  }
}

// has = which tabs have something to show. The first one is picked.
function setUpTabs(has) {
  const defs = [
    { key: "notes", label: "Notes", count: checkNotes.length, panel: "notes-part" },
    { key: "worked", label: "What worked", count: 0, panel: "worked-part" },
    { key: "ledger", label: "Ledger", count: 0, panel: "ledger-part" },
  ].filter((def) => has[def.key]);
  const bar = document.getElementById("result-tabs");
  for (const id of ["notes-part", "worked-part", "ledger-part"]) document.getElementById(id).hidden = true;
  resultTabs = defs.map((def) => {
    const button = document.createElement("button");
    button.type = "button";
    button.id = "tab-" + def.key;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", def.panel);
    button.append(def.label);
    if (def.count) {
      const count = document.createElement("span");
      count.className = "tab-count";
      count.textContent = def.count;
      button.append(" ", count);
    }
    button.addEventListener("click", () => showTab(def.key));
    button.addEventListener("keydown", (event) => {
      const at = resultTabs.findIndex((tab) => tab.button === button);
      const to = event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1 : -1;
      if (to < 0 || to >= resultTabs.length) return;
      event.preventDefault();
      resultTabs[to].button.focus();
      showTab(resultTabs[to].key);
    });
    return { key: def.key, button, panel: document.getElementById(def.panel) };
  });
  bar.replaceChildren(...resultTabs.map((tab) => tab.button));
  bar.hidden = resultTabs.length === 0;
  if (resultTabs.length) showTab(resultTabs[0].key);
}

// ---- One note at a time: the open note is in full, the others are one line each ----
const notePrev = document.getElementById("note-prev");
const noteNext = document.getElementById("note-next");
const notePos = document.getElementById("note-pos");

// Opens note n (and closes the others) and shows the Notes tab. scroll = bring it into view.
function selectNote(n, scroll = true) {
  if (n < 1 || n > checkNotes.length) return;
  checkNotes.forEach((note, i) => {
    const on = i + 1 === n;
    note.li.classList.toggle("current", on);
    note.toggle.setAttribute("aria-expanded", String(on));
    note.body.hidden = !on;
  });
  notePos.textContent = "Note " + n + " of " + checkNotes.length;
  notePrev.disabled = n === 1;
  noteNext.disabled = n === checkNotes.length;
  document.getElementById("note-nav").hidden = checkNotes.length < 2;
  showTab("notes");
  if (scroll) checkNotes[n - 1].li.scrollIntoView({ block: "nearest", behavior: lessMotion() ? "auto" : "smooth" });
}

function currentNoteNumber() {
  return checkNotes.findIndex((note) => note.li.classList.contains("current")) + 1;
}
notePrev.addEventListener("click", () => selectNote(currentNoteNumber() - 1));
noteNext.addEventListener("click", () => selectNote(currentNoteNumber() + 1));

// ---- The check's marks live in my writing box, so I fix the words right there ----
// checkNotes = the notes of the result on screen, numbered in the order of the checked text.
// Each time the text changes, every note's words are looked for again in the box: found =
// a numbered pink mark (drawn in #backdrop behind the box); gone = I changed them.
let checkNotes = [];

// Where each note's words are in the box now: [{ start, end, n, note }], in text order.
// A quote that is gone, or overlaps an earlier mark, gets no mark.
function placeCheckMarks(text) {
  const marks = [];
  checkNotes.forEach((note, i) => {
    const spot = findQuote(text, note.issue.quote);
    note.inText = Boolean(spot);
    if (spot) marks.push({ ...spot, n: i + 1, note });
  });
  marks.sort((a, b) => a.start - b.start);
  const kept = [];
  for (const mark of marks) if (!kept.length || mark.start >= kept[kept.length - 1].end) kept.push(mark);
  return kept;
}

// A note whose words were in my text at the check but are gone now says so.
function showChangedNotes() {
  for (const note of checkNotes) {
    if (note.changedLine) note.changedLine.hidden = !note.spot || note.inText;
    if (note.findButton) note.findButton.hidden = !note.inText;
  }
}

// The mark of note n in the box (or null).
function markOf(n) {
  return backdrop.querySelector('mark[data-n="' + n + '"]');
}

// "Find in my text": selects the note's words in the box, so typing replaces them.
function findInText(note) {
  const spot = findQuote(essayBox.value, note.issue.quote);
  if (!spot) return;
  essayBox.scrollIntoView({ block: "center", behavior: lessMotion() ? "auto" : "smooth" });
  essayBox.focus({ preventScroll: true });
  essayBox.setSelectionRange(spot.start, spot.end);
  const mark = markOf(checkNotes.indexOf(note) + 1);
  if (mark) essayBox.scrollTop = Math.max(0, mark.offsetTop - mark.offsetHeight);
  backdrop.scrollTop = essayBox.scrollTop;
  showMarkNote();
}

// When the caret is inside marked words, their note opens (and the Notes tab shows). The
// keyboard stays in the box. explicit = I clicked or moved the caret; while I type, the note
// is only lit up, so typing never pulls me away from another tab.
function showMarkNote(explicit = true) {
  const at = essayBox.selectionStart;
  const mark = placeCheckMarks(essayBox.value).find((m) => at >= m.start && at <= m.end);
  checkNotes.forEach((note) => note.li && note.li.classList.toggle("lit", Boolean(mark) && mark.note === note));
  if (mark && explicit === true) selectNote(mark.n);
}

// "Put it in my text" (guided fix): swaps my sentence in the box for the fixed one.
// False when the sentence is no longer in the box as it was.
function putInText(sentence, fixed) {
  const spot = findQuote(essayBox.value, sentence);
  if (!spot) return false;
  essayBox.value = essayBox.value.slice(0, spot.start) + fixed + essayBox.value.slice(spot.end);
  essayBox.dispatchEvent(new Event("input")); // word count, draft, marks
  return true;
}

// The right words for an issue, when the same check's mistakes list has them: the mistake on
// the same sentence whose words overlap the issue's quote. { words, fix } or null.
function rightWordsFor(issue, mistakes) {
  const squashed = (text) => String(text || "").replace(/\s+/g, " ").trim();
  const match = (mistakes || []).find((m) =>
    m.fix && m.words && squashed(m.sentence) === squashed(issue.sentence) &&
    (issue.quote.includes(m.words) || m.words.includes(issue.quote)));
  return match ? { words: match.words, fix: match.fix } : null;
}

// ---- What this text changed in My ledger (the server's "progress", fresh checks only) ----
const STATUS_NAMES = { Learning: "Still learning", Improving: "Improving", Retired: "Retired" };
const RANK = ["Learning", "Improving", "Retired"];

// "New" or "Again: 3 times before" for a note, from how many mistakes of its kind I made in
// real writing before this text. null = nothing to say (no progress, or a slip that fits no group).
function noteTag(pattern, progress) {
  if (!progress || pattern === OTHER || !(pattern in progress.before)) return null;
  const n = progress.before[pattern];
  const tag = document.createElement("span");
  tag.className = n === 0 ? "need flag" : "need bad";
  tag.textContent = n === 0 ? "New" : "Again: " + n + (n === 1 ? " time" : " times") + " before";
  return tag;
}

// What a pattern still needs, from nextStep() in ledger.js, in plain words.
function nextStepText(next) {
  if (!next) return "You now use it right in your own writing.";
  const to = STATUS_NAMES[next.status];
  const times = (n) => n + (n === 1 ? " more time" : " more times");
  if (next.uses === null) return "Keep using it right in your writing to reach " + to + ".";
  if (next.after && next.uses === 0) return "It reaches " + to + " on " + shortDate(next.after) + " if you make no new mistake of this kind.";
  if (next.after) return "Use it right " + times(next.uses) + ", with no new mistake of this kind before " + shortDate(next.after) + ", to reach " + to + ".";
  return "Use it right " + times(next.uses) + " in your writing to reach " + to + ".";
}

function drawMoves(progress) {
  const part = document.getElementById("moves-part");
  const moves = progress ? progress.moves.filter((m) => m.pattern !== OTHER) : [];
  part.hidden = moves.length === 0;
  document.getElementById("moves").replaceChildren(...moves.map((m) => {
    const li = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = patternTitle(m.pattern, lessonTitles);
    const tag = document.createElement("span");
    const status = document.createElement("span");
    status.className = "move-status";
    let line;
    if (m.before === null) {
      tag.className = "need flag";
      tag.textContent = "New";
      status.textContent = STATUS_NAMES[m.after];
      line = "A new kind of mistake in your ledger. " + nextStepText(m.next);
    } else if (RANK.indexOf(m.after) > RANK.indexOf(m.before)) {
      tag.className = "need good";
      tag.textContent = "Moved up";
      status.textContent = STATUS_NAMES[m.before] + " → " + STATUS_NAMES[m.after];
      line = nextStepText(m.next);
    } else if (RANK.indexOf(m.after) < RANK.indexOf(m.before)) {
      tag.className = "need bad";
      tag.textContent = "Moved down";
      status.textContent = STATUS_NAMES[m.before] + " → " + STATUS_NAMES[m.after];
      line = "A mistake in this text after earlier right uses. " + nextStepText(m.next);
    } else {
      tag.className = m.errors > 0 ? "need bad" : "need good";
      tag.textContent = m.errors > 0 ? "Again" : "Right again";
      status.textContent = STATUS_NAMES[m.after];
      line = nextStepText(m.next);
    }
    const head = document.createElement("p");
    head.className = "move-head";
    head.append(name, " ", tag, " ", status);
    const next = document.createElement("p");
    next.className = "move-next";
    next.textContent = line;
    li.append(head, next);
    return li;
  }));
}

// ---- How the text did on its mission (the server's "mission", fresh checks only) ----
// One row per judged goal: the habit to avoid and the phrase to try (the skill is not judged yet).
function drawMissionReport(report) {
  const part = document.getElementById("mission-part");
  part.hidden = !report;
  if (!report) return;
  document.getElementById("mission-report-title").textContent = "Your mission: " + report.done + " of " + report.goals + " done";
  const rows = [];
  const row = (name, good, tagText, line) => {
    const li = document.createElement("li");
    const head = document.createElement("p");
    head.className = "move-head";
    const strong = document.createElement("strong");
    strong.textContent = name;
    const tag = document.createElement("span");
    tag.className = good ? "need good" : "need bad";
    tag.textContent = tagText;
    head.append(strong, " ", tag);
    li.append(head);
    if (line) {
      const next = document.createElement("p");
      next.className = "move-next";
      next.textContent = line;
      li.append(next);
    }
    rows.push(li);
  };
  if (report.habit) {
    const h = report.habit;
    const trend = h.trend.length >= 2 ? "Your last " + h.trend.length + " texts: " + h.trend.join(", ") + "." : "";
    const now = h.done ? "None in this text." : (h.count === 1 ? "1 in this text." : h.count + " in this text.");
    row("Avoid: " + patternTitle(h.pattern, lessonTitles), h.done, h.done ? "Avoided" : "Not yet", now + (trend ? " " + trend : ""));
  }
  if (report.phrase) {
    const p = report.phrase;
    const said = {
      correct: ["Used well", "It counts toward Owned in your word bank."],
      wrong: ["Not right yet", "You used it, but not quite right. Your sentence is in My word bank."],
      not_used: ["Not used", "It stays on your mission. Try it in your next text."],
      missing: ["Not used", "It stays on your mission. Try it in your next text."],
    }[p.use];
    row("Try: “" + p.phrase + "”", p.done, said[0], said[1]);
  }
  document.getElementById("mission-report").replaceChildren(...rows);
}

// ---- Ladder skills this text showed (the answer's "skill_uses"; an older result has none) ----
// A line in the band box and a list in the "What worked" tab: the skill, the words that show it and why.
function drawSkillUses(uses) {
  const list = Array.isArray(uses) ? uses : [];
  document.getElementById("skill-uses-part").hidden = list.length === 0;
  const line = document.getElementById("skills-line");
  line.hidden = list.length === 0;
  if (list.length === 0) return;
  document.getElementById("skills-line-text").textContent = list.length === 1
    ? "You used 1 skill from your ladder correctly in this text."
    : "You used " + list.length + " skills from your ladder correctly in this text.";
  document.getElementById("skill-uses").replaceChildren(...list.map((use) => {
    const li = document.createElement("li");
    const head = document.createElement("p");
    head.className = "move-head";
    const name = document.createElement("strong");
    name.textContent = use.title;
    const tag = document.createElement("span");
    tag.className = "need good";
    tag.textContent = "Used well";
    head.append(name, " ", tag);
    const words = document.createElement("p");
    words.className = "move-next";
    words.append("Your words: ");
    const quote = document.createElement("span");
    quote.className = "skill-quote";
    quote.textContent = use.evidence;
    words.append(quote);
    const why = document.createElement("p");
    why.className = "move-next";
    why.textContent = use.reason;
    li.append(head, words, why);
    return li;
  }));
}

document.getElementById("skills-line-open").addEventListener("click", () => {
  showTab("worked");
  document.getElementById("skill-uses-part").scrollIntoView({ block: "nearest", behavior: lessMotion() ? "auto" : "smooth" });
});

// A note about an idea: tagged "other" and it came with questions (the check only gives questions
// to a thin or missing thought). Saved checks from before have no questions, so they are plain notes.
function isIdeaIssue(issue) {
  return issue.pattern === OTHER && Array.isArray(issue.questions) && issue.questions.length > 0;
}

function drawNotes(notes, fixId, text, mistakes, progress, practice) {
  const list = document.getElementById("issues");
  list.replaceChildren();
  notes.forEach((note, i) => {
    const { issue } = note;
    const li = document.createElement("li");
    li.className = "note";
    li.id = "note-" + (i + 1);
    li.tabIndex = -1;
    note.li = li;
    const num = document.createElement("span");
    num.className = "note-num";
    num.setAttribute("aria-hidden", "true");
    num.textContent = i + 1;
    // The one-line row: a button in the heading, like "What to fix" on Today.
    const head = document.createElement("h3");
    head.className = "note-head";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "item-toggle note-toggle";
    toggle.setAttribute("aria-controls", "note-body-" + (i + 1));
    toggle.setAttribute("aria-expanded", "false");
    const title = document.createElement("strong");
    title.className = "note-title";
    // A note about an idea (a thin thought, not a wrong word) is tagged "other" and has questions.
    const aboutIdea = isIdeaIssue(issue);
    title.textContent = aboutIdea ? "An idea to develop" : patternLabel(issue.pattern);
    const tag = aboutIdea ? null : noteTag(issue.pattern, progress);
    if (tag) title.append(" ", tag);
    toggle.append(title);
    toggle.addEventListener("click", () => selectNote(i + 1));
    head.append(toggle);
    const body = document.createElement("div");
    body.className = "note-body";
    body.id = "note-body-" + (i + 1);
    body.hidden = true;
    note.toggle = toggle;
    note.body = body;
    const quote = document.createElement("p");
    quote.className = "note-quote";
    const words = document.createElement("span");
    words.textContent = issue.quote;
    quote.append("Your words: ", words);
    // "Find in my text": only while the words are still in the box.
    const find = document.createElement("button");
    find.type = "button";
    find.className = "linkbtn find-btn";
    find.textContent = "Find in my text";
    find.addEventListener("click", () => findInText(note));
    note.findButton = find;
    quote.append(" ", find);
    const changed = document.createElement("p");
    changed.className = "quiet-note note-changed";
    changed.textContent = "You changed these words. Check your writing again to see if they are right now.";
    changed.hidden = true;
    note.changedLine = changed;
    const why = document.createElement("p");
    why.textContent = issue.explanation;
    body.append(quote, changed, why);
    // "Ask yourself:" (ask-yourself.js): open at once under the explanation. Older saved checks have none.
    if (aboutIdea) body.append(askYourself(issue.questions));
    li.append(num, head, body);
    // Only the top 2 issues (most important first, from the AI) get a guided fix, and only if
    // we found the full sentence. It comes before the votes: it is the note's one real action.
    // The guided fix is about wrong words, so a note about an idea has the questions instead.
    if (note.index < 2 && issue.sentence && !aboutIdea) {
      body.append(guidedFixFor(issue, fixId, { rightWords: rightWordsFor(issue, mistakes), putInText }));
    }
    // The Practice offer (free-write-practice.js decides): the same thinking move was thin in my last two checks.
    // The server names the note (issueIndex) and the saved check the practice is made from (checkId).
    const offer = aboutIdea && practice ? practice.offers.find((o) => o.issueIndex === note.index) : null;
    if (offer) body.append(practiceOffer(offer, practice.checkId, saveDraft));
    // "Helpful" / "Not helpful" (report-wrong.js), last and quiet: the browser sends what it
    // showed, Free write saves nothing.
    feedbackButtons(body, { where: "free_write_issue", issue, text }, { folded: "Rate this note" });
    // Pointing at a note lights up its words in the box.
    const light = (on) => {
      const mark = markOf(i + 1);
      if (mark) mark.classList.toggle("focus", on);
    };
    li.addEventListener("mouseenter", () => light(true));
    li.addEventListener("mouseleave", () => light(false));
    li.addEventListener("focusin", () => light(true));
    li.addEventListener("focusout", () => light(false));
    list.append(li);
  });
}

// text = the writing that was checked (the box may have changed since).
// heading = a line over the band ("Your writing from 14 Oct") when a past check is opened.
function showResult(analysis, text, heading = "") {
  document.getElementById("band").textContent = analysis.band;
  document.getElementById("band-evidence").textContent = analysis.band_evidence;

  const from = document.getElementById("result-from");
  from.textContent = heading;
  from.hidden = !heading;

  // Only present when the AI answered with the target comparison.
  const targetFeedback = document.getElementById("target-feedback");
  targetFeedback.textContent = analysis.target_feedback || "";
  targetFeedback.hidden = !analysis.target_feedback;
  // Its questions go under it (only when the main thing is about ideas). They are in the fold
  // "Why this band", so the fold opens when there are some.
  const targetQuestions = document.getElementById("target-questions");
  const askedAboutTarget = analysis.target_feedback && Array.isArray(analysis.target_questions) && analysis.target_questions.length > 0;
  targetQuestions.replaceChildren(...(askedAboutTarget ? [askYourself(analysis.target_questions)] : []));
  if (askedAboutTarget) document.getElementById("why-band").open = true;

  // The server sent the saved result of the same text (no AI call): say so.
  document.getElementById("reused-note").hidden = !analysis.reused;

  // One id for this feedback screen: all guided-fix attempts on it count as one practice session.
  const fixId = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random();

  const notes = orderNotes(analysis.issues, text);
  checkNotes = notes;
  shownText = text;
  // Only a fresh check has offers and its check id (a reused or past result has neither).
  const practice = Array.isArray(analysis.practice) && analysis.practice.length > 0 && analysis.checkId ? { offers: analysis.practice, checkId: analysis.checkId } : null;
  drawNotes(notes, fixId, text, analysis.mistakes, analysis.progress, practice);
  drawMissionReport(analysis.mission);
  drawMoves(analysis.progress);
  drawSkillUses(analysis.skill_uses);
  drawBackdrop();
  showFirstMark();
  drawNextStep(notes);
  drawRetired(analysis.progress);
  showTodoNext(heading);
  drawMeter(document.getElementById("band-meter"), analysis.band);
  drawMeter(document.getElementById("strip-meter"), analysis.band);
  document.getElementById("strip-band").textContent = analysis.band;
  document.getElementById("band-strip").hidden = false;

  // Nothing marked in the box: say why, so an unmarked box is not a mystery.
  const markedNote = document.getElementById("marked-note");
  markedNote.hidden = notes.some((note) => note.inText);
  markedNote.textContent = notes.length === 0
    ? "No problems stood out in this text, so nothing is marked."
    : "The notes below could not be matched to your words, so nothing is marked.";

  const strengths = document.getElementById("strengths");
  strengths.replaceChildren(...analysis.strengths.map((s) => {
    const li = document.createElement("li");
    li.textContent = s;
    return li;
  }));

  setUpTabs({
    notes: notes.length > 0,
    worked: analysis.strengths.length > 0 || !document.getElementById("skill-uses-part").hidden,
    ledger: !document.getElementById("mission-part").hidden || !document.getElementById("moves-part").hidden,
  });
  selectNote(1, false);

  resultBox.hidden = false;
}

// A long text scrolls inside the writing box, so after a check mark 1 could be out of view and
// note 1 would point at nothing. Scroll the box (and its marks) so mark 1 is on the first line.
function showFirstMark() {
  const mark = markOf(1);
  if (!mark) return;
  const line = parseFloat(getComputedStyle(essayBox).lineHeight) || 0;
  essayBox.scrollTop = Math.max(0, mark.offsetTop - line);
  backdrop.scrollTop = essayBox.scrollTop;
}

// One line under the band that says what to do next, only when there are marks to fix.
function drawNextStep(notes) {
  const next = document.getElementById("next-step");
  const marked = notes.filter((note) => note.inText).length;
  next.hidden = marked === 0;
  next.textContent = marked === 1
    ? "Next: fix the marked words in your writing box, then press Check my writing again."
    : "Next: fix the " + marked + " marked places in your writing box, then press Check my writing again.";
}

// A kind of mistake that this text moved to Retired (code decides it: right uses in my own free writing, golden
// rule 6) gets one line on the band card and the big moment (moments.js). Only a fresh check has `progress`.
function drawRetired(progress) {
  let line = document.getElementById("retired-news");
  if (!line) {
    line = document.createElement("p");
    line.id = "retired-news";
    line.className = "retired-news";
    document.getElementById("next-step").before(line);
  }
  const retired = progress ? progress.moves.filter((m) => m.pattern !== OTHER && m.after === "Retired" && m.before !== "Retired") : [];
  line.replaceChildren();
  line.hidden = retired.length === 0;
  if (retired.length === 0) return;
  const words = document.createElement("span");
  words.textContent = "Retired!";
  const names = retired.map((m) => "“" + patternTitle(m.pattern, lessonTitles).toLowerCase() + "”").join(" and ");
  line.append(words, " You now use " + names + " right in your own writing.");
  if (typeof Moments !== "undefined") Moments.big({ swipe: words, burst: words });
}

// Under "Next: fix the marked places", the next line of the day's to-do (todo-next.js), after a fresh check only:
// a past check opened from "Past writing" did not just happen.
function showTodoNext(heading) {
  let slot = document.getElementById("fw-todo-next");
  if (!slot) {
    slot = document.createElement("div");
    slot.id = "fw-todo-next";
    document.getElementById("next-step").after(slot);
  }
  slot.replaceChildren();
  slot.className = "";
  slot.hidden = true; // empty: no room taken until todoNext.show() fills it
  if (heading || typeof todoNext === "undefined") return;
  todoNext.show(slot, { from: "write" });
}

// When "Check my writing" is clicked: check the length, then ask the server to analyze the essay.
submitButton.addEventListener("click", async function () {
  const count = countWords(essayBox.value);
  const checkedText = essayBox.value; // the result marks this text, even if I type while I wait

  if (count < MIN_WORDS) {
    showMessage("Write something first, then press Check my writing.");
    return;
  }
  if (count > MAX_WORDS) {
    showMessage("This text has " + count + " words. The limit is " + MAX_WORDS + ", so cut " + (count - MAX_WORDS) + " words, then check again.");
    return;
  }

  // Turn the button off while we wait, so one click can't cost money twice. The button
  // itself says what is happening, and the bar under the writing shows the steps.
  submitButton.disabled = true;
  submitButton.textContent = "Checking your writing…";
  resultBox.hidden = true;
  document.getElementById("band-strip").hidden = true;
  showMessage("");
  waitBar.start();

  let response = null;
  let data = {};
  try {
    response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The mission the page showed (before-write.js), so the result can say how each goal went.
      body: JSON.stringify({ text: checkedText, mission: window.freeWriteMission || null }),
    });
    // The reply might not be JSON (for example if something broke in between).
    data = await response.json().catch(() => ({}));
  } catch (error) {
    console.error("Free write check: no answer from the server. Is it running (npm start)?", error);
  }

  waitBar.stop();
  submitButton.textContent = SUBMIT_LABEL;
  submitButton.disabled = budgetWatch.paused;

  if (response && response.ok && data.band) {
    showResult(data, checkedText);
    showResultInView();
    loadHistory(); // the new check is now in the history
  } else if (response) {
    // A reply without a band is as broken as an error status.
    console.error("Free write check failed:", response.status, data.error || "(no readable answer)");
    showMessage(failedCheckText(response.ok ? 500 : response.status, data.error), true);
  } else {
    showMessage(failedCheckText(0), true);
  }
});

// After a check the page brings the result into view by itself. On a wide screen the side panel
// scrolls so the result is at its top (the plan check, if I ran it, sits above the result) and
// the keyboard moves to the band, so a screen reader starts reading there. Under 1200px the
// result is below the writing card, so the page scrolls to the band strip above the paper (a
// jump instead of a glide when the system asks for less motion) and the strip takes the keyboard.
function showResultInView() {
  if (window.matchMedia("(max-width: 1199px)").matches) {
    const strip = document.getElementById("band-strip");
    strip.scrollIntoView({ block: "start", behavior: lessMotion() ? "auto" : "smooth" });
    strip.focus({ preventScroll: true });
    return;
  }
  // Only the panel scrolls (not the page), so the sticky panel keeps its place on the screen.
  const side = document.querySelector(".write-side");
  const top = side.scrollTop + document.getElementById("result").getBoundingClientRect().top - side.getBoundingClientRect().top;
  side.scrollTo({ top, behavior: lessMotion() ? "auto" : "smooth" });
  document.getElementById("band").focus({ preventScroll: true });
}

// ---- Quiet warnings (rule-based, no AI) ----
// Off by default. When on, underlines appear only after a 2-second typing pause.
const PAUSE_MS = 2000;
const warningsToggle = document.getElementById("warnings-toggle");
const backdrop = document.getElementById("backdrop");
const warningNotes = document.getElementById("warning-notes");
let pauseTimer = null;
let skippedRules = []; // rules the ledger says are Improving/Retired
let tipIssues = []; // the quick tips on screen now

// Blue underlines: weak words I already know a stronger C1 word for (Learn words, no AI).
// They are found again at once on every key (plain rules, no AI), so the underline shows as soon
// as I finish the word. upgradeText = the text they were found in.
let learnedUpgrades = [];
let upgradeSpans = [];
let upgradeText = null;

function findUpgrades(text) {
  upgradeText = text;
  upgradeSpans = findWeakWords(text, learnedUpgrades);
}

// Copies the text into the backdrop, wrapping marked spans in <mark>: the check's mistakes
// (class "bad", numbered like their notes) and the quick tips (no class). Both are found
// again in the text each time, so a mark follows its words while I type.
// Uses text nodes only, so the text can never run as code.
function drawBackdrop() {
  const text = essayBox.value;
  const own = [
    ...placeCheckMarks(text).map((m) => ({ start: m.start, end: m.end, n: m.n })),
    ...tipIssues,
  ];
  // A blue underline never covers a check mark or a quick tip.
  if (upgradeText !== text) findUpgrades(text);
  const caret = document.activeElement === essayBox ? essayBox.selectionStart : -1;
  const ups = finishedWords(upgradeSpans, text, caret)
    .filter((u) => !own.some((o) => u.start < o.end && o.start < u.end))
    .map((u) => ({ start: u.start, end: u.end, up: u }));
  const marks = [...own, ...ups].sort((a, b) => a.start - b.start);
  showChangedNotes();
  backdrop.replaceChildren();
  let position = 0;
  for (const issue of marks) {
    if (issue.start < position) continue; // skip overlaps
    backdrop.append(text.slice(position, issue.start));
    let mark;
    if (issue.up) {
      mark = makeUpgradeMark(text, issue.up);
    } else {
      mark = document.createElement("mark");
      mark.textContent = text.slice(issue.start, issue.end);
      if (issue.n) {
        mark.className = "bad";
        mark.dataset.n = issue.n;
      }
    }
    backdrop.append(mark);
    position = issue.end;
  }
  // The extra new line keeps the last line the same height as in the textarea.
  backdrop.append(text.slice(position) + "\n");
  backdrop.scrollTop = essayBox.scrollTop;
}

// One quiet line of text under the box, one entry per rule that fired.
function showNotes(issues) {
  const messages = [...new Set(issues.map((issue) => issue.message))];
  warningNotes.textContent = messages.length ? "Quick tip: " + messages.join(" ") : "";
}

async function loadSkippedRules() {
  try {
    const response = await fetch("/api/ledger");
    if (response.ok) skippedRules = rulesToSkip(await response.json());
  } catch {
    // No ledger? Then no rule is switched off.
  }
}

function runChecks() {
  tipIssues = warningsToggle.checked ? findWritingIssues(essayBox.value, skippedRules) : [];
  drawBackdrop();
  showNotes(tipIssues);
}

// Typing removes the quick tips at once (they would sit in the wrong place), then they come
// back after the pause. The check's marks are placed again at once.
function onTypingForWarnings() {
  clearTimeout(pauseTimer);
  tipIssues = [];
  drawBackdrop();
  showMarkNote(false);
  showNotes([]);
  if (warningsToggle.checked) pauseTimer = setTimeout(runChecks, PAUSE_MS);
}

essayBox.addEventListener("input", onTypingForWarnings);
setupUpgradeTip(essayBox, backdrop);
loadLearnedUpgrades().then((upgrades) => {
  learnedUpgrades = upgrades;
  upgradeText = null; // find them again in the text on screen
  drawBackdrop();
});
essayBox.addEventListener("scroll", function () {
  backdrop.scrollTop = essayBox.scrollTop;
});
// Clicking into marked words, or moving the caret with the keys, opens their note.
essayBox.addEventListener("click", () => showMarkNote());
essayBox.addEventListener("keyup", (event) => {
  if (event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End") showMarkNote();
});

warningsToggle.addEventListener("change", async function () {
  clearTimeout(pauseTimer);
  if (warningsToggle.checked) {
    await loadSkippedRules(); // fresh ledger every time you turn it on
    pauseTimer = setTimeout(runChecks, PAUSE_MS);
  } else {
    runChecks();
  }
});

// ---- The draft (saved in this browser, so a reload or a tap on the nav never loses it) ----
// One draft only, the latest, with no date: writing from yesterday still comes back.
// It stays after a check (the text belongs with its result); an empty box removes it.
// Storage can be blocked (private windows), so every read and write is in try/catch.
// Kept apart for each profile (profile-menu.js); AYB has no suffix.
const DRAFT_KEY = "betterwrite-freewrite-draft" + (window.profileKeySuffix ? window.profileKeySuffix() : "");
const DRAFT_PAUSE_MS = 500;
const draftNote = document.getElementById("draft-note");
let draftTimer = null;

function saveDraft() {
  clearTimeout(draftTimer);
  try {
    if (essayBox.value.trim()) localStorage.setItem(DRAFT_KEY, essayBox.value);
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // No storage: the page still works, the draft is just not kept.
  }
}

essayBox.addEventListener("input", function () {
  draftNote.hidden = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, DRAFT_PAUSE_MS);
});
// Leaving the page within the pause still saves the last words.
window.addEventListener("pagehide", saveDraft);

function restoreDraft() {
  let saved = null;
  try {
    saved = localStorage.getItem(DRAFT_KEY);
  } catch {
    return;
  }
  // Only into an empty box: never over text the browser already put back.
  if (!saved || essayBox.value) return;
  essayBox.value = saved;
  updateWordCount();
  draftNote.hidden = false;
}

restoreDraft();
// The browser may put text back in the box by itself (reload, back button), and then the
// draft above is skipped, so count what is really in the box. "pageshow" also covers a page
// that comes back from the back/forward cache or is restored after this script ran.
updateWordCount();
window.addEventListener("pageshow", updateWordCount);
drawBackdrop();

// ---- Your past writing (the Free write history) ----
// My past checks, newest first. "Open" puts that text back in the writing box with its saved
// marks and notes (no AI call). HISTORY_SHOWN rows first, then "Show all".
const HISTORY_SHOWN = 5;
const historyBox = document.getElementById("history");
const historyList = document.getElementById("history-list");
const historyMore = document.getElementById("history-more");
const historyStatus = document.getElementById("history-status");
let shownText = null; // the text of the result on screen (null = none yet)

// "14 Oct", or "14 Oct 2025" for another year.
function shortDate(iso) {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-GB", sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

function historyRow(check) {
  const li = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "history-row";
  const meta = document.createElement("span");
  meta.className = "history-meta";
  meta.textContent = shortDate(check.date) + " · " + check.band + " · " + check.words + (check.words === 1 ? " word" : " words") +
    " · " + check.notes + (check.notes === 1 ? " note" : " notes");
  const preview = document.createElement("span");
  preview.className = "history-preview";
  preview.textContent = check.preview;
  button.append(meta, preview);
  button.setAttribute("aria-label", "Open your writing from " + shortDate(check.date) + ": " + check.preview);
  button.addEventListener("click", () => openPastCheck(check.id));
  li.append(button);
  return li;
}

async function loadHistory() {
  let checks = [];
  try {
    const response = await fetch("/api/freewrite/history");
    if (!response.ok) return;
    checks = (await response.json()).checks || [];
  } catch {
    return; // no history today: the page still works
  }
  const openButton = document.getElementById("history-open");
  openButton.hidden = checks.length === 0;
  openButton.textContent = "Past writing · " + checks.length;
  historyList.replaceChildren(...checks.slice(0, HISTORY_SHOWN).map(historyRow));
  historyMore.hidden = checks.length <= HISTORY_SHOWN;
  historyMore.textContent = "Show all " + checks.length;
  historyMore.onclick = () => {
    historyList.replaceChildren(...checks.map(historyRow));
    historyMore.hidden = true;
  };
}

async function openPastCheck(id) {
  historyStatus.textContent = "Opening…";
  let check = null;
  try {
    const response = await fetch("/api/freewrite/history/" + id);
    if (response.ok) check = await response.json();
  } catch {
    // shown below
  }
  if (!check) {
    historyStatus.textContent = "That writing could not be opened just now. Try again in a moment.";
    return;
  }
  historyStatus.textContent = "";
  // Never lose writing silently: ask first when the box holds other text that is not the
  // text of the result on screen.
  const current = essayBox.value.trim();
  if (current && current !== check.text.trim() && current !== (shownText || "").trim()) {
    if (!confirm("Put this past writing in your writing box? The text in the box now will be replaced.")) return;
  }
  historyBox.hidePopover();
  essayBox.value = check.text;
  updateWordCount();
  saveDraft();
  showMessage("");
  showResult(check.result, check.text, "Your writing from " + shortDate(check.date));
  showResultInView();
}

loadHistory();
