// "Fix it together" on Today (Coach mode, COACH-MODE.md slice 1; the server side is coach.js).
// After a "not yet" on a coach-mode skill the Feedback panel is a chat, one point at a time. The
// coach's bubbles are on the left (one sentence each, written by code from small model slots), my side
// is on the right (my answer box, or "Edit the sentence on the left, then Check this sentence"). The
// newest coach bubble is full strength and the panel scrolls to it; older bubbles stay, quieter.
// When the coach wants new words, it shows the END of MY sentence with the new words in bold and the
// gap as an underline ("…gave him a sense of belonging, because ___"): never the words for the gap.
// The server decides every step and keeps the chat (`view` = coachView() in coach.js); this file only
// draws it and sends my clicks. today.js calls coachPanel.draw() and gives it `ctx`.
const coachPanel = (() => {
  let view = null;
  let ctx = null;
  let busy = false;
  let status = null;
  // The points I already asked the server to open since the last draw(): "start" goes at most once
  // per point, so a start that comes back without a line can never be sent again and again.
  let started = new Set();
  // The slip rows on screen that can show the right words (from the records, ctx.rightWords(quote)): the
  // records come a few seconds after the check, so today.js calls refreshRightWords() when they arrive.
  let slipRows = [];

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

  // A fixed text that says "C1" names the level I am learning ("Show me a B2 version"): ctx.lv is today.js's lv().
  const lv = (text) => (ctx && ctx.lv ? ctx.lv(text) : text);
  const wide = () => window.matchMedia("(min-width: 1200px)").matches;
  const where = () => (wide() ? "on the left" : "below");

  // Text with **marked** parts: the marked part in bold (the part of an example that does the job).
  function marked(text, className = "") {
    const p = h("p", className);
    String(text).split(/(\*\*[^*]+\*\*)/).forEach((piece) => {
      if (/^\*\*[^*]+\*\*$/.test(piece)) p.append(h("b", "", piece.slice(2, -2)));
      else if (piece) p.append(piece);
    });
    return p;
  }

  // The end of MY sentence with the new words: my own words in normal text, the new words in bold,
  // the gap as an underline. "…gave him a sense of belonging, because ___"
  // Every word in "mine" and "replaced" is really in my sentence: the words to take out are crossed
  // out ("…gave him ~~reminiscence~~ a sense of ___"), never dropped without a word.
  function endingLine(ending) {
    const line = h("p", "ending");
    line.append(h("span", "mine", ending.mine));
    if (ending.replaced) {
      const out = h("s", "replaced", ending.replaced);
      out.setAttribute("aria-label", "take out: " + ending.replaced);
      line.append(" ", out);
    }
    const added = h("b", "added");
    const pieces = ending.added.split("___");
    pieces.forEach((piece, i) => {
      if (i === pieces.length - 1) {
        added.append(piece);
        return;
      }
      // The word before the gap and the gap stay on one line ("of ____", never "of" then a lone gap).
      const at = piece.replace(/\s+$/, "").lastIndexOf(" ");
      added.append(piece.slice(0, at + 1));
      const keep = h("span", "nobreak", piece.slice(at + 1));
      const gap = h("span", "gap");
      gap.setAttribute("aria-label", "blank");
      keep.append(gap);
      added.append(keep);
    });
    line.append(added);
    return line;
  }

  // The shown answer, in quotes. When it takes the place of one of my sentences, it is my sentence plus a
  // small piece: the words that are not in my sentence are bold (answer-diff.js). A new sentence has no
  // sentence of mine to compare with, so it stays plain; the line under it says where it goes.
  function answerText(answer) {
    const p = h("p", "answer-text");
    p.append("“");
    if (answer.replaces && !answer.whole && typeof answerPieces === "function") {
      answerPieces(answer.sentence, answer.replaces).forEach((piece, i) => {
        if (i > 0) p.append(" ");
        p.append(piece.added ? h("b", "", piece.text) : piece.text);
      });
    } else p.append(answer.sentence);
    p.append("”");
    return p;
  }

  // One coach bubble. newest = the last coach bubble of the chat: full strength, with its links.
  // key / turn = the point it belongs to and its place in that point's lines: the folded "Rate this"
  // vote at the end of the bubble tells the problem log which line helped (COACHING-CHECK M4).
  function coachBubble(t, point, newest, key, turn) {
    const bubble = h("div", "bubble coach-says" + (newest ? " newest" : ""));
    if (key) bubble.dataset.point = key; // a point fixed just now: its new words get the moment (fixedMoment())
    const rate = () => {
      // The offer to practise is not a line of the saved chat, so it has no vote.
      if (ctx.taskId() && !t.offer) feedbackButtons(bubble, { where: "coach", taskId: ctx.taskId(), itemId: key, turn }, { folded: "Rate this" });
      return bubble;
    };
    const who = h("span", "who");
    who.append(h("i", "dot"), "Coach");
    bubble.append(who);
    const p = h("p", "say");
    if (t.quote) p.append(h("q", "", t.quote), ": ");
    p.append(t.text);
    bubble.append(p);
    // The small slips: one short row each (my words, then what is wrong, then the right words once the
    // records know them), fixed together.
    if (Array.isArray(t.list) && t.list.length > 0) {
      const list = h("ul", "slip-list");
      for (const slip of t.list) {
        const row = h("li");
        if (slip.quote) row.append(h("q", "", slip.quote), " ");
        row.append(slip.line, rightInline(slip.quote));
        list.append(row);
      }
      bubble.append(list, rightRest(t.list));
    }
    // "Show me the answer": the sentence, why it works, and what it means for the pass.
    if (t.answer) {
      bubble.append(answerText(t.answer));
      if (t.answer.why) bubble.append(h("p", "small", t.answer.why));
      // Up to `free` answers on a task, a pass still counts; after that it does not (the server decides).
      const free = Number.isInteger(t.free) ? t.free : 2;
      const used = Number.isInteger(t.used) ? t.used : 1;
      const rule = used <= free
        ? "Answers used on this task: " + used + " of " + free + ". A pass still counts."
        : "That is more than " + free + " answers on this task, so a pass will not count toward moving up: you prove the skill again on a new topic.";
      // Where it goes (the server places it: in place of one of my sentences, or right after one), so
      // it never repeats a sentence I keep.
      bubble.append(h("p", "small", (t.answer.where || "Write it in your own words in your text.") + " Then check. " + rule));
    }
    if (t.delta) bubble.append(ctx.delta(t.delta.from, t.delta.to));
    if (t.saved) {
      const saved = h("p", "small");
      saved.append("Saved to your word bank: ", h("b", "", t.saved.split("...").join("…")), ". Use it on another day and it becomes yours.");
      bubble.append(saved);
    }
    if (t.ending) {
      const where = wide() ? "on the left:" : "in your text:";
      const label = t.ending.newSentence ? "Add a new sentence like this, " + where : t.ending.replacesSentence ? "Write that sentence again like this, " + where : "Finish your sentence like this, " + where;
      // An essay: the paragraph comes first ("In your second paragraph, add a new sentence like this, ...").
      bubble.append(h("p", "ending-label", t.ending.paragraph ? "In your " + t.ending.paragraph + ", " + label.charAt(0).toLowerCase() + label.slice(1) : label));
      bubble.append(endingLine(t.ending));
      if (t.keepNote) bubble.append(h("p", "small", t.ending.replaced ? "Take out the crossed-out words; keep all your other words." : "Keep your words; only the gap is new."));
    }
    // The task is already as long as it may be: what to take out to make room.
    if (t.room) bubble.append(h("p", "small room", t.room));
    if (!newest || !point) return rate();
    // Stuck on a move that has practice: the coach stops pushing the same task and offers 5 minutes of
    // practice made from my own sentences (move-practice.js). "Keep trying the task" turns it down.
    if (t.offer && point.practice && point.practice.offer) {
      const offer = h("div", "pr-offer");
      const go = btn("Practise it now (5 min)", "btn", () => startPractice(point));
      offer.append(go, btn("Keep trying the task", "coach-link p", () => send(point, "practice_keep")));
      bubble.append(offer);
    }
    const state = point.state;
    if (Array.isArray(state.directions)) {
      const chips = h("div", "coach-chips");
      for (const label of state.directions) chips.append(btn(label, "coach-chip", () => send(point, "direction", { direction: label })));
      bubble.append(chips);
    }
    // Stuck on this point: the coach may give the answer (the pass then does not count).
    const answerLink = point.stuck ? btn("Show me the answer", "coach-link", () => send(point, "show_answer")) : null;
    if (state.stage === "reveal") {
      const show = btn(lv("Show me a C1 version"), "btn", () => ctx.reveal(show, status));
      bubble.append(show);
      if (answerLink) bubble.append(answerLink);
      return rate();
    }
    if (point.kind === "idea") {
      const links = h("div", "bubble-links");
      const examples = state.examples && state.examples.items ? state.examples.items : [];
      if (examples.length > 0) {
        const fold = h("details", "see-example");
        fold.append(h("summary", "", "See an example"));
        examples.forEach((e) => fold.append(marked(e)));
        if (state.examples.shape) fold.append(h("p", "shape", "Shape: " + state.examples.shape));
        links.append(fold);
      }
      if (state.stage === "ask") links.append(btn("I don't know", "coach-link", () => send(point, "dont_know")));
      if (answerLink) links.append(answerLink);
      // A practice I started and have not finished: the way back to it.
      if (point.practice && point.practice.setId && !point.practice.ready) {
        const carry = h("a", "coach-link", "Carry on your practice");
        carry.href = "practice.html?set=" + point.practice.setId;
        links.append(carry);
      }
      bubble.append(links);
    }
    return rate();
  }

  // The extras that never stop a pass: a quiet list under the chat, not points, so "Check my sentences"
  // never waits for them (COACHING-CHECK M5).
  function optionalList(items) {
    const wrap = h("div", "coach-optional");
    wrap.append(h("p", "coach-optional-title", "Good to fix (not needed to pass)"));
    const list = h("ul");
    for (const slip of items) {
      const li = h("li");
      if (slip.quote) li.append(h("q", "", slip.quote), " ");
      li.append(slip.line, rightInline(slip.quote));
      list.append(li);
    }
    wrap.append(list, rightRest(items));
    return wrap;
  }

  // ---- The right words for the slips (from the records call, today.js) ----
  // A slip is not the skill, so it gets the right word, not a riddle (2026-10-24). Each slip row gets the pairs
  // whose wrong words sit in its quote (" Right: ‘a results’ → ‘a result’"); the pairs no row of the list
  // matched (the accuracy line quotes one slip and names the others) go in one line under the list.
  function rightInline(quote) {
    const span = h("span", "right-inline");
    const row = { span, quote, all: false };
    slipRows.push(row);
    fillRight(row);
    return span;
  }

  function rightRest(list) {
    const span = h("p", "right-inline right-rest");
    const row = { span, quote: "", all: true, except: list.map((s) => s.quote) };
    slipRows.push(row);
    fillRight(row);
    return span;
  }

  function fillRight(row) {
    row.span.replaceChildren();
    if (!ctx || typeof ctx.rightWords !== "function") return;
    let entries = row.all ? ctx.rightWords("", true).filter((e) => !row.except.some((q) => ctx.rightWords(q).includes(e))) : ctx.rightWords(row.quote);
    if (entries.length === 0) return;
    row.span.append(row.all ? "Right words: " : " Right: ");
    entries.forEach((e, i) => {
      if (i > 0) row.span.append("; ");
      row.span.append(h("s", "", e.words), " → ", h("q", "right", e.fix));
    });
  }

  // today.js calls this when the records arrive (or a newer list is known).
  function refreshRightWords() {
    for (const row of slipRows) fillRight(row);
  }

  function myBubble(t) {
    const bubble = h("div", "bubble you-say");
    bubble.append(h("span", "who", "You"), h("p", "say", t.text));
    return bubble;
  }

  // My side under the newest coach bubble: the one-line answer box when the coach asked a question,
  // and always "Edit the sentence on the left, then [Check this sentence]".
  function mySide(point) {
    const state = point.state;
    const side = h("div", "bubble you-say you-act");
    side.append(h("span", "who", "You"));
    const asked = point.kind === "idea" && state.question && state.stage === "ask";
    if (asked) {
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
      side.append(input, row);
    }
    const act = h("div", "coach-row");
    // Only my text goes along: the coach judges my paragraph as it is now, not my Think first notes
    // (they were the plan for my first draft).
    const slips = point.kind === "slips";
    const label = slips ? "Fix them " + where() + ", then" : (asked ? "Or edit" : "Edit") + " the sentence " + where() + ", then";
    act.append(h("span", "act-text", label), btn(slips ? "Check my fixes" : "Check this sentence", "btn" + (asked ? " quiet" : ""), () => send(point, "check_sentence", { text: ctx.text() })));
    side.append(act);
    return side;
  }

  function render() {
    const box = ctx.container;
    box.textContent = "";
    slipRows = []; // every row is drawn again below
    const current = view.current;
    const point = current === -1 ? null : view.points[current];
    // One compact header line under the pink verdict line: "Point 1 of 2 · Say what it proves, and why".
    const head = h("p", "coach-head");
    head.textContent = point ? (view.showCount ? "Point " + (current + 1) + " of " + view.points.length + " · " : "") + point.name : "All " + view.points.length + (view.points.length === 1 ? " point" : " points") + " done";
    box.append(head);
    if (view.points[0] && view.points[0].habit && ctx.habitName) box.append(h("p", "coach-habit", "This is your main habit again: " + ctx.habitName + "."));

    // The chat: every point up to the current one, and later points already fixed on the way, in order.
    // The current point always comes last, so its newest bubble is the last one.
    const shown = point ? [...view.points.filter((p) => p !== point && p.state.stage === "done"), point] : view.points;
    const chat = h("div", "chat");
    const bubbles = [];
    shown.forEach((p) => p.turns.forEach((t, turn) => bubbles.push({ t, p, turn })));
    const lastCoach = point ? bubbles.map((b) => b.t.who).lastIndexOf("coach") : -1;
    bubbles.forEach(({ t, p, turn }, i) => chat.append(t.who === "coach" ? coachBubble(t, p === point ? p : null, i === lastCoach, p.key, turn) : myBubble(t)));
    const unopened = Boolean(point) && point.kind === "idea" && point.turns.length === 0;
    const stuck = unopened && started.has(point.key);
    if (unopened && !stuck) chat.append(h("p", "coach-note", "Reading your sentence…"));
    if (!point) {
      const done = h("div", "bubble coach-says newest");
      const who = h("span", "who");
      who.append(h("i", "dot"), "Coach");
      const p = h("p", "say");
      // The coach already ran the full check on this text (view.passed): say what it found.
      if (view.passed === true) p.append(h("b", "", (view.points.length === 1 ? "The point is" : "All " + view.points.length + " points are") + " done, and the full check agrees: your " + ctx.word + (ctx.word.endsWith("s") ? " meet" : " meets") + lv(" C1 now.")), " Press “" + ctx.checkLabel() + "” under your writing to finish.");
      else p.append(h("b", "", view.points.length === 1 ? "The point is done." : "All " + view.points.length + " points are done."), " Now check your whole " + ctx.word + ": press “" + ctx.checkLabel() + "” under your writing.");
      done.append(who, p);
      chat.append(done);
    }
    box.append(chat);
    if (point && point.state.stage !== "reveal" && point.turns.length > 0) box.append(mySide(point));

    status = h("p", "coach-status");
    status.setAttribute("role", "status");
    if (stuck) status.textContent = "The coach could not read your sentence. Reload the page to try again.";
    box.append(status);

    if (point && point.state.stage !== "reveal") {
      const links = h("div", "quiet-links");
      // My text goes along, so the coach explains my sentence as it is now, not the checked one.
      links.append(btn("I don't understand", "coach-link", () => send(point, "explain", { text: ctx.text() })));
      if (ctx.c1Available) {
        const show = btn(lv("Show me a C1 version (closes this task)"), "coach-link p", () => ctx.reveal(show, status));
        links.append(show);
      }
      box.append(links);
    }

    if (Array.isArray(view.optional) && view.optional.length > 0) box.append(optionalList(view.optional));

    // The newest coach bubble in view (in the side panel on a wide screen; the page does not jump).
    const newest = box.querySelector(".bubble.newest");
    if (newest && wide()) newest.scrollIntoView({ block: "nearest" });

    // An idea point not opened yet: the server reads the sentence against the item's parts (once).
    if (unopened && !stuck) {
      started.add(point.key);
      send(point, "start");
    }
  }

  // Sends one step to the server and draws the answer.
  async function send(point, action, extra = {}) {
    if (busy) return;
    busy = true;
    ctx.container.querySelectorAll("button, input").forEach((node) => (node.disabled = true));
    // An idea point is judged by the full check of the whole text: it takes longer.
    const checking = point.kind === "idea" || point.kind === "slips" ? "Checking your whole text, like the full check… this can take up to 30 seconds." : "Checking this sentence…";
    status.textContent = action === "check_sentence" ? checking : action === "explain" ? "Explaining it another way…" : action === "show_answer" ? "Writing the answer…" : "…";
    try {
      const data = await ctx.api("/api/today/coach", { taskId: ctx.taskId(), key: point.key, action, ...extra });
      busy = false;
      if (action === "check_sentence" && data.outcome === "same") {
        ctx.container.querySelectorAll("button, input").forEach((node) => (node.disabled = false));
        status.textContent = data.feedback;
        return;
      }
      const doneBefore = doneKeys();
      view = data.coach;
      ctx.onChange(view);
      render();
      announce();
      fixedMoment(doneBefore);
    } catch (error) {
      busy = false;
      ctx.container.querySelectorAll("button, input").forEach((node) => (node.disabled = false));
      status.textContent = error.message;
    }
  }

  // The keys of the points that are done.
  function doneKeys() {
    return new Set(view ? view.points.filter((p) => p.state.stage === "done").map((p) => p.key) : []);
  }

  // A point done just now is a small moment (moments.js): the green highlighter sweeps over my new words in
  // the coach's "That's the move!" bubble. The server decided it is done (the full check or the judge).
  function fixedMoment(before) {
    if (typeof Moments === "undefined") return;
    const fixed = view.points.filter((p) => p.state.stage === "done" && !before.has(p.key));
    if (fixed.length === 0) return;
    const bubbles = [...ctx.container.querySelectorAll(".bubble.coach-says")].filter((b) => fixed.some((p) => b.dataset.point === p.key));
    const bubble = bubbles.pop();
    const words = bubble ? [...bubble.querySelectorAll(".delta ins")] : [];
    Moments.small({ swipe: words, pop: words.length === 0 ? bubble : undefined });
  }

  // "Practise it now": the server makes a set for this point (one model call, about 15 to 30 seconds),
  // then the Practice page opens on step 1. The task stays as it is, so coming back is safe.
  async function startPractice(point) {
    if (busy) return;
    busy = true;
    // Keep my edit of the text first: the task comes back with it when I return (today.js, restoreEdit()).
    if (ctx.saveEdit) ctx.saveEdit();
    ctx.container.querySelectorAll("button, input").forEach((node) => (node.disabled = true));
    status.textContent = "Making your practice… this usually takes 15 to 30 seconds.";
    try {
      const data = await ctx.api("/api/moves/start", { move: point.practice.move, taskId: ctx.taskId(), key: point.key });
      window.location.href = "practice.html?set=" + data.setId;
    } catch (error) {
      busy = false;
      ctx.container.querySelectorAll("button, input").forEach((node) => (node.disabled = false));
      status.textContent = error.message;
    }
  }

  // One short sentence for a screen reader: what the coach just said.
  function announce() {
    const point = view.current === -1 ? null : view.points[view.current];
    let line = "All points are done. Check your whole " + ctx.word + " now.";
    if (point) {
      const said = point.turns.filter((t) => t.who === "coach").pop();
      line = said ? said.text : "";
    }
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
    started = new Set(); // a new check or a page load: each point may be opened once again
    render();
  }

  // True while a point is not done yet (the full check waits until every point is done).
  const blocksCheck = () => Boolean(view) && view.current !== -1;
  const pointsLeft = () => (view ? view.points.filter((p) => p.state.stage !== "done").length : 0);
  const clear = () => {
    view = null;
    slipRows = [];
  };

  return { draw, blocksCheck, pointsLeft, clear, refreshRightWords };
})();
