// The Today page: one skill, one task, my writing, and the check with its evidence.
// The server decides everything that counts (which skill, which topic, pass or not yet);
// this file only draws it and sends my writing. My text is always added as plain text,
// never as HTML.

const el = (id) => document.getElementById(id);
const draft = el("draft");
const annotated = el("annotated");
const verdictBox = el("verdict");
const message = el("message");

// What each stage asks me to write, for the button and the placeholder.
const PIECE = { 1: "sentence", 2: "sentences", 3: "paragraph", 4: "paragraph", 5: "essay" };
const ACCURACY_ID = "accuracy";

// The state of the page. "page" is what GET /api/today sent.
let page = null;
let topic = "";
let taskId = null; // set after the first check: the topic is then locked

// ---- Small helpers ----

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function countWords(text) {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

// "missing_article" -> "Missing article"
function patternName(id) {
  const words = id.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function showMessage(text) {
  message.textContent = text || "";
}

// Sends JSON and returns the answer. Throws an Error with a message to show.
async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the server. Check that it is running (npm start), then try again.");
  }
  const data = await response.json().catch(() => null);
  if (!data) throw new Error("The server sent an answer the page could not read. Restart it (npm start) and try again.");
  if (!response.ok) throw new Error(data.error || "That did not work. Try again.");
  return data;
}

// Where a quote sits in a text: [start, end], or null. Exact first; then the same words
// with any spaces or line breaks between them (the server's check ignores those too).
function findSpan(text, quote) {
  if (!quote || !quote.trim()) return null;
  const at = text.indexOf(quote);
  if (at !== -1) return [at, at + quote.length];
  const pattern = quote.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  const match = new RegExp(pattern).exec(text);
  return match ? [match.index, match.index + match[0].length] : null;
}

// Fills a node with text, wrapping each span in a <mark>.
// spans = [{ start, end, className, keys }], sorted and not overlapping.
function fillMarked(node, text, spans) {
  node.textContent = "";
  let at = 0;
  for (const span of spans) {
    node.append(text.slice(at, span.start));
    const mark = make("mark", span.className, text.slice(span.start, span.end));
    if (span.keys) mark.dataset.k = span.keys.join(" ");
    node.append(mark);
    at = span.end;
  }
  node.append(text.slice(at));
}

// ---- The ladder in the header ----

function drawLadder() {
  const box = el("ladder");
  box.textContent = "";
  const onScreen = page.skill ? page.skill.id : null;
  const stage = page.stage ? page.stage : page.ladder[page.ladder.length - 1];

  const where = make("span");
  where.append(make("b", "", "C1"), " " + stage.name + " stage");
  const ticks = make("div", "ticks");
  ticks.setAttribute("aria-hidden", "true");
  for (const s of page.ladder) {
    const group = make("div", "stage");
    for (const skill of s.skills) {
      const tick = make("i", "tick");
      if (skill.id === onScreen) tick.classList.add("now");
      else if (skill.passed) tick.classList.add("done");
      group.append(tick);
    }
    ticks.append(group);
  }
  box.append(where, ticks);

  const passed = page.ladder.flatMap((s) => s.skills).filter((s) => s.passed).length;
  if (page.skill) {
    box.append(make("span", "", "Skill " + page.position + " of " + page.totalSkills));
    box.setAttribute("aria-label", "C1 ladder: " + stage.name + " stage, skill " + page.position + " of " + page.totalSkills + ", " + passed + " passed");
  } else {
    box.setAttribute("aria-label", "C1 ladder: " + passed + " of " + page.totalSkills + " skills passed");
  }
  box.hidden = false;
}

// ---- The skill card ----

function drawSkill() {
  const skill = page.skill;
  el("kicker").textContent = page.kind === "review" ? "Review on a new topic" : "Today's skill";
  el("skill-title").textContent = skill.title;
  el("skill-cando").textContent = skill.canDo;

  // The model's key words are highlighted (first place each one appears).
  const text = skill.model.text;
  const spans = skill.model.highlight
    .map((phrase) => findSpan(text, phrase))
    .filter(Boolean)
    .sort((a, b) => a[0] - b[0])
    .filter((span, i, all) => i === 0 || span[0] >= all[i - 1][1])
    .map(([start, end]) => ({ start, end }));
  fillMarked(el("model"), text, spans);
  el("model-topic").textContent = "Model on another topic: " + skill.model.topic;
  el("tip").textContent = skill.tip;

  const phrases = el("phrases");
  phrases.textContent = "";
  for (const phrase of skill.usefulLanguage) phrases.append(make("li", "", phrase));
}

// After a check the card folds to its title, with a link to open it again.
function foldSkill(folded) {
  el("skill").classList.toggle("compact", folded);
  const more = el("skill-more");
  more.hidden = !folded;
  more.open = false;
}

el("skill-more").addEventListener("toggle", () => {
  el("skill").classList.toggle("compact", !el("skill-more").open);
});

// ---- The task and the topic ----

function drawTask(taskText) {
  const task = el("task");
  const span = findSpan(taskText, topic);
  task.textContent = "";
  if (span) {
    task.append(taskText.slice(0, span[0]), make("em", "", taskText.slice(span[0], span[1])), taskText.slice(span[1]));
  } else {
    task.textContent = taskText;
  }
  // Once I have checked my writing, the topic is locked.
  el("topic-row").hidden = taskId !== null;
  if (taskId !== null) closeOwnTopic();
}

function closeOwnTopic() {
  el("own").hidden = true;
  el("own-open").setAttribute("aria-expanded", "false");
}

async function changeTopic(body) {
  showMessage("");
  try {
    const data = await api("/api/today/topic", { skillId: page.skill.id, ...body });
    topic = data.topic;
    drawTask(data.taskText);
    return true;
  } catch (error) {
    showMessage(error.message);
    return false;
  }
}

el("swap").addEventListener("click", () => changeTopic({ current: topic }));

el("own-open").addEventListener("click", () => {
  const own = el("own");
  own.hidden = !own.hidden;
  el("own-open").setAttribute("aria-expanded", String(!own.hidden));
  if (!own.hidden) el("own-input").focus();
});

el("own").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (await changeTopic({ own: el("own-input").value })) {
    closeOwnTopic();
    el("own-input").value = "";
    draft.focus();
  }
});

// ---- Writing ----

function updateCount() {
  const count = el("count");
  const n = countWords(draft.value);
  const [min, max] = page.stage.words;
  count.textContent = "";
  count.append(make("b", "", String(n)), (n === 1 ? " word" : " words") + ", aim for " + min + " to " + max);
}

// The writing box grows with the text, so long answers never scroll inside it.
function growDraft() {
  draft.style.height = "auto";
  draft.style.height = draft.scrollHeight + "px";
}

draft.addEventListener("input", () => {
  updateCount();
  growDraft();
});

// Measure again once the fonts and the layout are final, and when the window changes size.
window.addEventListener("load", growDraft);
window.addEventListener("resize", growDraft);
document.fonts.ready.then(growDraft);

// ---- The check ----

// One note per checklist item, then the accuracy line, in the skill's order.
function verdictItems(result) {
  const names = new Map(page.skill.checklist.map((item) => [item.id, item.name]));
  names.set(ACCURACY_ID, "C1 accuracy");
  const order = [...page.skill.checklist.map((item) => item.id), ACCURACY_ID];
  return order
    .map((id) => result.verdicts.find((v) => v.id === id))
    .filter(Boolean)
    .map((v) => ({ key: "c-" + v.id, name: names.get(v.id), met: v.verdict === "met", quote: v.evidence, why: v.reason }));
}

function otherItems(result) {
  return result.other_issues.map((issue, i) => ({
    key: "o-" + i, name: patternName(issue.pattern), met: false, quote: issue.quote, why: issue.explanation,
  }));
}

// My text with the evidence highlighted. "Not yet" quotes are placed first, so they win
// when two quotes overlap; an overlapping quote shares the mark that is already there.
function drawAnnotated(text, items) {
  const spans = [];
  const ordered = [...items.filter((i) => !i.met), ...items.filter((i) => i.met)];
  for (const item of ordered) {
    const found = findSpan(text, item.quote);
    if (!found) continue;
    const [start, end] = found;
    const overlap = spans.find((s) => start < s.end && end > s.start);
    if (overlap) overlap.keys.push(item.key);
    else spans.push({ start, end, className: item.met ? "met" : "notyet", keys: [item.key] });
  }
  spans.sort((a, b) => a.start - b.start);
  fillMarked(annotated, text, spans);
}

// Lights up a note and its highlight together.
function link(key, on) {
  document.querySelectorAll('mark[data-k~="' + key + '"], .note[data-k="' + key + '"]').forEach((node) => node.classList.toggle("focus", on));
}

function drawNote(list, item) {
  const note = make("li", "note");
  note.dataset.k = item.key;
  note.tabIndex = 0;
  const icon = make("span", "mark-icon " + (item.met ? "met" : "notyet"), item.met ? "✓" : "");
  icon.setAttribute("aria-hidden", "true");
  const body = make("div");
  const name = make("p", "note-name", item.name);
  name.append(make("span", "sr-only", item.met ? ": met" : ": not yet"));
  body.append(name, make("p", "note-why", item.why));
  if (item.quote) body.append(make("p", "note-quote", "“" + item.quote + "”"));
  note.append(icon, body);
  for (const [type, on] of [["mouseenter", true], ["mouseleave", false], ["focus", true], ["blur", false]]) {
    note.addEventListener(type, () => link(item.key, on));
  }
  list.append(note);
}

// The verdict in the margin. check = { passed, result, wordNote, passDays, secure }.
function drawVerdict(check) {
  const items = verdictItems(check.result);
  const others = otherItems(check.result);
  verdictBox.textContent = "";

  const stamp = make("div", "stamp");
  stamp.append(make("span", "stamp-word " + (check.passed ? "met" : "notyet"), check.passed ? "Meets C1" : "Not yet"));
  verdictBox.append(stamp, make("p", "why", check.result.summary));

  if (check.passed) {
    const progress = check.secure
      ? "This skill is now secure."
      : "One more pass on another day makes this skill secure.";
    verdictBox.append(make("p", "stamp-sub", progress));
  } else {
    const met = items.filter((i) => i.met).length;
    const open = items.length - met;
    verdictBox.append(make("p", "stamp-sub", met + " of " + items.length + " met. Fix the open point" + (open === 1 ? "" : "s") + " yourself, then check again."));
  }

  const notes = make("ul", "notes");
  items.forEach((item) => drawNote(notes, item));
  verdictBox.append(notes);

  if (others.length > 0) {
    verdictBox.append(make("p", "notes-label", "Also worth fixing"));
    const more = make("ul", "notes");
    others.forEach((item) => drawNote(more, item));
    verdictBox.append(more);
  }

  // Length is only a quiet note, never a reason for "not yet".
  if (check.wordNote) verdictBox.append(make("p", "word-note", check.wordNote.note));

  if (check.passed) {
    const next = make("div", "next");
    const nextButton = make("button", "btn", "Next skill");
    nextButton.type = "button";
    nextButton.addEventListener("click", () => load());
    const doneButton = make("button", "btn quiet", "Done for today");
    doneButton.type = "button";
    doneButton.addEventListener("click", () => showRest("Done for today", "Your next task will be here when you come back."));
    next.append(nextButton, doneButton);
    verdictBox.append(next);
  }

  drawAnnotated(draft.value, [...items, ...others]);
}

// Shows the checked state: my text with highlights, the verdict, the folded skill card.
function showChecked(check) {
  drawVerdict(check);
  draft.hidden = true;
  annotated.hidden = false;
  el("check").hidden = true;
  el("revise").hidden = check.passed;
  foldSkill(true);
}

// Back to writing, with my text kept, to fix it myself.
function showWriting() {
  verdictBox.textContent = "";
  annotated.hidden = true;
  draft.hidden = false;
  el("check").hidden = false;
  el("revise").hidden = true;
  foldSkill(false);
  growDraft();
}

el("revise").addEventListener("click", () => {
  showWriting();
  draft.focus();
  draft.setSelectionRange(draft.value.length, draft.value.length);
});

el("check").addEventListener("click", async () => {
  const button = el("check");
  const text = draft.value;
  showMessage("");
  if (countWords(text) === 0) {
    showMessage("Write something first.");
    draft.focus();
    return;
  }
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Checking...";
  try {
    const check = await api("/api/today/check", { skillId: page.skill.id, topic, text, taskId });
    taskId = check.taskId;
    drawTask(el("task").textContent);
    showChecked(check);
  } catch (error) {
    showMessage(error.message);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
});

// ---- Loading the page ----

// A calm full-width message instead of the task (done for today, nothing left, ladder done).
function showRest(title, text) {
  el("grid").hidden = true;
  el("rest-title").textContent = title;
  el("rest-text").textContent = text;
  el("rest").hidden = false;
}

async function load() {
  showMessage("");
  el("page-message").hidden = true;
  try {
    page = await api("/api/today");
  } catch (error) {
    el("page-message").textContent = "Could not load today's task. " + error.message;
    el("page-message").hidden = false;
    return;
  }
  drawLadder();
  window.scrollTo(0, 0);

  if (page.kind === "done") {
    if (page.ladderDone) showRest("The C1 ladder is done", "Every skill is secure.");
    else showRest("Nothing more for today", "Every skill is passed. Passed skills come back as reviews on later days, so come back tomorrow.");
    return;
  }

  el("rest").hidden = true;
  el("grid").hidden = false;
  topic = page.topic;
  taskId = page.open ? page.open.taskId : null;

  const piece = PIECE[page.stage.stage];
  const [min, max] = page.stage.words;
  el("task-meta").textContent = page.stage.shape.charAt(0).toUpperCase() + page.stage.shape.slice(1) + ", " + min + " to " + max + " words";
  el("check").textContent = "Check my " + piece;
  el("revise").textContent = "Revise my " + piece;
  draft.placeholder = "Write your " + piece + " here.";
  document.body.dataset.stage = page.stage.stage;

  drawSkill();
  drawTask(page.taskText);
  draft.value = page.open ? page.open.text : "";
  updateCount();

  // A task I started today comes back as I left it: checked, with its verdict.
  if (page.open && page.open.result) {
    showChecked({ passed: false, result: page.open.result, wordNote: null });
  } else {
    showWriting();
  }
}

load();
