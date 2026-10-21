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

  // An idea point while the coach is asking: my words, its line, ONE question, and my answer box.
  function drawAsk(point) {
    const state = point.state;
    const parts = [];
    const coach = turn("Coach");
    if (state.rung > 1) coach.append(h("span", "rung", view.rungNames[state.rung - 1]));
    coach.append(quoted(point.quote, state.say));
    if (state.question) coach.append(h("p", "q", state.question));
    if (Array.isArray(state.directions)) {
      const chips = h("div", "coach-chips");
      for (const label of state.directions) chips.append(btn(label, "coach-chip", () => send(point, "direction", { direction: label })));
      coach.append(chips);
    }
    if (point.habit && ctx.habitName) coach.append(h("p", "small", "This is your main habit again: " + ctx.habitName + "."));
    parts.push(coach);

    if (state.stage === "reveal") {
      const row = h("div", "coach-row");
      const show = btn("Show me a C1 version", "btn", () => ctx.reveal(show, status));
      row.append(show);
      parts.push(row);
      return parts;
    }
    parts.push(...drawFeedbackTurns(state));
    if (!state.question) {
      if (!Array.isArray(state.directions)) {
        const waiting = h("p", "coach-note", "Thinking of a question…");
        parts.push(waiting);
      }
      return parts;
    }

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
    row.append(btn("Send", "btn", sendIt), btn("I don't know", "btn quiet", () => send(point, "dont_know")));
    row.append(h("span", "hint", view.sayI ? "Then I give you a frame, not the words." : "Then you get a frame, not the words."));
    me.append(input, row);
    parts.push(me);
    return parts;
  }

  // An idea point after a good answer: my answer, the coach's yes, and the frame with its gap.
  function drawFrame(point) {
    const state = point.state;
    const parts = [];
    const mine = turn("You", "me plain");
    mine.append(h("p", "", state.answer));
    parts.push(mine);
    const good = turn("Coach", "good");
    good.append(h("p", "", state.confirm));
    const frames = (view.frames && view.frames[state.frameKind]) || [];
    // Anchored in my own sentence (anchor from coach.js): "Keep ‘my words’, and replace ‘my words’
    // with:" and each frame chip starts with my own words that stay ("given him a sense of ___").
    const anchor = state.anchor;
    const showFrame = () => {
      good.append(h("p", "", view.frameLeads[state.frameKind] || "C1 writers often write this with:"));
      if (anchor) {
        const where = h("p", "anchor");
        if (anchor.add) where.append("Keep ", h("span", "mine", "‘" + anchor.keep + "’"), ", and add at the end:");
        else {
          if (anchor.keep) where.append("Keep ", h("span", "mine", "‘" + anchor.keep + "’"), ", and replace ");
          else where.append("Replace ");
          where.append(h("q", "", anchor.replace), " with:");
        }
        good.append(where);
      }
      const line = h("p", "frames");
      for (const frame of frames) {
        const chip = h("span", "frame");
        const lead = anchor && anchor.lead ? anchor.lead + " " : "";
        chip.setAttribute("aria-label", (lead + frame).replace(/___/g, "blank"));
        const pieces = (lead + frame).split("___");
        pieces.forEach((piece, i) => {
          chip.append(piece);
          if (i < pieces.length - 1) chip.append(h("span", "gap"));
        });
        line.append(chip);
      }
      good.append(line);
    };
    if (view.frameAfterAnswer) showFrame();
    else good.append(btn("Show me a frame", "coach-link", (event) => {
      event.target.remove();
      showFrame();
    }));
    good.append(h("p", "small", "Now rewrite that sentence in your text " + where() + ". The words in the gap are yours."));
    parts.push(good);
    parts.push(...drawFeedbackTurns(state));
    parts.push(drawCheckRow(point));
    return parts;
  }

  // A language point or a small thing: the place and the rule in one line, then I fix it.
  function drawFix(point) {
    const coach = turn("Coach");
    const line = point.kind === "small" ? point.line : point.line + " Fix it in your text, then check.";
    coach.append(quoted(point.quote, line));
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
    else if (point.state.stage === "frame") box.append(...drawFrame(point));
    else box.append(...drawAsk(point));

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

    // A later idea point the fast check wrote no question for: ask the server for its first one.
    if (point && point.kind === "idea" && point.state.stage === "ask" && point.state.rung === 1 && !point.state.question) {
      send(point, "start");
    }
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
    else if (point.state.stage === "frame") line = "Yes. Now rewrite that sentence in your text.";
    else line = point.state.question || point.state.say || "";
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
