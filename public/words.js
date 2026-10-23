// The Word bank page, in two parts chosen with a switch at the top: "My phrases" (each a folded
// row: phrase, meaning, two dots and status; opened: example, "Goes with" (a Learn list word's
// usual partner phrases), status line, where from, my own
// sentences; Owned phrases last; filter tabs All / Saved / Tried / Owned) and "Phrases to learn"
// (the core list to save from).
// The server decides every status (word-bank.js); this file only draws what GET /api/words sends.
// My sentences are always added as plain text, never as HTML.

const el = (id) => document.getElementById(id);

const STATUS_NAMES = { saved: "Saved", tried: "Tried", owned: "Owned" };
const OWNED_DAYS = 2; // shown in the "used correctly on 1 of 2 days" line (the rule is on the server)

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// One line next to the progress dots that says what moves a phrase on.
function statusLine(entry) {
  if (entry.status === "owned") return "Yours: used correctly on " + OWNED_DAYS + " different days.";
  if (entry.status === "tried") return "Used correctly on " + entry.correctDays + " of " + OWNED_DAYS + " days. Use it again on another day to own it.";
  return "Not used yet. Try it in your next task.";
}

// Two small dots, one for each day of correct use that is needed (violet; green once owned).
// The words next to them say the same, so the dots are only a quick look.
function drawPips(entry) {
  const done = entry.status === "owned" ? OWNED_DAYS : Math.min(entry.correctDays, OWNED_DAYS);
  const pips = make("span", "pips");
  pips.setAttribute("aria-hidden", "true");
  for (let i = 0; i < OWNED_DAYS; i++) pips.append(make("span", i < done ? "pip on" : "pip"));
  return pips;
}

// How many of my sentences show before "Show all N sentences".
const SENTENCES_SHOWN = 2;

// What is picked now: the part of the page and the status filter (kept when the page redraws).
let part = "mine";
let filter = "all";

// One of my phrases: a folded row. Closed it shows the phrase, the meaning, the two dots and the status.
function drawEntry(entry) {
  const item = make("li", "bank-item");
  item.dataset.status = entry.status;
  const row = make("details", "row bank-row " + entry.status);
  const head = make("summary");
  const title = make("h3", "bank-phrase");
  title.append(make("span", "", entry.phrase));
  head.append(title, drawPips(entry), make("span", "status-pill " + entry.status, STATUS_NAMES[entry.status]));
  if (entry.meaning) head.append(make("span", "bank-meaning", entry.meaning));
  row.append(head);

  const body = make("div", "bank-body");
  if (entry.example) body.append(make("p", "bank-example", entry.example));
  // "Goes with": the phrases a Learn list word is normally used in (the server sends `partners` only
  // for a word of the Learn list that has some), so the word is learned with its usual partners.
  if (Array.isArray(entry.partners) && entry.partners.length > 0) {
    const goes = make("p", "bank-partners");
    goes.append(make("span", "goes-label", "Goes with: "));
    entry.partners.forEach((partner, i) => {
      if (i > 0) goes.append(" · ");
      goes.append(make("span", "goes-phrase", partner)); // each phrase stays in one piece when it fits a line
    });
    body.append(goes);
  }
  body.append(make("p", "bank-progress", statusLine(entry)));
  body.append(make("p", "bank-from", entry.upgradeFrom || entry.source === "learn" ? entry.from : "From: " + entry.from));
  if (entry.learn) {
    // Where the word stands in the Learn games, in the same words as on the Learn page.
    const learnLine = make("p", "bank-learn");
    learnLine.append("In Learn: ", journeyTag(entry.learn.journey, entry.learn.correctDays));
    body.append(learnLine);
  }

  if (entry.uses.length > 0) {
    const uses = make("ul", "bank-uses");
    uses.setAttribute("aria-label", "Your sentences with " + entry.phrase);
    entry.uses.forEach((use, i) => {
      const li = make("li");
      // The mark is about the phrase only: the rest of the sentence may still have mistakes,
      // so it never says the whole sentence is correct.
      li.append(
        make("span", "use-mark " + (use.correct ? "ok" : "notyet"), use.correct ? "✓ Phrase used well" : "Phrase not right yet"),
        drawSentence(use.sentence, use.marks || []),
      );
      li.hidden = i >= SENTENCES_SHOWN;
      uses.append(li);
    });
    body.append(make("p", "bank-uses-title", "Your sentences"), uses);
    if (entry.uses.length > SENTENCES_SHOWN) {
      const more = make("button", "quiet bank-more", "Show all " + entry.uses.length + " sentences");
      more.type = "button";
      more.setAttribute("aria-expanded", "false");
      more.addEventListener("click", () => {
        const open = more.getAttribute("aria-expanded") !== "true";
        uses.querySelectorAll("li").forEach((li, i) => (li.hidden = !open && i >= SENTENCES_SHOWN));
        more.setAttribute("aria-expanded", String(open));
        more.textContent = open ? "Show fewer sentences" : "Show all " + entry.uses.length + " sentences";
      });
      body.append(more);
    }
  }
  row.append(body);
  item.append(row);
  return item;
}

// One of my sentences, with only the phrase highlighted. marks = [{ start, end }] from the
// server (phraseSpans() in word-bank.js); with no marks the sentence is shown as it is.
function drawSentence(sentence, marks) {
  const line = make("span", "use-sentence");
  let at = 0;
  for (const mark of marks) {
    if (mark.start < at || mark.end > sentence.length) continue;
    line.append(sentence.slice(at, mark.start), make("mark", "", sentence.slice(mark.start, mark.end)));
    at = mark.end;
  }
  line.append(sentence.slice(at));
  return line;
}

// Picks one tab in a bar made by makeTabs (used to keep the pick when the page redraws).
function pressTab(bar, key) {
  bar.querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.key === key)));
}

// Shows only the phrases with the picked status. "All" shows everything, with the Owned label.
function applyFilter() {
  document.querySelectorAll("#mine > li").forEach((li) => {
    li.hidden = filter !== "all" && (li.classList.contains("bank-divider") || li.dataset.status !== filter);
  });
}

// Filter tabs with the real counts: All, Saved, Tried, Owned (a tab with 0 is hidden).
function drawCounts(data) {
  const counts = el("counts");
  counts.hidden = data.mine.length === 0;
  counts.textContent = "";
  if (data.mine.length === 0) return;
  const items = [{ key: "all", label: "All", count: data.mine.length }];
  ["saved", "tried", "owned"].forEach((status) => items.push({ key: status, label: STATUS_NAMES[status], count: data.counts[status] }));
  if (!items.some((item) => item.key === filter && item.count > 0)) filter = "all";
  const bar = makeTabs("Filter by status", items, (key) => {
    filter = key;
    applyFilter();
  });
  pressTab(bar, filter);
  counts.append(bar);
}

// The switch at the top: "My phrases" and "Phrases to learn", each with its real count.
// (A count of 0 is passed as text, because makeTabs leaves out a tab whose count is the number 0.)
function drawSwitch(data) {
  const box = el("part-switch");
  box.textContent = "";
  const learnCount = data.core.reduce((sum, group) => sum + group.items.length, 0);
  const bar = makeTabs("Choose a part of the word bank", [
    { key: "mine", label: "My phrases", count: String(data.mine.length) },
    { key: "learn", label: "Phrases to learn", count: String(learnCount) },
  ], (key) => {
    part = key;
    showPart();
  });
  pressTab(bar, part);
  bar.classList.add("part-switch");
  box.append(bar);
  box.hidden = false;
}

function showPart() {
  el("mine-section").hidden = part !== "mine";
  el("core-section").hidden = part !== "learn";
}

function drawMine(data) {
  const list = el("mine");
  list.textContent = "";
  // Owned phrases are last (the server sorts them); a thin label tells where they start.
  const someToOwn = data.mine.some((entry) => entry.status !== "owned");
  let labelled = false;
  for (const entry of data.mine) {
    if (entry.status === "owned" && someToOwn && !labelled) {
      const divider = make("li", "bank-divider", "Owned");
      divider.setAttribute("aria-hidden", "true");
      list.append(divider);
      labelled = true;
    }
    list.append(drawEntry(entry));
  }
  el("mine-empty").hidden = data.mine.length > 0;
  drawCounts(data);
  applyFilter();
  drawSwitch(data);
  showPart();
}

// The core list: one folded section per group, each phrase with its save chip, meaning and example.
function drawCore(data) {
  const box = el("core");
  box.textContent = "";
  for (const group of data.core) {
    const section = make("div", "core-group");
    const details = make("details", "more");
    const savedCount = group.items.filter((i) => i.saved).length;
    details.append(make("summary", "", group.name + " (" + savedCount + " of " + group.items.length + " saved)"));
    const list = make("ul", "core-list");
    for (const item of group.items) {
      const li = make("li");
      li.append(
        saveChip(item.phrase, { source: "core", id: item.id }, el("core-status"), refresh),
        make("p", "meaning", item.meaning),
        make("p", "example", item.example),
      );
      list.append(li);
    }
    details.append(list);
    section.append(details);
    box.append(section);
  }
}

async function getBank() {
  const response = await fetch("/api/words");
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error((data && data.error) || "Could not load your word bank.");
  return data;
}

// After a save from the core list: redraw my phrases and the group counts (open groups stay open).
async function refresh() {
  try {
    const data = await getBank();
    drawMine(data);
    document.querySelectorAll(".core-group summary").forEach((summary, i) => {
      const group = data.core[i];
      summary.textContent = group.name + " (" + group.items.filter((item) => item.saved).length + " of " + group.items.length + " saved)";
    });
  } catch (error) {
    el("core-status").textContent = error.message;
  }
}

async function load() {
  let data;
  try {
    data = await getBank();
  } catch (error) {
    // Nothing to show without the data, so the empty sections go; my phrases are safe on the server.
    document.querySelectorAll("main.page > section").forEach((section) => (section.hidden = true));
    el("page-message").textContent = error.message + " Your saved phrases are safe. Reload the page to try again.";
    el("page-message").hidden = false;
    return;
  }
  applyLevel(data.level); // "Core B2 phrases" on the B2 list
  savedPhrases.clear();
  data.mine.forEach((entry) => savedPhrases.add(phraseKey(entry.phrase)));
  drawMine(data);
  drawCore(data);
}

load();
