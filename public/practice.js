// Lesson and quiz ladder. On the ledger page, ledger.js calls addPractice() for each
// pattern whose status is Learning. The grammar fix page (fix.js) uses runQuiz() only.
// Answers are checked and saved by the server.
// Uses makeElement() from ledger.js or fix.js.
const STEP_NAMES = ["pick", "fill", "rewrite", "own"];
const STEP_TITLES = {
  pick: "Step 1 of 4: pick the correct sentence",
  fill: "Step 2 of 4: fill the gap",
  rewrite: "Step 3 of 4: rewrite the sentence correctly",
  own: "Step 4 of 4: write your own sentence",
};

let lessonsPromise = null;
function loadLessons() {
  if (!lessonsPromise) {
    lessonsPromise = fetch("/api/lessons").then((response) => {
      if (!response.ok) throw new Error("bad status");
      return response.json();
    });
  }
  return lessonsPromise;
}

function newQuizId() {
  return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random();
}

function addPractice(card, pattern) {
  const details = document.createElement("details");
  details.className = "practice";
  details.appendChild(makeElement("summary", "Lesson and practice"));
  const body = document.createElement("div");
  details.appendChild(body);
  card.appendChild(details);

  let loaded = false;
  details.addEventListener("toggle", async () => {
    if (!details.open || loaded) return;
    try {
      const lessons = await loadLessons();
      if (!lessons[pattern]) {
        body.appendChild(makeElement("p", "There is no lesson for this pattern yet."));
      } else {
        showLesson(body, pattern, lessons[pattern]);
      }
      loaded = true;
    } catch (error) {
      body.textContent = "Could not load the lesson. Is the server running?";
    }
  });
}

function showLesson(body, pattern, entry) {
  const { lesson } = entry;
  body.textContent = "";
  body.appendChild(makeElement("h4", entry.title));
  body.appendChild(makeElement("p", lesson.when));
  body.appendChild(makeElement("p", "Pattern: " + lesson.pattern));
  body.appendChild(makeElement("p", "Examples:"));
  const examples = document.createElement("ul");
  for (const text of lesson.examples) examples.appendChild(makeElement("li", text));
  body.appendChild(examples);
  body.appendChild(makeElement("p", "Traps:"));
  const traps = document.createElement("ul");
  for (const text of lesson.traps) traps.appendChild(makeElement("li", text));
  body.appendChild(traps);

  const start = makeElement("button", "Start the quiz");
  start.type = "button";
  const quizBox = document.createElement("div");
  start.addEventListener("click", () => {
    start.hidden = true;
    runQuiz(quizBox, pattern, entry.quiz, () => {
      start.hidden = false;
      start.textContent = "Do the quiz again";
      quizBox.textContent = "";
    });
  });
  body.appendChild(start);
  body.appendChild(quizBox);
}

// Runs the four steps one after another. Each run has its own quizId (one session).
// finishLabel is the last button ("Close" on the ledger page).
function runQuiz(box, pattern, quiz, onFinish, finishLabel = "Close") {
  const quizId = newQuizId();
  let stepNumber = 0;
  let correctCount = 0;

  function showStep() {
    box.textContent = "";
    if (stepNumber >= STEP_NAMES.length) {
      box.appendChild(makeElement("p", "Quiz done: " + correctCount + " of 4 correct. Your answers were saved as practice. Only correct use in your own essays can retire a pattern.", "ok"));
      const again = makeElement("button", finishLabel);
      again.type = "button";
      again.addEventListener("click", onFinish);
      box.appendChild(again);
      // The next line of the day's to-do (todo-next.js, on every page with the menu): a quiz done here, on the grammar
      // fix page or under a lesson on My ledger, ticks the grammar fix line.
      if (typeof todoNext !== "undefined") {
        const next = document.createElement("div");
        box.appendChild(next);
        todoNext.show(next, { from: "fix" });
      }
      return;
    }

    const step = STEP_NAMES[stepNumber];
    const items = step === "own" ? [quiz.own] : quiz[step];
    const item = Math.floor(Math.random() * items.length);
    const question = items[item];

    box.appendChild(makeElement("h4", STEP_TITLES[step], "quiz-step"));
    box.appendChild(makeElement("p", question.prompt, "quiz-prompt"));

    let getAnswer;
    if (step === "pick") {
      const group = document.createElement("div");
      group.className = "quiz-options";
      question.options.forEach((option, index) => {
        const label = document.createElement("label");
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "pick";
        radio.value = index;
        label.appendChild(radio);
        label.appendChild(document.createTextNode(" " + option));
        group.appendChild(label);
      });
      box.appendChild(group);
      getAnswer = () => {
        const chosen = group.querySelector("input:checked");
        return chosen ? Number(chosen.value) : null;
      };
    } else {
      const input = document.createElement(step === "own" ? "textarea" : "input");
      if (step === "own") input.rows = 2;
      input.maxLength = 300;
      input.setAttribute("aria-label", "Your answer");
      box.appendChild(input);
      getAnswer = () => (input.value.trim() === "" ? null : input.value);
    }

    const check = makeElement("button", "Check");
    check.type = "button";
    const feedback = makeElement("p", "");
    feedback.setAttribute("role", "status");
    box.appendChild(check);
    box.appendChild(feedback);

    check.addEventListener("click", async () => {
      const answer = getAnswer();
      if (answer === null) {
        feedback.textContent = "Answer first.";
        return;
      }
      check.disabled = true;
      try {
        const response = await fetch("/api/practice", {
          method: "POST",
          body: JSON.stringify({ pattern, step, item, answer, quizId }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          feedback.textContent = data.error || "Could not check that answer.";
          feedback.className = "warning";
          check.disabled = false;
          return;
        }
        // "avoided" (own sentence did not use the pattern): let the user try again.
        if (data.outcome === "avoided") {
          feedback.textContent = data.feedback;
          feedback.className = "warning";
          check.disabled = false;
          return;
        }
        if (data.outcome === "correct") correctCount++;
        feedback.className = data.outcome === "correct" ? "ok" : "warning";
        feedback.textContent = data.feedback + (data.expected ? " A correct version: " + data.expected : "");
        // A right answer is a tiny moment (moments.js, on the pages that load it); a wrong one has none.
        if (data.outcome === "correct" && typeof Moments !== "undefined") Moments.tiny({ pop: feedback });
        const next = makeElement("button", stepNumber === STEP_NAMES.length - 1 ? "Finish" : "Next step");
        next.type = "button";
        next.addEventListener("click", () => {
          stepNumber++;
          showStep();
        });
        box.appendChild(next);
      } catch (error) {
        feedback.textContent = "Could not reach the server.";
        feedback.className = "warning";
        check.disabled = false;
      }
    });
  }

  showStep();
}
