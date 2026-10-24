// The warm-up page: loads today's sentences, sends my fixes, shows the verdicts.
// The card titles use the plain lesson titles (patternTitle() in ledger-order.js).
const form = document.getElementById("warmup-form");
const itemsBox = document.getElementById("items");
const intro = document.getElementById("intro");
const nothing = document.getElementById("nothing");
const message = document.getElementById("message");
const submitButton = document.getElementById("submit");
const waitNote = document.getElementById("wait-note");
// The check is quick: a short bar with a few steps (wait-bar.js).
const waitBar = makeWaitBar(document.getElementById("wait"), {
  steps: [
    { from: 0, text: "Reading your answers" },
    { from: 4, text: "Checking each sentence" },
    { from: 9, text: "Nearly there" },
  ],
  hint: "A few seconds",
  slowAfter: 15,
  speed: 4,
  announce: waitNote,
  announceText: "Checking your answers. This usually takes a few seconds.",
});

const SUBMIT_LABEL = submitButton.textContent;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let warmupId = null;

// The news (how many were right, or what went wrong) sits above the cards. When it is
// important, it is scrolled into view, because I am usually down at the button.
function showMessage(text, kind, bring) {
  message.textContent = text;
  message.className = kind || "";
  if (bring && text) message.scrollIntoView({ block: "nearest", behavior: reduceMotion.matches ? "auto" : "smooth" });
}

// Makes a small element with text. textContent keeps any HTML in the text inert.
function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

// "14 Oct at 20:00", in plain words instead of the browser's long date.
function whenText(iso) {
  const date = new Date(iso);
  const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return day + " at " + time;
}

// The plain lesson titles. Without them the cards still show the pattern in words.
async function loadTitles() {
  try {
    const response = await fetch("/api/lessons");
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    return null;
  }
}

function showNothing(data) {
  document.getElementById("nothing-lead").textContent = "Nothing to practice right now.";
  const more = data.nextDue
    ? "Your next warm-up is ready on " + whenText(data.nextDue) + "."
    : "Warm-ups are made from mistakes in your own writing. Write on Today or Free write first.";
  document.getElementById("nothing-more").textContent = more;
  nothing.hidden = false;
}

function showWarmup(data, lessons) {
  itemsBox.textContent = "";
  warmupId = data.id;

  if (data.items.length === 0) {
    showNothing(data);
    return;
  }

  intro.hidden = false;
  form.hidden = false;
  data.items.forEach((item, index) => {
    const card = document.createElement("section");
    card.className = "pattern";
    const title = document.createElement("h3");
    title.append(makeElement("span", patternTitle(item.pattern, lessons)));
    card.appendChild(title);
    card.appendChild(makeElement("p", item.sentence, "wu-original")); // the sentence with the mistake

    const label = makeElement("label", "Your fixed sentence", "wu-label");
    label.htmlFor = "answer-" + index;
    card.appendChild(label);

    const box = document.createElement("textarea");
    box.rows = 2;
    box.id = "answer-" + index;
    box.value = item.sentence; // start from the sentence, so I only change what is wrong
    card.appendChild(box);

    card.appendChild(makeElement("p", "", "verdict"));
    itemsBox.appendChild(card);
  });
}

function showResults(data) {
  const cards = itemsBox.querySelectorAll(".pattern");
  data.results.forEach((result, index) => {
    const verdict = cards[index].querySelector(".verdict");
    verdict.textContent = "";
    verdict.append(makeElement("strong", result.correct ? "Right!" : "Not yet."), " " + result.note);
    verdict.className = "verdict " + (result.correct ? "ok" : "warning");
    cards[index].classList.add(result.correct ? "is-right" : "is-wrong");
    const box = cards[index].querySelector("textarea");
    box.readOnly = true; // my fix stays easy to read (a disabled box fades)
    box.setAttribute("aria-describedby", "verdict-" + index);
    verdict.id = "verdict-" + index;
  });
  submitButton.hidden = true;
  intro.hidden = true;
  const right = data.results.filter((r) => r.correct).length;
  let text = right + " of " + data.results.length + " correct.";
  if (data.nextDue) text += " These patterns come back on " + whenText(data.nextDue) + " or later.";
  showMessage(text, right === data.results.length ? "ok" : "mixed", true);
  // A moment (moments.js): all right is a small one, some right a tiny one, none right has none.
  if (right > 0 && typeof Moments !== "undefined") Moments[right === data.results.length ? "small" : "tiny"]({ pop: message });
}

async function loadWarmup() {
  try {
    const [response, lessons] = await Promise.all([fetch("/api/warmup"), loadTitles()]);
    const data = await response.json();
    if (!response.ok) {
      showMessage(data.error || "The warm-up did not load. Reload the page to try again.", "warning");
      return;
    }
    showWarmup(data, lessons);
  } catch (error) {
    showMessage("The warm-up did not load. Reload the page to try again.", "warning");
  }
}

// While the check runs: the button says so, and a bar under it shows the steps.
function setChecking(on) {
  submitButton.disabled = on;
  submitButton.textContent = on ? "Checking…" : SUBMIT_LABEL;
  if (on) waitBar.start();
  else waitBar.stop();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const boxes = [...itemsBox.querySelectorAll("textarea")];
  const answers = boxes.map((box) => box.value.trim());
  if (answers.some((a) => a === "")) {
    showMessage("Please fix every sentence before submitting.", "warning", true);
    boxes[answers.findIndex((a) => a === "")].focus({ preventScroll: true });
    return;
  }
  showMessage("", "");
  setChecking(true);
  try {
    const response = await fetch("/api/warmup/answers", {
      method: "POST",
      body: JSON.stringify({ id: warmupId, answers }),
    });
    const data = await response.json();
    if (!response.ok) {
      showMessage((data.error || "The check did not finish. Wait a moment, then press the button again.") + " Your answers are still here.", "warning", true);
      setChecking(false);
      return;
    }
    setChecking(false);
    showResults(data);
  } catch (error) {
    showMessage("The check did not finish. Wait a moment, then press the button again. Your answers are still here.", "warning", true);
    setChecking(false);
  }
});

loadWarmup();
