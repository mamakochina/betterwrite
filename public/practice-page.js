// The Practice page (practice.html): short practice for the thinking moves, made from my own sentences.
// The home shows "Made for you", the other moves and my past practice. A practice has five small steps:
// See it, Spot it (a choice, checked by code), then Finish it, Fix yours and Write it (my own words,
// judged by the coach). The server (move-practice-routes.js) holds every rule: which item comes next, when I
// am Ready, and the right answers (the page never gets them before I answer). This file only draws what the
// server sends and sends my clicks. Practice never counts as a pass and never changes my progress.
const $ = (id) => document.getElementById(id);

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function btn(text, className, onClick) {
  const node = h("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

// Text with **marked** parts: the marked part in bold (the part of an example that does the job).
function marked(text, className = "pr-text") {
  const p = h("p", className);
  String(text).split(/(\*\*[^*]+\*\*)/).forEach((piece) => {
    if (/^\*\*[^*]+\*\*$/.test(piece)) p.append(h("b", "", piece.slice(2, -2)));
    else if (piece) p.append(piece);
  });
  return p;
}

// Sends JSON (a POST) or just asks (no body) and returns the answer. Throws an Error with a message to show.
async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Could not reach the server. Check that it is running (npm start), then try again.");
  }
  const data = await response.json().catch(() => null);
  if (!data) throw new Error("The server sent an answer the page could not read. Restart it (npm start) and try again.");
  if (!response.ok) throw new Error(data.error || "That did not work. Try again.");
  return data;
}

let busy = false; // one request at a time
const stage = $("stage");
const page = document.querySelector("main.page");

// The home (title, Made for you, the other moves, my past practice) and a practice take turns on screen.
function showStage(on) {
  page.classList.toggle("in-stage", on);
  stage.hidden = !on;
}

function announce(text) {
  $("pr-announce").textContent = text;
}

function message(text) {
  const box = $("page-message");
  box.textContent = text;
  box.hidden = text === "";
}

// ---- The home ----

function plural(n, word) {
  return n + " " + word + (n === 1 ? "" : "s");
}

// The button of a move: carry on a started set, or start a new one.
function moveButton(row, className) {
  const button = btn(row.label, className, () => (row.action === "carry_on" ? openSet(row.setId) : startMove(row.move, button)));
  return button;
}

function drawHome(data) {
  showStage(false);
  stage.textContent = "";
  announce("");
  const available = data.available !== false;
  if (!available) {
    message("There is no practice for " + data.level + " yet. It comes later.");
    for (const id of ["made", "others-title", "past"]) $(id).hidden = true;
    $("others").textContent = "";
    return;
  }
  message("");
  const made = data.madeForYou;
  $("made").hidden = !made;
  if (made) {
    $("made-title").textContent = made.title;
    $("made-why").textContent = made.line;
    const start = $("made-start");
    start.textContent = made.label;
    start.disabled = false;
    start.onclick = () => (made.action === "carry_on" ? openSet(made.setId) : startMove(made.move, start));
  }
  const others = $("others");
  others.textContent = "";
  $("others-title").hidden = data.moves.length === 0;
  $("others-title").textContent = made ? "Other moves" : "The moves";
  for (const row of data.moves) {
    const item = h("details", "row");
    const summary = h("summary");
    summary.append(h("span", "pr-title", row.title));
    if (row.status) summary.append(h("span", "pr-tag " + row.status, row.status === "ready" ? "Ready" : "Practising"));
    const body = h("div", "pr-row-body");
    body.append(h("p", "", row.line), moveButton(row, "btn quiet"));
    item.append(summary, body);
    others.append(item);
  }
  $("past").hidden = data.past.length === 0;
  $("past-count").textContent = plural(data.past.length, "practice");
  const list = $("past-list");
  list.textContent = "";
  for (const entry of data.past) {
    const li = h("li");
    li.append(h("b", "", entry.title), h("span", "", entry.date + " · " + entry.rights + " right"));
    list.append(li);
  }
}

async function loadHome() {
  try {
    drawHome(await api("/api/moves"));
  } catch (error) {
    showStage(false);
    message(error.message);
  }
}

// A set that cannot be opened: the home, with the reason on top (drawHome clears the message, so it comes after).
function homeWith(problem) {
  loadHome().then(() => message(problem));
}

async function startMove(move, button) {
  if (busy) return;
  busy = true;
  button.disabled = true;
  message("Making your practice… this usually takes 15 to 30 seconds.");
  try {
    const data = await api("/api/moves/start", { move });
    busy = false;
    message("");
    showSet(data, true);
  } catch (error) {
    busy = false;
    button.disabled = false;
    message(error.message);
  }
}

// ---- A practice on screen ----

async function openSet(setId) {
  if (busy) return;
  try {
    showSet(await api("/api/moves/set?id=" + setId), true);
  } catch (error) {
    homeWith(error.message);
  }
}

// Puts a set on screen. push: remember it in the address (so the back button leads home).
function showSet(data, push) {
  if (push) history.pushState({ set: data.setId }, "", "practice.html?set=" + data.setId);
  drawStage(data);
}

function goHome() {
  history.pushState(null, "", "practice.html");
  loadHome();
}

const STEP_BUTTON = { ended: "See your result", easier: "Try an easier one" };
// The label of the button that goes on to the view the server sent after an answer.
function nextLabel(view) {
  if (view.ended) return STEP_BUTTON.ended;
  if (view.easier) return STEP_BUTTON.easier;
  return "Next: " + view.stepName;
}

function drawStage(data) {
  const view = data.view;
  showStage(true);
  stage.textContent = "";
  stage.setAttribute("aria-label", "Practice: " + data.title.toLowerCase());
  stage.classList.toggle("is-ready", view.ended && view.ready);

  const top = h("div", "learn-top");
  top.append(btn("Stop and go back", "learn-leave", goHome), h("p", "learn-path", data.title));
  const bar = h("ol", "pr-bar");
  bar.setAttribute("aria-label", "The 5 steps");
  for (const step of view.bar) {
    const li = h("li", step.state === "later" ? "" : step.state);
    li.append(h("span", "", step.name));
    if (step.state === "now") li.setAttribute("aria-current", "step");
    bar.append(li);
  }
  const count = h("p", "pr-count" + (view.ended && view.ready ? " done" : ""), view.count);
  stage.append(top, bar, count);

  if (view.ended) drawEnd(data);
  else if (view.step === "see") drawSee(data);
  else if (view.item && view.item.options) drawChoice(data);
  else if (view.step === "finish") drawFinish(data);
  else if (view.step === "fix") drawFix(data);
  else drawWrite(data);

  announce(view.ended ? view.message : view.prompt);
  const heading = stage.querySelector("h2");
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
}

// The part of a step that talks to the server and shows a problem calmly.
function statusLine() {
  const p = h("p", "pr-nudge");
  p.setAttribute("role", "status");
  p.hidden = true;
  return p;
}

function tell(line, text) {
  line.textContent = text;
  line.hidden = text === "";
}

// Point and Example of an item, in the slip card. labels = the words above them for this move ("Topic", "Their view").
function itemCard(item, labels = {}) {
  const slip = h("div", "learn-slip");
  if (item.point) slip.append(h("span", "learn-slip-label", labels.point || "Point"), h("p", "pr-text", item.point));
  if (item.example) slip.append(h("span", "learn-slip-label", labels.example || "Example"), h("p", "pr-text", item.example));
  return slip;
}

// A coach bubble with the judge's line, and its question when it is a not-yet. A right answer is green with
// "Right!" in front and a warm small line under it; a not-yet stays calm and says to keep going
// (coach-words.js picks those words; the judge's own line says what works or what is missing).
function coachBubble(line, question, verdict, step) {
  const right = verdict === "right";
  const words = practiceVerdict({ right, step });
  const box = h("div", "coach pr-coach " + (right ? "pr-right" : "pr-notyet"));
  box.setAttribute("role", "status");
  const chat = h("div", "chat");
  const bubble = h("div", "bubble coach-says newest");
  const who = h("span", "who");
  who.append(h("i", "dot"), "Coach");
  const say = h("p", "say");
  say.append(h("strong", "pr-lead", words.lead), " " + (practiceLine(line) + " " + (question || "")).trim());
  bubble.append(who, say, h("p", "small pr-after", words.after));
  chat.append(bubble);
  box.append(chat);
  return box;
}

// ---- Step 1: See it ----

function drawSee(data) {
  const view = data.view;
  stage.append(h("h2", "learn-prompt", view.prompt), h("p", "learn-meaning", view.see.stronger));
  const examples = h("div", "learn-slip");
  examples.append(h("span", "learn-slip-label", "Examples"));
  for (const text of view.see.examples) examples.append(marked(text));
  stage.append(examples);
  const shape = h("p", "pr-shape");
  shape.append(h("b", "", "The shape:"), " " + view.see.shape);
  stage.append(shape);
  const pair = view.see.pair;
  if (pair) {
    const box = h("div", "pr-pair");
    const you = h("div", "pr-pair-row you");
    you.append(h("span", "learn-slip-label", "You wrote"), h("p", "pr-text", pair.you));
    const fix = h("div", "pr-pair-row fix");
    fix.append(h("span", "learn-slip-label", "One small change"), marked(pair.change));
    box.append(you, fix);
    if (pair.note) box.append(h("p", "pr-pair-note", pair.note));
    stage.append(box);
  }
  const actions = h("div", "pr-actions");
  const next = btn("Next: Spot it", "btn", async () => {
    if (busy) return;
    busy = true;
    next.disabled = true;
    try {
      const reply = await api("/api/moves/set?id=" + data.setId + "&seen=1");
      busy = false;
      showSet(reply, false);
    } catch (error) {
      busy = false;
      next.disabled = false;
      tell(status, error.message);
    }
  });
  actions.append(next);
  const status = statusLine();
  stage.append(actions, status);
}

// ---- Step 2: Spot it (and the easier item in a writing step) ----

function drawChoice(data) {
  const view = data.view;
  stage.append(h("h2", "learn-prompt", view.prompt));
  if (view.easier && view.choose) stage.append(h("p", "learn-meaning", view.choose));
  stage.append(itemCard(view.item, view.itemLabels));
  const options = h("div", "learn-options pr-options");
  options.setAttribute("role", "group");
  options.setAttribute("aria-label", "Three choices");
  const feedback = h("div", "learn-feedback");
  feedback.setAttribute("role", "status");
  feedback.hidden = true;
  const head = h("p", "learn-fb-head");
  const why = h("p");
  feedback.append(head, why);
  const actions = h("div", "pr-actions");
  actions.hidden = true;
  const status = statusLine();
  const buttons = view.item.options.map((text, index) => {
    const option = h("button", "learn-option pr-option", text);
    option.type = "button";
    option.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      buttons.forEach((b) => (b.disabled = true));
      try {
        const reply = await api("/api/moves/answer", { setId: data.setId, choice: index });
        busy = false;
        const result = reply.result;
        buttons.forEach((b, i) => {
          if (i === result.rightIndex) b.classList.add("right");
          else if (i === index) b.classList.add("wrong");
        });
        option.setAttribute("aria-pressed", "true");
        feedback.hidden = false;
        feedback.className = "learn-feedback " + (result.correct ? "right" : "wrong");
        head.textContent = "";
        head.append(h("strong", "", result.correct ? "Right!" : "Not this time."));
        why.textContent = result.line;
        actions.append(btn(nextLabel(reply.view), "btn", () => showSet(reply, false)));
        actions.hidden = false;
        announce((result.correct ? "Right! " : "Not this time. ") + result.line);
        // A right choice is a tiny moment (moments.js); a wrong one has none.
        if (result.correct && typeof Moments !== "undefined") Moments.tiny({ pop: option });
      } catch (error) {
        busy = false;
        buttons.forEach((b) => (b.disabled = false));
        tell(status, error.message);
      }
    });
    return option;
  });
  buttons.forEach((b) => options.append(b));
  stage.append(options, feedback, actions, status);
}

// ---- Steps 3-5: my own words ----

// Sends my sentence and shows what the coach says. onReply(reply) decides what the page does next.
async function sendSentence(data, text, status, check, onReply) {
  if (busy) return;
  if (text.trim() === "") {
    tell(status, "Write a few words first.");
    return;
  }
  tell(status, "");
  busy = true;
  check.disabled = true;
  const original = check.textContent;
  check.textContent = "Checking…";
  try {
    const reply = await api("/api/moves/answer", { setId: data.setId, answer: text });
    busy = false;
    check.disabled = false;
    check.textContent = original;
    onReply(reply);
  } catch (error) {
    busy = false;
    check.disabled = false;
    check.textContent = original;
    tell(status, error.message);
  }
}

// After a reply: the coach's line under the box, then either "Next" (right, or the item is given up) or
// another try (a not-yet on the same item). step = the step this box belongs to: when the server's view
// is on another step, the item was given up and the run went on, so this box must close (an answer typed
// into it would be judged as the next step's answer).
function showReply(reply, { box, checkRow, actions, status, slot, step }) {
  const result = reply.result;
  if (result.counts === false) {
    tell(status, result.line);
    return;
  }
  slot.textContent = "";
  const bubble = coachBubble(result.line, result.verdict === "right" ? "" : result.question, result.verdict, step);
  slot.append(bubble);
  announce((result.verdict === "right" ? "Right! " : "Not yet. ") + result.line + " " + (result.question || ""));
  // A right answer in a writing step is a small moment (the judge said "right"; code counts the steps).
  if (result.verdict === "right" && typeof Moments !== "undefined") Moments.small({ pop: bubble });
  const goOn = result.verdict === "right" || reply.view.easier || reply.view.ended || reply.view.step !== step;
  if (goOn) {
    // A right answer ends the step: my words stay on screen but cannot be changed.
    for (const node of box) {
      if (node.tagName === "TEXTAREA") node.readOnly = true;
      else {
        node.setAttribute("contenteditable", "false");
        node.setAttribute("aria-readonly", "true"); // the gap is a textbox for a screen reader: tell it is closed now
      }
    }
    checkRow.hidden = true;
    actions.textContent = "";
    actions.append(btn(nextLabel(reply.view), "btn", () => showSet(reply, false)));
    actions.hidden = false;
  }
}

function drawFinish(data) {
  const view = data.view;
  stage.append(h("h2", "learn-prompt", view.prompt), itemCard(view.item, view.itemLabels));
  const field = h("div", "pr-finish");
  const sentence = h("p", "pr-sentence");
  const fill = h("span", "pr-fill");
  fill.setAttribute("contenteditable", "plaintext-only");
  fill.setAttribute("role", "textbox");
  fill.setAttribute("aria-multiline", "true");
  fill.setAttribute("aria-label", "Finish the sentence");
  fill.dataset.ph = view.labels.fill;
  if (data.last) fill.textContent = data.last.answer;
  sentence.append(h("span", "pr-prefix", view.item.frame), " ", fill);
  field.append(sentence);
  field.addEventListener("click", () => fill.focus());
  const checkRow = h("div", "pr-actions");
  const check = btn(view.labels.check, "btn", () => sendSentence(data, fill.textContent, status, check, (reply) => showReply(reply, { box: [fill], checkRow, actions, status, slot, step: view.step })));
  checkRow.append(check);
  const status = statusLine();
  const slot = h("div");
  if (data.last) slot.append(coachBubble(data.last.line, data.last.question, "not_yet", view.step));
  const actions = h("div", "pr-actions");
  actions.hidden = true;
  fill.addEventListener("input", () => tell(status, ""));
  stage.append(field, checkRow, status, slot, actions);
  fill.focus({ preventScroll: true });
}

function writeBox(label, id, text) {
  const wrap = h("div", "learn-write");
  const labelNode = h("label", "pr-write-label", label);
  labelNode.htmlFor = id;
  const box = h("textarea");
  box.id = id;
  box.rows = 3;
  box.placeholder = "Write it here.";
  box.value = text || "";
  wrap.append(labelNode, box);
  return { wrap, box };
}

function drawFix(data) {
  const view = data.view;
  const labels = view.labels;
  stage.append(h("h2", "learn-prompt", view.prompt));
  if (view.item.example) {
    const before = h("div", "learn-slip");
    before.append(h("span", "learn-slip-label", labels.before), h("p", "pr-text", view.item.example));
    stage.append(before);
  }
  const weak = h("div", "learn-slip pr-slip-weak");
  weak.append(h("span", "learn-slip-label", labels.weak), h("p", "pr-text", view.item.sentence));
  stage.append(weak);
  const { wrap, box } = writeBox(labels.box, "fix-box", data.last ? data.last.answer : "");
  const row = h("div", "pr-hint-row");
  const checkRow = h("div", "pr-actions");
  const status = statusLine();
  const slot = h("div");
  const actions = h("div", "pr-actions");
  actions.hidden = true;
  const check = btn("Check my sentence", "btn", () => sendSentence(data, box.value, status, check, (reply) => showReply(reply, { box: [box], checkRow, actions, status, slot, step: view.step })));
  row.append(check);
  // The hint link: the questions I may ask myself, one at a time (no answer is ever shown here).
  const hints = view.item.hints || [];
  const list = h("ol", "pr-hints");
  list.hidden = true;
  let shown = 0;
  if (hints.length > 0) {
    const more = btn("Get a hint", "hint-btn", () => {
      const li = h("li");
      li.append(h("span", "hint-label", "Hint " + (shown + 1) + " of " + hints.length + ": Ask yourself"), hints[shown]);
      list.append(li);
      list.hidden = false;
      shown += 1;
      more.textContent = "Next hint";
      if (shown >= hints.length) more.hidden = true;
    });
    row.append(more);
  }
  checkRow.append(row);
  box.addEventListener("input", () => tell(status, ""));
  wrap.append(checkRow, list);
  if (data.last) slot.append(coachBubble(data.last.line, data.last.question, "not_yet", view.step));
  stage.append(wrap, status, slot, actions);
  box.focus({ preventScroll: true });
}

function drawWrite(data) {
  const view = data.view;
  stage.append(h("h2", "learn-prompt", view.prompt), itemCard(view.item, view.itemLabels));
  const { wrap, box } = writeBox(view.labels.write, "write-box", data.last ? data.last.answer : "");
  const checkRow = h("div", "pr-actions");
  const status = statusLine();
  const slot = h("div");
  const actions = h("div", "pr-actions");
  actions.hidden = true;
  const check = btn(view.labels.check, "btn", () => sendSentence(data, box.value, status, check, (reply) => showReply(reply, { box: [box], checkRow, actions, status, slot, step: view.step })));
  checkRow.append(check);
  box.addEventListener("input", () => tell(status, ""));
  wrap.append(checkRow);
  if (data.last) slot.append(coachBubble(data.last.line, data.last.question, "not_yet", view.step));
  stage.append(wrap, status, slot, actions);
  box.focus({ preventScroll: true });
}

// ---- The end: Ready, or a good practice that needs one more round ----

function drawEnd(data) {
  const view = data.view;
  const box = h("div", "pr-ready");
  if (view.ready) box.append(h("span", "pr-tick"));
  const title = h("h2", "pr-ready-title");
  const words = h("span", "", view.message);
  title.append(words);
  box.append(title);
  // Ready just now (this view came with the answer that finished the run, not from a reload): a medium moment.
  if (view.ready && data.result && typeof Moments !== "undefined") queueMicrotask(() => Moments.medium({ draw: words, burst: words }));
  if (view.ready) box.append(h("p", "pr-ready-line", data.from && data.from.freeWrite ? "Your writing is waiting." : data.from ? "Your task is waiting." : "This move is ready. Use it in your next task."));
  if (view.ready && data.proof.length > 0) {
    const proof = h("ul", "pr-proof");
    proof.setAttribute("aria-label", "Your " + data.proof.length + " right answers");
    for (const entry of data.proof) {
      const li = h("li");
      const quote = h("q", "", entry.text);
      li.append(h("span", "pr-proof-k", entry.step), quote);
      proof.append(li);
    }
    box.append(proof);
  }
  const actions = h("div", "pr-actions");
  if (data.from && data.from.freeWrite) {
    // From a Free write note: the draft is saved in this browser, so it is back in the writing box.
    const back = h("a", "btn go", "Back to your writing");
    back.href = "write.html";
    actions.append(back);
  } else if (data.from) {
    const inSession = document.body.classList.contains("session-frame");
    const back = h("a", "btn go", inSession ? "Back to your session" : "Back to your task: " + data.from.topic);
    back.href = "index.html";
    actions.append(back);
  }
  actions.append(btn("Back to Practice", "btn quiet", goHome));
  box.append(actions);
  // The next line of the day's to-do (todo-next.js), in one tap.
  if (typeof todoNext !== "undefined") {
    const next = h("div");
    box.append(next);
    todoNext.show(next, { from: "practice" });
  }
  stage.append(box);
}

// ---- Start ----

function openFromAddress() {
  const id = new URLSearchParams(location.search).get("set");
  if (!id) {
    loadHome();
    return;
  }
  api("/api/moves/set?id=" + encodeURIComponent(id))
    .then((data) => showSet(data, false))
    .catch((error) => homeWith(error.message));
}

window.addEventListener("popstate", openFromAddress);
openFromAddress();
