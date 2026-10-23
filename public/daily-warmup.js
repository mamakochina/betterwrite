// The daily warm-up on Today ("fix your own slips", about 2 minutes): the orange card right after the
// journey card. The server (daily-warmup-store.js) picks my own old sentences, checks every answer and
// keeps the warm-up; this file only draws it and sends my answers. One sentence at a time: I read it
// (the kind of slip is named, but not where it is), type the whole sentence again, fixed, press Check,
// and see right or not yet and the right version. When all are done, or after "Skip today", the card
// folds to one line. My words are only ever added as plain text, never as HTML.
// today.js calls dailyWarmup.draw(page.warmup) when the page loads (null on a practice task).
const dailyWarmup = (() => {
  const box = document.getElementById("daily-warmup");
  let data = null; // the warm-up on screen, as the server sent it (kept up to date after each answer)
  let body = null; // the part of the open card that shows one sentence
  let skipButton = null;
  let busy = false;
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

  // A sentence with one part marked (the wrong words, or the right words): { start, end } or no mark.
  function sentenceWithMark(className, text, mark, markClass) {
    const node = h("p", className);
    if (mark && mark.start >= 0 && mark.end <= text.length && mark.start < mark.end) {
      node.append(text.slice(0, mark.start), h("mark", markClass, text.slice(mark.start, mark.end)), text.slice(mark.end));
    } else {
      node.append(text);
    }
    return node;
  }

  // ---- The folded card: one line ----
  // fromMe = I just pressed Finish or Skip: the keyboard goes to the line, so it is not lost with the button.
  function fold(text, kind, fromMe) {
    box.classList.add("is-folded");
    box.dataset.state = kind;
    const line = h("p", "dw-folded", text);
    line.tabIndex = -1;
    box.replaceChildren(line, announce);
    announce.textContent = "";
    if (fromMe) line.focus({ preventScroll: true });
  }

  // ---- The open card ----
  function openCard() {
    box.classList.remove("is-folded");
    delete box.dataset.state;
    const head = h("div", "dw-head");
    skipButton = button("Skip today", "dw-skip", skip);
    head.append(h("p", "dw-label", "Warm-up · about 2 minutes"), skipButton);
    const link = h("a", "dw-lesson", "Grammar fix for this: lesson and questions");
    link.href = "fix.html?pattern=" + encodeURIComponent(data.pattern);
    const rule = h("p", "dw-rule");
    rule.append(h("b", "", "Rule: "), data.rule);
    body = h("div", "dw-item");
    box.replaceChildren(head, h("h2", "dw-title", data.title), rule, link, body, announce);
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
    // A rote form shown for the first time already has its slip marked: there is nothing to find.
    const what = item.kind === "own" ? "Write a new sentence" : item.showFix ? "Fix the slip" : "Find the slip";
    body.append(h("p", "dw-step", "Sentence " + n + " of " + data.total + " · " + what));
    // The warm-up is about its focus pattern; a sentence from another pattern names its own.
    if (item.pattern !== data.pattern) {
      const other = h("p", "dw-other");
      other.append(h("b", "", item.title), " – " + item.rule);
      body.append(other);
    }
    if (item.answered) drawResult(item);
    else drawQuestion(item);
    if (focusBox && !item.answered && !touch.matches) body.querySelector("textarea").focus({ preventScroll: true });
  }

  function drawQuestion(item) {
    if (item.kind === "find") {
      body.append(sentenceWithMark("dw-sentence", item.sentence, item.mark, "dw-wrong"));
      if (item.fix) {
        // A rote form (a preposition, a word partner, a spelling ...) shows the right words the first time.
        const line = h("p", "dw-fixline", "The right words: ");
        line.append(h("b", "", item.fix));
        body.append(line);
      }
    } else {
      // The rule is above (in the heading, or in the line that names this sentence's own pattern).
      body.append(h("p", "dw-lead", "Write a new sentence of your own that follows the rule above."), h("p", "dw-prompt", item.prompt));
    }

    const label = h("label", "dw-ask", item.kind === "own" ? "Your sentence" : "Type the whole sentence again with the slip fixed");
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
    const verdict = h("p", "dw-verdict " + (item.correct ? "ok" : "warn"));
    verdict.append(h("b", "", item.correct ? "Right." : "Not yet."));
    if (item.note) verdict.append(" " + item.note);
    body.append(verdict);
    announce.textContent = verdict.textContent;
    if (!item.correct) body.append(h("p", "dw-yours", "You wrote: " + item.answer));
    if (item.rightVersion) {
      body.append(h("p", "dw-right-label", "The right version"), sentenceWithMark("dw-right", item.rightVersion, item.rightMark, "dw-fixed"));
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
        showItem(item.n);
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

  // warmup = page.warmup from GET /api/today, or null (nothing due, or a practice task).
  function draw(warmup) {
    if (!warmup) {
      data = null;
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    // The same warm-up in the same state (the page loads again after "Try it on a new topic"): leave
    // the card as it is, so a sentence I am typing is not lost.
    if (data && !box.hidden && data.id === warmup.id && data.state === warmup.state && data.answered === warmup.answered) return;
    data = warmup;
    box.hidden = false;
    paint();
  }

  return { draw };
})();
