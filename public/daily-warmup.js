// The daily warm-up on Today ("fix your own slips", about 2 minutes): the orange card right after the
// journey card. The server (daily-warmup-store.js) picks my own old sentences, checks every answer and
// keeps the warm-up; this file only draws it and sends my answers. One sentence at a time: I read it
// (the kind of slip is named, but not where it is), type the whole sentence again, fixed, press Check,
// and see right or not yet and the right version. When all are done, or after "Skip today", the card
// folds to one line; the next time Today loads it is not drawn at all (the day's to-do keeps the result).
// My words are only ever added as plain text, never as HTML.
// Each sentence names its own kind of slip, with the rule and the link to its grammar fix: a warm-up can mix
// patterns, so the card's top row only says "Warm-up" and has "Skip today".
// today.js calls dailyWarmup.draw(page.warmup) when the page loads (null on a practice task).
const dailyWarmup = (() => {
  const box = document.getElementById("daily-warmup");
  let data = null; // the warm-up on screen, as the server sent it (kept up to date after each answer)
  let body = null; // the part of the open card that shows one sentence
  let skipButton = null;
  let busy = false;
  let justAnswered = 0; // the item I answered just now (its moment plays once)
  // A line only a screen reader hears: the result of the answer just checked. It stays in the card when
  // the rest is drawn again, so the news is read out (a line made together with its text is often missed).
  const announce = document.createElement("p");
  announce.className = "sr-only";
  announce.setAttribute("role", "status");
  const touch = window.matchMedia("(pointer: coarse)");

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(text, className, onClick) {
    const node = h("button", className, text);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  // Sends JSON and returns the answer. Throws an Error with a message that is fine to show.
  async function post(path, payload) {
    let response;
    try {
      response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    } catch {
      throw new Error("Could not reach the server. Check that it is running, then try again.");
    }
    const json = await response.json().catch(() => null);
    if (!json) throw new Error("The server sent an answer the page could not read. Reload the page and try again.");
    if (!response.ok) throw new Error(json.error || "That did not work. Try again.");
    return json;
  }

  // A sentence with parts marked (the wrong words, or the right words): marks = [{ start, end }], in order.
  function sentenceWithMarks(className, text, marks, markClass) {
    const node = h("p", className);
    let at = 0;
    for (const mark of marks || []) {
      if (mark.start < at || mark.end > text.length || mark.start >= mark.end) continue;
      node.append(text.slice(at, mark.start), h("mark", markClass, text.slice(mark.start, mark.end)));
      at = mark.end;
    }
    node.append(text.slice(at));
    return node;
  }

  // ---- The folded card: one line ----
  // fromMe = I just pressed Finish or Skip: the keyboard goes to the line, so it is not lost with the button.
  function fold(text, kind, fromMe) {
    box.classList.add("is-folded");
    box.dataset.state = kind;
    const line = h("p", "dw-folded");
    const words = h("span", "", text);
    line.append(words);
    line.tabIndex = -1;
    box.replaceChildren(line, announce);
    announce.textContent = "";
    if (fromMe) line.focus({ preventScroll: true });
    // Finished just now: a small moment (the green highlighter sweeps over the line). Skipping is not one.
    if (fromMe && kind === "done" && typeof Moments !== "undefined") Moments.small({ swipe: words });
    // Finished or skipped just now: the next line of the day's to-do, in one tap (todo-next.js).
    if (fromMe && typeof todoNext !== "undefined") {
      const next = h("div");
      box.append(next);
      todoNext.show(next, { from: "warmup" });
    }
  }

  // ---- The open card ----
  function openCard() {
    box.classList.remove("is-folded");
    delete box.dataset.state;
    const head = h("div", "dw-head");
    skipButton = button("Skip today", "dw-skip", skip);
    head.append(h("p", "dw-label", "Warm-up · about 2 minutes"), skipButton);
    body = h("div", "dw-item");
    box.replaceChildren(head, body, announce);
    announce.textContent = "";
  }

  const openItem = (after = 0) => data.items.find((item) => !item.answered && item.n > after) || data.items.find((item) => !item.answered) || null;

  // One sentence: the question, or (once answered) the result. focusBox = put the keyboard in the answer
  // box (not on a touch screen, where that would open the keyboard before I asked for it).
  function showItem(n, focusBox) {
    const item = data.items[n - 1];
    skipButton.hidden = data.state !== "open";
    announce.textContent = "";
    body.replaceChildren();
    body.append(h("p", "dw-step", "Sentence " + n + " of " + data.total));
    // This sentence's own kind of slip, its rule and the grammar fix for it (the sentences of one warm-up can
    // be about different patterns). The slip is named, never located.
    const rule = h("p", "dw-rule", item.rule);
    const link = h("a", "dw-lesson", "Learn this rule (short lesson)");
    link.href = "fix.html?pattern=" + encodeURIComponent(item.pattern);
    body.append(h("h2", "dw-title", item.title), rule, link);
    if (item.answered) drawResult(item);
    else drawQuestion(item);
    if (focusBox && !item.answered && !touch.matches) body.querySelector("textarea").focus({ preventScroll: true });
  }

  function drawQuestion(item) {
    if (item.kind === "find") {
      // What to look for, in plain words. A rote form shown for the first time already has its mistake marked.
      body.append(h("p", "dw-lead", "This sentence has " + item.find + ". " + (item.showFix ? "It is marked below." : "Find it.")));
      body.append(sentenceWithMarks("dw-sentence", item.sentence, item.mark ? [item.mark] : [], "dw-wrong"));
      if (item.fix) {
        // A rote form (a preposition, a word partner, a spelling ...) shows the right words the first time.
        const line = h("p", "dw-fixline", "The right words: ");
        line.append(h("b", "", item.fix));
        body.append(line);
      }
    } else {
      // The rule is above, under this sentence's own heading.
      body.append(h("p", "dw-lead", "Write a new sentence of your own that follows this rule."), h("p", "dw-prompt", item.prompt));
    }

    const label = h("label", "dw-ask", item.kind === "own" ? "Your sentence" : "Write the sentence again, fixed");
    const answer = h("textarea", "dw-answer");
    answer.id = "dw-answer";
    answer.rows = 2;
    answer.maxLength = 400;
    answer.spellcheck = false;
    label.htmlFor = answer.id;
    const status = h("p", "dw-status");
    status.setAttribute("role", "status");
    const check = button("Check", "btn dw-check", () => submit(item, answer, check, status));
    const actions = h("div", "btns dw-actions");
    actions.append(check);
    body.append(label, answer, actions, status);
  }

  function drawResult(item) {
    // The coach's words (coach-words.js): "Right!", and "it's sticking" when this sentence was right on an
    // earlier day too; "Not yet." says why trying first helps, and when the sentence comes back.
    const said = warmupVerdict({ correct: item.correct, kind: item.kind, rightBefore: item.rightBefore || 0 });
    const verdict = h("p", "dw-verdict " + (item.correct ? "ok" : "warn"));
    verdict.append(h("b", "", said.lead));
    // A right answer that code passed alone has no note from the judge: say what happened, never a bare "Right!".
    const note = item.note || (item.correct ? warmupRightLine({ kind: item.kind }) : "");
    if (note) verdict.append(" " + note);
    if (said.after) verdict.append(" ", h("span", "dw-after", said.after));
    body.append(verdict);
    announce.textContent = verdict.textContent;
    // A right answer is a tiny moment; "not yet" has none (no buzzer).
    if (item.correct && justAnswered === item.n && typeof Moments !== "undefined") Moments.tiny({ pop: verdict });
    justAnswered = 0;
    if (!item.correct) body.append(h("p", "dw-yours", "You wrote: " + item.answer));
    if (item.rightVersion) {
      // A right answer that IS the right version says so: "The right version" under "Right!" read as if it were another sentence.
      const same = (a, b) => String(a).replace(/\s+/g, " ").trim() === String(b).replace(/\s+/g, " ").trim();
      const label = item.correct && same(item.answer, item.rightVersion) ? "Your sentence, fixed" : "The right version";
      body.append(h("p", "dw-right-label", label), sentenceWithMarks("dw-right", item.rightVersion, item.rightMarks, "dw-fixed"));
      // The right version has every fix that was saved for the sentence. Another slip with no saved fix is still in it.
      if (item.moreSlips) body.append(h("p", "dw-more", "This sentence has other mistakes too. You can fix them as well."));
    }
    const following = openItem(item.n);
    const next = button(following ? "Next sentence" : "Finish", "btn dw-check", () => (following ? showItem(following.n, true) : paint(true)));
    const actions = h("div", "btns dw-actions");
    actions.append(next);
    body.append(actions);
    next.focus({ preventScroll: true });
  }

  // Check: the server judges (code first, then the small model) and saves the answer. A check that could
  // not be done keeps my answer in the box.
  async function submit(item, answer, check, status) {
    if (busy) return;
    const text = answer.value.trim();
    if (text === "") {
      status.textContent = "Type your sentence first.";
      answer.focus();
      return;
    }
    busy = true;
    check.disabled = true;
    check.textContent = "Checking…";
    status.textContent = "";
    try {
      const result = await post("/api/today/warmup/answer", { id: data.id, n: item.n, answer: text });
      if (result.avoided) {
        status.textContent = result.note; // my sentence did not use the rule: try again, nothing is saved
      } else {
        data = result.warmup;
        justAnswered = item.n; // the result is new: its moment plays (not when the page draws an old answer)
        showItem(item.n);
        // The last answer finishes the warm-up: its line on the day's to-do (todo.js) ticks.
        if (data.state !== "open") document.dispatchEvent(new CustomEvent("todo:refresh"));
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      check.disabled = false;
      check.textContent = "Check";
    }
  }

  // "Skip today": folds the card; the sentences come back tomorrow.
  async function skip() {
    if (busy) return;
    busy = true;
    skipButton.disabled = true;
    try {
      const result = await post("/api/today/warmup/skip", { id: data.id });
      data = result.warmup;
      paint(true);
      document.dispatchEvent(new CustomEvent("todo:refresh")); // its line on the day's to-do says "Skipped"
    } catch (error) {
      skipButton.disabled = false;
      let status = body.querySelector(".dw-status");
      if (!status) {
        status = h("p", "dw-status");
        status.setAttribute("role", "status");
        body.append(status);
      }
      status.textContent = error.message;
    } finally {
      busy = false;
    }
  }

  // Draws the card for the state of `data`. fromMe = I just pressed Finish or Skip (see fold()).
  function paint(fromMe) {
    if (data.state === "done") return fold("Warm-up done: " + data.right + " of " + data.total + " right", "done", fromMe);
    if (data.state === "skipped") return fold("Warm-up skipped for today. It comes back tomorrow.", "skipped", fromMe);
    openCard();
    showItem(openItem().n);
  }

  // Tells the server the card was drawn, once per warm-up, so the problem log's "warmup_shown" means "it was on
  // screen" (the warm-up is also made when another page, Progress, asks GET /api/today). A failure is ignored.
  function tellSeen() {
    data.shown = true;
    post("/api/today/warmup/seen", { id: data.id }).catch(() => {});
  }

  function hide() {
    box.hidden = true;
    box.replaceChildren();
  }

  // warmup = page.warmup from GET /api/today, or null (nothing due, or a practice task).
  function draw(warmup) {
    if (!warmup) {
      data = null;
      hide();
      return;
    }
    // The same warm-up in the same state (the page loads again after "Try it on a new topic"): leave
    // the card as it is, so a sentence I am typing is not lost.
    if (data && !box.hidden && data.id === warmup.id && data.state === warmup.state && data.answered === warmup.answered) return;
    // Done or skipped before this page loaded: no card (2026-10-24: the folded line on every visit was
    // annoying; the day's to-do shows the result). The folded line only shows right after Finish or Skip.
    if (warmup.state === "done" || warmup.state === "skipped") {
      data = warmup;
      hide();
      return;
    }
    data = warmup;
    box.hidden = false;
    paint();
    if (!warmup.shown) tellSeen();
  }

  return { draw };
})();
