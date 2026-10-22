// "Check my plan" on the Free write page, and the length line under the word count.
// - The length line: under 150 words, it says how long a developed C1 paragraph is (code, free).
// - "Check my plan": the small model reads my draft and says, for each step of the plan in
//   "Before you write", whether it is done, too thin or missing, with my words and what to add
//   (POST /api/freewrite/plan-check). The same text again gets the saved result, no call.
// Everything from the server is added as plain text, never as HTML. Loaded after script.js,
// so it can use showMessage() and countWords() from there.
// Wrapped in one function, so its names never clash with the other scripts on the page.
(() => {
  const el = (id) => document.getElementById(id);
  let PLAN_WORDS = { min: 150, max: 220 }; // the same as PLAN_WORDS in free-write-plan.js; the server's own numbers replace it (below)
  const STATUS_TAG = { done: "Done", thin: "Too thin", missing: "Missing" };
  const box = el("essay");
  const button = el("plan-check");
  const LABEL = button.textContent;
  let checkedText = null; // the text the plan card is about

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---- The length line ----

  function updateLength() {
    const count = countWords(box.value);
    el("length-note").textContent =
      count > 0 && count < PLAN_WORDS.min
        ? levelName("A developed C1 paragraph needs ", pageLevel) + PLAN_WORDS.min + "-" + PLAN_WORDS.max + " words."
        : "";
  }

  // script.js sends "wordcount" whenever it updates the word count: typing, a draft or text the
  // browser put back, a past check opened into the box. So the line always follows the count.
  // before-write.js tells the length of this level's paragraph (GET /api/freewrite): B2 needs fewer words than C1.
  document.addEventListener("freewrite-loaded", (event) => {
    if (event.detail.planWords) PLAN_WORDS = event.detail.planWords;
    updateLength();
  });
  box.addEventListener("wordcount", updateLength);
  box.addEventListener("input", () => {
    // The card is about the text I checked: once I change it, it says so.
    if (checkedText !== null) el("plan-reused").hidden = true;
  });
  updateLength();

  // ---- Check my plan ----

  function drawPlanCheck(data) {
    const steps = data.steps;
    const done = steps.filter((s) => s.status === "done").length;
    el("plan-lead").textContent =
      done === steps.length
        ? "Every step is there. Now press Check my writing for the full check."
        : done + " of " + steps.length + " steps are there. Add what is missing or too thin, then check your plan again.";
    const list = el("plan-steps");
    list.textContent = "";
    for (const step of steps) {
      const li = make("li", "plan-step " + step.status);
      const head = make("p", "item-head");
      head.append(make("span", "need " + (step.status === "done" ? "good" : "bad"), STATUS_TAG[step.status]), make("b", "", step.title));
      li.append(head);
      if (step.quote) {
        const quote = make("p", "note-quote", "Your words: ");
        quote.append(make("span", "", step.quote));
        li.append(quote);
      }
      li.append(make("p", "plan-note", step.note));
      // "Ask yourself:" (ask-yourself.js) for a thin or missing step. A plan check saved before has none.
      if (Array.isArray(step.questions) && step.questions.length > 0) li.append(askYourself(step.questions));
      list.append(li);
    }
    el("plan-reused").hidden = !data.reused;
    const card = el("plan-result");
    card.hidden = false;
    card.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    card.focus({ preventScroll: true });
  }

  button.addEventListener("click", async () => {
    const text = box.value;
    const count = countWords(text);
    if (count < 30) {
      showMessage("Write a few sentences first (at least 30 words), then check your plan.");
      return;
    }
    showMessage("");
    button.disabled = true;
    button.textContent = "Checking your plan…";
    el("wait-note").textContent = "This takes a few seconds.";
    try {
      const response = await fetch("/api/freewrite/plan-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !Array.isArray(data.steps)) {
        // The server's own words go to the console; the page says what to do next.
        console.error("Check my plan failed (status " + response.status + "):", data && data.error);
        const calm = response.status === 429 && data && data.error ? data.error : "The plan check did not finish. Wait a moment, then press Check my plan again.";
        showMessage(calm + " Your writing is still here.", true);
        return;
      }
      checkedText = text;
      drawPlanCheck(data);
    } catch (error) {
      console.error("Check my plan: no answer from the server.", error);
      showMessage("The app could not be reached. Check your connection, then press Check my plan again. Your writing is still here.", true);
    } finally {
      button.textContent = LABEL;
      button.disabled = budgetWatch.paused;
      el("wait-note").textContent = "";
    }
  });
})();
