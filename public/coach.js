// "Fix it together" on Today (Coach mode, COACH-MODE.md slice 1; the server side is coach.js).
// After a "not yet" on a coach-mode skill the Feedback panel is a short dialogue, one point at a time:
// the coach quotes my words and asks ONE question, I answer in a few words (or press "I don't know"),
// it gives a frame with a gap (never the words), I fix that sentence in my text and "Check this
// sentence" judges only that sentence. The server decides every step and keeps the dialogue; this file
// only draws what it sends (`view` = coachView() in coach.js) and sends my clicks.
// today.js calls coachPanel.draw() and gives it what it needs from the page (`ctx`).
const coachPanel = (() => {
  let view = null;
  let ctx = null;
  let busy = false;
  let alsoFixed = []; // other points my last edit fixed on the way: [{ name, feedback }] (this page only)
  let lastDone = null; // the point I just finished: { name, from, to, feedback } (this page only)
  let status = null;

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function btn(text, className, onClick) {
    const node = h("button", className, text);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  const wide = () => window.matchMedia("(min-width: 1200px)").matches;
  const where = () => (wide() ? "on the left" : "below");

  // A coach (or "You") turn: a card with a small label on top.
  function turn(who, className = "") {
    const node = h("div", "turn" + (className ? " " + className : ""));
    node.append(h("span", "who", who));
    return node;
  }

  // "‘my words’: the line" — my words on pink, then the coach's line.
  function quoted(quote, line) {
    const p = h("p");
    if (quote) p.append(h("q", "", quote), line ? ": " : "");
    if (line) p.append(line);
    return p;
  }

  // ---- The parts of the dialogue ----

  function drawSteps(points, current) {
    const steps = h("div", "steps");
    steps.setAttribute("aria-hidden", "true"); // the count below says the same in words
    points.forEach((point, i) => {
      const done = point.state.stage === "done";
      steps.append(h("i", done ? "ok" : i === current ? "now" : "", done ? "✓" : String(point.n)));
      if (i === current) steps.append(h("span", "steps-name", point.name));
    });
    const count = h("span", "steps-count", current === -1 ? "All points done" : "Point " + (current + 1) + " of " + points.length);
    const wrap = h("div", "steps-row");
    wrap.append(steps);
    if (view.showCount) wrap.append(count);
    return wrap;
  }

  // The point I just finished: what I wrote (old words struck, new words marked) and "That works."
  function drawLastDone() {
    const parts = [];
    if (lastDone.from && lastDone.to) {
      const mine = turn("You wrote", "me plain");
      mine.append(ctx.delta(lastDone.from, lastDone.to));
      parts.push(mine);
    }
    const good = turn("Coach", "good");
    const p = h("p");
    p.append(h("b", "", "That works."));
    if (lastDone.feedback && lastDone.feedback !== "That works.") p.append(" " + lastDone.feedback);
    good.append(p);
    if (lastDone.savedFrame) {
      const saved = h("p", "small");
      saved.append("Saved to your word bank: ", h("b", "", lastDone.savedFrame.split("...").join("…")), ". Use it on another day and it becomes yours.");
      good.append(saved);
    }
    parts.push(good);
    return parts;
  }

  function drawCheckRow(point) {
    const row = h("div", "coach-row");
    row.append(btn("Check this sentence", "btn", () => send(point, "check_sentence", { text: ctx.text() })));
    row.append(h("span", "coach-note", point.kind === "small" ? "Checked at once, no AI." : "Checks only this sentence, about 3 seconds."));
    return row;
  }

  // The judge's line after a sentence that is not right yet, and the coach's other explanations.
  function drawFeedbackTurns(state) {
    const parts = [];
    for (const item of state.explained || []) {
      const t = turn("Coach");
      t.append(h("p", "", item.answer));
      parts.push(t);
    }
    if (state.feedback) {
      const t = turn("Coach");
      if (/^Almost\./.test(state.feedback)) t.classList.add("almost");
      t.append(judgeLine(state.feedback));
      parts.push(t);
    }
    return parts;
  }

  // The judge's reply: "Almost. ..." (the idea is there, a leftover stays) already says where it
  // stands; anything else starts "Not yet."
  function judgeLine(feedback) {
    const p = h("p", "judge-line");
    if (/^Almost\./.test(feedback)) p.append(h("b", "", "Almost."), feedback.slice("Almost.".length));
    else p.append(h("b", "", "Not yet. "), feedback);
    return p;
  }

  // Text with **marked** parts: the marked part in bold (the part of an example that does the job).
  function marked(text) {
    const p = h("p");
    String(text).split(/(\*\*[^*]+\*\*)/).forEach((piece) => {
      if (/^\*\*[^*]+\*\*$/.test(piece)) p.append(h("b", "", piece.slice(2, -2)));
      else if (piece) p.append(piece);
    });
    return p;
  }

  // A frame chip: the gap "___" is a thick underline, never a word.
  function frameChip(frame) {
    const chip = h("span", "frame");
    chip.setAttribute("aria-label", frame.replace(/___/g, "blank"));
    const pieces = frame.split("___");
    pieces.forEach((piece, i) => {
      chip.append(piece);
      if (i < pieces.length - 1) chip.append(h("span", "gap"));
    });
    return chip;
  }

  // An idea point: ONE card in a fixed shape that code draws (point.card from coach.js):
  // 1 the item; 2 one row per part (✓ with my words, ✗ "not said yet"); 3 "See it done" (two examples
  // of the move, the job in bold, and its shape); 4 the coach's line (none in the first turn: a
  // question only after "I don't know" or a sentence that is not right yet); 5 the frame.
  // Then my answer box (only when there is a question), "Check this sentence" and "I don't know".
  function drawIdea(point, index) {
    const state = point.state;
    const card = point.card;
    if (!card) return [h("p", "coach-note", "Reading your sentence…")];
    const parts = [];
    if (point.habit && ctx.habitName) parts.push(h("p", "coach-habit", "This is your main habit again: " + ctx.habitName + "."));
    const t = turn("Coach", "card");
    t.append(h("p", "card-title", card.title));
    const rows = h("ul", "card-parts");
    for (const part of card.parts) {
      const li = h("li", part.ok ? "ok" : "no");
      li.append(h("span", "mark", part.ok ? "✓" : "✗"), h("b", "", part.name + ": "));
      if (part.ok) li.append(part.has ? h("q", "", part.has) : "there");
      else li.append(h("span", "missing", "not said yet"));
      rows.append(li);
    }
    t.append(rows);
    if (card.examples && card.examples.items.length > 0) {
      const seen = h("details", "see-it");
      // Open on the first point; folded on a phone after it (I can open it again).
      seen.open = index === 0 || wide();
      seen.append(h("summary", "", "See it done"));
      for (const example of card.examples.items) seen.append(marked(example));
      if (card.examples.shape) seen.append(h("p", "shape", "Shape: " + card.examples.shape));
      t.append(seen);
    }
    if (card.line) {
      const line = h("p", "card-line" + (/^Almost\./.test(card.line) ? " almost" : /^Yes:/.test(card.line) ? " yes" : ""));
      const question = state.question && card.line.endsWith(state.question) ? state.question : "";
      const lead = question ? card.line.slice(0, card.line.length - question.length) : card.line;
      if (lead.startsWith("Question: ")) line.append(h("span", "q-label", "Question: "));
      else line.append(lead);
      if (question) line.append(h("b", "", question));
      t.append(line);
    }
    if (Array.isArray(state.directions)) {
      const chips = h("div", "coach-chips");
      for (const label of state.directions) chips.append(btn(label, "coach-chip", () => send(point, "direction", { direction: label })));
      t.append(chips);
    }
    if (card.frames.length > 0 && (view.frameBeforeAnswer || state.stage === "frame")) {
      const line = h("p", "frames");
      line.append(h("span", "q-label", "Frame: "));
      card.frames.forEach((frame) => line.append(frameChip(frame)));
      t.append(line);
    }
    parts.push(t);

    if (state.stage === "reveal") {
      const row = h("div", "coach-row");
      const show = btn("Show me a C1 version", "btn", () => ctx.reveal(show, status));
      row.append(show);
      parts.push(row);
      return parts;
    }
    if (state.question && state.stage === "ask") {
      const me = turn("You", "me");
      const input = h("input", "answer");
      input.type = "text";
      input.maxLength = 200;
      input.placeholder = "A few words, any English. Only the idea counts here.";
      input.setAttribute("aria-label", "Your answer to: " + state.question);
      const sendIt = () => send(point, "answer", { answer: input.value });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          sendIt();
        }
      });
      const row = h("div", "coach-row");
      row.append(btn("Send", "btn", sendIt));
      me.append(input, row);
      parts.push(me);
    }
    const row = drawCheckRow(point);
    if (state.stage === "ask") row.append(btn("I don't know", "btn quiet", () => send(point, "dont_know")));
    parts.push(row);
    parts.push(...drawFeedbackTurns({ explained: state.explained }));
    return parts;
  }

  // A language point or a small thing: the place and the rule in one line, then I fix it.
  function drawFix(point) {
    const coach = turn("Coach");
    coach.append(quoted(point.quote, point.card ? point.card.line : point.line));
    // One card per point: the judge's reply goes under the rule in the same card, never a second card.
    if (point.state.feedback) coach.append(judgeLine(point.state.feedback));
    return [coach, ...drawFeedbackTurns({ explained: point.state.explained }), drawCheckRow(point)];
  }

  function drawDone() {
    const good = turn("Coach", "good");
    const p = h("p");
    p.append(h("b", "", "All " + view.points.length + " points are done."), " Now check your whole " + ctx.word + ": press “" + ctx.checkLabel() + "” under your writing.");
    good.append(p);
    return [good];
  }

  function render() {
    const box = ctx.container;
    box.textContent = "";
    const current = view.current;
    const point = current === -1 ? null : view.points[current];
    box.append(drawSteps(view.points, current));
    if (lastDone) box.append(...drawLastDone());
    if (alsoFixed.length > 0) {
      const t = turn("Coach", "good");
      for (const item of alsoFixed) {
        const p = h("p");
        p.append(h("b", "", item.name + ": "), item.feedback);
        t.append(p);
      }
      box.append(t);
    }
    if (!point) box.append(...drawDone());
    else if (point.kind !== "idea") box.append(...drawFix(point));
    else box.append(...drawIdea(point, current));

    status = h("p", "coach-status");
    status.setAttribute("role", "status");
    box.append(status);

    if (point && point.state.stage !== "reveal") {
      const links = h("div", "quiet-links");
      links.append(btn("I don't understand", "coach-link", () => send(point, "explain")));
      if (ctx.c1Available) {
        const show = btn("Show me a C1 version (closes this task)", "coach-link p", () => ctx.reveal(show, status));
        links.append(show);
      }
      box.append(links);
    }

    // An idea point not opened yet: the server reads the sentence against the item's parts.
    if (point && point.kind === "idea" && !point.card) send(point, "start");
  }

  // Sends one step to the server and draws the answer.
  async function send(point, action, extra = {}) {
    if (busy) return;
    busy = true;
    ctx.container.querySelectorAll("button, input").forEach((node) => (node.disabled = true));
    status.textContent = action === "check_sentence" ? "Checking this sentence…" : action === "explain" ? "Explaining it another way…" : "…";
    try {
      const data = await ctx.api("/api/today/coach", { taskId: ctx.taskId(), key: point.key, action, ...extra });
      if (action === "check_sentence" && data.outcome === "correct") {
        lastDone = { name: point.name, from: data.from, to: data.to, feedback: data.feedback, savedFrame: data.savedFrame || "" };
      } else if (action !== "start") lastDone = null;
      if (action !== "start") alsoFixed = Array.isArray(data.alsoFixed) ? data.alsoFixed : [];
      busy = false;
      if (action === "check_sentence" && data.outcome === "same") {
        ctx.container.querySelectorAll("button, input").forEach((node) => (node.disabled = false));
        status.textContent = data.feedback;
        return;
      }
      view = data.coach;
      ctx.onChange(view);
      render();
      announce();
    } catch (error) {
      busy = false;
      ctx.container.querySelectorAll("button, input").forEach((node) => (node.disabled = false));
      status.textContent = error.message;
    }
  }

  // One short sentence for a screen reader: the new question, or what to do now.
  function announce() {
    const point = view.current === -1 ? null : view.points[view.current];
    let line = "";
    if (!point) line = "All points are done. Check your whole " + ctx.word + " now.";
    else if (point.kind !== "idea") line = "Point " + (view.current + 1) + ": " + point.line;
    else if (point.card) line = point.card.line || "See it done, then fill the frame in your sentence.";
    ctx.announce(line);
    const answer = ctx.container.querySelector("input.answer");
    if (answer && wide()) answer.focus({ preventScroll: true });
  }

  // view = coachView() from the server. context = { container, api, taskId(), text(), word,
  // checkLabel(), habitName, c1Available, reveal(button, status), delta(from, to), onChange(view), announce(text) }.
  function draw(newView, context) {
    view = newView;
    ctx = context;
    busy = false;
    lastDone = null;
    alsoFixed = [];
    render();
  }

  // True while a point is not done yet (the full check waits until every point is done).
  const blocksCheck = () => Boolean(view) && view.current !== -1;
  const pointsLeft = () => (view ? view.points.filter((p) => p.state.stage !== "done").length : 0);
  const clear = () => {
    view = null;
  };

  return { draw, blocksCheck, pointsLeft, clear };
})();
