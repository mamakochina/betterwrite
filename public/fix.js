// The grammar fix page (fix.html?pattern=<id>): the lesson for one of my recurring mistakes,
// then the 4-step quiz from practice.js (pick, fill, rewrite, write your own sentence).
// Answers are checked and saved as practice by the server; practice alone never retires a pattern.
const fixPattern = new URLSearchParams(window.location.search).get("pattern");

// Makes a small element with text. textContent keeps any HTML in the text inert.
// practice.js uses it too.
function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function showFixMessage(text) {
  const message = document.getElementById("fix-message");
  message.textContent = text;
  message.hidden = false;
}

// "joining two sentences (...)" -> "Joining two sentences (...)"
function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function fillList(id, items) {
  const list = document.getElementById(id);
  list.textContent = "";
  for (const text of items) list.appendChild(makeElement("li", text));
}

function showFixLesson(entry) {
  const { lesson } = entry;
  document.getElementById("lesson-title").textContent = capitalize(entry.title);
  document.getElementById("lesson-when").textContent = lesson.when;
  document.getElementById("lesson-pattern").textContent = lesson.pattern;
  fillList("lesson-examples", lesson.examples);
  fillList("lesson-traps", lesson.traps);
  document.getElementById("lesson").hidden = false;

  const start = document.getElementById("start");
  const quiz = document.getElementById("quiz");
  start.addEventListener("click", () => {
    start.closest(".btns").hidden = true;
    quiz.hidden = false;
    runQuiz(quiz, fixPattern, entry.quiz, () => {
      window.location.href = "index.html";
    }, "Back to Today");
    quiz.scrollIntoView({ block: "start" });
  });
}

async function loadFix() {
  try {
    const response = await fetch("/api/lessons");
    if (!response.ok) throw new Error("bad status");
    const lessons = await response.json();
    if (!fixPattern || !Object.hasOwn(lessons, fixPattern)) {
      showFixMessage("There is no grammar fix for that mistake. Go back to Today and pick it from there.");
      return;
    }
    showFixLesson(lessons[fixPattern]);
  } catch (error) {
    showFixMessage("Could not load the lesson. Check that the server is running, then reload the page.");
  }
}

loadFix();
