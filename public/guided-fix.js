// The guided fix on the feedback screen. script.js calls guidedFixFor(issue, fixId)
// for each of the top 2 issues and puts the result under that issue.
// It shows ONE hint at a time (locate, category, example, frame) and lets you
// type your own fixed sentence. The server judges it and saves it as practice.

const RUNG_TITLES = ["1. Where to look", "2. What kind of mistake", "3. An example on another topic", "4. A frame to fill in"];
const LAST_RUNG = RUNG_TITLES.length;

// Calls our own server (never the AI directly). Returns { ok, data }.
async function postJson(url, body) {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { ok: response.ok, data: await response.json() };
  } catch {
    return { ok: false, data: { error: "The app could not be reached. Check your connection, then try again." } };
  }
}

function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text; // textContent, so AI text can never run as code
  if (className) element.className = className;
  return element;
}

// Builds the whole guided-fix box for one issue. "fixId" groups this screen's attempts into one session.
function guidedFixFor(issue, fixId) {
  const box = makeElement("div", "", "guided-fix");
  const openButton = makeElement("button", "Fix it step by step", "secondary");
  openButton.type = "button";
  const panel = makeElement("div", "", "fix-panel");
  panel.hidden = true;
  box.append(openButton, panel);

  const hints = makeElement("div", "", "hints");
  const status = makeElement("p", "", "fix-status");
  status.setAttribute("role", "status");
  const hintButton = makeElement("button", "Show hint 1 of " + LAST_RUNG, "secondary");
  hintButton.type = "button";
  const attemptBox = document.createElement("textarea");
  attemptBox.rows = 2;
  attemptBox.setAttribute("aria-label", "Write your own fixed sentence");
  attemptBox.placeholder = "Write the whole sentence again, fixed, in your own words";
  const checkButton = makeElement("button", "Check my sentence", "");
  checkButton.type = "button";
  const result = makeElement("p", "", "attempt-result");
  result.setAttribute("role", "status");

  panel.append(
    makeElement("p", "Your sentence: “" + issue.sentence + "”", "fix-sentence"),
    hints, hintButton, status, attemptBox, checkButton, result
  );

  let nextRung = 1;

  openButton.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    openButton.textContent = panel.hidden ? "Fix it step by step" : "Hide";
  });

  hintButton.addEventListener("click", async () => {
    hintButton.disabled = true;
    status.textContent = "Getting your hint…";
    const { ok, data } = await postJson("/api/hint", {
      pattern: issue.pattern,
      quote: issue.quote,
      sentence: issue.sentence,
      explanation: issue.explanation,
      rung: nextRung,
    });
    if (!ok) {
      status.textContent = data.error || "That did not work. Try again in a moment.";
      hintButton.disabled = false;
      return;
    }
    status.textContent = "";
    const hintText = makeElement("div", "", "hint");
    hintText.append(makeElement("strong", RUNG_TITLES[data.rung - 1]), makeElement("p", data.hint));
    hints.append(hintText);
    feedbackButtons(hintText, { where: "free_write_hint", issue, rung: data.rung, hintText: data.hint });
    nextRung = data.rung + 1;
    if (data.lastRung) {
      hintButton.hidden = true; // no more hints
    } else {
      hintButton.textContent = "Show hint " + nextRung + " of " + LAST_RUNG;
      hintButton.disabled = false;
    }
  });

  checkButton.addEventListener("click", async () => {
    if (attemptBox.value.trim() === "") {
      result.textContent = "Write your fixed sentence first.";
      return;
    }
    checkButton.disabled = true;
    result.textContent = "Checking your sentence…";
    const { ok, data } = await postJson("/api/attempt", {
      pattern: issue.pattern,
      sentence: issue.sentence,
      attempt: attemptBox.value,
      fixId,
    });
    checkButton.disabled = false;
    if (!ok) {
      result.textContent = data.error || "That did not work. Try again in a moment.";
      return;
    }
    result.textContent = (data.outcome === "correct" ? "Correct. " : "Not yet. ") + data.feedback;
    result.dataset.outcome = data.outcome;
  });

  return box;
}
