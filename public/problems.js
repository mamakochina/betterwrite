// The private Problem log page: shows the 7 sections of GET /api/usage-report (what went wrong
// in my checks and where I get stuck), with a 7 / 30 / all days choice and a download of the
// same report as Markdown. Reading only: nothing here changes any result.
const statusLine = document.getElementById("pl-status");
const emptyBox = document.getElementById("pl-empty");
const sections = document.getElementById("pl-sections");
const downloadLink = document.getElementById("pl-download");
const rangeInputs = document.querySelectorAll('input[name="range"]');

const CHECK_NAMES = { task: "Today checks", free_write: "Free write", placement: "Placement", level_check: "Level checks" };

// Makes a small element with text. textContent keeps any HTML in the text inert.
function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined && text !== null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

// "14 Oct" (and the year when it is not this year).
function shortDate(iso) {
  const date = new Date(iso);
  const options = { day: "numeric", month: "short" };
  if (date.getFullYear() !== new Date().getFullYear()) options.year = "numeric";
  return date.toLocaleDateString("en-GB", options);
}

function seconds(ms) {
  return (ms / 1000).toFixed(1) + " s";
}

function plural(count, one, many) {
  return count + " " + (count === 1 ? one : many);
}

// One quiet sentence for a section with nothing in it.
function quiet(text) {
  return makeElement("p", text, "pl-quiet");
}

// A list of rows: the name on the left, the numbers on the right, an optional quiet line under.
function rowList(rows) {
  const list = makeElement("ul", "", "pl-list");
  for (const [name, numbers, detail] of rows) {
    const item = makeElement("li");
    const line = makeElement("div", "", "pl-row");
    line.append(makeElement("span", name, "pl-name"), makeElement("span", numbers, "pl-nums"));
    item.append(line);
    if (detail) item.append(makeElement("p", detail, "pl-detail"));
    list.append(item);
  }
  return list;
}

// A line like "My words: “People buys”" inside an entry.
function labelled(label, text) {
  const line = makeElement("p", "", "pl-line");
  line.append(makeElement("b", label + " "), document.createTextNode(text));
  return line;
}

function votes(helpful, notHelpful) {
  return helpful + " helpful, " + notHelpful + " not helpful";
}

function drawFeedback(box, feedback) {
  box.textContent = "";
  const places = feedback.places.filter((p) => p.helpful + p.notHelpful > 0);
  if (places.length === 0) {
    box.append(quiet("No votes yet. Use Helpful and Not helpful under the feedback on Today and Free write."));
    return;
  }
  box.append(rowList(places.map((p) => [p.label, votes(p.helpful, p.notHelpful)])));

  if (feedback.items.length > 0) {
    box.append(makeElement("h3", "Per checklist item on Today"));
    box.append(rowList(feedback.items.map((i) => [i.item, votes(i.helpful, i.notHelpful), i.skill])));
  }

  if (feedback.notHelpful.length > 0) {
    box.append(makeElement("h3", "Every “Not helpful”, newest first"));
    const list = makeElement("ul", "", "pl-entries");
    for (const n of feedback.notHelpful) {
      const item = makeElement("li", "", "pl-entry");
      item.append(makeElement("p", n.skill + " · " + n.item, "pl-entry-title"));
      item.append(makeElement("p", shortDate(n.createdAt) + " · " + n.place + (n.topic ? " · topic: " + n.topic : ""), "pl-detail"));
      if (n.myWords) item.append(labelled("My words:", "“" + n.myWords + "”"));
      if (n.coachSaid) item.append(labelled("The coach said:", n.coachSaid));
      if (n.howToFix) item.append(labelled("What to do:", n.howToFix));
      if (n.changedTo) item.append(labelled("C1 version:", "“" + n.changedTo + "”"));
      if (n.hintText) item.append(labelled("Hint " + n.rung + ":", n.hintText));
      item.append(labelled("Reason:", n.reasonText || "(none)"));
      if (n.note) item.append(labelled("Note:", n.note));
      list.append(item);
    }
    box.append(list);
  }
}

const HELP_NAMES = { example: "example", right_words: "right words", ask_yourself: "Ask yourself", hint: "hint", explain: "I don't understand", words: "words" };

function drawStuck(box, skills) {
  box.textContent = "";
  if (skills.length === 0) {
    box.append(quiet("No task checks yet."));
    return;
  }
  const list = makeElement("ul", "", "pl-entries");
  for (const s of skills) {
    const item = makeElement("li", "", "pl-entry");
    item.append(makeElement("p", s.skill, "pl-entry-title"));
    item.append(
      makeElement(
        "p",
        plural(s.started, "task", "tasks") + " · passed on try 1 / 2 / 3: " + s.passedTry1 + " / " + s.passedTry2 + " / " + s.passedTry3 +
          " · all 5 tries used: " + s.allTriesUsed + " · C1 version shown: " + s.revealed + " · hints: " + s.hints,
        "pl-detail"
      )
    );
    const opened = Object.entries(s.helpOpened || {}).map(([what, n]) => (HELP_NAMES[what] || what) + " " + n).join(", ");
    if (opened || s.medianFixMs !== null) {
      item.append(labelled("Help opened:", (opened || "none") + (s.medianFixMs !== null && s.medianFixMs !== undefined ? ". Median time to the next try: " + (s.medianFixMs / 60000).toFixed(1) + " min" : "")));
    }
    if (s.notYet.length > 0) {
      item.append(labelled("Not yet most often (of " + plural(s.checks, "check", "checks") + "):", s.notYet.map((n) => n.item + " " + n.count).join(", ")));
    }
    list.append(item);
  }
  box.append(list);
}

// A title with a count on the right, then the examples under it (mistakes, AI slips, errors).
function drawCounted(box, entries, empty, title, count, examples, extra) {
  box.textContent = "";
  if (entries.length === 0) {
    box.append(quiet(empty));
    return;
  }
  const list = makeElement("ul", "", "pl-entries");
  for (const entry of entries) {
    const item = makeElement("li", "", "pl-entry");
    const line = makeElement("div", "", "pl-row");
    line.append(makeElement("span", title(entry), "pl-entry-title"), makeElement("span", plural(count(entry), "time", "times"), "pl-nums"));
    item.append(line);
    for (const example of examples(entry)) item.append(makeElement("p", example, "pl-example"));
    if (extra) item.append(makeElement("p", extra(entry), "pl-detail"));
    list.append(item);
  }
  box.append(list);
}

function drawSpeed(box, speed) {
  box.textContent = "";
  if (speed.length === 0) {
    box.append(quiet("No timed checks yet."));
    return;
  }
  box.append(rowList(speed.map((s) => [CHECK_NAMES[s.kind] || s.kind, "average " + seconds(s.averageMs) + ", slowest " + seconds(s.slowestMs), plural(s.count, "check", "checks")])));
}

// 7. The to-do: how often there was a list, which lines get done or are left, and where lines were opened from.
function drawTodo(box, todo) {
  box.textContent = "";
  if (!todo || todo.lists === 0) {
    box.append(quiet("No to-do lists in this time."));
    return;
  }
  box.append(makeElement("p", "Lists on " + plural(todo.lists, "day", "days") + ", all done on " + todo.allDone + ". About " + todo.averageLines + " lines a list.", "pl-detail"));
  box.append(rowList(todo.kinds.map((k) => [k.label, "done " + k.done + " of " + k.onList, "opened " + k.opened + " · not today " + k.notToday + " · left " + k.left])));
  if (todo.openedFrom.length > 0) {
    box.append(makeElement("h3", "Opened from"));
    box.append(rowList(todo.openedFrom.map((f) => [f.label, String(f.count)])));
  }
}

// A failed load is news, not a mistake of mine: the soft blue panel, with a way to try again.
function showLoadError() {
  statusLine.textContent = "";
  statusLine.className = "pl-error";
  statusLine.append(makeElement("span", "Could not load the problem log just now. Wait a moment, then try again.", "message-text"));
  const retry = makeElement("button", "Try again", "secondary");
  retry.type = "button";
  retry.addEventListener("click", () => load());
  statusLine.append(retry);
}

function chosenDays() {
  const checked = document.querySelector('input[name="range"]:checked');
  return checked ? checked.value : "30";
}

async function load() {
  const days = chosenDays();
  downloadLink.href = "/api/usage-report?days=" + days + "&format=md";
  statusLine.className = "";
  statusLine.textContent = "Loading the problem log…";
  emptyBox.hidden = true;
  sections.hidden = true;
  try {
    const response = await fetch("/api/usage-report?days=" + days);
    if (response.status === 403) {
      statusLine.textContent = "The problem log is for the owner only.";
      return;
    }
    if (!response.ok) throw new Error("status " + response.status);
    const report = await response.json();
    if (days !== chosenDays()) return; // I picked another range meanwhile: that load will draw
    statusLine.textContent = "";
    if (report.rowCount === 0) {
      emptyBox.hidden = false;
      return;
    }
    statusLine.textContent = (report.since ? "From " + shortDate(report.since) : "All time") + ": " + plural(report.rowCount, "log row", "log rows") + ".";
    drawFeedback(document.getElementById("pl-feedback"), report.feedback);
    drawStuck(document.getElementById("pl-stuck"), report.stuck);
    drawCounted(document.getElementById("pl-mistakes"), report.mistakes, "No mistakes saved yet.", (m) => m.pattern, (m) => m.count, (m) => m.examples.map((e) => "“" + e + "”"));
    drawCounted(document.getElementById("pl-slips"), report.slips, "No AI slips caught.", (s) => s.label, (s) => s.count, (s) => s.examples);
    drawCounted(
      document.getElementById("pl-errors"),
      report.errors,
      "No errors.",
      (e) => e.route + (e.status ? " (" + e.status + ")" : ""),
      (e) => e.count,
      (e) => [e.message],
      (e) => "Latest: " + shortDate(e.latest)
    );
    drawSpeed(document.getElementById("pl-speed"), report.speed);
    drawTodo(document.getElementById("pl-todo"), report.todo);
    sections.hidden = false;
  } catch (error) {
    if (days === chosenDays()) showLoadError();
  }
}

for (const input of rangeInputs) input.addEventListener("change", load);
load();
