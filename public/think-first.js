// Think first on Today (pilot skills, REASONING-PLAN.md section 4): the side panel with its tabs
// "1 The skill", "2 Think first", "Your focus" (when there is one, focus-card.js) and, after a
// check, "Feedback", and the Think first card itself.
// A skill without `think` keeps today's page exactly as it is: no tabs, the skill card and the
// feedback as before. today.js calls the few functions at the bottom (thinkFirst.*).
//
// The notes are only notes (any words, never judged for grammar). "Check my thinking" asks the
// server (POST /api/today/think); the server decides what is ready. The page only draws.
const thinkFirst = (() => {
  const byId = (id) => document.getElementById(id);
  const side = byId("today-side");
  const tablist = byId("side-tabs");
  const panel = byId("think-panel");
  const skillCard = byId("skill");
  const feedbackBox = byId("verdict");
  const focusPanel = byId("focus-panel"); // filled by today.js (drawFocus) before setup()
  const PHONE = window.matchMedia("(max-width: 1199px)");

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---- State ----
  let on = false; // the page is showing a pilot skill
  let think = null; // the skill's `think` from GET /api/today (rows, linking, tests, ...)
  let level = "C1"; // the level of the page ("C1" or "B2"): a fixed text that says "C1" names it (level-name.js)
  let context = () => ({}); // { skillId, topic, taskId } from today.js
  let state = null;
  let feedbackStatus = null; // { text, kind } once there is feedback, else null
  let paint = () => {};
  let votedFor = null; // the check result the vote on screen belongs to (a new result gets a new vote)

  function freshState() {
    return { notes: [], result: null, checkedNotes: null, skipped: false, editing: false, showOptional: false, busy: false, error: "" };
  }

  const clean = (note) => String(note || "").trim().replace(/\s+/g, " ");
  const noteList = () => think.rows.map((_, i) => clean(state.notes[i]));
  const notesKey = (notes) => JSON.stringify(notes.map((n) => n.toLowerCase()));

  // The saved check counts only while my notes are still the notes it read.
  function fresh() {
    return Boolean(state.result) && state.checkedNotes === notesKey(noteList());
  }

  // ---- Tabs ----
  const TAB_NAMES = ["skill", "think", "focus", "feedback"];
  const tabs = {};
  function buildTabs() {
    tablist.textContent = "";
    const make = (name, number, title) => {
      const tab = h("button", "stab stab-" + name);
      tab.type = "button";
      tab.id = "tab-" + name;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", "false");
      tab.tabIndex = -1;
      const top = h("span", "stab-top");
      if (number) {
        const badge = h("span", "stab-badge", number);
        badge.setAttribute("aria-hidden", "true");
        top.append(badge);
      }
      top.append(h("span", "", title));
      tab.append(top, h("span", "stab-status"));
      tab.addEventListener("click", () => {
        // On a phone a second tap on the open tab folds it again, so the writing box stays on screen.
        select(PHONE.matches && side.dataset.tab === name ? "none" : name);
      });
      tab.addEventListener("keydown", (event) => onTabKey(event, name));
      tablist.append(tab);
      tabs[name] = tab;
    };
    make("skill", "1", "The skill");
    make("think", "2", "Think first");
    make("focus", "", "Your focus");
    make("feedback", "", "Feedback");
    tabs.feedback.hidden = true;
    tabs.focus.hidden = focusPanel.childElementCount === 0; // no focus yet (or a practice task)
    tabs.skill.setAttribute("aria-controls", "skill");
    tabs.think.setAttribute("aria-controls", "think-panel");
    tabs.focus.setAttribute("aria-controls", "focus-panel");
    tabs.feedback.setAttribute("aria-controls", "verdict");
  }

  function visibleTabs() {
    return TAB_NAMES.filter((name) => !tabs[name].hidden);
  }

  function select(name, focus = false) {
    side.dataset.tab = name;
    for (const tabName of TAB_NAMES) {
      const selected = tabName === name;
      tabs[tabName].setAttribute("aria-selected", String(selected));
      tabs[tabName].tabIndex = selected || (name === "none" && tabName === "think") ? 0 : -1;
    }
    skillCard.hidden = name !== "skill";
    panel.hidden = name !== "think";
    focusPanel.hidden = name !== "focus";
    // The feedback is a section that is empty until a check: only the tab decides when it shows.
    feedbackBox.hidden = name !== "feedback";
    if (focus && name !== "none") tabs[name].focus();
  }

  function onTabKey(event, name) {
    const list = visibleTabs();
    const at = list.indexOf(name);
    let to = null;
    if (event.key === "ArrowRight") to = list[(at + 1) % list.length];
    else if (event.key === "ArrowLeft") to = list[(at - 1 + list.length) % list.length];
    else if (event.key === "Home") to = list[0];
    else if (event.key === "End") to = list[list.length - 1];
    if (!to) return;
    event.preventDefault();
    select(to, true);
  }

  function setStatus(name, text, kind) {
    const status = tabs[name].querySelector(".stab-status");
    status.textContent = text;
    status.className = "stab-status" + (kind ? " " + kind : "");
  }

  // ---- The Think first card ----
  function thinkStatus() {
    if (state.skipped) return ["Skipped", ""];
    if (!fresh()) return ["Not checked yet", ""];
    if (state.result.ready) return ["✓ Ready", "ok"];
    return [state.result.toFix + " to fix", "bad"];
  }

  // The rows that are on screen: every needed row, and the optional rows once I add them or fill them.
  function visibleRows() {
    const notes = noteList();
    return think.rows.map((row, i) => i).filter((i) => !think.rows[i].optional || state.showOptional || notes[i] !== "");
  }

  function buildPanel() {
    panel.textContent = "";
    const body = h("div", "think-body");
    panel.append(body);
    const refs = { arrows: [], rows: [] };

    // The skipped line.
    const skipped = h("div", "t-skipped");
    skipped.append(h("p", "", "You skipped Think first. Write when you are ready."));
    const back = h("button", "linkbtn", "Think first after all");
    back.type = "button";
    back.addEventListener("click", () => { state.skipped = false; paint(); });
    skipped.append(back);

    // What to do, and the topic: on a phone this card comes before the task, so the topic is here too.
    const intro = h("div", "t-intro");
    intro.append(h("p", "t-intro-title", "Plan your idea first"));
    const topicLine = h("p", "t-intro-topic", "Your topic: ");
    topicLine.append(h("b", "", context().topic || ""));
    intro.append(topicLine);
    intro.append(h("p", "t-intro-note", "Write a few words for each step, in any English: only your idea is checked. The examples are about another topic."));

    // The rows, with an arrow between two neighbours. Each row: its number and question (the
    // input's label), an example on another topic, and the box.
    const rowsWrap = h("div", "t-rows");
    const shown = visibleRows();
    shown.forEach((index, n) => {
      const row = think.rows[index];
      const line = h("div", "t-row");
      const label = h("label", "t-label");
      const number = h("span", "t-num", String(index + 1));
      number.setAttribute("aria-hidden", "true");
      label.append(number, h("span", "sr-only", "Step " + (index + 1) + ": "), h("span", "t-q", row.ask));
      const input = h("textarea");
      input.rows = 1;
      input.id = "think-note-" + index;
      input.autocomplete = "off";
      input.maxLength = 200;
      input.value = state.notes[index] || "";
      label.htmlFor = input.id;
      // The box grows with the text (two lines at most before it scrolls), so a note is never cut.
      const grow = () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight + 2, 84) + "px"; };
      input.addEventListener("input", () => { state.notes[index] = input.value; state.error = ""; grow(); paint(); });
      input.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); checkButton.click(); } });
      line.append(label);
      if (row.example) {
        const example = h("p", "t-eg");
        example.id = input.id + "-eg";
        example.append(h("span", "t-eg-k", "Example: "), document.createTextNode(row.example));
        line.append(example);
        input.setAttribute("aria-describedby", example.id);
      }
      line.append(input);
      setTimeout(grow, 0);
      // The verdict on this note, right under its box: what is wrong (or "✓ This step works"),
      // in one plain sentence, and the questions to ask yourself.
      const result = h("div", "t-result");
      result.hidden = true;
      rowsWrap.append(line, result);
      refs.rows[index] = { line, input, result };
      const next = shown[n + 1];
      if (next !== undefined) {
        const arrow = h("div", "t-arrow");
        arrow.dataset.from = String(index);
        arrow.dataset.to = String(next);
        arrow.append(h("span", "t-a", "↓"), h("span", "t-how", think.arrow || ""));
        rowsWrap.append(arrow);
        refs.arrows.push({ arrow, from: index, to: next });
      }
    });
    const hidden = think.rows.findIndex((row, i) => row.optional && !shown.includes(i));
    if (hidden !== -1) {
      const add = h("button", "t-add", "+ add a step");
      add.type = "button";
      add.addEventListener("click", () => {
        state.showOptional = true;
        buildPanel();
        paint();
        const input = byId("think-note-" + hidden);
        if (input) input.focus();
      });
      rowsWrap.append(add);
    }

    // The self-tests, folded.
    const tests = h("details", "t-tests");
    tests.append(h("summary", "", "Tips for a strong plan"));
    const list = h("ul", "tests-list");
    for (const group of think.tests) {
      for (const test of group.tests) {
        const li = h("li");
        li.append(h("b", "", test.name + ": "), document.createTextNode(test.ask));
        list.append(li);
      }
    }
    tests.append(list);

    const actions = h("div", "t-actions");
    const checkButton = h("button", "btn-think", "Check my thinking");
    checkButton.type = "button";
    checkButton.addEventListener("click", runCheck);
    const skip = h("button", "t-skip", "Skip thinking");
    skip.type = "button";
    skip.addEventListener("click", () => {
      state.skipped = true;
      paint();
      if (PHONE.matches) select("none");
      const draft = byId("draft");
      if (draft && !draft.hidden) draft.focus();
    });
    actions.append(checkButton, skip);
    const wait = h("p", "t-wait");
    wait.setAttribute("role", "status");
    const error = h("p", "t-error");
    error.setAttribute("role", "status");

    // The plan, once the thinking is ready: every step, with the linking words on the arrows.
    const plan = h("div", "t-plan");

    const rowsPart = h("div", "t-rows-part");
    rowsPart.append(intro, rowsWrap, tests, actions, wait, error);
    // "Rate this check" (COACHING-CHECK F6): a folded Helpful / Not helpful under the result. The server
    // reads the notes and what the check said from the saved check, so only the ids go with the vote.
    const voteBox = h("div", "t-vote");
    voteBox.hidden = true;
    votedFor = null;
    body.append(skipped, rowsPart, plan, voteBox);

    paint = () => {
      const isFresh = fresh();
      const result = isFresh ? state.result : null;
      const planMode = Boolean(result && result.ready && !state.editing && !state.skipped);
      skipped.hidden = !state.skipped;
      rowsPart.hidden = state.skipped || planMode;
      plan.hidden = !planMode;
      if (planMode) drawPlan(plan);

      // Each fault belongs to the note that must change (the second note of its arrow, or the
      // first for "topic only"), so it is shown under that note, never between two notes.
      const unclear = new Map(((result && result.rows) || []).filter((r) => !r.ok).map((r) => [r.index, r.reason]));
      const faultsOn = new Map(); // row index -> [{ fault, questions }]
      for (const item of refs.arrows) {
        const found = result && result.arrows.find((a) => a.fromIndex === item.from && a.toIndex === item.to);
        item.arrow.querySelector(".t-how").hidden = Boolean(result) || !think.arrow;
        if (!found || found.status === "clear") continue;
        const fault = (think.faults || []).find((f) => f.id === found.status) || { name: "To fix", plain: "" };
        const row = fault.on === "first" ? item.from : item.to;
        if (!faultsOn.has(row)) faultsOn.set(row, []);
        faultsOn.get(row).push({ fault, questions: found.questions || [] });
      }
      think.rows.forEach((_, i) => {
        const ref = refs.rows[i];
        if (!ref) return;
        const faults = faultsOn.get(i) || [];
        const bad = faults.length > 0 || unclear.has(i);
        const filled = clean(ref.input.value) !== "";
        ref.line.classList.toggle("flag", Boolean(result) && bad);
        ref.line.classList.toggle("ok", Boolean(result) && !bad && filled);
        ref.result.textContent = "";
        ref.result.className = "t-result";
        ref.result.hidden = !result || (!bad && !filled);
        if (!result) return;
        if (!bad) {
          ref.result.classList.add("ok");
          ref.result.append(h("span", "t-tag ok", "✓ This step works"));
          return;
        }
        ref.result.classList.add("bad");
        for (const { fault, questions } of faults) {
          const line = h("p", "t-says");
          line.append(h("span", "t-tag bad", fault.name), document.createTextNode(" " + (fault.plain || "")));
          ref.result.append(line);
          if (questions.length > 0) ref.result.append(askYourself(questions));
        }
        if (unclear.has(i)) ref.result.append(h("p", "t-reason", unclear.get(i)));
      });
      voteBox.hidden = !result;
      if (result && votedFor !== state.result) {
        votedFor = state.result;
        voteBox.textContent = "";
        const where = context();
        feedbackButtons(voteBox, { where: "think", skillId: where.skillId, topic: where.topic, taskId: where.taskId || null }, { folded: "Rate this check" });
      }
      checkButton.disabled = state.busy;
      checkButton.textContent = state.busy ? "Checking..." : "Check my thinking";
      wait.textContent = state.busy ? "Reading your notes. This takes a few seconds." : "";
      error.textContent = state.error;
      const [text, kind] = thinkStatus();
      setStatus("think", text, kind);
    };
    return refs;
  }

  // The full plan with the linking words on the arrows, and Edit.
  function drawPlan(plan) {
    plan.textContent = "";
    const head = h("div", "plan-head");
    head.append(h("span", "plan-title", "Your plan"), h("span", "plan-ok", "✓ ready"));
    const edit = h("button", "t-edit", "Edit");
    edit.type = "button";
    edit.addEventListener("click", () => {
      state.editing = true;
      paint();
      const first = panel.querySelector(".t-row textarea");
      if (first) first.focus();
    });
    head.append(edit);
    const list = h("ol", "plan-list");
    const notes = noteList();
    const filled = think.rows.map((_, i) => i).filter((i) => notes[i] !== "");
    filled.forEach((index, n) => {
      const li = h("li");
      li.append(h("span", "p-step", notes[index]));
      if (n < filled.length - 1) {
        const arrow = h("span", "p-arrow");
        arrow.append(h("span", "t-a", "↓"));
        // The linking words for the arrow that leaves this row (the server picks them from the skill's moves).
        for (const words of (think.linking && think.linking[Math.min(index, think.linking.length - 1)]) || []) arrow.append(h("span", "lw", words));
        li.append(arrow);
      }
      list.append(li);
    });
    plan.append(head, list);
  }

  async function runCheck() {
    if (state.busy) return;
    const notes = noteList();
    if (notes.filter((n) => n !== "").length < 2) {
      state.error = "Write at least two steps first, then check your thinking.";
      paint();
      return;
    }
    state.busy = true;
    state.error = "";
    paint();
    try {
      const ctx = context();
      const result = await post("/api/today/think", { skillId: ctx.skillId, topic: ctx.topic, taskId: ctx.taskId, notes });
      state.result = result;
      state.checkedNotes = notesKey(notes);
      state.editing = false;
    } catch (error) {
      state.error = error.message + " Your notes are still here.";
    } finally {
      state.busy = false;
      paint();
    }
  }

  // today.js has api(); this page script keeps its own small copy so it does not depend on load order.
  async function post(path, body) {
    let response;
    try {
      response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch {
      throw new Error("Could not reach the server. Check that it is running (npm start), then try again.");
    }
    const data = await response.json().catch(() => null);
    if (!data) throw new Error("The server sent an answer the page could not read.");
    if (!response.ok) throw new Error(data.error || "That did not work. Try again.");
    return data;
  }

  // The model's thinking notes go under the model text on the skill card (pilot skills only).
  function drawModelNotes() {
    const old = byId("model-notes");
    if (old) old.remove();
    if (!think.modelNotes || think.modelNotes.length === 0) return;
    const wrap = h("div", "model-thinking");
    wrap.id = "model-notes";
    wrap.append(h("p", "model-thinking-label", "How the writer thought about it"));
    // Each note is "Label: the thought (a question the writer asked)": the label in bold, the
    // thought, and the question in grey under it, so the steps read as a short list.
    const list = h("ol", "model-notes");
    for (const note of think.modelNotes) {
      const match = note.match(/^([^:]{1,30}):\s*(.*?)\s*(\(([^)]*)\))?$/);
      const item = h("li");
      if (match) {
        item.append(h("b", "", match[1]), h("span", "note-thought", match[2]));
        if (match[4]) item.append(h("span", "note-ask", match[4]));
      } else {
        item.append(h("span", "note-thought", note));
      }
      list.append(item);
    }
    wrap.append(list);
    byId("model").after(wrap);
  }

  // ---- What today.js calls ----

  // Called when the page loads a task. page = GET /api/today. getContext() = { skillId, topic, taskId }.
  // A task that was already checked gets showFeedback() right after this.
  function setup(page, getContext) {
    context = getContext;
    level = page.level || "C1";
    think = page.skill && page.skill.think;
    on = Boolean(think);
    side.classList.toggle("tabs-on", on);
    document.body.classList.toggle("think-pilot", on);
    tablist.hidden = !on;
    panel.hidden = true;
    feedbackStatus = null;
    if (!on) {
      skillCard.removeAttribute("role");
      skillCard.setAttribute("aria-labelledby", "skill-title");
      feedbackBox.removeAttribute("role");
      feedbackBox.removeAttribute("aria-labelledby");
      focusPanel.removeAttribute("role");
      focusPanel.setAttribute("aria-labelledby", "focus-title");
      delete side.dataset.tab;
      delete side.dataset.tabs;
      skillCard.hidden = false;
      feedbackBox.hidden = false;
      const old = byId("model-notes");
      if (old) old.remove();
      return;
    }
    state = freshState();
    if (page.thinkCheck) {
      state.notes = page.thinkCheck.notes.slice();
      state.result = page.thinkCheck.result;
      state.checkedNotes = notesKey(page.thinkCheck.notes.map(clean));
    }
    buildTabs();
    for (const [name, element] of [["skill", skillCard], ["think", panel], ["focus", focusPanel], ["feedback", feedbackBox]]) {
      element.setAttribute("role", "tabpanel");
      element.setAttribute("aria-labelledby", "tab-" + name);
    }
    setStatus("skill", "Read first");
    setStatus("feedback", "");
    setStatus("focus", "");
    side.dataset.tabs = "2";
    drawModelNotes();
    buildPanel();
    paint();
    // Think first is open on a wide screen; a phone starts folded so the writing box is on the first screen.
    select(PHONE.matches ? "none" : "think");
  }

  // After a check: the Feedback tab appears and opens by itself.
  // In coach mode (check.coach) the tab is "Fix it together" and says how many points are left.
  function showFeedback(check) {
    if (!on) return;
    const coach = check.coach && !check.passed && check.triesLeft !== 0 ? check.coach : null;
    const left = coach ? coach.points.filter((p) => p.state.stage !== "done").length : 0;
    // A phone has room for "Fix it" only (four tabs share 360px).
    const title = window.matchMedia("(max-width: 560px)").matches ? "Fix it" : "Fix it together";
    tabs.feedback.querySelector(".stab-top span:last-child").textContent = coach ? title : "Feedback";
    feedbackStatus = coach
      ? coach.offTopic
        ? { text: "Not yet · topic", kind: "bad" }
        : { text: left === 0 ? "Check your text" : "Not yet · " + left + (left === 1 ? " point" : " points"), kind: left === 0 ? "" : "bad" }
      : check.helpedPass // a pass after the coach's answer: met, but it does not count
        ? { text: "Met, with help", kind: "ok" }
        : { text: check.passed ? levelName("Meets C1", level) : "Not yet", kind: check.passed ? "ok" : "bad" };
    tabs.feedback.hidden = false;
    side.dataset.tabs = "3";
    side.dataset.fb = check.passed || check.helpedPass ? "met" : "notyet";
    setStatus("feedback", feedbackStatus.text, feedbackStatus.kind);
    select("feedback");
  }

  // Back to writing (revise): the feedback is gone, so its tab goes too.
  function hideFeedback() {
    if (!on) return;
    feedbackStatus = null;
    if (tabs.feedback) tabs.feedback.hidden = true;
    side.dataset.tabs = "2";
    delete side.dataset.fb;
    if (side.dataset.tab === "feedback") select(PHONE.matches ? "none" : "think");
  }

  // A new topic is a new task: the old notes and their check are gone.
  function reset() {
    if (!on) return;
    state = freshState();
    buildPanel();
    paint();
  }

  // The notes to send with the writing check (empty when Think first was skipped or not used).
  function notes() {
    if (!on || state.skipped) return [];
    return noteList();
  }

  // The writing check was refused or failed: nothing to do. Exposed so today.js can ask if a pilot is on.
  const isOn = () => on;

  // The focus line on the journey card opens the "Your focus" tab.
  function selectFocus() {
    if (on && !tabs.focus.hidden) select("focus", true);
  }

  // selectTab: the coached session shows The skill first on its skill screen (session.js).
  return { setup, showFeedback, hideFeedback, reset, notes, isOn, selectFocus, selectTab: select };
})();
