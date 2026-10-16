// The Learn words page: a round of 5 words and four small games (meet, pick, gap, match).
// The server decides if an answer is right and when a word counts as learned (learn-words.js,
// POST /api/learn/answer); this file only draws the games and sends the answers.
// Everything from the server is added as plain text, never as HTML.

const el = (id) => document.getElementById(id);

const GAME_LIST = [
  { id: "meet", name: "Meet the words", about: "See each word with its meaning and an example.", scored: false },
  { id: "pick", name: "Pick the stronger word", about: "Choose the C1 word that can replace a weak one.", scored: true },
  { id: "gap", name: "Fill the gap", about: "Type the C1 word that fits the sentence.", scored: true },
  { id: "match", name: "Match pairs", about: "Match each C1 word to its meaning.", scored: true },
];

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// A sentence with one part highlighted (a <mark>). span = { start, end } or null.
function sentenceWithMark(text, span, className) {
  const p = make("p", className || "learn-sentence");
  if (!span) {
    p.textContent = text;
    return p;
  }
  const mark = make("mark", "", text.slice(span.start, span.end));
  p.append(text.slice(0, span.start), mark, text.slice(span.end));
  return p;
}

// Where the C1 word is in its example (for the highlight on the cards and in feedback).
function c1Span(word) {
  const found = new RegExp("(^|[^A-Za-z])(" + word.c1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+") + ")(?![A-Za-z])", "i").exec(word.example);
  if (!found) return null;
  const start = found.index + found[1].length;
  return { start, end: start + found[2].length };
}

let learn = null; // the last answer of GET /api/learn
let results = null; // this play: { right, total, learned: [c1 words] }

function showMessage(text) {
  const box = el("page-message");
  box.textContent = text;
  box.hidden = !text;
}

async function postAnswer(wordId, game, answer) {
  const response = await fetch("/api/learn/answer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wordId, game, answer }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The answer was not saved.");
  results.total += 1;
  if (data.correct) results.right += 1;
  if (data.justLearned) results.learned.push(data.answer);
  return data;
}

// The line after an answer: right or not, the word and its meaning, and good news if the word
// is now learned.
function feedbackLine(data, word) {
  const box = make("div", "learn-feedback " + (data.correct ? "right" : "wrong"));
  box.append(make("strong", "", data.correct ? "Correct. " : "Not this time. "));
  box.append(make("span", "", "“" + word.c1 + "” means: " + word.meaning + "."));
  if (data.justLearned) {
    box.append(
      make(
        "p",
        "learn-win",
        word.underline
          ? "You have learned “" + word.c1 + "”. It now gets a blue underline when you write “" + word.weak[0] + "”, and it is in your Word bank."
          : "You have learned “" + word.c1 + "”. It is in your Word bank: try to use it in your writing."
      )
    );
  } else if (data.correct && data.status === "learning") {
    box.append(make("p", "learn-note", "Right on " + data.correctDays + " of " + learn.learnedDays + " days. Come back on another day to learn it."));
  }
  return box;
}

// Clears the stage and puts a step line and a title on it. Returns the stage.
function startStep(gameName, position, total) {
  const stage = el("stage");
  stage.replaceChildren();
  stage.append(make("p", "learn-step", gameName + (total ? " · " + position + " of " + total : "")));
  return stage;
}

// Waits for a click on a "Next" button that is added to the stage.
function waitForNext(stage, label) {
  return new Promise((resolve) => {
    const next = make("button", "btn", label);
    next.type = "button";
    next.addEventListener("click", resolve);
    stage.append(next);
    next.focus();
  });
}

// ---- Game 1: meet the words (cards, nothing is scored) ----
async function playMeet(round) {
  for (let i = 0; i < round.length; i++) {
    const word = round[i];
    const stage = startStep("Meet the words", i + 1, round.length);
    const card = make("div", "learn-card");
    const title = make("h3", "learn-word");
    title.append(make("span", "weak", word.weak[0]), " → ", make("span", "strong", word.c1));
    card.append(title, make("p", "learn-meaning", word.meaning), sentenceWithMark(word.example, c1Span(word), "learn-sentence"));
    stage.append(card);
    await waitForNext(stage, i === round.length - 1 ? "Done" : "Next word");
  }
}

// ---- Game 2: pick the stronger word ----
async function playPick(round) {
  const order = shuffle(round);
  for (let i = 0; i < order.length; i++) {
    const word = order[i];
    const stage = startStep("Pick the stronger word", i + 1, order.length);
    const weakText = word.weakMark ? word.weakSentence.slice(word.weakMark.start, word.weakMark.end) : word.weak[0];
    stage.append(make("p", "learn-prompt", "Which C1 word can replace “" + weakText + "” here?"));
    stage.append(sentenceWithMark(word.weakSentence, word.weakMark));
    const options = make("div", "learn-options");
    const feedback = make("div", "learn-feedback-slot");
    const buttons = shuffle([word.c1, ...word.distractors]).map((text) => {
      const button = make("button", "learn-option", text);
      button.type = "button";
      return button;
    });
    options.append(...buttons);
    stage.append(options, feedback);
    buttons[0].focus();

    await new Promise((resolve) => {
      for (const button of buttons) {
        button.addEventListener("click", async () => {
          buttons.forEach((b) => (b.disabled = true));
          const data = await postAnswer(word.id, "pick", button.textContent);
          button.classList.add(data.correct ? "right" : "wrong");
          if (!data.correct) buttons.find((b) => b.textContent === data.answer).classList.add("right");
          feedback.replaceChildren(feedbackLine(data, word));
          resolve();
        });
      }
    });
    await waitForNext(stage, i === order.length - 1 ? "Done" : "Next");
  }
}

// ---- Game 3: fill the gap (type the word) ----
async function playGap(round) {
  const order = shuffle(round);
  for (let i = 0; i < order.length; i++) {
    const word = order[i];
    const stage = startStep("Fill the gap", i + 1, order.length);
    stage.append(make("p", "learn-prompt", "Type the C1 word that fits. Clue: " + word.meaning + "."));
    stage.append(sentenceWithMark(word.gap.text, null));
    const form = make("form", "learn-gap");
    const input = make("input");
    input.type = "text";
    input.autocomplete = "off";
    input.autocapitalize = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", "The missing word. It starts with " + word.gap.firstLetter + ".");
    input.placeholder = "Starts with “" + word.gap.firstLetter + "”";
    const submit = make("button", "btn", "Check");
    submit.type = "submit";
    form.append(input, submit);
    const feedback = make("div", "learn-feedback-slot");
    stage.append(form, feedback);
    input.focus();

    await new Promise((resolve) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!input.value.trim()) return;
        input.disabled = true;
        submit.disabled = true;
        const data = await postAnswer(word.id, "gap", input.value);
        input.classList.add(data.correct ? "right" : "wrong");
        feedback.replaceChildren(feedbackLine(data, word), sentenceWithMark(word.example, c1Span(word), "learn-sentence small"));
        resolve();
      });
    });
    await waitForNext(stage, i === order.length - 1 ? "Done" : "Next");
  }
}

// ---- Game 4: match the C1 words to their meanings ----
// The first try for each word is the one that counts (and is sent to the server); later tries
// in the same game only let me find the right pair.
async function playMatch(round) {
  const stage = startStep("Match pairs", 0, 0);
  stage.append(make("p", "learn-prompt", "Tap a word, then tap its meaning."));
  const board = make("div", "learn-match");
  const wordsColumn = make("div", "learn-col");
  const meaningsColumn = make("div", "learn-col");
  const feedback = make("p", "learn-note");
  feedback.setAttribute("role", "status");
  const tried = new Set();
  let chosen = null;
  let left = round.length;

  const wordButtons = shuffle(round).map((word) => {
    const button = make("button", "learn-option", word.c1);
    button.type = "button";
    button.dataset.id = word.id;
    return button;
  });
  const meaningButtons = shuffle(round).map((word) => {
    const button = make("button", "learn-option small", word.meaning);
    button.type = "button";
    button.dataset.meaning = word.meaning;
    return button;
  });
  wordsColumn.append(...wordButtons);
  meaningsColumn.append(...meaningButtons);
  board.append(wordsColumn, meaningsColumn);
  stage.append(board, feedback);
  wordButtons[0].focus();

  await new Promise((resolve) => {
    for (const button of wordButtons) {
      button.addEventListener("click", () => {
        if (chosen) chosen.classList.remove("picked");
        chosen = button;
        button.classList.add("picked");
        feedback.textContent = "Now tap the meaning of “" + button.textContent + "”.";
      });
    }
    for (const button of meaningButtons) {
      button.addEventListener("click", async () => {
        if (!chosen) {
          feedback.textContent = "Tap a word first.";
          return;
        }
        const word = round.find((w) => w.id === chosen.dataset.id);
        let correct;
        if (!tried.has(word.id)) {
          tried.add(word.id);
          correct = (await postAnswer(word.id, "match", button.dataset.meaning)).correct;
        } else {
          correct = button.dataset.meaning === word.meaning;
        }
        if (correct) {
          chosen.classList.remove("picked");
          for (const done of [chosen, button]) {
            done.classList.add("right");
            done.disabled = true;
          }
          feedback.textContent = "Yes. “" + word.c1 + "” means: " + word.meaning + ".";
          chosen = null;
          left -= 1;
          if (left === 0) resolve();
        } else {
          button.classList.add("wrong");
          setTimeout(() => button.classList.remove("wrong"), 700);
          feedback.textContent = "Not that one. Try another meaning.";
        }
      });
    }
  });
  await waitForNext(stage, "Done");
}

const PLAYERS = { meet: playMeet, pick: playPick, gap: playGap, match: playMatch };

// ---- A play: one game, or the whole round in a row ----
async function play(kinds) {
  results = { right: 0, total: 0, learned: [] };
  showMessage("");
  el("home").hidden = true;
  el("words-section").hidden = true;
  el("stage").hidden = false;
  try {
    for (const kind of kinds) await PLAYERS[kind](learn.round);
  } catch (error) {
    showMessage(error.message + " Your earlier answers are saved.");
    await backHome();
    return;
  }
  drawSummary();
}

function drawSummary() {
  const stage = el("stage");
  stage.replaceChildren();
  stage.append(make("h2", "", "Round finished"));
  stage.firstChild.tabIndex = -1;
  if (results.total > 0) stage.append(make("p", "learn-prompt", "You answered " + results.right + " of " + results.total + " right."));
  if (results.learned.length > 0) {
    stage.append(make("p", "learn-win", "Newly learned: " + results.learned.join(", ") + ". Write the weak word on Today or Free write and you will see a blue underline with this word."));
  } else {
    stage.append(make("p", "learn-note", "A word is learned when you answer it right on 2 different days. Come back tomorrow to finish the words you started."));
  }
  const again = make("button", "btn", "Next round");
  again.type = "button";
  again.addEventListener("click", backHome);
  stage.append(again);
  stage.firstChild.focus();
}

async function backHome() {
  el("stage").hidden = true;
  el("home").hidden = false;
  await load();
}

// ---- The home part: counts, today's words, game buttons, my words ----
function drawHome() {
  const counts = learn.counts;
  el("counts").textContent = counts.learned + " of " + counts.total + " words learned · " + counts.learning + " in progress · " + counts.new + " new";

  const list = el("round-words");
  list.replaceChildren();
  for (const word of learn.round) {
    const item = make("li", "");
    item.append(make("strong", "", word.c1), make("span", "learn-instead", " instead of “" + word.weak[0] + "”"));
    list.append(item);
  }
  const empty = learn.round.length === 0;
  el("play-all").hidden = empty;
  el("round-empty").hidden = !empty;

  const games = el("game-buttons");
  games.replaceChildren();
  if (!empty) {
    for (const game of GAME_LIST) {
      const button = make("button", "learn-game");
      button.type = "button";
      button.append(make("strong", "", game.name), make("span", "", game.about));
      button.addEventListener("click", () => play([game.id]));
      games.append(button);
    }
  }

  const words = el("learn-list");
  words.replaceChildren();
  for (const word of learn.words) {
    const item = make("li", "learn-row " + word.status);
    item.append(make("span", "learn-pair", word.weak + " → " + word.c1));
    item.append(make("span", "learn-meaning-small", word.meaning));
    const pips = make("span", "pips");
    pips.setAttribute("aria-hidden", "true");
    for (let i = 0; i < learn.learnedDays; i++) pips.append(make("span", i < word.correctDays ? "pip on" : "pip"));
    const state = word.status === "learned" ? "Learned" : "Right on " + word.correctDays + " of " + learn.learnedDays + " days";
    item.append(pips, make("span", "learn-state", state));
    words.append(item);
  }
  el("words-section").hidden = learn.words.length === 0;
}

async function load() {
  try {
    const response = await fetch("/api/learn");
    if (!response.ok) throw new Error();
    learn = await response.json();
  } catch {
    showMessage("Could not load the words just now. Reload the page to try again.");
    el("home").hidden = true;
    return;
  }
  drawHome();
}

el("play-all").addEventListener("click", () => play(["meet", "pick", "gap", "match"]));
load();
