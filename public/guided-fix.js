// The guided fix on the feedback screen. script.js calls guidedFixFor(issue, fixId, options)
// for each of the top 2 issues and puts the result under that issue.
// It shows ONE hint at a time (where to look, what is wrong, the same fix on another topic, a
// gap to fill) and lets you type your own fixed sentence. The server judges it and saves it as
// practice. After you have tried (one attempt, or hint 2), "Show me the right sentence" shows
// the sentence with this mistake fixed and why. "Ask the coach" answers your own questions.
//
// options = {
//   rightWords: { words, fix } from the same check, when it knows the right words (or null),
//   putInText(sentence, fixed): puts the fixed sentence in the writing box; true if it could,
// }

const RUNG_TITLES = ["1. Where to look", "2. What is wrong and what to do", "3. The same fix on another topic", "4. Fill the gap"];
const LAST_RUNG = RUNG_TITLES.length;
const ANSWER_AFTER_RUNG = 2; // "Show me the right sentence" appears after this hint (or an attempt)
const MAX_COACH_QUESTIONS = 5; // the same number as the server (guided-fix.js)

// Calls our own server (never the AI directly). Returns { ok, data }.
async function postJson(url, body) {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { ok: response.ok, data: await response.json().catch(() => ({})) };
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

function makeButton(text, className) {
  const button = makeElement("button", text, className);
  button.type = "button";
  return button;
}

// The old and the new sentence with only the words that changed marked: the words both share
// at the start and at the end stay plain. Returns { before, after }, two lists of DOM nodes.
function changedWords(oldText, newText) {
  const a = oldText.split(/(\s+)/);
  const b = newText.split(/(\s+)/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const build = (parts, from, to, tag) => {
    const middle = parts.slice(from, to).join("");
    return [
      document.createTextNode(parts.slice(0, from).join("")),
      middle.trim() ? makeElement(tag, middle) : document.createTextNode(middle),
      document.createTextNode(parts.slice(to).join("")),
    ];
  };
  return { before: build(a, start, endA, "del"), after: build(b, start, endB, "ins") };
}

// Builds the whole guided-fix box for one issue. "fixId" groups this screen's attempts into one session.
function guidedFixFor(issue, fixId, options = {}) {
  const fields = { pattern: issue.pattern, quote: issue.quote, sentence: issue.sentence, explanation: issue.explanation };

  const box = makeElement("div", "", "guided-fix");
  const openButton = makeButton("Fix it step by step", "secondary");
  openButton.setAttribute("aria-expanded", "false");
  const panel = makeElement("div", "", "fix-panel");
  panel.hidden = true;
  box.append(openButton, panel);

  const hints = makeElement("div", "", "hints");
  const status = makeElement("p", "", "fix-status");
  status.setAttribute("role", "status");
  const hintButton = makeButton("Show hint 1 of " + LAST_RUNG, "secondary");
  const attemptBox = document.createElement("textarea");
  attemptBox.rows = 2;
  attemptBox.setAttribute("aria-label", "Write your own fixed sentence");
  attemptBox.placeholder = "Write the whole sentence again, fixed, in your own words";
  const checkButton = makeButton("Check my sentence", "");
  const result = makeElement("p", "", "attempt-result");
  result.setAttribute("role", "status");

  // "Show me the right sentence": hidden until I have tried.
  const answerButton = makeButton("Show me the right sentence", "secondary answer-btn");
  answerButton.hidden = true;
  const answerStatus = makeElement("p", "", "fix-status");
  answerStatus.setAttribute("role", "status");
  const answerBox = makeElement("div", "", "fix-answer");
  answerBox.hidden = true;

  // "Still not clear? Ask the coach": my own question about this mistake, answered under it.
  const coach = document.createElement("details");
  coach.className = "coach";
  const coachLog = makeElement("div", "", "coach-log");
  const coachForm = document.createElement("form");
  coachForm.className = "coach-form";
  const questionBox = document.createElement("textarea");
  questionBox.rows = 2;
  questionBox.maxLength = 300;
  questionBox.setAttribute("aria-label", "Your question about this mistake");
  questionBox.placeholder = "For example: Why is this wrong? Can I say it another way?";
  const askButton = makeElement("button", "Ask the coach", "secondary");
  askButton.type = "submit";
  const coachStatus = makeElement("p", "", "fix-status");
  coachStatus.setAttribute("role", "status");
  coachForm.append(questionBox, askButton);
  coach.append(makeElement("summary", "Still not clear? Ask the coach"), coachLog, coachForm, coachStatus);

  panel.append(
    makeElement("p", "Your sentence: “" + issue.sentence + "”", "fix-sentence"),
    hints, hintButton, status, attemptBox, checkButton, result,
    answerButton, answerStatus, answerBox, coach
  );

  let nextRung = 1;
  const shownHints = []; // sent with each new hint, so it builds on them
  let revealed = false; // I have seen the right sentence
  const earlierQuestions = []; // [{ question, answer }]

  const showAnswerButton = () => {
    if (!revealed) answerButton.hidden = false;
  };

  openButton.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    openButton.textContent = panel.hidden ? "Fix it step by step" : "Hide";
    openButton.setAttribute("aria-expanded", String(!panel.hidden));
  });

  hintButton.addEventListener("click", async () => {
    hintButton.disabled = true;
    status.textContent = "Getting your hint…";
    const { ok, data } = await postJson("/api/hint", { ...fields, rung: nextRung, earlier: shownHints });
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
    shownHints.push(data.hint);
    nextRung = data.rung + 1;
    if (data.rung >= ANSWER_AFTER_RUNG) showAnswerButton();
    if (data.lastRung) {
      hintButton.hidden = true; // no more hints
    } else {
      hintButton.textContent = "Show hint " + nextRung + " of " + LAST_RUNG;
      hintButton.disabled = false;
    }
  });

  // "Put it in my text": swaps my sentence in the writing box for the new one.
  function putButton(newSentence) {
    const button = makeButton("Put it in my text", "linkbtn put-btn");
    button.addEventListener("click", () => {
      const done = options.putInText(issue.sentence, newSentence);
      button.replaceWith(makeElement("span", done
        ? "Done: it is in your writing box."
        : "Your sentence in the writing box has changed, so copy it in yourself.", "put-note"));
    });
    return button;
  }

  checkButton.addEventListener("click", async () => {
    if (attemptBox.value.trim() === "") {
      result.textContent = "Write your fixed sentence first.";
      return;
    }
    checkButton.disabled = true;
    result.textContent = "Checking your sentence…";
    const { ok, data } = await postJson("/api/attempt", {
      ...fields, // the words and the note too, so the judge checks this problem
      attempt: attemptBox.value,
      fixId,
      revealed,
    });
    checkButton.disabled = false;
    if (!ok) {
      result.textContent = data.error || "That did not work. Try again in a moment.";
      return;
    }
    result.textContent = (data.outcome === "correct" ? "Correct. " : "Not yet. ") + data.feedback;
    result.dataset.outcome = data.outcome;
    if (data.outcome === "correct" && options.putInText) result.append(" ", putButton(attemptBox.value.trim()));
    showAnswerButton(); // I have tried
  });

  answerButton.addEventListener("click", async () => {
    answerButton.disabled = true;
    answerStatus.textContent = "Getting the right sentence…";
    const { ok, data } = await postJson("/api/answer", { ...fields, tried: true, rightWords: options.rightWords || null });
    answerButton.disabled = false;
    if (!ok) {
      answerStatus.textContent = data.error || "That did not work. Try again in a moment.";
      return;
    }
    answerStatus.textContent = "";
    revealed = true;
    answerButton.hidden = true;
    const { before, after } = changedWords(issue.sentence, data.fixed_sentence);
    const was = makeElement("p", "", "fix-was");
    was.append(makeElement("span", "Your sentence", "fix-label"), ...before);
    const now = makeElement("p", "", "fix-now");
    now.append(makeElement("span", "The right sentence", "fix-label"), ...after);
    answerBox.replaceChildren(was, now, makeElement("p", data.why, "fix-why"));
    if (options.putInText) answerBox.append(putButton(data.fixed_sentence));
    answerBox.hidden = false;
  });

  coachForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const question = questionBox.value.trim();
    if (!question) {
      coachStatus.textContent = "Write your question first.";
      return;
    }
    askButton.disabled = true;
    coachStatus.textContent = "The coach is thinking…";
    const { ok, data } = await postJson("/api/ask", { ...fields, question, earlier: earlierQuestions, revealed });
    askButton.disabled = false;
    if (!ok) {
      coachStatus.textContent = data.error || "That did not work. Try again in a moment.";
      return;
    }
    coachStatus.textContent = "";
    earlierQuestions.push({ question, answer: data.answer });
    const pair = makeElement("div", "", "coach-pair");
    pair.append(makeElement("p", question, "coach-q"), makeElement("p", data.answer, "coach-a"));
    coachLog.append(pair);
    questionBox.value = "";
    if (earlierQuestions.length >= MAX_COACH_QUESTIONS) {
      coachForm.hidden = true;
      coachStatus.textContent = "That is " + MAX_COACH_QUESTIONS + " questions about this mistake.";
    }
  });

  return box;
}
