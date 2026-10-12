// The Word bank page: my saved phrases (meaning, example, status, and my own sentences that
// used them; Owned phrases at the bottom), then the core list to save from.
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

// One line under a phrase that says what moves it on.
function statusLine(entry) {
  if (entry.status === "owned") return "Yours: used correctly on " + OWNED_DAYS + " different days.";
  if (entry.status === "tried") return "Used correctly on " + entry.correctDays + " of " + OWNED_DAYS + " days. Use it again on another day to own it.";
  return "Not used yet. Try it in your next task.";
}

// One of my phrases.
function drawEntry(entry) {
  const row = make("li", "bank-row");
  const head = make("div", "bank-head");
  head.append(make("span", "bank-phrase", entry.phrase), make("span", "status-pill " + entry.status, STATUS_NAMES[entry.status]));
  row.append(head);
  if (entry.meaning) row.append(make("p", "", entry.meaning));
  if (entry.example) row.append(make("p", "bank-example", entry.example));
  row.append(make("p", "small", "From: " + entry.from + ". " + statusLine(entry)));

  if (entry.uses.length > 0) {
    const uses = make("ul", "bank-uses");
    uses.setAttribute("aria-label", "Your sentences with " + entry.phrase);
    for (const use of entry.uses) {
      const li = make("li");
      // The mark is about the phrase only: the rest of the sentence may still have mistakes,
      // so it never says the whole sentence is correct.
      li.append(
        make("span", "use-mark " + (use.correct ? "ok" : "notyet"), use.correct ? "✓ Phrase used well" : "Phrase not right yet"),
        drawSentence(use.sentence, use.marks || []),
      );
      uses.append(li);
    }
    row.append(uses);
  }
  return row;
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

function drawMine(data) {
  const list = el("mine");
  list.textContent = "";
  data.mine.forEach((entry) => list.append(drawEntry(entry)));
  el("mine-empty").hidden = data.mine.length > 0;
  const counts = el("counts");
  counts.hidden = data.mine.length === 0;
  counts.textContent = data.counts.saved + " saved, " + data.counts.tried + " tried, " + data.counts.owned + " owned";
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
    el("page-message").textContent = error.message + " Check that the server is running (npm start), then reload.";
    el("page-message").hidden = false;
    return;
  }
  savedPhrases.clear();
  data.mine.forEach((entry) => savedPhrases.add(phraseKey(entry.phrase)));
  drawMine(data);
  drawCore(data);
}

load();
