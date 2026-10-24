// The Learn words page: one daily practice of 5 words, and ten small games for free play.
//
// The practice (the main button): the coach has already chosen one exercise for each word
// (word.exercise, from the server), and the practice runs stage by stage:
//   1 See it:        meet cards, then fill the gap (new words)
//   2 Remember it:   fill the gap or say it from memory (words I am learning)
//   3 Use it:        rewrite a sentence, upgrade my own writing, or write my own sentence
// Free play (a closed fold): the same games on their own, easiest first.
//   Get to know the words: meet, pick, match, spot, build (you choose or arrange).
//   Remember them: fill the gap, say it from memory (you type the word).
//   Use them: rewrite a sentence, upgrade your own writing, write your own sentence.
//
// The server decides if an answer is right and when a word counts as learned (learn-words.js,
// POST /api/learn/answer); this file only draws the screens and sends the answers. The games,
// their order and their level come from GET /api/learn, so there is one list for the page and the
// rules. A wrong answer comes back once at the end of its stage as a "second chance": it is
// checked but not saved, because I have just seen the right answer. Everything from the server is
// added as plain text, never as HTML.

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

// A sentence on a paper slip with a small label above it ("You wrote this"). The slip is where
// the learner reads language, so the sentence is in the reading font.
function slip(label, text, span) {
  const box = make("div", "learn-slip");
  box.append(make("span", "learn-slip-label", label), sentenceWithMark(text, span));
  return box;
}

// Where the C1 word is in its example (for the highlight on the cards and in feedback).
function c1Span(word) {
  const found = new RegExp("(^|[^A-Za-z])(" + word.c1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+") + ")(?![A-Za-z])", "i").exec(word.example || "");
  if (!found) return null;
  const start = found.index + found[1].length;
  return { start, end: start + found[2].length };
}

// The weak words of a round word, as they stand in its weak sentence (or the first weak word).
function weakOf(word) {
  if (word.weakMark && word.weakSentence) return word.weakSentence.slice(word.weakMark.start, word.weakMark.end);
  return word.weak[0] || "";
}

// "Goes with: a substantial increase · a substantial amount": the whole phrases the C1 word is used
// in (violet: words). A word with no partners (a Word bank word never has any) gives null, so
// nothing is drawn. tag "span" is for a line that is already inside a paragraph (the Match pairs note).
// The dot after a phrase is joined to it with a no-break space, so a line never starts with a dot.
function goesWith(word, tag = "p") {
  const partners = word.partners || [];
  if (partners.length === 0) return null;
  const line = make(tag, "learn-goes");
  line.append(make("span", "learn-label", "Goes with:"));
  partners.forEach((phrase, i) => line.append(i === 0 ? " " : "\u00a0· ", make("span", "learn-partner", phrase)));
  return line;
}

// "2 words", "1 word": how long the phrase to type is.
const wordsText = (count) => count + (count === 1 ? " word" : " words");

// “substantial” means: large in size, amount or importance.
const meansLine = (word) => "“" + word.c1 + "” means: " + word.meaning + ".";

let learn = null; // the last answer of GET /api/learn
let results = null; // this play: { right, total, counted, byWord: { wordId: where the word is now }, words: [c1 words] }
// What is on screen now. kind "practice" = today's practice; "all" = the ten games in a row;
// "game" = one game. flow = how many screens are done, for the slim bar at the top.
let session = { kind: "game", flow: { done: 0, total: 1 }, stageName: "", path: { index: 1, total: 1 } };
let advanceBar = () => {}; // fills the bar up to the end of the screen that is showing

const gameInfo = (id) => learn.games.find((g) => g.id === id);

// A fresh record of this play. byWord keeps, for each word of the round, where it is on the journey
// (New, Practising, Learned, Owned) and what happened today, so the screens and the end list can
// say it truthfully. counted = answers in games where typing counts towards learned.
function newResults(round) {
  const byWord = {};
  for (const w of round) byWord[w.id] = { c1: w.c1, journey: w.journey, correctDays: w.correctDays, rightToday: false, wrongToday: false, learnedToday: false };
  return { right: 0, total: 0, counted: 0, byWord, words: round.map((w) => w.c1) };
}

// Where a word is now (after the answers of this play), or as the page loaded it.
const wordNow = (word) => (results && results.byWord[word.id]) || word;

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
    const now = results.byWord[wordId];
    if (now) {
      now.journey = data.journey;
      now.correctDays = data.correctDays;
      if (gameInfo(game).counts) {
        results.counted += 1;
        if (data.correct) now.rightToday = true;
        else now.wrongToday = true;
      }
      if (data.justLearned) now.learnedToday = true;
    }
  }
  return data;
}

// The box after an answer: right or not, what the word means, the word in a sentence, and the
// phrases it goes with (when it has any).
// say = { lead, text, exampleLabel, mark } to change the words for a game (mark = the part of the
// example to highlight, instead of the C1 word).
function feedbackLine(data, word, say = {}) {
  const game = gameInfo(say.game);
  const box = make("div", "learn-feedback " + (data.correct ? "right" : "wrong"));
  const head = make("p", "learn-fb-head");
  head.append(make("strong", "", say.lead || (data.correct ? "Right!" : "Not this time.")), " ", make("span", "", say.text || meansLine(word)));
  box.append(head);
  const example = data.example || word.example;
  if (example) {
    const sentence = sentenceWithMark(example, say.mark || c1Span({ c1: word.c1, example }), "learn-sentence small");
    sentence.prepend(make("span", "learn-label", (say.exampleLabel || "Example") + ": "));
    box.append(sentence);
  }
  const goes = goesWith(word);
  if (goes) box.append(goes);
  if (data.notes && data.notes.length > 0) box.append(make("p", "learn-note", data.notes.join(" ")));
  if (data.practice) {
    box.append(make("p", "learn-note", "Second chance: this answer is not saved. It only helps you remember."));
  } else {
    box.append(statusBlock(data, word, game));
  }
  el("learn-announce").textContent = box.textContent;
  // A right answer is a tiny moment (moments.js); a word learned just now is a medium one. The box is on the
  // page once the caller has added it, so the moment waits for that (a microtask).
  if (data.correct && typeof Moments !== "undefined") {
    queueMicrotask(() => {
      const win = box.querySelector(".learn-win-word");
      if (win) Moments.medium({ swipe: win, burst: win });
      else Moments.tiny({ pop: head });
    });
  }
  return box;
}

// What the answer did to the word, in the same words as everywhere: a status tag and one line.
// A word that has just become learned gets its own line first ("Learned!"), and a moment (feedbackLine()).
function journeyNote(data, word, game) {
  if (data.justLearned) {
    const underline = (word.source === "list" || word.source === undefined) && word.underline && word.weak[0];
    return (underline ? "It gets a blue underline when you write “" + word.weak[0] + "”. " : "") + "Use it right in Today or Free write on 2 different days to own it.";
  }
  if (data.journey === "owned") return "You used it right in your own writing on 2 different days.";
  if (data.journey === "learned") return "It comes back for a review in a few days.";
  if (data.journey === "practising") {
    if (game && !game.counts) return "This game helps you notice the word. Only typing it counts towards learned.";
    return data.correct ? "Come back on another day and type it right again to learn it." : "Type it right on " + learn.learnedDays + " different days to learn it.";
  }
  return "";
}

function statusBlock(data, word, game) {
  const block = make("div", "learn-status");
  if (data.justLearned) {
    const win = make("p", "learn-win");
    win.append(make("span", "learn-win-word", "Learned!"), " You remember “" + word.c1 + "” now.");
    block.append(win);
  }
  const line = make("p", "learn-status-line");
  line.append(journeyTag(data.journey, data.correctDays), " ", make("span", "", journeyNote(data, word, game)));
  block.append(line);
  // The tag at the top of the screen showed the word before this answer; now this one replaces it.
  const slot = document.querySelector("#stage .learn-wordstate");
  if (slot) slot.hidden = true;
  return block;
}

// ---- The frame every screen shares ----
// A way out, where I am, the title of the screen and a slim bar for the whole practice or game.
// info = { kicker (small line at the right), name (the screen's title), count ("Word 2 of 5" or ""), from, to (0..1),
//          word (optional: the word on this screen, its status tag is shown under the title) }
function startFrame(info) {
  const stage = el("stage");
  stage.replaceChildren();
  const top = make("div", "learn-top");
  const leave = make("button", "learn-leave", "Stop and go back");
  leave.type = "button";
  leave.addEventListener("click", leaveGame);
  top.append(leave);
  if (info.kicker) top.append(make("p", "learn-path", info.kicker));
  stage.append(top);

  const title = make("p", "learn-step");
  title.append(make("span", "learn-name", info.name));
  if (info.count) title.append(make("span", "learn-count", info.count));
  stage.append(title);
  if (info.word) {
    const now = wordNow(info.word);
    const state = make("p", "learn-wordstate");
    state.append(journeyTag(now.journey, now.correctDays));
    stage.append(state);
  }

  const percent = (part) => Math.round(Math.min(1, Math.max(0, part)) * 100);
  const bar = make("div", "learn-bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", session.kind === "practice" ? "Today's practice" : "This game");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", String(percent(info.from)));
  const fill = make("span", "learn-bar-fill");
  fill.style.width = percent(info.from) + "%";
  bar.append(fill);
  stage.append(bar);
  advanceBar = () => {
    fill.style.width = percent(info.to) + "%";
    bar.setAttribute("aria-valuenow", String(percent(info.to)));
  };
  return stage;
}

// What the frame says for screen `position` of `total` in this stage or game.
// second = a second chance (its bar does not move).
function frameInfo(gameId, position, total, second, name, word) {
  const game = gameInfo(gameId);
  const flow = session.flow;
  const kickers = [];
  if (session.kind === "practice") kickers.push(session.stageName);
  else {
    if (session.path.total > 1) kickers.push("Game " + session.path.index + " of " + session.path.total);
    kickers.push(game.levelName);
    if (game.counts) kickers.push("Counts towards learned");
  }
  // The count and the bar agree: "4 of 7" is the screen in the whole practice (or in this game).
  // A second chance is not counted.
  let count = "";
  if (total) count = second ? "Second chance " + position + " of " + total : flow.done + 1 + " of " + flow.total;
  const from = flow.done / flow.total;
  return { kicker: kickers.join(" · "), name: name || game.name, count, from, to: second ? from : (flow.done + 1) / flow.total, word };
}

// A quiet "Rate this game" link under the last screen of a game (report-wrong.js). A vote only
// goes to the problem log; it never changes a word or a result. context = what is rated.
function addRate(stage, context, label) {
  if (typeof feedbackButtons !== "function") return;
  const rate = make("div", "learn-rate");
  stage.append(rate);
  feedbackButtons(rate, { ...context, words: learn.round.map((w) => w.c1) }, { folded: label || "Rate this game" });
}

// Waits for a click on a "Next" button that is added to the stage. With a rateGame (the last
// screen of a game) a rating link sits under the button.
function waitForNext(stage, label, rateGame) {
  return new Promise((resolve) => {
    const next = make("button", "btn", label);
    next.type = "button";
    next.addEventListener("click", resolve);
    stage.append(next);
    if (rateGame) addRate(stage, { where: "learn_game", gameId: rateGame });
    next.focus();
  });
}

// Runs screens that ask one question each. items = [{ word, game, draw, retry }]. draw(word, stage,
// send) draws the question and gives back the server's answer once it has drawn the feedback. A
// wrong answer with retry comes back once at the end as a second chance, checked but not saved.
// opts = { name (a title for every screen, optional), lastLabel (the last button), rateGame }.
async function runStage(items, opts = {}) {
  const again = [];
  const lastLabel = opts.lastLabel || "Done";
  for (let i = 0; i < items.length; i++) {
    const { word, game, draw, retry } = items[i];
    const stage = startFrame(frameInfo(game, i + 1, items.length, false, opts.name, word));
    const data = await draw(word, stage, (answer) => postAnswer(word.id, game, answer, false));
    advanceBar();
    session.flow.done += 1;
    if (!data.correct && retry) again.push(items[i]);
    const last = i === items.length - 1 && again.length === 0;
    await waitForNext(stage, last ? lastLabel : "Next", last ? opts.rateGame : null);
  }
  for (let i = 0; i < again.length; i++) {
    const { word, game, draw } = again[i];
    const stage = startFrame(frameInfo(game, i + 1, again.length, true, opts.name, word));
    await draw(word, stage, (answer) => postAnswer(word.id, game, answer, true));
    const last = i === again.length - 1;
    await waitForNext(stage, last ? lastLabel : "Next", last ? opts.rateGame : null);
  }
}

// ---- Game 1: meet the words (cards, nothing is scored) ----
// A word of my Word bank may have no weak word and no example: its card shows what it has.
async function playMeet(round, opts = {}) {
  const lastLabel = opts.lastLabel || "Done";
  for (let i = 0; i < round.length; i++) {
    const word = round[i];
    const stage = startFrame({ ...frameInfo("meet", i + 1, round.length, false, opts.name, word), to: session.flow.done / session.flow.total });
    const card = make("div", "learn-card");
    const title = make("h3", "learn-word");
    if (word.weak[0]) title.append(make("span", "weak", word.weak[0]), " → ");
    title.append(make("span", "strong", word.c1));
    card.append(title, make("p", "learn-meaning", word.meaning));
    if (word.example) card.append(sentenceWithMark(word.example, c1Span(word), "learn-sentence"));
    const goes = goesWith(word);
    if (goes) card.append(goes);
    stage.append(card);
    session.flow.done += 1;
    const last = i === round.length - 1;
    await waitForNext(stage, last ? lastLabel : "Next word", last ? opts.rateGame : null);
  }
}

// ---- Game 2: pick the stronger word ----
function drawPick(word, stage, send) {
  stage.append(make("p", "learn-prompt", levelName("Which C1 word can replace “", learn.level) + weakOf(word) + "” here?"));
  stage.append(slip("The sentence", word.weakSentence, word.weakMark));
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
async function playMatch(round, opts = {}) {
  const stage = startFrame({ ...frameInfo("match", 0, 0, false, opts.name), to: (session.flow.done + 1) / session.flow.total });
  stage.append(make("p", "learn-prompt", "Tap a word, then tap its meaning."));
  const board = make("div", "learn-match");
  const wordsColumn = make("div", "learn-col");
  const meaningsColumn = make("div", "learn-col");
  const feedback = make("p", "learn-note learn-match-note");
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
          const now = wordNow(word);
          feedback.replaceChildren("Yes. " + meansLine(word) + " ", journeyTag(now.journey, now.correctDays));
          const goes = goesWith(word, "span");
          if (goes) feedback.append(goes);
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
  advanceBar();
  session.flow.done += 1;
  await waitForNext(stage, opts.lastLabel || "Done", opts.rateGame);
}

// ---- Game 4: spot the weak word ----
// The sentence is made of tapping words. The server gets the place of the tapped word.
function drawSpot(word, stage, send) {
  stage.append(make("p", "learn-prompt", "Tap the word that “" + word.c1 + "” can replace."));
  const sentence = make("p", "learn-sentence");
  const box = make("div", "learn-slip");
  box.append(make("span", "learn-slip-label", "Tap one word"), sentence);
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
  stage.append(box, feedback);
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
          feedback.replaceChildren(
            feedbackLine(data, word, {
              game: "spot",
              text: "“" + word.c1 + "” can replace “" + weakOf(word) + "”. It means: " + word.meaning + ".",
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
    builtBox.classList.toggle("filled", built.length > 0);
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
// config = { game, prompt, slip: { label, text } or null, hint, label, say(data) (optional: the words
// and the highlight of the feedback, see feedbackLine) }
function drawType(word, stage, send, config) {
  stage.append(make("p", "learn-prompt", config.prompt));
  if (config.slip) stage.append(slip(config.slip.label, config.slip.text, null));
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
        submit.hidden = true; // the answer is in: Next takes its place below
        feedback.replaceChildren(feedbackLine(data, word, { game: config.game, ...(config.say ? config.say(data) : {}) }));
        resolve(data);
      } catch (error) {
        reject(error);
      }
    });
  });
}

// A word with partners hides the whole phrase of the example (gap.words says how long it is): I type
// the phrase, and the feedback highlights it in the example. Otherwise only the C1 word is hidden.
function drawGap(word, stage, send) {
  if (word.gap.words > 0) {
    return drawType(word, stage, send, {
      game: "gap",
      prompt: levelName("Type the missing phrase. The C1 word in it means: ", learn.level) + word.meaning + ".",
      slip: { label: "The sentence", text: word.gap.text },
      hint: wordsText(word.gap.words),
      label: "The missing phrase. It has " + wordsText(word.gap.words) + ".",
      say: (data) => ({ mark: word.gap.mark, text: data.correct ? "" : "The phrase is “" + data.answer + "”. " + meansLine(word) }),
    });
  }
  return drawType(word, stage, send, {
    game: "gap",
    prompt: levelName("Type the C1 word that fits. Clue: ", learn.level) + word.meaning + ".",
    slip: { label: "The sentence", text: word.gap.text },
    hint: "Starts with “" + word.gap.firstLetter + "”",
    label: "The missing word. It starts with " + word.gap.firstLetter + ".",
  });
}

// "9 letters", or "2 words: 5 + 2 letters" for a phrase.
function lettersText(c1) {
  const parts = c1.split(" ").map((w) => w.length);
  return parts.length === 1 ? parts[0] + " letters" : parts.length + " words: " + parts.join(" + ") + " letters";
}

// A word with partners also shows one of them with the C1 word hidden ("a ___ amount"); I may type
// the word or the whole phrase.
function drawRecall(word, stage, send) {
  const weak = word.weak[0];
  const withPartner = Boolean(word.recallGap);
  return drawType(word, stage, send, {
    game: "recall",
    prompt: levelName("Which C1 word means “", learn.level) + word.meaning + "”?" + (weak ? " It can replace “" + weak + "”." : ""),
    slip: withPartner ? { label: "It goes with", text: word.recallGap } : null,
    hint: lettersText(word.c1) + (withPartner ? ", or the phrase" : ""),
    label: levelName("The C1 word. It has ", learn.level) + lettersText(word.c1) + "." + (withPartner ? " You can also type the whole phrase." : ""),
  });
}

// ---- Games 8, 9 and 10: write a whole sentence (rewrite it, upgrade my own, write my own) ----
// config = { game, prompt, slip: { label, text, mark } or null, hint, label, right(data), wrong(data), exampleLabel, wait }
// If the check cannot finish (for example the coach is busy), the sentence stays in the box and
// the form opens again, so nothing I wrote is lost.
function drawWrite(word, stage, send, config) {
  stage.append(make("p", "learn-prompt", config.prompt));
  if (config.slip) stage.append(slip(config.slip.label, config.slip.text, config.slip.mark));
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
  // Enter sends the sentence; Shift+Enter is a new line.
  box.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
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
        submit.hidden = true; // the answer is in: Next takes its place below
        feedback.replaceChildren(
          feedbackLine(data, word, { game: config.game, lead: data.correct ? "Right!" : "Not yet.", text: data.correct ? config.right(data) : config.wrong(data), exampleLabel: config.exampleLabel })
        );
        resolve(data);
      } catch (error) {
        box.disabled = false;
        submit.disabled = false;
        const info = make("div", "learn-feedback wrong");
        info.append(make("p", "learn-fb-head", ""));
        info.firstChild.append(make("strong", "", "The check did not finish. "), make("span", "", error.message + " Your sentence is still here."));
        feedback.replaceChildren(info);
      }
    });
  });
}

function drawRewrite(word, stage, send) {
  const weakText = weakOf(word);
  return drawWrite(word, stage, send, {
    game: "rewrite",
    prompt: "Write the whole sentence again. Use “" + word.c1 + "” instead of “" + weakText + "”.",
    slip: { label: "Rewrite this sentence", text: word.weakSentence, mark: word.weakMark },
    hint: "Write the whole sentence here.",
    label: "Your new sentence with " + word.c1,
    right: () => "You used “" + word.c1 + "” in place of “" + weakText + "”. It means: " + word.meaning + ".",
    wrong: () => "Write the whole sentence, use “" + word.c1 + "”, and take out “" + weakText + "”.",
    exampleLabel: "One way to write it",
  });
}

// "Upgrade your own writing": a sentence I really wrote, with the weak word marked. The server
// finds the sentence again by itself, so the page never sends it.
function drawMine(word, stage, send) {
  const weakText = word.ownMark && word.ownSentence ? word.ownSentence.slice(word.ownMark.start, word.ownMark.end) : word.weak[0] || "";
  return drawWrite(word, stage, send, {
    game: "mine",
    prompt: "Write your sentence again. Use “" + word.c1 + "”" + (weakText ? " instead of “" + weakText + "”." : "."),
    slip: { label: "You wrote this", text: word.ownSentence, mark: word.ownMark },
    hint: "Write the whole sentence here.",
    label: "Your sentence again, with " + word.c1,
    right: () => "Your sentence is stronger now. “" + word.c1 + "” means: " + word.meaning + ".",
    wrong: () => "Write the whole sentence again, use “" + word.c1 + "”" + (weakText ? ", and take out “" + weakText + "”." : "."),
    exampleLabel: "Example",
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
    slip: null,
    hint: "Write a sentence with “" + word.c1 + "” in it.",
    label: "Your own sentence with " + word.c1,
    wait: "The coach is reading your sentence. This takes a few seconds.",
    right: (data) => coachWords(data) || "You used “" + word.c1 + "” well.",
    wrong: (data) => coachWords(data) || "Write one sentence of " + learn.ownMinWords + " to " + learn.ownMaxWords + " words that has “" + word.c1 + "” in it.",
    exampleLabel: "Example",
  });
}

// ---- Which words each game can use ----
// A word of my Word bank may have no example, no weak sentence or no sentence of mine, so a game
// only takes the words it has what it needs for.
const CAN_PLAY = {
  meet: () => true,
  pick: (w) => Boolean(w.weakSentence && w.weakMark),
  match: () => true,
  spot: (w) => Boolean(w.weakSentence && w.weakMark),
  build: (w) => Boolean(w.example),
  gap: (w) => Boolean(w.gap && w.gap.text),
  recall: () => true,
  rewrite: (w) => Boolean(w.weakSentence && w.weakMark),
  mine: (w) => Boolean(w.ownSentence),
  own: () => true,
};
const NO_WORDS_NOTE = {
  mine: "None of your sentences uses these weak words yet. Write more in Today or Free write.",
};
const noWordsNote = (gameId) => NO_WORDS_NOTE[gameId] || "None of today's words has what this game needs yet. Try another game.";

// How each question game draws itself, and if a wrong answer comes back once as a second chance.
const DRAW = { pick: drawPick, spot: drawSpot, build: drawBuild, gap: drawGap, recall: drawRecall, rewrite: drawRewrite, mine: drawMine, own: drawOwn };
const RETRY = { pick: true, spot: true, build: false, gap: true, recall: true, rewrite: false, mine: false, own: false };
const asItems = (gameId, words) => words.map((word) => ({ word, game: gameId, draw: DRAW[gameId], retry: RETRY[gameId] }));

// Every game of free play: the same ids as the server's list (learn-words.js).
const PLAYERS = {
  meet: playMeet,
  match: playMatch,
};
for (const gameId of Object.keys(DRAW)) PLAYERS[gameId] = (words, opts) => runStage(asItems(gameId, shuffle(words)), opts);

// ---- A play: today's practice, or free play (one game, or all ten in a row) ----
function openStage() {
  showMessage("");
  el("home").hidden = true;
  el("intro").hidden = true;
  el("page-rate").hidden = true;
  el("stage").hidden = false;
}

async function play(ids) {
  results = newResults(learn.round);
  session = { kind: ids.length > 1 ? "all" : "game", flow: { done: 0, total: 1 }, stageName: "", path: { index: 1, total: ids.length } };
  openStage();
  try {
    for (let i = 0; i < ids.length; i++) {
      const words = learn.round.filter(CAN_PLAY[ids[i]]);
      session.path = { index: i + 1, total: ids.length };
      session.flow = { done: 0, total: ids[i] === "match" ? 1 : words.length || 1 }; // match is one screen
      if (words.length === 0) {
        const stage = startFrame({ kicker: gameInfo(ids[i]).levelName, name: gameInfo(ids[i]).name, count: "", from: 0, to: 0 });
        stage.append(make("p", "learn-note", noWordsNote(ids[i])));
        await waitForNext(stage, ids.length === 1 ? "Back to Learn" : i === ids.length - 1 ? "Finish" : "Next game");
        if (ids.length === 1) {
          await backHome();
          return;
        }
        continue;
      }
      await PLAYERS[ids[i]](words, { lastLabel: i === ids.length - 1 ? "Done" : "Next game", rateGame: ids[i] });
    }
  } catch (error) {
    showMessage(error.message + " Your earlier answers are saved.");
    await backHome();
    return;
  }
  drawSummary();
}

// Today's practice, stage by stage: See it, then Remember it, then Use it. A stage with no
// words is skipped. Each word has the exercise the coach chose (word.exercise).
const STAGE_OF = { see: "See it", gap: "Remember it", recall: "Remember it", rewrite: "Use it", mine: "Use it", own: "Use it" };

// Screens that one word needs in the practice. A "see" word has two: its card and its gap.
const screensOf = (word) => (word.exercise === "see" ? 2 : 1);

async function playPractice() {
  const round = learn.round;
  const see = round.filter((w) => w.exercise === "see");
  const remember = round.filter((w) => w.exercise === "gap" || w.exercise === "recall");
  const use = round.filter((w) => w.exercise === "rewrite" || w.exercise === "mine" || w.exercise === "own");
  const stages = [
    { name: "See it", words: see },
    { name: "Remember it", words: remember },
    { name: "Use it", words: use },
  ].filter((s) => s.words.length > 0);

  results = newResults(round);
  session = { kind: "practice", flow: { done: 0, total: round.reduce((sum, w) => sum + screensOf(w), 0) || 1 }, stageName: "", path: { index: 1, total: 1 } };
  openStage();
  try {
    for (let i = 0; i < stages.length; i++) {
      const { name, words } = stages[i];
      const next = stages[i + 1];
      const lastLabel = next ? "Next: " + next.name : "Finish";
      session.stageName = name;
      if (name === "See it") {
        await playMeet(words, { name: "Meet the word", lastLabel: "Now fill the gaps" });
        await runStage(asItems("gap", words), { lastLabel });
      } else if (name === "Remember it") {
        await runStage(words.map((w) => ({ word: w, game: w.exercise, draw: DRAW[w.exercise], retry: true })), { lastLabel });
      } else {
        // A word that has no sentence of mine falls back to the next best exercise.
        const items = words.map((w) => {
          const game = w.exercise === "mine" && !w.ownSentence ? (w.weakSentence && w.weakMark ? "rewrite" : "own") : w.exercise;
          return { word: w, game, draw: DRAW[game], retry: false };
        });
        await runStage(items, { lastLabel });
      }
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

// What happened to one word today, as a status tag and a short note, for the end list.
function summaryRow(now) {
  const item = make("li", "learn-sum-row " + now.journey);
  item.append(make("strong", "learn-sum-word", now.c1));
  let tag = journeyTag(now.journey, now.correctDays, true);
  let note = "";
  if (now.learnedToday) {
    note = "Learned today";
  } else if (now.journey === "owned") {
    note = "You use it in your writing";
  } else if (now.journey === "learned") {
    note = now.wrongToday && !now.rightToday ? "You missed it today. It comes back tomorrow." : "You remember it";
  } else if (now.journey === "practising") {
    tag = journeyTag("practising", now.correctDays);
    note = now.rightToday ? "One day closer" : now.wrongToday ? "Not yet today: you answered wrong" : "";
  } else {
    note = "Not answered today";
  }
  item.append(tag);
  if (note) item.append(make("span", "learn-sum-note" + (now.wrongToday && !now.rightToday && !now.learnedToday ? " miss" : ""), note));
  return item;
}

// The headline tells the truth about today: how many words are learned, and what is still open.
function summaryHeadline(states) {
  const learned = states.filter((s) => s.learnedToday).length;
  const practising = states.filter((s) => s.journey === "practising" || s.journey === "new").length;
  const closer = states.filter((s) => s.rightToday && s.journey === "practising").length; // a word that was learned or owned before does not move
  const words = (n) => n + (n === 1 ? " word" : " words");
  if (learned > 0) return words(learned) + " learned today" + (practising > 0 ? ", " + practising + " still practising." : ".");
  if (results.counted === 0) return "No word moved today. Only games where you type the word count towards learned.";
  if (closer > 0) return "No word is learned yet, but " + words(closer) + (closer === 1 ? " is" : " are") + " one day closer. Right answers on another day finish " + (closer === 1 ? "it." : "them.");
  return "No word moved today. Right answers on another day finish them.";
}

function drawSummary() {
  const practice = session.kind === "practice";
  const stage = el("stage");
  stage.replaceChildren();
  stage.classList.add("learn-end");
  const title = make("h2", "learn-end-title", practice ? "Practice finished" : "Round finished");
  title.tabIndex = -1;
  stage.append(title);
  const states = Object.values(results.byWord); // in the order of the round
  stage.append(make("p", "learn-moved", summaryHeadline(states)));
  if (results.total > 0) stage.append(make("p", "learn-result", "You answered " + results.right + " of " + results.total + " right."));
  const list = make("ul", "learn-sum");
  list.setAttribute("aria-label", "Your words after today");
  for (const state of states) list.append(summaryRow(state));
  stage.append(list);
  stage.append(make("p", "learn-note", "A word is learned when you type it right in a game that counts, on 2 different days. It is Owned when you use it right in your own writing, on 2 different days."));
  // The next line of the day's to-do (todo-next.js), in one tap.
  if (typeof todoNext !== "undefined") {
    const next = make("div");
    stage.append(next);
    todoNext.show(next, { from: "learn" });
  }
  const use = make("div", "learn-use");
  use.append(make("h3", "", "Now use them in your writing"));
  use.append(make("p", "", "A word you use right in Today, Free write or any writing the coach checks becomes Owned. Write two or three sentences with today's words."));
  const chips = make("ul", "learn-chips");
  chips.setAttribute("aria-label", "Today's words");
  for (const word of results.words) chips.append(make("li", "", word));
  use.append(chips);
  const buttons = make("div", "learn-use-buttons");
  const today = make("a", "btn", "Write in Today");
  today.href = "index.html";
  const link = make("a", "btn quiet", "Open Free write");
  link.href = "write.html";
  buttons.append(today, link);
  use.append(buttons);
  stage.append(use);
  const back = make("button", "btn quiet", "Back to Learn");
  back.type = "button";
  back.addEventListener("click", backHome);
  stage.append(back);
  if (practice) addRate(stage, { where: "learn_page" }, "Rate this practice");
  advanceBar = () => {};
  el("learn-announce").textContent = title.textContent + ". " + summaryHeadline(states);
  title.focus();
}

async function backHome() {
  el("stage").hidden = true;
  el("stage").classList.remove("learn-end");
  el("intro").hidden = false;
  el("page-rate").hidden = false;
  el("home").hidden = false;
  await load();
}

// ---- The home part: today's practice, my words, free play ----
const KIND_TEXT = { new: "New", again: "Again", review: "Review" };
const STEP_NUMBER = { see: 1, gap: 2, recall: 2, rewrite: 3, mine: 3, own: 3 };
const STEP_NAME = { 1: "See it", 2: "Remember it", 3: "Use it" };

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
  const text = make("span", "learn-game-text");
  text.append(make("strong", "", game.name), make("span", "learn-about", game.about));
  const meta = make("span", "learn-game-meta");
  meta.append(levelTag(game));
  if (game.counts) meta.append(make("span", "learn-tag", "Counts"));
  button.append(make("span", "learn-num", String(game.order)), text, meta);
  button.addEventListener("click", () => play([game.id]));
  return button;
}

function roundRow(word) {
  const item = make("li", "round-row " + (word.source || "list"));
  const main = make("div", "round-main");
  main.append(make("strong", "round-c1", word.c1));
  main.append(make("span", "round-quiet", word.weak[0] ? "instead of “" + word.weak[0] + "”" : word.meaning));
  const meta = make("p", "round-meta");
  meta.append(make("span", "round-source " + (word.source || "list"), word.sourceLine || levelName("From the C1 word list", learn.level)));
  if (word.kind && word.kind !== "new") meta.append(make("span", "learn-kind " + word.kind, KIND_TEXT[word.kind]));
  const step = STEP_NUMBER[word.exercise] || 1;
  const tag = make("span", "step-tag step-" + step);
  tag.append(make("span", "num", String(step)), STEP_NAME[step]);
  meta.append(tag); // one quiet row: where it is from, why it is here, which step
  main.append(meta);
  item.append(main);
  return item;
}

function drawHome() {
  const empty = learn.round.length === 0;
  const count = learn.round.length;
  el("practice-sub").textContent = empty ? "" : count + (count === 1 ? " word" : " words") + " · about " + count + (count === 1 ? " minute" : " minutes");
  const list = el("round-words");
  list.replaceChildren(...learn.round.map(roundRow));
  list.hidden = empty;
  el("start-box").hidden = empty;
  el("round-empty").hidden = !empty;

  const games = el("game-buttons");
  games.replaceChildren();
  el("free-play").hidden = empty;
  if (!empty) {
    const all = make("button", "btn quiet learn-all", "Play all " + learn.games.length + " games in order");
    all.id = "play-all";
    all.type = "button";
    all.addEventListener("click", () => play(learn.games.map((g) => g.id)));
    games.append(all);
    for (const stage of learn.stages) {
      const group = make("div", "learn-group");
      group.append(make("h3", "", stage.title), make("p", "learn-group-about", stage.about));
      const rows = make("div", "learn-rows");
      for (const game of learn.games.filter((g) => g.stage === stage.id)) rows.append(gameButton(game));
      group.append(rows);
      games.append(group);
    }
  }

  // Your words: three plain counts (where my words are on the way to my own writing), then the list.
  const path = learn.path || { practising: 0, learned: 0, owned: 0 };
  const stats = el("path-stats");
  stats.replaceChildren();
  for (const [key, label, number] of [["practising", "Practising", path.practising], ["learned", "Learned", path.learned], ["owned", "Owned", path.owned]]) {
    const tile = make("li", "learn-stat " + key);
    tile.append(make("strong", "", String(number)), make("span", "", label));
    stats.append(tile);
  }
  const words = el("learn-list");
  words.replaceChildren();
  for (const word of learn.words) {
    const item = make("li", "learn-row " + word.status + (word.journey === "owned" ? " owned" : ""));
    const pair = make("span", "learn-pair");
    pair.append(make("strong", "", word.c1));
    if (word.weak) pair.append(make("span", "learn-weak", "instead of “" + word.weak + "”"));
    item.append(pair);
    item.append(make("span", "learn-meaning-small", word.meaning));
    const pips = make("span", "pips");
    pips.setAttribute("aria-hidden", "true");
    for (let i = 0; i < learn.learnedDays; i++) pips.append(make("span", i < word.correctDays ? "pip on" : "pip"));
    const state = make("span", "learn-state");
    state.append(journeyTag(word.journey, word.correctDays, true));
    item.append(pips, state);
    words.append(item);
  }
  el("words-section").hidden = learn.words.length === 0 && path.practising + path.learned + path.owned === 0;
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
  applyLevel(learn.level); // the lead says "strong B2 ones" on the B2 list
  drawHome();
  drawPageRate();
}

el("start-practice").addEventListener("click", playPractice);
load();
