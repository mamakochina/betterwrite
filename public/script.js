const MIN_WORDS = 120;
const MAX_WORDS = 250;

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

  const inRange = count >= MIN_WORDS && count <= MAX_WORDS;
  wordCountText.classList.toggle("in-range", inRange);
}

// Run every time the text changes.
// Typing also clears any old message, so the page stays quiet while you write.
essayBox.addEventListener("input", function () {
  updateWordCount();
  showMessage("", "");
});

const submitButton = document.getElementById("submit");
const messageText = document.getElementById("message");

// Shows a message under the button. "kind" is "warning", "ok", or "" (for none).
function showMessage(text, kind) {
  messageText.textContent = text;
  messageText.className = kind;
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
    showMessage("Too short: " + count + " words. Write at least " + MIN_WORDS + ".", "warning");
    return;
  }
  if (count > MAX_WORDS) {
    showMessage("Too long: " + count + " words. Keep it under " + MAX_WORDS + ".", "warning");
    return;
  }

  // Turn the button off while we wait, so one click can't cost money twice.
  submitButton.disabled = true;
  resultBox.hidden = true;
  showMessage("Analyzing... this can take up to a minute.", "");

  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: essayBox.value }),
    });
    // The reply might not be JSON (for example if something broke in between).
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      showMessage(data.error || "Something went wrong. Please try again.", "warning");
    } else {
      showMessage("", "");
      showResult(data);
    }
  } catch {
    showMessage("Could not reach the server. Is it running?", "warning");
  } finally {
    submitButton.disabled = false;
  }
});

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

drawBackdrop([]);
