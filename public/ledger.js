// The ledger page: one card per mistake pattern from /api/ledger, the one to work on first at
// the top. Each card says in plain words how often I made the mistake and when, shows my own
// sentences, and offers the lesson and quiz (practice.js) while the pattern is still Learning.
// The backup (export and import) is on the Settings page (backup.js).
const patternsBox = document.getElementById("patterns");
const emptyNote = document.getElementById("empty");
const countsLine = document.getElementById("ledger-counts");
const message = document.getElementById("message");

// What each status is called on the card. The statuses themselves come from ledger.js.
// The order of the cards (workOnFirst), OTHER and patternTitle() are in ledger-order.js.
const STATUS_NAMES = { Learning: "Still learning", Improving: "Improving", Retired: "Retired" };

function showMessage(text, kind) {
  message.textContent = text;
  message.className = kind || "";
}

// A failed load: one calm sentence on what to do, and a button to try again.
function showLoadError() {
  message.textContent = "";
  message.className = "warning";
  message.append(makeElement("span", "Could not load the ledger just now. Wait a moment, then try again.", "message-text"));
  const retry = makeElement("button", "Try again", "secondary");
  retry.type = "button";
  retry.addEventListener("click", () => {
    showMessage("", "");
    loadLedger();
  });
  message.append(retry);
}

// Makes a small element with text. textContent keeps any HTML in the text inert.
function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

// "12 Oct", or "12 Oct 2025" for another year. The spaces do not break, so a date stays on one line.
function shortDate(iso) {
  const date = new Date(iso);
  const options = { day: "numeric", month: "short" };
  if (date.getFullYear() !== new Date().getFullYear()) options.year = "numeric";
  return date.toLocaleDateString("en-GB", options).replaceAll(" ", " ");
}

// What the status means for me, in plain words. Still learning needs no extra line.
const STATUS_NOTES = {
  Improving: "Getting better. Keep using it right in your own writing.",
  Retired: "You now use it right in your own writing.",
};

// Filter tabs with the real counts: All, Still learning, Improving, Retired (a tab with 0 is hidden).
// Picking one hides the cards of the other statuses (the `hidden` attribute, no URL state).
function showCounts(rows) {
  countsLine.textContent = "";
  countsLine.hidden = rows.length === 0;
  if (rows.length === 0) return;
  const items = [{ key: "all", label: "All", count: rows.length }];
  STATUS_ORDER.forEach((status) => {
    items.push({ key: status, label: STATUS_NAMES[status], count: rows.filter((row) => row.status === status).length });
  });
  countsLine.append(makeTabs("Filter by status", items, (key) => {
    patternsBox.querySelectorAll(".ledger-card").forEach((card) => {
      card.hidden = key !== "all" && card.dataset.status !== key;
    });
  }));
}

function times(n) {
  return n === 1 ? "once" : n === 2 ? "twice" : n + " times";
}

// One plain sentence instead of "Errors | Opportunities | Last seen".
function summaryLine(row) {
  let text = row.pattern === OTHER ? "Slips that fit no group: " + times(row.errors) : "You made this mistake " + times(row.errors);
  text += ", last on " + shortDate(row.lastSeen) + ".";
  if (row.correct > 0) text += " You also got it right " + times(row.correct) + ".";
  if (row.avoided > 0) text += " You found a way around it " + times(row.avoided) + ".";
  return text;
}

// One of my sentences. With a mark ({ start, end, fix } from the server), only the wrong
// words are highlighted; without one (older mistakes) the sentence is shown as it is. When the
// right words (fix) are known, the marked words are a button: it opens the sentence again with
// the right words in place, marked in green.
function drawSentence(sentence, mark) {
  const line = document.createElement("li");
  if (!mark || mark.start < 0 || mark.end > sentence.length || mark.start >= mark.end) {
    line.textContent = sentence;
    return line;
  }
  const before = sentence.slice(0, mark.start);
  const wrong = sentence.slice(mark.start, mark.end);
  const after = sentence.slice(mark.end);
  if (!mark.fix) {
    line.append(before, makeElement("mark", wrong), after);
    return line;
  }
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ledger-wrong";
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", wrong + ": show the right words");
  button.append(makeElement("mark", wrong));
  const right = makeElement("p", "", "ledger-right");
  right.hidden = true;
  right.append(makeElement("span", "Right: ", "ledger-right-label"), before, makeElement("mark", mark.fix), after);
  button.addEventListener("click", () => {
    right.hidden = !right.hidden;
    button.setAttribute("aria-expanded", String(!right.hidden));
  });
  line.append(before, button, after, right);
  return line;
}

// A labelled list of my sentences (nothing when there are none). marks has one entry per
// sentence, in the same order.
function addExamples(card, sentences, marks, label, kind, counts = []) {
  if (sentences.length === 0) return;
  if (label) card.append(makeElement("p", label, "ledger-label"));
  if (marks.some((mark) => mark && mark.fix)) card.append(makeElement("p", "Tap the underlined words to see the right ones.", "ledger-tap-note"));
  const list = document.createElement("ul");
  list.className = "ledger-examples " + kind;
  sentences.forEach((sentence, i) => {
    const line = drawSentence(sentence, marks[i]);
    // The same sentence checked again and again is listed once, so say how many times it counted.
    if (counts[i] > 1) line.append(makeElement("span", "Found in " + counts[i] + " checks", "ledger-repeat"));
    list.append(line);
  });
  card.append(list);
}

// The newest-first slips and the sentences where I got it right go into `body`.
function addSlips(body, row, { all }) {
  // The examples can include a sentence where I got it right: those are listed apart, in
  // green, so a correct sentence is never shown as a mistake.
  const flags = row.exampleIsMistake || row.examples.map(() => true);
  const marks = row.exampleMarks || row.examples.map(() => null);
  const counts = row.exampleCounts || row.examples.map(() => 1);
  let mistakes = row.examples.filter((_, i) => flags[i]);
  let mistakeMarks = marks.filter((_, i) => flags[i]);
  let mistakeCounts = counts.filter((_, i) => flags[i]);
  const rights = row.examples.filter((_, i) => !flags[i]);
  if (!all) {
    // The "work on this first" card shows only the newest slip.
    mistakes = mistakes.slice(0, 1);
    mistakeMarks = mistakeMarks.slice(0, 1);
    mistakeCounts = mistakeCounts.slice(0, 1);
  }
  addExamples(body, mistakes, mistakeMarks, all ? (mistakes.length === 1 ? "Where it happened" : "Where it happened (newest first)") : "", "", mistakeCounts);
  if (all) addExamples(body, rights, [], "Where you got it right", "right");
}

// "6 times · 14 Oct" (for the first card: "6 times · last on 14 Oct").
function metaLine(row, long) {
  return times(row.errors) + " · " + (long ? "last on " : "") + shortDate(row.lastSeen);
}

function showLedger(rows, lessons) {
  patternsBox.textContent = "";
  emptyNote.hidden = rows.length > 0;
  showCounts(rows);
  const first = firstToWorkOn(rows);

  [...rows].sort(workOnFirst).forEach((row, index) => {
    const card = document.createElement("section");
    card.className = "pattern ledger-card" + (row.pattern === OTHER ? " other" : "") + (row === first ? " first" : "");
    card.dataset.status = row.status;
    card.setAttribute("aria-labelledby", "ledger-title-" + index);

    const title = makeElement("h3", "");
    title.id = "ledger-title-" + index;
    const status = makeElement("span", STATUS_NAMES[row.status] || row.status, "status " + row.status.toLowerCase());

    if (row === first) {
      // The one to work on first: open and larger, the title marked with the highlighter.
      const head = makeElement("div", "", "ledger-head");
      const titles = makeElement("div", "");
      titles.append(makeElement("p", "Work on this first", "ledger-first"));
      title.append(makeElement("span", patternTitle(row.pattern, lessons)));
      titles.append(title);
      head.append(titles, status);
      card.append(head, makeElement("p", metaLine(row, true), "ledger-meta"));
      addSlips(card, row, { all: false });
      if (row.status === "Learning") addPractice(card, row.pattern);
      patternsBox.appendChild(card);
      return;
    }

    // Every other pattern is a short row that opens.
    const details = document.createElement("details");
    details.className = "row";
    const summary = document.createElement("summary");
    title.textContent = patternTitle(row.pattern, lessons);
    summary.append(title, status, makeElement("span", metaLine(row, false), "ledger-meta"));
    const body = makeElement("div", "", "ledger-body");
    body.append(makeElement("p", summaryLine(row), "ledger-summary"));
    if (STATUS_NOTES[row.status] && row.pattern !== OTHER) body.append(makeElement("p", STATUS_NOTES[row.status], "ledger-status-note"));
    addSlips(body, row, { all: true });
    if (row.pattern === OTHER) {
      body.append(makeElement("p", "These slips fit none of the groups above, so there is no lesson for them. The feedback on each check explains them.", "ledger-note"));
    } else if (row.status === "Learning") {
      // Only patterns that are still Learning offer the lesson and quiz.
      addPractice(body, row.pattern);
    }
    details.append(summary, body);
    card.append(details);
    patternsBox.appendChild(card);
  });
}

async function loadLedger() {
  let rows;
  try {
    const response = await fetch("/api/ledger");
    if (!response.ok) throw new Error("bad status");
    rows = await response.json();
  } catch (error) {
    showLoadError();
    return;
  }
  // The lesson titles name the patterns in plain words. Without them the cards still show.
  const lessons = await loadLessons().catch(() => null);
  showLedger(rows, lessons);
}

loadLedger();
