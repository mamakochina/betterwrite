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
// The hint ladder's rungs, in order. The server makes one hint at a time.
const HINT_NAMES = ["Locate", "Name it", "Another topic", "Partial frame"];

// The state of the page. "page" is what GET /api/today sent.
let page = null;
let topic = "";
let taskId = null; // set after the first check: the topic is then locked
let tries = 0; // checks of this task so far (the server counts; the page only shows it)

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
  drawModel(el("model"), el("model-topic"));
  el("tip").textContent = skill.tip;

  const phrases = el("phrases");
  phrases.textContent = "";
  for (const phrase of skill.usefulLanguage) phrases.append(make("li", "", phrase));
}

// The skill's model text with its key words highlighted (first place each one appears),
// and the line under it. Used by the skill card, and again after the last try.
function drawModel(textNode, topicNode) {
  const model = page.skill.model;
  const spans = model.highlight
    .map((phrase) => findSpan(model.text, phrase))
    .filter(Boolean)
    .sort((a, b) => a[0] - b[0])
    .filter((span, i, all) => i === 0 || span[0] >= all[i - 1][1])
    .map(([start, end]) => ({ start, end }));
  fillMarked(textNode, model.text, spans);
  topicNode.textContent = "Model on another topic: " + model.topic;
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
  // After the first check: which try this is (the one on screen, or the one I am writing).
  // Only with real numbers from the server (an old server sends none: show nothing then).
  if (taskId !== null && Number.isInteger(tries) && Number.isInteger(page.maxTries)) {
    const now = annotated.hidden ? tries + 1 : tries;
    count.append(make("span", "count-try", "Try " + Math.min(now, page.maxTries) + " of " + page.maxTries));
  }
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

// One note per checklist item, then "on topic", then the accuracy line, then any small thing
// that blocks the pass (a capital at the start, the full stop at the end).
// Older saved results may lack the newer fields: a missing field is treated as empty.
function verdictItems(result) {
  const names = new Map(page.skill.checklist.map((item) => [item.id, item.name]));
  names.set(ACCURACY_ID, "C1 accuracy");
  const order = [...page.skill.checklist.map((item) => item.id), ACCURACY_ID];
  const item = (v) => ({
    key: "c-" + v.id, name: names.get(v.id), met: v.verdict === "met", quote: v.evidence, why: v.reason,
    fix: v.how_to_fix, example: v.example,
  });
  const verdicts = order.map((id) => (result.verdicts || []).find((v) => v.id === id)).filter(Boolean);
  const items = verdicts.filter((v) => v.id !== ACCURACY_ID).map(item);
  if (result.on_topic) {
    items.push({ key: "topic", name: "On topic", met: result.on_topic.verdict === "met", quote: "", why: result.on_topic.reason });
  }
  items.push(...verdicts.filter((v) => v.id === ACCURACY_ID).map(item));
  for (const thing of smallThings(result).filter((t) => t.blocking)) {
    items.push({ key: "s-" + thing.id, name: thing.title, met: false, quote: "", why: thing.howToFix });
  }
  return items;
}

// The other issues, by their plain titles (never the pattern id).
function otherItems(result) {
  return (result.other_issues || []).map((issue, i) => ({
    key: "o-" + i, name: issue.title || "Also worth fixing", met: false, quote: issue.quote, why: issue.explanation,
    fix: issue.how_to_fix, example: issue.example,
  }));
}

function smallThings(result) {
  return Array.isArray(result.small_things) ? result.small_things : [];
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

// The hint ladder under one note: "Get a hint", then "Next hint", one rung at a time.
// The server picks the item and words the hint; the hint is added as plain text.
function drawHints(body) {
  const list = make("ol", "hints");
  const button = make("button", "hint-btn", "Get a hint");
  button.type = "button";
  const status = make("p", "hint-status");
  status.setAttribute("role", "status");
  let rung = 1;

  button.addEventListener("click", async () => {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = "Getting a hint...";
    status.textContent = "";
    try {
      const data = await api("/api/today/hint", { taskId, rung });
      const hint = make("li");
      hint.tabIndex = -1;
      hint.append(make("span", "hint-label", "Hint " + data.rung + " of " + HINT_NAMES.length + ": " + HINT_NAMES[data.rung - 1]), data.hint);
      list.append(hint);
      rung = data.rung + 1;
      button.textContent = "Next hint";
      if (data.lastRung) {
        button.hidden = true;
        hint.focus(); // the button is gone, so keep the keyboard on the newest hint
      }
    } catch (error) {
      status.textContent = error.message;
      button.textContent = label;
    } finally {
      button.disabled = false;
    }
  });
  body.append(list, button, status);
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
  // A "not yet" teaches: what to do, and an example on another topic.
  if (!item.met && item.fix) body.append(make("p", "note-fix", item.fix));
  if (!item.met && item.example) {
    const example = make("p", "note-example");
    example.append(make("span", "note-example-label", "Example on another topic: "), item.example);
    body.append(example);
  }
  if (item.hints) drawHints(body);
  note.append(icon, body);
  for (const [type, on] of [["mouseenter", true], ["mouseleave", false], ["focus", true], ["blur", false]]) {
    note.addEventListener(type, () => link(item.key, on));
  }
  list.append(note);
}

// The C1 version of my writing: the text with each change highlighted, then every change
// with its reason. c1 = { text, changes: [{ from, to, why }] }. Added as plain text.
function drawC1(c1) {
  const box = make("div", "c1-version");
  const text = make("p", "model");
  const spans = (c1.changes || [])
    .map((change) => findSpan(c1.text, change.to))
    .filter(Boolean)
    .sort((a, b) => a[0] - b[0])
    .filter((span, i, all) => i === 0 || span[0] >= all[i - 1][1])
    .map(([start, end]) => ({ start, end }));
  fillMarked(text, c1.text, spans);
  box.append(make("p", "notes-label", "Your writing at C1"), text);

  if (c1.changes && c1.changes.length > 0) {
    const list = make("ul", "notes c1-changes");
    for (const change of c1.changes) {
      const item = make("li", "c1-change");
      const words = make("p", "note-name");
      words.append(make("s", "", change.from), " → ", change.to);
      item.append(words, make("p", "note-why", change.why));
      list.append(item);
    }
    box.append(list);
  }
  verdictBox.append(box);
}

// "Show me a C1 version": before my last try, I can ask for it. The task then closes (no more
// checks, it stays not passed), and the main button starts the skill again on a new topic.
function drawRevealOffer() {
  const offer = make("div", "reveal");
  const button = make("button", "btn quiet", "Show me a C1 version");
  button.type = "button";
  const status = make("p", "reveal-status");
  status.setAttribute("role", "status");
  offer.append(
    make("p", "word-note", "Stuck? See a C1 version of your writing. This task then closes, and you try the skill again on a new topic."),
    button,
    status
  );

  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Opening...";
    status.textContent = "";
    try {
      const data = await api("/api/today/reveal", { taskId });
      offer.remove();
      el("revise").hidden = true;
      verdictBox.querySelectorAll(".hint-btn").forEach((node) => (node.hidden = true));
      drawC1(data.c1Version);
      const next = make("div", "next");
      const again = make("button", "btn", "Try it on a new topic");
      again.type = "button";
      again.addEventListener("click", () => load());
      next.append(again);
      verdictBox.append(next);
      again.focus();
    } catch (error) {
      status.textContent = error.message;
      button.disabled = false;
      button.textContent = "Show me a C1 version";
    }
  });
  verdictBox.append(offer);
}

// The verdict in the margin.
// check = { passed, result, wordNote, passDays, secure, triesLeft, hintItem }.
function drawVerdict(check) {
  const items = verdictItems(check.result);
  for (const item of items) item.hints = item.key === "c-" + check.hintItem;
  const lastTry = !check.passed && check.triesLeft === 0;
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
    const next = lastTry
      ? " That was your last try, so this task stays not passed."
      : " Fix the open point" + (open === 1 ? "" : "s") + " yourself, then check again.";
    verdictBox.append(make("p", "stamp-sub", met + " of " + items.length + " met." + next));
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

  // Length and double spaces are only quiet notes, never a reason for "not yet".
  if (check.wordNote) verdictBox.append(make("p", "word-note", check.wordNote.note));
  for (const thing of smallThings(check.result).filter((t) => !t.blocking)) {
    verdictBox.append(make("p", "word-note", thing.title + ": " + thing.howToFix));
  }

  // The C1 version of my writing: shown after a pass or the last try (the server only sends
  // it then). Before that, I can ask for it, which closes the task.
  if (check.result.c1_version) {
    drawC1(check.result.c1_version);
  } else if (!check.passed && !lastTry && check.c1Available) {
    drawRevealOffer();
  }

  // Every try used: the model again, to compare, then move on.
  if (lastTry) {
    const again = make("div", "model-again");
    const text = make("p", "model");
    const topicLine = make("p", "model-topic");
    drawModel(text, topicLine);
    const next = make("div", "next");
    const moveOn = make("button", "btn", "Move on");
    moveOn.type = "button";
    moveOn.addEventListener("click", () => load());
    next.append(moveOn);
    again.append(
      make("p", "notes-label", "Compare with the model"),
      text,
      topicLine,
      make("p", "stamp-sub", "This skill comes back on another day, on a new topic."),
      next
    );
    verdictBox.append(again);
  }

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
  el("revise").hidden = check.passed || check.triesLeft === 0;
  foldSkill(true);
  updateCount();
}

// Back to writing, with my text kept, to fix it myself.
function showWriting() {
  verdictBox.textContent = "";
  annotated.hidden = true;
  draft.hidden = false;
  el("check").hidden = false;
  el("revise").hidden = true;
  foldSkill(false);
  updateCount();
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
    tries = check.tries;
    drawTask(el("task").textContent);
    showChecked(check);
    // Same text as the last check: the server showed the saved result (no try used).
    if (check.reused) showMessage("Your text has not changed since the last check, so this is the same result. No try was used.");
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
    else if (page.resting) showRest("Nothing more for today", "You used every try on “" + page.resting.title + "” today. It comes back tomorrow on a new topic.");
    else showRest("Nothing more for today", "Every skill is passed. Passed skills come back as reviews on later days, so come back tomorrow.");
    return;
  }

  el("rest").hidden = true;
  el("grid").hidden = false;
  topic = page.topic;
  taskId = page.open ? page.open.taskId : null;
  tries = page.open ? page.open.tries : 0;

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

  // A task I started today comes back as I left it: checked, with its verdict and hints.
  const open = page.open;
  if (open && open.result) {
    showChecked({ passed: false, result: open.result, wordNote: null, triesLeft: open.triesLeft, hintItem: open.hintItem, c1Available: open.c1Available });
  } else {
    showWriting();
  }
}

load();
