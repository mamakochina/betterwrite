const MIN_WORDS = 1; // any text is fine
const MAX_WORDS = 1000; // a cost cap, same as config.js

const essayBox = document.getElementById("essay");
const wordCountText = document.getElementById("word-count");

// Split the text on spaces/new lines and count the pieces that are not empty.
function countWords(text) {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

function updateWordCount() {
  const count = countWords(essayBox.value);
  wordCountText.textContent = count + (count === 1 ? " word" : " words");

}

// Run every time the text changes.
// Typing clears a hint like "Write something first." (I am doing what it says), but not a
// failed check: that stays until the next check, so I can finish reading it.
essayBox.addEventListener("input", function () {
  updateWordCount();
  if (!messageIsError) showMessage("");
});

const submitButton = document.getElementById("submit");
const SUBMIT_LABEL = submitButton.textContent; // "Submit": back on the button after a check
const messageText = document.getElementById("message");
const waitNote = document.getElementById("wait-note");
let messageIsError = false;

// Shows a message in the soft panel at the foot of the writing card ("" hides it).
// isError = a failed check (kept while I type); otherwise a hint (gone when I type).
function showMessage(text, isError = false) {
  messageText.textContent = text;
  messageIsError = isError;
}

// What a failed check says: what to do next in one sentence, then that nothing was lost.
// status 0 = no answer at all. The server's own words can be about the set-up (a missing
// key, the server window), so they go to the console, not on the page. Only the "wait"
// answers (429: too many checks, today's limit, the monthly budget) are written for me,
// so those are shown as they are.
const STILL_HERE = "Your writing is still here.";
function failedCheckText(status, serverText) {
  if (status === 429 && serverText) {
    return /your writing/i.test(serverText) ? serverText : serverText + " " + STILL_HERE;
  }
  let next = "The check did not finish. Wait a moment, then press Submit again.";
  if (status === 0) next = "The app could not be reached. Check your connection, then press Submit again.";
  else if (status === 413) next = "This text is too long to check in one go. Make it shorter, then press Submit again.";
  else if (status >= 400 && status < 500) next = "This text could not be checked. Change it a little, then press Submit again.";
  return next + " " + STILL_HERE;
}

const resultBox = document.getElementById("result");

// Fills a list with one <li> per item. We use textContent (not innerHTML),
// so text from the AI can never run as code on the page.
function fillList(listElement, items) {
  listElement.replaceChildren();
  for (const item of items) {
    const li = document.createElement("li");
    li.append(...item);
    listElement.append(li);
  }
}

// "subject_verb_agreement" -> "subject verb agreement"
function patternLabel(id) {
  return id.replaceAll("_", " ");
}

function showResult(analysis) {
  document.getElementById("band").textContent = analysis.band;
  document.getElementById("band-evidence").textContent = analysis.band_evidence;

  // Only present when the AI answered with the target comparison.
  const targetFeedback = document.getElementById("target-feedback");
  targetFeedback.textContent = analysis.target_feedback || "";
  targetFeedback.hidden = !analysis.target_feedback;

  fillList(document.getElementById("strengths"), analysis.strengths.map((s) => [s]));

  // One id for this feedback screen: all guided-fix attempts on it count as one practice session.
  const fixId = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random();

  fillList(
    document.getElementById("issues"),
    analysis.issues.map((issue, index) => {
      const label = document.createElement("strong");
      label.textContent = patternLabel(issue.pattern) + ": ";
      const quote = document.createElement("em");
      quote.textContent = "“" + issue.quote + "”";
      const parts = [label, quote, " — " + issue.explanation];
      // Only the top 2 issues get a guided fix (and only if we found the full sentence).
      if (index < 2 && issue.sentence) parts.push(guidedFixFor(issue, fixId));
      return parts;
    })
  );

  resultBox.hidden = false;
}

// When Submit is clicked: check the length, then ask the server to analyze the essay.
submitButton.addEventListener("click", async function () {
  const count = countWords(essayBox.value);

  if (count < MIN_WORDS) {
    showMessage("Write something first.");
    return;
  }
  if (count > MAX_WORDS) {
    showMessage("Too long: " + count + " words. Keep it under " + MAX_WORDS + ".");
    return;
  }

  // Turn the button off while we wait, so one click can't cost money twice. The button
  // itself says what is happening, and the wait line under the word count says how long.
  submitButton.disabled = true;
  submitButton.textContent = "Checking your writing…";
  resultBox.hidden = true;
  showMessage("");
  waitNote.textContent = "This can take up to a minute.";

  let response = null;
  let data = {};
  try {
    response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: essayBox.value }),
    });
    // The reply might not be JSON (for example if something broke in between).
    data = await response.json().catch(() => ({}));
  } catch (error) {
    console.error("Free write check: no answer from the server. Is it running (npm start)?", error);
  }

  waitNote.textContent = "";
  submitButton.textContent = SUBMIT_LABEL;
  submitButton.disabled = budgetWatch.paused;

  if (response && response.ok && data.band) {
    showResult(data);
    showResultInView();
  } else if (response) {
    // A reply without a band is as broken as an error status.
    console.error("Free write check failed:", response.status, data.error || "(no readable answer)");
    showMessage(failedCheckText(response.ok ? 500 : response.status, data.error), true);
  } else {
    showMessage(failedCheckText(0), true);
  }
});

// After a long wait the result can be below the screen (phones), so bring it into view
// (a jump instead of a glide when the system asks for less motion) and move the keyboard
// to its heading, so a screen reader starts reading there.
function showResultInView() {
  const lessMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  resultBox.scrollIntoView({ block: "start", behavior: lessMotion ? "auto" : "smooth" });
  document.getElementById("band").focus({ preventScroll: true });
}

// ---- Quiet warnings (rule-based, no AI) ----
// Off by default. When on, underlines appear only after a 2-second typing pause.
const PAUSE_MS = 2000;
const warningsToggle = document.getElementById("warnings-toggle");
const backdrop = document.getElementById("backdrop");
const warningNotes = document.getElementById("warning-notes");
let pauseTimer = null;
let skippedRules = []; // rules the ledger says are Improving/Retired

// Copies the text into the backdrop, wrapping flagged spans in <mark>.
// Uses text nodes only, so the text can never run as code.
function drawBackdrop(issues) {
  const text = essayBox.value;
  backdrop.replaceChildren();
  let position = 0;
  for (const issue of issues) {
    if (issue.start < position) continue; // skip overlaps
    backdrop.append(text.slice(position, issue.start));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(issue.start, issue.end);
    backdrop.append(mark);
    position = issue.end;
  }
  // The extra new line keeps the last line the same height as in the textarea.
  backdrop.append(text.slice(position) + "\n");
  backdrop.scrollTop = essayBox.scrollTop;
}

// One quiet line of text under the box, one entry per rule that fired.
function showNotes(issues) {
  const messages = [...new Set(issues.map((issue) => issue.message))];
  warningNotes.textContent = messages.join(" ");
}

async function loadSkippedRules() {
  try {
    const response = await fetch("/api/ledger");
    if (response.ok) skippedRules = rulesToSkip(await response.json());
  } catch {
    // No ledger? Then no rule is switched off.
  }
}

function runChecks() {
  const issues = warningsToggle.checked ? findWritingIssues(essayBox.value, skippedRules) : [];
  drawBackdrop(issues);
  showNotes(issues);
}

// Typing removes the underlines at once (they would sit in the wrong place),
// then they come back after the pause.
function onTypingForWarnings() {
  clearTimeout(pauseTimer);
  drawBackdrop([]);
  showNotes([]);
  if (warningsToggle.checked) pauseTimer = setTimeout(runChecks, PAUSE_MS);
}

essayBox.addEventListener("input", onTypingForWarnings);
essayBox.addEventListener("scroll", function () {
  backdrop.scrollTop = essayBox.scrollTop;
});

warningsToggle.addEventListener("change", async function () {
  clearTimeout(pauseTimer);
  if (warningsToggle.checked) {
    await loadSkippedRules(); // fresh ledger every time you turn it on
    pauseTimer = setTimeout(runChecks, PAUSE_MS);
  } else {
    runChecks();
  }
});

// ---- The draft (saved in this browser, so a reload or a tap on the nav never loses it) ----
// One draft only, the latest, with no date: writing from yesterday still comes back.
// It stays after a check (the text belongs with its result); an empty box removes it.
// Storage can be blocked (private windows), so every read and write is in try/catch.
const DRAFT_KEY = "betterwrite-freewrite-draft";
const DRAFT_PAUSE_MS = 500;
const draftNote = document.getElementById("draft-note");
let draftTimer = null;

function saveDraft() {
  clearTimeout(draftTimer);
  try {
    if (essayBox.value.trim()) localStorage.setItem(DRAFT_KEY, essayBox.value);
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // No storage: the page still works, the draft is just not kept.
  }
}

essayBox.addEventListener("input", function () {
  draftNote.hidden = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, DRAFT_PAUSE_MS);
});
// Leaving the page within the pause still saves the last words.
window.addEventListener("pagehide", saveDraft);

function restoreDraft() {
  let saved = null;
  try {
    saved = localStorage.getItem(DRAFT_KEY);
  } catch {
    return;
  }
  // Only into an empty box: never over text the browser already put back.
  if (!saved || essayBox.value) return;
  essayBox.value = saved;
  updateWordCount();
  draftNote.hidden = false;
}

restoreDraft();
drawBackdrop([]);
