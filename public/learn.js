// The Learn words page: a round of 5 words and nine small games, easiest first.
//   Get to know the words: meet, pick, match, spot, build (you choose or arrange).
//   Remember them: fill the gap, say it from memory (you type the word).
//   Use them: rewrite a sentence, write your own sentence.
// The server decides if an answer is right and when a word counts as learned (learn-words.js,
// POST /api/learn/answer); this file only draws the games and sends the answers. The games, their
// order and their level come from GET /api/learn, so there is one list for the page and the rules.
// A wrong answer comes back once at the end of its game as a "second chance": it is checked but
// not saved, because I have just seen the right answer. Everything from the server is added as
// plain text, never as HTML.

const el = (id) => document.getElementById(id);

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
let results = null; // this play: { right, total, learned: [c1 words], words: [c1 words] }
let path = { index: 1, total: 1 }; // which game of the play I am in

const gameInfo = (id) => learn.games.find((g) => g.id === id);

function showMessage(text) {
  const box = el("page-message");
  box.textContent = text;
  box.hidden = !text;
}

// Sends one answer. practice = a second chance: checked, not saved, not counted.
async function postAnswer(wordId, game, answer, practice) {
  const response = await fetch("/api/learn/answer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wordId, game, answer, practice: practice === true }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The answer was not saved.");
  if (!practice) {
    results.total += 1;
    if (data.correct) results.right += 1;
    if (data.justLearned) results.learned.push(data.answer);
  }
  return data;
}

// The box after an answer: right or not, what the word means, and the word in a sentence.
// say = { lead, text, exampleLabel } to change the words for a game.
function feedbackLine(data, word, say = {}) {
  const game = gameInfo(say.game);
  const box = make("div", "learn-feedback " + (data.correct ? "right" : "wrong"));
  box.append(make("strong", "", (say.lead || (data.correct ? "Correct." : "Not this time.")) + " "));
  box.append(make("span", "", say.text || "“" + word.c1 + "” means: " + word.meaning + "."));
  const example = sentenceWithMark(word.example, c1Span(word), "learn-sentence small");
  example.prepend(make("span", "learn-label", (say.exampleLabel || "Example") + ": "));
  box.append(example);
  el("learn-announce").textContent = box.textContent;
  if (data.notes && data.notes.length > 0) box.append(make("p", "learn-note", data.notes.join(" ")));
  if (data.practice) {
    box.append(make("p", "learn-note", "Second chance: this answer is not saved. It only helps you remember."));
  } else if (data.justLearned) {
    box.append(
      make(
        "p",
        "learn-win",
        word.underline
          ? "You have learned “" + word.c1 + "”. It now gets a blue underline when you write “" + word.weak[0] + "”, and it is in your Word bank."
          : "You have learned “" + word.c1 + "”. It is in your Word bank: try to use it in your writing."
      )
    );
  } else if (data.correct && data.status === "learning" && game && game.counts) {
    box.append(make("p", "learn-note", "Right on " + data.correctDays + " of " + learn.learnedDays + " days. Come back on another day to learn it."));
  }
  return box;
}

// Clears the stage and puts the leave button, the level line and the step line on it.
function startStep(gameId, position, total, practice) {
  const game = gameInfo(gameId);
  const stage = el("stage");
  stage.replaceChildren();
  const top = make("div", "learn-top");
  const parts = [];
  if (path.total > 1) parts.push("Game " + path.index + " of " + path.total);
  parts.push(game.levelName);
  if (game.counts) parts.push("Counts towards learned");
  top.append(make("p", "learn-path", parts.join(" · ")));
  const leave = make("button", "learn-leave", "Stop and go back");
  leave.type = "button";
  leave.addEventListener("click", leaveGame);
  top.append(leave);
  stage.append(top);
  const where = total ? " · " + (practice ? "second chance " : "") + position + " of " + total : "";
  stage.append(make("p", "learn-step", game.name + where));
  return stage;
}

// A quiet "Rate this game" link under the last screen of a game (report-wrong.js). A vote only
// goes to the problem log; it never changes a word or a result.
function addRate(stage, gameId) {
  if (typeof feedbackButtons !== "function") return;
  const rate = make("div", "learn-rate");
  stage.append(rate);
  feedbackButtons(rate, { where: "learn_game", gameId, words: learn.round.map((w) => w.c1) }, { folded: "Rate this game" });
}

// Waits for a click on a "Next" button that is added to the stage. With a gameId (the last
// screen of a game) a rating link sits under the button.
function waitForNext(stage, label, gameId) {
  return new Promise((resolve) => {
    const next = make("button", "btn", label);
    next.type = "button";
    next.addEventListener("click", resolve);
    stage.append(next);
    if (gameId) addRate(stage, gameId);
    next.focus();
  });
}

// Runs a game that asks one question on each screen. draw(word, stage, send) draws the question
// and gives back the server's answer once it has drawn the feedback. A wrong answer comes back
// once at the end as a second chance (retry = true), checked but not saved.
async function runQuestions(gameId, round, draw, retry) {
  const order = shuffle(round);
  const again = [];
  for (let i = 0; i < order.length; i++) {
    const word = order[i];
    const stage = startStep(gameId, i + 1, order.length, false);
    const data = await draw(word, stage, (answer) => postAnswer(word.id, gameId, answer, false));
    if (!data.correct && retry) again.push(word);
    await waitForNext(stage, i === order.length - 1 && again.length === 0 ? "Done" : "Next", i === order.length - 1 && again.length === 0 ? gameId : null);
  }
  for (let i = 0; i < again.length; i++) {
    const word = again[i];
    const stage = startStep(gameId, i + 1, again.length, true);
    await draw(word, stage, (answer) => postAnswer(word.id, gameId, answer, true));
    await waitForNext(stage, i === again.length - 1 ? "Done" : "Next", i === again.length - 1 ? gameId : null);
  }
}

// ---- Game 1: meet the words (cards, nothing is scored) ----
async function playMeet(round) {
  for (let i = 0; i < round.length; i++) {
    const word = round[i];
    const stage = startStep("meet", i + 1, round.length, false);
    const card = make("div", "learn-card");
    const title = make("h3", "learn-word");
    title.append(make("span", "weak", word.weak[0]), " → ", make("span", "strong", word.c1));
    card.append(title, make("p", "learn-meaning", word.meaning), sentenceWithMark(word.example, c1Span(word), "learn-sentence"));
    stage.append(card);
    await waitForNext(stage, i === round.length - 1 ? "Done" : "Next word", i === round.length - 1 ? "meet" : null);
  }
}

// ---- Game 2: pick the stronger word ----
function drawPick(word, stage, send) {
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
  return new Promise((resolve, reject) => {
    for (const button of buttons) {
      button.addEventListener("click", async () => {
        buttons.forEach((b) => (b.disabled = true));
        try {
          const data = await send(button.textContent);
          button.classList.add(data.correct ? "right" : "wrong");
          if (!data.correct) buttons.find((b) => b.textContent === data.answer).classList.add("right");
          feedback.replaceChildren(feedbackLine(data, word, { game: "pick" }));
          resolve(data);
        } catch (error) {
          reject(error);
        }
      });
    }
  });
}

// ---- Game 3: match the C1 words to their meanings ----
// The first try for each word is the one that counts (and is sent to the server); later tries
// in the same game only let me find the right pair.
async function playMatch(round) {
  const stage = startStep("match", 0, 0, false);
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

  await new Promise((resolve, reject) => {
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
        try {
          if (!tried.has(word.id)) {
            tried.add(word.id);
            correct = (await postAnswer(word.id, "match", button.dataset.meaning, false)).correct;
          } else {
            correct = button.dataset.meaning === word.meaning;
          }
        } catch (error) {
          reject(error);
          return;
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
  await waitForNext(stage, "Done", "match");
}

// ---- Game 4: spot the weak word ----
// The sentence is made of tapping words. The server gets the place of the tapped word.
function drawSpot(word, stage, send) {
  stage.append(make("p", "learn-prompt", "Tap the word that “" + word.c1 + "” can replace."));
  const sentence = make("p", "learn-sentence");
  const feedback = make("div", "learn-feedback-slot");
  const tokens = [];
  let last = 0;
  for (const found of word.weakSentence.matchAll(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)) {
    sentence.append(word.weakSentence.slice(last, found.index));
    const button = make("button", "learn-token", found[0]);
    button.type = "button";
    button.dataset.start = String(found.index);
    button.dataset.end = String(found.index + found[0].length);
    sentence.append(button);
    tokens.push(button);
    last = found.index + found[0].length;
  }
  sentence.append(word.weakSentence.slice(last));
  stage.append(sentence, feedback);
  tokens[0].focus();
  const inWeak = (button) => word.weakMark && Number(button.dataset.start) >= word.weakMark.start && Number(button.dataset.start) < word.weakMark.end;
  return new Promise((resolve, reject) => {
    for (const button of tokens) {
      button.addEventListener("click", async () => {
        tokens.forEach((b) => (b.disabled = true));
        try {
          const data = await send(button.dataset.start);
          tokens.filter(inWeak).forEach((b) => b.classList.add("right"));
          if (!data.correct) button.classList.add("wrong");
          const weakText = word.weakMark ? word.weakSentence.slice(word.weakMark.start, word.weakMark.end) : word.weak[0];
          feedback.replaceChildren(
            feedbackLine(data, word, {
              game: "spot",
              text: "“" + word.c1 + "” can replace “" + weakText + "”. It means: " + word.meaning + ".",
            })
          );
          resolve(data);
        } catch (error) {
          reject(error);
        }
      });
    }
  });
}

// ---- Game 5: build the sentence ----
// The words are shuffled. The first word has no capital and the last has no full stop, so they
// do not give the order away.
function tileText(token, index, total) {
  let text = token;
  if (index === total - 1) text = text.replace(/[.!?]+$/, "");
  if (index === 0) text = text.charAt(0).toLowerCase() + text.slice(1);
  return text;
}

function drawBuild(word, stage, send) {
  const parts = word.example.split(/\s+/);
  const tiles = parts.map((value, id) => ({ id, value, shown: tileText(value, id, parts.length) }));
  let bank = shuffle(tiles);
  for (let tries = 0; tries < 10 && bank.every((t, i) => t.id === i); tries++) bank = shuffle(tiles);
  const built = [];

  stage.append(make("p", "learn-prompt", "Put the words in order to make a sentence with “" + word.c1 + "”."));
  const builtBox = make("div", "learn-built");
  builtBox.setAttribute("aria-label", "Your sentence");
  const bankBox = make("div", "learn-tiles");
  bankBox.setAttribute("aria-label", "Words to use");
  const check = make("button", "btn", "Check");
  check.type = "button";
  check.disabled = true;
  const feedback = make("div", "learn-feedback-slot");
  stage.append(builtBox, bankBox, check, feedback);

  function tileButton(tile, from, to) {
    const button = make("button", "learn-tile", tile.shown);
    button.type = "button";
    button.addEventListener("click", () => {
      from.splice(from.indexOf(tile), 1);
      to.push(tile);
      draw();
    });
    return button;
  }
  function draw() {
    builtBox.replaceChildren(...built.map((t) => tileButton(t, built, bank)));
    if (built.length === 0) builtBox.append(make("span", "learn-built-empty", "Tap the words in order."));
    bankBox.replaceChildren(...bank.map((t) => tileButton(t, bank, built)));
    check.disabled = bank.length > 0;
  }
  draw();

  return new Promise((resolve, reject) => {
    check.addEventListener("click", async () => {
      check.disabled = true;
      builtBox.querySelectorAll("button").forEach((b) => (b.disabled = true));
      try {
        const data = await send(built.map((t) => t.value).join(" "));
        check.remove();
        builtBox.classList.add(data.correct ? "right" : "wrong");
        feedback.replaceChildren(
          feedbackLine(data, word, {
            game: "build",
            text: data.correct ? "Notice which words go with “" + word.c1 + "”." : "That is not the order of the example. Look at the words around “" + word.c1 + "”.",
            exampleLabel: "The sentence",
          })
        );
        resolve(data);
      } catch (error) {
        reject(error);
      }
    });
  });
}

// ---- Games 6 and 7: type the word (fill the gap, say it from memory) ----
// config = { game, prompt, sentence (text or null), hint, label }
function drawType(word, stage, send, config) {
  stage.append(make("p", "learn-prompt", config.prompt));
  if (config.sentence) stage.append(sentenceWithMark(config.sentence, null));
  const form = make("form", "learn-gap");
  const input = make("input");
  input.type = "text";
  input.autocomplete = "off";
  input.autocapitalize = "off";
  input.spellcheck = false;
  input.setAttribute("aria-label", config.label);
  input.placeholder = config.hint;
  const submit = make("button", "btn", "Check");
  submit.type = "submit";
  form.append(input, submit);
  const feedback = make("div", "learn-feedback-slot");
  stage.append(form, feedback);
  input.focus();
  return new Promise((resolve, reject) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!input.value.trim()) return;
      input.disabled = true;
      submit.disabled = true;
      try {
        const data = await send(input.value);
        input.classList.add(data.correct ? "right" : "wrong");
        feedback.replaceChildren(feedbackLine(data, word, { game: config.game }));
        resolve(data);
      } catch (error) {
        reject(error);
      }
    });
  });
}

function drawGap(word, stage, send) {
  return drawType(word, stage, send, {
    game: "gap",
    prompt: "Type the C1 word that fits. Clue: " + word.meaning + ".",
    sentence: word.gap.text,
    hint: "Starts with “" + word.gap.firstLetter + "”",
    label: "The missing word. It starts with " + word.gap.firstLetter + ".",
  });
}

// "9 letters", or "2 words: 5 + 2 letters" for a phrase.
function lettersText(c1) {
  const parts = c1.split(" ").map((w) => w.length);
  return parts.length === 1 ? parts[0] + " letters" : parts.length + " words: " + parts.join(" + ") + " letters";
}

function drawRecall(word, stage, send) {
  return drawType(word, stage, send, {
    game: "recall",
    prompt: "Which C1 word means “" + word.meaning + "”? It can replace “" + word.weak[0] + "”.",
    sentence: null,
    hint: lettersText(word.c1),
    label: "The C1 word. It has " + lettersText(word.c1) + ".",
  });
}

// ---- Games 8 and 9: write a whole sentence (rewrite it, write your own) ----
// config = { game, prompt, sentence, sentenceMark, hint, label, right(data), wrong(data), exampleLabel, wait }
// If the check cannot finish (for example the coach is busy), the sentence stays in the box and
// the form opens again, so nothing I wrote is lost.
function drawWrite(word, stage, send, config) {
  stage.append(make("p", "learn-prompt", config.prompt));
  if (config.sentence) stage.append(sentenceWithMark(config.sentence, config.sentenceMark));
  const form = make("form", "learn-write");
  const box = make("textarea");
  box.rows = 3;
  box.spellcheck = true;
  box.setAttribute("aria-label", config.label);
  box.placeholder = config.hint;
  const submit = make("button", "btn", "Check");
  submit.type = "submit";
  form.append(box, submit);
  const feedback = make("div", "learn-feedback-slot");
  feedback.setAttribute("role", "status");
  stage.append(form, feedback);
  box.focus();
  return new Promise((resolve) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!box.value.trim()) return;
      box.disabled = true;
      submit.disabled = true;
      if (config.wait) feedback.replaceChildren(make("p", "learn-note", config.wait));
      try {
        const data = await send(box.value);
        box.classList.add(data.correct ? "right" : "wrong");
        feedback.replaceChildren(
          feedbackLine(data, word, { game: config.game, lead: data.correct ? "Good." : "Not yet.", text: data.correct ? config.right(data) : config.wrong(data), exampleLabel: config.exampleLabel })
        );
        resolve(data);
      } catch (error) {
        box.disabled = false;
        submit.disabled = false;
        const info = make("div", "learn-feedback wrong");
        info.append(make("strong", "", "The check did not finish. "), make("span", "", error.message + " Your sentence is still here."));
        feedback.replaceChildren(info);
      }
    });
  });
}

function drawRewrite(word, stage, send) {
  const weakText = word.weakMark ? word.weakSentence.slice(word.weakMark.start, word.weakMark.end) : word.weak[0];
  return drawWrite(word, stage, send, {
    game: "rewrite",
    prompt: "Write the whole sentence again. Use “" + word.c1 + "” instead of “" + weakText + "”.",
    sentence: word.weakSentence,
    sentenceMark: word.weakMark,
    hint: "Write the whole sentence here.",
    label: "Your new sentence with " + word.c1,
    right: () => "You used “" + word.c1 + "” in place of “" + weakText + "”. It means: " + word.meaning + ".",
    wrong: () => "Write the whole sentence, use “" + word.c1 + "”, and take out “" + weakText + "”.",
    exampleLabel: "One way to write it",
  });
}

// What the coach said about my own sentence: its reason, then what to do. A sentence that failed
// the free check (too short, no C1 word) has no reason from the coach.
function coachWords(data) {
  return [data.reason, data.howToFix].filter(Boolean).join(" ");
}

function drawOwn(word, stage, send) {
  stage.append(make("p", "learn-meaning", "“" + word.c1 + "” means: " + word.meaning + "."));
  return drawWrite(word, stage, send, {
    game: "own",
    prompt: "Write your own sentence with “" + word.c1 + "”. Make it about your life, your town or your work.",
    sentence: null,
    sentenceMark: null,
    hint: "Write a sentence with “" + word.c1 + "” in it.",
    label: "Your own sentence with " + word.c1,
    wait: "The coach is reading your sentence. This takes a few seconds.",
    right: (data) => coachWords(data) || "You used “" + word.c1 + "” well.",
    wrong: (data) => coachWords(data) || "Write one sentence of " + learn.ownMinWords + " to " + learn.ownMaxWords + " words that has “" + word.c1 + "” in it.",
    exampleLabel: "Example",
  });
}

// Every game of the page: the same ids as the server's list (learn-words.js).
const PLAYERS = {
  meet: playMeet,
  pick: (round) => runQuestions("pick", round, drawPick, true),
  match: playMatch,
  spot: (round) => runQuestions("spot", round.filter((w) => w.weakMark), drawSpot, true),
  build: (round) => runQuestions("build", round, drawBuild, false),
  gap: (round) => runQuestions("gap", round, drawGap, true),
  recall: (round) => runQuestions("recall", round, drawRecall, true),
  rewrite: (round) => runQuestions("rewrite", round, drawRewrite, false),
  own: (round) => runQuestions("own", round, drawOwn, false),
};

// ---- A play: one game, or the whole round in a row ----
async function play(ids) {
  const games = ids.filter((id) => PLAYERS[id]);
  results = { right: 0, total: 0, learned: [], words: learn.round.map((w) => w.c1) };
  showMessage("");
  el("home").hidden = true;
  el("words-section").hidden = true;
  el("intro").hidden = true;
  el("page-rate").hidden = true;
  el("stage").hidden = false;
  try {
    for (let i = 0; i < games.length; i++) {
      path = { index: i + 1, total: games.length };
      await PLAYERS[games[i]](learn.round);
    }
  } catch (error) {
    showMessage(error.message + " Your earlier answers are saved.");
    await backHome();
    return;
  }
  drawSummary();
}

// "Stop and go back": the answers so far are saved. The game I left just stays waiting.
async function leaveGame() {
  showMessage("You stopped. Your answers so far are saved.");
  await backHome();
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
    stage.append(make("p", "learn-note", "A word is learned when you type it right in a game that counts, on 2 different days. Come back tomorrow to finish the words you started."));
  }
  const use = make("div", "learn-use");
  use.append(make("h3", "", "Now use the words"));
  use.append(
    make(
      "p",
      "",
      "The best way to remember a word is to use it soon. Write two or three sentences with today's words: " +
        results.words.join(", ") +
        ". A word you use right in your own writing becomes Owned in your Word bank."
    )
  );
  const link = make("a", "btn", "Open Free write");
  link.href = "write.html";
  use.append(link);
  stage.append(use);
  const again = make("button", "btn quiet", "Next round");
  again.type = "button";
  again.addEventListener("click", backHome);
  stage.append(again);
  stage.firstChild.focus();
}

async function backHome() {
  el("stage").hidden = true;
  el("intro").hidden = false;
  el("page-rate").hidden = false;
  el("home").hidden = false;
  await load();
}

// ---- The home part: counts, today's words, the games in order, my words ----
const fold = { set: false }; // the games fold is opened or closed once, by screen width
const KIND_TEXT = { new: "New", again: "Again", review: "Review" };

function levelTag(game) {
  const tag = make("span", "learn-level lv-" + game.level);
  const dots = make("span", "learn-dots");
  dots.setAttribute("aria-hidden", "true");
  for (let i = 0; i < learn.levels.length; i++) dots.append(make("span", i < game.level ? "dot on" : "dot"));
  tag.append(dots, make("span", "", game.levelName));
  return tag;
}

function gameButton(game) {
  const button = make("button", "learn-game");
  button.type = "button";
  const head = make("span", "learn-game-head");
  head.append(make("span", "learn-num", String(game.order)), make("strong", "", game.name));
  const meta = make("span", "learn-game-meta");
  meta.append(levelTag(game));
  if (game.counts) meta.append(make("span", "learn-tag", "Counts"));
  button.append(head, meta, make("span", "learn-about", game.about));
  button.addEventListener("click", () => play([game.id]));
  return button;
}

function drawHome() {
  const counts = learn.counts;
  el("counts").textContent = counts.learned + " of " + counts.total + " words learned · " + counts.learning + " in progress · " + counts.new + " new";

  const list = el("round-words");
  list.replaceChildren();
  const mix = { new: 0, again: 0, review: 0 };
  for (const word of learn.round) {
    mix[word.kind] += 1;
    const item = make("li", "");
    item.append(make("strong", "", word.c1), make("span", "learn-instead", " instead of “" + word.weak[0] + "”"));
    item.append(make("span", "learn-kind " + word.kind, KIND_TEXT[word.kind]));
    list.append(item);
  }
  const parts = Object.keys(mix).filter((k) => mix[k] > 0).map((k) => mix[k] + " " + KIND_TEXT[k].toLowerCase());
  // The meaning of Again and Review is only said when the round has one.
  const meanings = [];
  if (mix.again > 0) meanings.push("“Again”: you started it.");
  if (mix.review > 0) meanings.push("“Review”: you learned it, quick check.");
  el("round-mix").textContent = parts.length > 0 ? "In this round: " + parts.join(" · ") + ". " + meanings.join(" ") : "";
  const empty = learn.round.length === 0;
  el("play-all").hidden = empty;
  el("play-hint").hidden = empty;
  el("play-hint").textContent = "All " + learn.games.length + " games, easiest first. About 10 minutes. Stop any time: your answers are saved.";
  el("round-empty").hidden = !empty;

  const games = el("game-buttons");
  games.replaceChildren();
  el("game-fold").hidden = empty;
  if (!fold.set) {
    el("game-fold").open = !window.matchMedia("(max-width: 560px)").matches;
    fold.set = true;
  }
  if (!empty) {
    for (const stage of learn.stages) {
      const group = make("div", "learn-group");
      group.append(make("h3", "", stage.title), make("p", "learn-group-about", stage.about));
      const grid = make("div", "learn-grid");
      for (const game of learn.games.filter((g) => g.stage === stage.id)) grid.append(gameButton(game));
      group.append(grid);
      games.append(group);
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

// The vote on the whole page, drawn once under "Your words".
function drawPageRate() {
  const box = el("page-rate");
  if (typeof feedbackButtons !== "function" || box.firstChild) return;
  feedbackButtons(box, { where: "learn_page", words: learn.round.map((w) => w.c1) }, { folded: "Rate this page" });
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
  drawPageRate();
}

el("play-all").addEventListener("click", () => play(learn.games.map((g) => g.id)));
load();
