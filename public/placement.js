// The placement page (placement.html): first launch, right after setup, once.
// One screen at a time: welcome, choose a question, write, checking, your start (design/placement-sketch.html).
// I choose one of 3 questions and write one paragraph, or skip and start at skill 1.
// The server decides everything that counts: which skills the paragraph clearly shows (each counts as ONE pass)
// and where I start. This file only draws it and sends my writing. The meter and the coach line are plain code on
// the word count (placement-meter.js): no AI, and they never block a check.

const draft = el("draft");
const result = el("placement-result");
const SCREENS = ["welcome", "choose", "write", "wait"];
const STEP_OF = { choose: 1, write: 2, wait: 3, result: 3 }; // which of the three steps is current
const DRAFT_KEY = "betterwrite-placement-draft" + (window.profileKeySuffix ? window.profileKeySuffix() : "");
const MIN_WAIT_MS = 1600; // a check that answers at once still shows the checking screen long enough to read it
const touch = window.matchMedia("(hover: none)").matches; // on a phone nothing opens the keyboard by itself

let page = null; // what GET /api/placement sent
let timers = []; // the ladder, the count and the checking steps; cleared when the screen changes
let busy = false;

const later = (fn, ms) => timers.push(setTimeout(fn, ms));
const clearTimers = () => {
  timers.forEach(clearTimeout);
  timers = [];
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const announce = (text) => {
  el("announce").textContent = text;
};

function chosenTopic() {
  const input = document.querySelector('input[name="topic"]:checked');
  return input ? input.value : null;
}

// ---- Screens ----

// Shows one screen ("welcome", "choose", "write", "wait" or "result") and hides the others. The keyboard goes to the
// new screen's heading, so a screen reader starts reading there (the box itself only on a screen with a keyboard).
function show(name, { focus = true } = {}) {
  clearTimers();
  for (const id of SCREENS) el("screen-" + id).hidden = id !== name;
  result.hidden = name !== "result";
  const step = STEP_OF[name];
  el("steps").hidden = !step;
  [["step-choose", 1], ["step-write", 2], ["step-start", 3]].forEach(([id, n]) => {
    el(id).className = n < step ? "done" : n === step ? "now" : "";
    if (n === step) el(id).setAttribute("aria-current", "step");
    else el(id).removeAttribute("aria-current");
  });
  window.scrollTo({ top: 0, behavior: "auto" });
  if (!focus) return;
  if (name === "write" && !touch) draft.focus({ preventScroll: true });
  else {
    const heading = name === "result" ? result.querySelector("[role=heading], h1, h2") : document.querySelector("#screen-" + name + " h1");
    if (heading) heading.focus({ preventScroll: true });
  }
}

// ---- The ladder (the real bar's classes, drawn bigger) ----

function drawLadder(bar, ladder) {
  bar.textContent = "";
  for (const stage of ladder) {
    const group = make("div", "st");
    group.style.setProperty("--n", stage.skills.length);
    const ticks = make("div", "st-ticks");
    for (const skill of stage.skills) {
      const tick = make("span", "tick");
      tick.dataset.skill = skill.id;
      ticks.append(tick);
    }
    const name = make("span", "st-name", stage.name || "");
    name.dataset.n = stage.stage; // on a phone the stage shows as its number
    group.append(ticks, name);
    bar.append(group);
  }
}

// Puts the pin over the skill `pinId`, above the bar (never closer than 70px to the edge of the card).
function placePin(figure, pinId) {
  const tick = pinId ? figure.querySelector('.tick[data-skill="' + CSS.escape(pinId) + '"]') : null;
  if (!tick) return;
  const pin = figure.querySelector(".pl-pin");
  tick.classList.add("now");
  const box = figure.getBoundingClientRect();
  const at = tick.getBoundingClientRect();
  pin.style.left = Math.max(70, Math.min(box.width - 70, at.left + at.width / 2 - box.left)) + "px";
  pin.classList.add("on");
  figure.dataset.pin = pinId; // so a resize can put the pin back over its skill
}
window.addEventListener("resize", () => {
  for (const figure of document.querySelectorAll(".pl-ladder[data-pin]")) placePin(figure, figure.dataset.pin);
});

// Lights the skills in `shownIds` one after another, then drops the pin on the skill `pinId`. onStep(k) says how many
// are lit. With reduced motion (or instant) everything is there at once.
function playLadder(figure, shownIds, pinId, { instant = false, onStep = null } = {}) {
  const bar = figure.querySelector(".bar");
  const tickOf = (id) => bar.querySelector('.tick[data-skill="' + CSS.escape(id) + '"]');
  bar.querySelectorAll(".tick").forEach((tick) => tick.classList.remove("done", "now"));
  figure.querySelector(".pl-pin").classList.remove("on");
  delete figure.dataset.pin;
  if (instant || reducedMotion()) {
    shownIds.forEach((id) => tickOf(id) && tickOf(id).classList.add("done"));
    if (onStep) onStep(shownIds.length);
    placePin(figure, pinId);
    return;
  }
  shownIds.forEach((id, k) =>
    later(() => {
      const tick = tickOf(id);
      if (tick) tick.classList.add("done");
      if (onStep) onStep(k + 1);
    }, 500 + k * 380)
  );
  later(() => placePin(figure, pinId), 500 + shownIds.length * 380 + 250);
}

// What the welcome screen's demo lights up: a few skills, then the pin on the first one left (any ladder size).
function demoLadder(ladder) {
  const ids = ladder.flatMap((stage) => stage.skills.map((skill) => skill.id));
  const lit = [0, 1, 3, 4, 6, 7].filter((i) => i < ids.length - 1);
  return { ids, shown: lit.map((i) => ids[i]), pin: ids[2] };
}

// ---- Welcome and choose ----

function showWelcome() {
  const total = page.ladder.reduce((sum, stage) => sum + stage.skills.length, 0);
  const [min, max] = page.words;
  el("fact-words").textContent = "One paragraph, " + min + " to " + max + " words.";
  el("demo-caption").textContent = total + " skills in " + page.ladder.length + " stages. The ones you already show turn green.";
  drawLadder(el("demo-bar"), page.ladder);
  show("welcome", { focus: false });
  const demo = demoLadder(page.ladder);
  playLadder(el("demo-ladder"), demo.shown, demo.pin);
}

function drawQuestions() {
  const fieldset = el("questions");
  fieldset.textContent = "";
  page.topics.forEach((topic, i) => {
    const label = make("label", "pl-card");
    const input = make("input");
    input.type = "radio";
    input.name = "topic";
    input.value = topic;
    input.checked = i === 0;
    input.addEventListener("change", showTask);
    label.append(make("span", "pl-num", String(i + 1)), make("span", "pl-q", topic), make("span", "pl-tick"), input);
    fieldset.append(label);
  });
}

// The question on the strip above the paper, and what the task asks besides it.
function showTask() {
  const topic = chosenTopic();
  const task = el("task");
  task.textContent = "";
  task.append(make("em", "", topic));
  const [min, max] = page.words;
  const after = (page.task.split("{topic}")[1] || "").trim();
  el("task-sub").textContent = "One paragraph, " + min + " to " + max + " words." + (after ? " " + after : "");
  saveDraft();
}

// ---- Writing: the meter, the coach line, the draft ----

function updateMeter() {
  const n = placementWords(draft.value);
  const view = meterView(n, page.words);
  el("count").textContent = view.count;
  el("meter-fill").style.width = view.fill + "%";
  el("meter-zone").style.left = view.zoneLeft + "%";
  el("meter-zone").style.width = view.zoneWidth + "%";
  el("meter").className = "pl-meter" + (view.state === "good" ? " good" : view.state === "long" ? " long" : "");
  el("meter-aim").textContent = view.aim;
  el("coach").textContent = placementCoachLine(n, page.words);
  el("coach").classList.toggle("good", view.state === "good");
}

// The draft stays in this browser, so a reload or a phone dropping the tab does not lose the paragraph.
function saveDraft() {
  if (!page || page.status !== "open") return;
  try {
    if (draft.value.trim() === "") localStorage.removeItem(DRAFT_KEY);
    else localStorage.setItem(DRAFT_KEY, JSON.stringify({ topic: chosenTopic(), text: draft.value }));
  } catch {
    // Blocked storage: the page works, there is just no draft.
  }
}
function savedDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
    return saved && typeof saved.text === "string" && saved.text.trim() !== "" && page.topics.includes(saved.topic) ? saved : null;
  } catch {
    return null;
  }
}
function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Nothing to clear.
  }
}

let saveTimer = null;
draft.addEventListener("input", () => {
  el("message").textContent = "";
  updateMeter();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDraft, 400);
});
window.addEventListener("pagehide", saveDraft);

for (const chip of document.querySelectorAll("[data-opener]")) {
  chip.addEventListener("click", () => {
    const put = insertOpener(draft.value, chip.dataset.opener, draft.selectionStart);
    draft.value = put.text;
    draft.focus();
    draft.setSelectionRange(put.caret, put.caret);
    draft.dispatchEvent(new Event("input"));
  });
}

// ---- Checking ----

function startWaitSteps() {
  const steps = [...el("wait-steps").children];
  steps.forEach((li, i) => (li.className = i === 0 ? "on" : ""));
  const advance = (i) => {
    steps[i - 1].className = "done";
    steps[i].className = "on";
  };
  later(() => advance(1), 6000);
  later(() => advance(2), 15000);
}

function setBusy(on) {
  busy = on;
  el("check").disabled = on || budgetWatch.paused;
  for (const button of document.querySelectorAll("[data-skip]")) button.disabled = on;
}

async function runCheck() {
  if (busy) return;
  el("message").textContent = "";
  if (placementWords(draft.value) === 0) {
    el("message").textContent = "Write your paragraph first.";
    draft.focus();
    return;
  }
  saveDraft();
  setBusy(true);
  el("check").textContent = "Checking...";
  show("wait");
  announce("Checking your paragraph. This usually takes about 30 seconds.");
  startWaitSteps();
  const started = Date.now();
  let data = null;
  let failure = null;
  try {
    data = await api("/api/placement/check", { topic: chosenTopic(), text: draft.value });
    if (!reducedMotion()) await sleep(Math.max(0, MIN_WAIT_MS - (Date.now() - started)));
  } catch (error) {
    failure = error;
  }
  setBusy(false);
  el("check").textContent = "Check my paragraph";
  if (failure) {
    // Back on the write screen with my paragraph, the message above the Check button, and the keyboard on the button.
    show("write", { focus: false });
    el("check").focus({ preventScroll: true });
    el("message").textContent = failure.message;
    announce(failure.message);
    return;
  }
  page.status = "done"; // so the draft is not saved again when the page closes
  clearDraft();
  showResult(data, true);
}

// ---- Your start ----

// A calm note instead of the screens (skipped, or the ladder already started), with a way on.
function showNote(title, text) {
  result.textContent = "";
  const card = make("section", "rest");
  card.append(make("h2", "", title), make("p", "", text));
  const btns = make("p", "btns");
  const go = make("a", "btn", "Go to today's task");
  go.href = "index.html";
  btns.append(go);
  card.append(btns);
  result.append(card);
  show("result", { focus: false });
  el("steps").hidden = true;
}

// What the placement found: the starting band, the skills it showed, where I start.
// fresh = right after a check (the ladder lights up, the moment plays); false on a reload: it is simply there.
function showResult(data, fresh) {
  result.textContent = "";
  const shownIds = data.shown.map((s) => s.id);

  // The keyboard lands here after a check (a heading, so a screen reader starts at the top of the result).
  const kicker = make("p", "pl-kicker", "Your starting point");
  kicker.setAttribute("role", "heading");
  kicker.setAttribute("aria-level", "1");
  kicker.tabIndex = -1;
  result.append(kicker);
  const band = make("section", "pl-band");
  const word = make("span", "pl-band-word", data.band);
  band.append(make("small", "label", "Your starting band"), word, make("p", "", data.bandReason));
  if (data.summary) band.append(make("p", "small", data.summary));
  result.append(band);

  if (data.wordNote) result.append(make("p", "quiet-note", data.wordNote.note));

  const figure = make("figure", "pl-ladder");
  figure.append(make("span", "pl-pin", "You start here"), make("div", "bar"));
  figure.querySelector(".bar").setAttribute("aria-hidden", "true");

  let count = null;
  if (shownIds.length > 0) {
    const lessons = shownIds.length === 1 ? "lesson" : "lessons";
    count = make("b", "", fresh ? "0" : String(shownIds.length));
    const row = make("div", "pl-count");
    row.append(count, make("span", "", shownIds.length === 1 ? "skill you already show" : "skills you already show"));
    result.append(row);
    result.append(make("p", "pl-after", "That's " + shownIds.length + " " + lessons + " you can skip. Each one counts as one pass: it comes back once as a quick review on another day, instead of a full lesson."));
  } else {
    result.append(make("p", "quiet-note", levelName("The paragraph did not clearly show a C1 skill yet, so you start at the beginning of the ladder.", page.level)));
  }
  result.append(figure);
  drawLadder(figure.querySelector(".bar"), page.ladder);

  if (shownIds.length > 0) {
    const list = make("div", "pl-evidence");
    list.setAttribute("aria-label", "Skills you already show (" + shownIds.length + ")");
    data.shown.forEach((skill, i) => {
      const row = make("details", "pl-ev");
      if (i === 0) row.open = true;
      row.append(make("summary", "", skill.title));
      const body = make("div", "pl-ev-body");
      const yours = make("p", "yours", "In your text: ");
      yours.append(make("q", "", skill.evidence));
      body.append(yours, make("p", "", skill.reason));
      row.append(body);
      list.append(row);
    });
    result.append(list);
  }

  const start = make("section", "pl-start");
  start.append(make("p", "label", "You start at"), make("h2", "", data.start ? data.start.title : "A review"));
  start.querySelector("h2").tabIndex = -1;
  const left = data.notShown.length;
  start.append(make("p", "small", left + (left === 1 ? " skill" : " skills") + " of stages 1 to 3 to learn, then stages 4 and 5 (full paragraphs and essays) for everyone."));
  const go = make("a", "btn big", data.start ? "Start with this skill" : "Go to today's task");
  go.href = "index.html";
  start.append(go);
  result.append(start);

  show("result", { focus: fresh });
  if (!fresh) el("steps").hidden = true;
  announce("Your starting band: " + data.band + ". " + shownIds.length + (shownIds.length === 1 ? " skill" : " skills") + " you already show. You start at " + (data.start ? data.start.title : "a review") + ".");

  playLadder(figure, shownIds, data.start ? data.start.id : null, {
    instant: !fresh,
    onStep: count ? (k) => (count.textContent = String(k)) : null,
  });
  // The big moment (burst and sound, if sounds are on): only right after a check, never on a reload.
  if (fresh && typeof Moments !== "undefined") later(() => Moments.big({ draw: word, burst: word }), reducedMotion() ? 0 : 300);
}

// ---- Buttons ----

el("begin").addEventListener("click", () => show("choose"));
el("to-write").addEventListener("click", () => {
  showTask();
  show("write");
});
el("change-question").addEventListener("click", () => show("choose"));
el("check").addEventListener("click", runCheck);

for (const button of document.querySelectorAll("[data-skip]")) {
  button.addEventListener("click", async () => {
    el("message").textContent = "";
    try {
      await api("/api/placement/skip", {});
      page.status = "skipped"; // so the draft is not saved again when the page closes
      clearDraft();
      window.location.href = "index.html";
    } catch (error) {
      el("message").textContent = error.message;
      show("write", { focus: false });
    }
  });
}

async function load() {
  try {
    page = await api("/api/placement");
  } catch (error) {
    el("page-message").textContent = "Could not load the placement check. " + error.message;
    el("page-message").hidden = false;
    return;
  }
  applyLevel(page.level); // the lead names the level
  if (page.status === "open") {
    drawQuestions();
    const saved = savedDraft();
    if (saved) {
      // A paragraph I was writing comes back: straight to the writing screen, with the question I chose.
      for (const input of document.querySelectorAll('input[name="topic"]')) input.checked = input.value === saved.topic;
      draft.value = saved.text;
      el("draft-note").hidden = false;
      showTask();
      updateMeter();
      show("write", { focus: false });
    } else {
      showTask();
      updateMeter();
      showWelcome();
    }
  } else if (page.status === "done") showResult(page, false);
  else if (page.status === "skipped") showNote("You skipped the placement check", "You start at skill 1 and work up the ladder.");
  else showNote("You have already started", "The placement check is only for a fresh start. Your ladder already holds your passes.");
}

load();
