// The ledger page: one card per mistake pattern from /api/ledger, the one to work on first at
// the top. Each card says in plain words how often I made the mistake and when, shows my own
// sentences, and offers the lesson and quiz (practice.js) while the pattern is still Learning.
// The backup (export and import) is on the Settings page (backup.js).
const patternsBox = document.getElementById("patterns");
const emptyNote = document.getElementById("empty");
const message = document.getElementById("message");

// What each status is called on the card. The statuses themselves come from ledger.js.
const STATUS_NAMES = { Learning: "Still learning", Improving: "Improving", Retired: "Retired" };
// Work on first: Learning, then Improving, then Retired.
const STATUS_ORDER = ["Learning", "Improving", "Retired"];
// "other" is every mistake that fits no group, so it has no lesson and always goes last.
const OTHER = "other";

function showMessage(text, kind) {
  message.textContent = text;
  message.className = kind || "";
}

// Makes a small element with text. textContent keeps any HTML in the text inert.
function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

// "12 Oct", or "12 Oct 2025" for another year.
function shortDate(iso) {
  const date = new Date(iso);
  const options = { day: "numeric", month: "short" };
  if (date.getFullYear() !== new Date().getFullYear()) options.year = "numeric";
  return date.toLocaleDateString("en-GB", options);
}

function times(n) {
  return n === 1 ? "once" : n === 2 ? "twice" : n + " times";
}

// The card's title: the plain lesson title ("fixed prepositions" -> "Fixed prepositions"),
// or the tag in words when there is no lesson.
function patternTitle(pattern, lessons) {
  if (pattern === OTHER) return "Other mistakes";
  const title = (lessons && lessons[pattern] && lessons[pattern].title) || pattern.replaceAll("_", " ");
  return title.charAt(0).toUpperCase() + title.slice(1);
}

// One plain sentence instead of "Errors | Opportunities | Last seen".
function summaryLine(row) {
  let text = row.pattern === OTHER ? "Mistakes that fit no group: " + times(row.errors) : "You made this mistake " + times(row.errors);
  text += ", last on " + shortDate(row.lastSeen) + ".";
  if (row.correct > 0) text += " You also got it right " + times(row.correct) + ".";
  if (row.avoided > 0) text += " You found a way around it " + times(row.avoided) + ".";
  return text;
}

// The pattern to work on first comes first: by status, then the most mistakes, then the most
// recent. "Other" always goes last.
function workOnFirst(a, b) {
  if ((a.pattern === OTHER) !== (b.pattern === OTHER)) return a.pattern === OTHER ? 1 : -1;
  const status = STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status);
  if (status !== 0) return status;
  if (a.errors !== b.errors) return b.errors - a.errors;
  return a.lastSeen < b.lastSeen ? 1 : a.lastSeen > b.lastSeen ? -1 : 0;
}

// A labelled list of my sentences (nothing when there are none).
function addExamples(card, sentences, label, kind) {
  if (sentences.length === 0) return;
  card.append(makeElement("p", label, "ledger-label"));
  const list = document.createElement("ul");
  list.className = "ledger-examples " + kind;
  for (const sentence of sentences) list.append(makeElement("li", sentence));
  card.append(list);
}

function showLedger(rows, lessons) {
  patternsBox.textContent = "";
  emptyNote.hidden = rows.length > 0;

  [...rows].sort(workOnFirst).forEach((row, index) => {
    const card = document.createElement("section");
    card.className = "pattern ledger-card" + (row.pattern === OTHER ? " other" : "");

    const head = makeElement("div", "", "ledger-head");
    const titles = makeElement("div", "");
    if (index === 0 && row.pattern !== OTHER && row.status !== "Retired") titles.append(makeElement("p", "Work on this first", "ledger-first"));
    titles.append(makeElement("h3", patternTitle(row.pattern, lessons)));
    head.append(titles, makeElement("span", STATUS_NAMES[row.status] || row.status, "status " + row.status.toLowerCase()));
    card.append(head);

    card.append(makeElement("p", summaryLine(row), "ledger-summary"));

    // The examples can include a sentence where I got it right: those are listed apart, in
    // green, so a correct sentence is never shown as a mistake.
    const flags = row.exampleIsMistake || row.examples.map(() => true);
    const mistakes = row.examples.filter((_, i) => flags[i]);
    const rights = row.examples.filter((_, i) => !flags[i]);
    addExamples(card, mistakes, mistakes.length === 1 ? "Where it happened" : "Where it happened (newest first)", "");
    addExamples(card, rights, "Where you got it right", "right");

    if (row.pattern === OTHER) {
      card.append(makeElement("p", "These mistakes do not fit one group, so there is no lesson for them. The feedback on each check explains them.", "ledger-note"));
    } else if (row.status === "Learning") {
      // Only patterns that are still Learning offer the lesson and quiz.
      addPractice(card, row.pattern);
    }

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
    showMessage("Could not load the ledger. Is the server running?", "warning");
    return;
  }
  // The lesson titles name the patterns in plain words. Without them the cards still show.
  const lessons = await loadLessons().catch(() => null);
  showLedger(rows, lessons);
}

loadLedger();
