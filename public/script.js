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
    const data = await response.json();

    if (!response.ok) {
      showMessage(data.error || "Something went wrong.", "warning");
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
