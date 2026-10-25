// The coached session on Today (SESSION-PLAN.md, slice 3a; approved sketch design/session-sketch.html).
// The day's to-do becomes the experience: a start screen ("Your session today", the coach's line, the steps, one
// Start button), then one screen per step with a slim bar (pause, the route, the sound switch) and one button at
// the bottom, then a "Day done!" screen. This file does not rebuild any part of Today: it only shows the part
// that belongs to the step (the warm-up card, the task) and hides the others with classes on <body> (style.css,
// "Session"). The task step has two screens (slice 3b): "learn" (the skill card alone, then "I'm ready to write")
// and "write" (a slim strip with "See the example", my writing, and the feedback above it on a phone or beside it
// from 1200px wide).
// - Screens: "start", "warmup", "task" (a review or today's skill, and the word to use, which ticks inside it) and
//   "done". A practice or the level check is a page of its own: its line opens that page, and I come back to the
//   next step.
// - Code decides, never the AI: the steps and their order are the to-do's (todo.js planDay and tickDay, sent as
//   page.todo and kept fresh by GET /api/todo after a tick). A step is done when its line is closed.
// - I move the session forward with a button. A tick never moves the screen: a pass that ticks the task line leaves
//   me on my feedback until I press the button.
// - The session only exists when the Coached session switch is on (session-pref.js), this is not a practice task
//   from the ladder (today.js passes null), the page was not opened with ?page=1, and the to-do has a core line.
//   In every other case Today is the whole page, exactly as before.
// today.js calls coachedSession.draw(page.todo) when the page loads. todo-next.js asks coachedSession.open(item,
// event) when a line of the list is clicked. My data is only ever added as plain text, never as HTML.
const coachedSession = (() => {
  const { h, quoted, tellOpened } = todoParts;
  const el = (id) => document.getElementById(id);
  const KEY = "betterwrite-session" + (window.profileKeySuffix ? window.profileKeySuffix() : "");
  const { CLOSED, KIND_CLASS } = sessionRoute; // CLOSED: a line in one of these states does not wait for me any more
  const NEXT_WORDS = { warmup: "the warm-up", practice: "the practice", review: "the review", task: "today's skill", level: "the level check" };
  const STEP_OF_KIND = { warmup: "warmup", review: "task", task: "task" }; // the word has no step: it ticks inside the task
  const STEP_OF_SCROLL = { "daily-warmup": "warmup", "write-step": "task" }; // where a line of the list used to scroll to
  const SCREENS = ["start", "warmup", "task", "done"];

  let data = null; // the to-do on screen, as the server sent it
  let on = false;
  let built = false;
  let screen = null;
  let refreshTimer = null;
  let seeYou = false; // "Done for today" was pressed: the Day done screen stays calm
  let taskPhase = "learn"; // the task step: "learn" (read the skill) or "write" (write and check)
  let info = { skillId: null, skillTitle: "", started: false }; // the task the page shows (today.js)
  let lastSkillId;
  let wantWrite = false; // the address asked for the writing itself (#write-step)
  let pendingTask = false;
  let lightPending = false; // the day is done: the ladder lights up once Today has drawn it again
  let swiped = false; // the new words of "Then and now" were swept this visit // the next task was asked for (page.load() is running): show it when it has come

  // ---- What this browser remembers about today ----

  const dayKey = () => KEY + "-" + data.day + "-" + data.level;
  function memory() {
    try {
      return JSON.parse(localStorage.getItem(dayKey()) || "{}");
    } catch (error) {
      return {};
    }
  }
  function remember(change) {
    try {
      localStorage.setItem(dayKey(), JSON.stringify({ ...memory(), ...change }));
    } catch (error) {
      // storage is blocked: the session still works, it just starts at the first screen after a reload
    }
  }
  const started = () => memory().started === true;
  const markStarted = () => remember({ started: true });
  // Another day's note is of no use any more.
  function forgetOldDays() {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith(KEY + "-") && key !== dayKey()) localStorage.removeItem(key);
      }
    } catch (error) {
      // storage is blocked
    }
  }

  // ---- Reading the list ----

  const core = () => data.items.filter((item) => !item.extra);
  const closed = (item) => CLOSED.includes(item.state);
  const stepOf = (item) => STEP_OF_KIND[item.kind] || null;
  const hrefOf = (item) => (item.link && item.link.href) || "#";
  // The lines of the step on screen (a review and today's skill share the task step; the word is not a step).
  const stepLines = () => core().filter((item) => stepOf(item) === screen);
  const stepClosed = () => stepLines().every(closed);
  function currentLine() {
    const lines = stepLines();
    return lines.find((item) => !closed(item)) || lines[lines.length - 1] || null;
  }
  // The line of the task on screen (a line of the list carries the skill id), and whether that task is closed. When
  // no line fits (a task from "Want more?"), every task line of the list has to be closed.
  const shownLine = () => core().find((item) => stepOf(item) === "task" && item.skillId && item.skillId === info.skillId) || null;
  function taskDone() {
    const line = shownLine();
    if (line) return closed(line);
    const lines = core().filter((item) => stepOf(item) === "task");
    return lines.length > 0 && lines.every(closed);
  }
  const nextCore = () => core().find((item) => item.key === data.next) || null;
  const warmupOpen = () => core().some((item) => item.kind === "warmup" && !closed(item));
  const stepNumbers = () => core().filter((item) => item.kind !== "word");

  async function fetchTodo() {
    try {
      const response = await fetch("/api/todo", { cache: "no-store" });
      if (!response.ok) return null;
      const fresh = await response.json();
      return fresh && Array.isArray(fresh.items) ? fresh : null;
    } catch (error) {
      return null;
    }
  }

  // ---- Is there a session at all? ----

  function wanted() {
    if (new URLSearchParams(location.search).get("page") === "1") return false; // the whole page, for this visit
    return typeof sessionPref !== "undefined" && sessionPref.on();
  }

  // Which screen the page opens on: the day's end, the next step of a session I started, or the start.
  function firstScreen() {
    const target = location.hash.slice(1);
    if (["todo", "daily-warmup", "write-step"].includes(target)) {
      // Arriving from another page ("See the whole list", a line of "Next on your to-do"): the address names the part.
      history.replaceState(null, "", location.pathname + location.search);
      if (target === "todo") return data.coreDone ? "done" : "start";
      if (target === "write-step") {
        wantWrite = true;
        return "task";
      }
      if (warmupOpen()) return "warmup";
      return data.coreDone ? "done" : "start";
    }
    if (data.coreDone) return "done";
    const next = nextCore();
    return started() && next && stepOf(next) ? stepOf(next) : "start";
  }

  // ---- Drawing ----

  function stop(item) {
    const li = h("li", "session-stop " + (KIND_CLASS[item.kind] || "k-task"));
    if (item.state === "done") li.classList.add("is-done");
    else if (closed(item)) li.classList.add("is-off");
    if (item.next) li.classList.add("is-next");
    const icon = h("span", "stop-ic");
    icon.setAttribute("aria-hidden", "true");
    const text = h("div", "stop-text");
    text.append(quoted(h("b", "stop-name"), item.title), quoted(h("span", "stop-why"), item.state === "todo" ? item.why : item.result));
    li.append(icon, text, h("span", "stop-min", item.minutes > 0 ? item.minutes + " min" : "In your task"));
    return li;
  }

  function paintStart() {
    const coach = el("session-coach");
    coach.replaceChildren();
    if (data.coach) quoted(coach, data.coach);
    coach.hidden = !data.coach;
    const list = el("session-stops");
    list.replaceChildren();
    for (const item of core()) list.append(stop(item));
    const minutes = core().filter((item) => item.state === "todo").reduce((sum, item) => sum + item.minutes, 0);
    const going = core().some((item) => item.state === "done" || item.state === "skipped");
    const button = el("session-start");
    button.replaceChildren(going ? "Continue" : "Start");
    if (minutes > 0) button.append(h("span", "session-dim", " · about " + minutes + " min"));
  }

  function link(text, className, onClick) {
    const button = h("button", "session-link " + className, text);
    button.type = "button";
    button.addEventListener("click", onClick);
    return button;
  }

  // "See the whole list": the to-do card of the long page (todo.js), with "Not today" on the extras.
  function showWholeList() {
    document.body.classList.add("show-todo");
    if (typeof todoCard !== "undefined") {
      todoCard.draw(data);
      document.dispatchEvent(new CustomEvent("todo:open"));
    }
  }

  function paintAfter() {
    const box = el("session-after");
    box.replaceChildren();
    box.hidden = screen !== "start" && screen !== "done";
    const extras = data.items.filter((item) => item.extra && item.state === "todo");
    if (screen === "start") {
      const line = h("p", "session-extras");
      if (extras.length > 0) {
        line.append("If you have time after: ");
        extras.forEach((item, i) => {
          if (i > 0) line.append(" · ");
          const a = h("a", "", item.title);
          a.href = hrefOf(item);
          a.addEventListener("click", () => tellOpened(item.key, "card"));
          line.append(a);
        });
      }
      const foot = h("p", "session-foot");
      foot.append(link("See the whole list", "", showWholeList));
      const whole = h("a", "session-link", "Show the whole page");
      whole.href = "index.html?page=1";
      foot.append(whole);
      box.append(...(extras.length > 0 ? [line] : []), foot);
      return;
    }
    if (screen !== "done") return;
    // My old sentence next to today's (slice 2: then-now.js), and what waits tomorrow.
    if (data.thenNow && typeof drawThenNow === "function") {
      const card = drawThenNow(data.thenNow, data.level, { headingTag: "h2" });
      if (!swiped) {
        swiped = true;
        card.querySelectorAll(".tn-new").forEach((words) => words.classList.add("moment-swipe"));
      }
      box.append(card);
    }
    if (data.tomorrow) {
      const line = h("p", "session-tomorrow");
      line.append(h("span", "stm-ic"), quoted(h("span"), data.tomorrow));
      box.append(line);
    }
    if (seeYou) {
      box.append(h("p", "session-see", "See you tomorrow."));
      return;
    }
    const rows = (items) => {
      const ol = h("ol", "todo-list");
      for (const item of items) ol.append(todoParts.row(item, "card"));
      return ol;
    };
    if (extras.length > 0) box.append(h("p", "todo-sub", "If you have time"), rows(extras));
    const more = data.more || [];
    if (more.length > 0) {
      box.append(h("p", "todo-sub", "Want more? (not on your list)"), rows(more.map((row) => ({ ...row, state: "todo", next: false, extra: false }))));
    }
    const buttons = h("div", "session-done-btns");
    const done = h("button", "btn go", "Done for today");
    done.type = "button";
    done.addEventListener("click", () => {
      seeYou = true;
      paintAfter();
      el("session-done-title").focus({ preventScroll: true });
    });
    const write = h("a", "btn quiet", "Write more in Free write");
    write.href = "write.html";
    write.addEventListener("click", () => tellOpened("more-write", "card"));
    buttons.append(done, write);
    box.append(buttons);
  }

  function paintDone() {
    const steps = stepNumbers();
    const sub = el("session-done-sub");
    const words = ["No", "One", "Two", "Three", "Four", "Five", "Six"];
    sub.textContent = steps.length > 0 && steps.every((item) => item.state === "done")
      ? (words[steps.length] || steps.length) + (steps.length === 1 ? " step, done by you." : " steps, all done by you.") + " Here is what moved today."
      : "That is today's session. Here is what moved today.";
    const moved = el("session-moved");
    moved.replaceChildren();
    const lines = data.moved || [];
    moved.hidden = lines.length === 0;
    if (lines.length > 0) {
      const ul = h("ul");
      for (const text of lines) {
        const li = h("li");
        li.append(quoted(h("span"), text));
        ul.append(li);
      }
      moved.append(h("h2", "", "What moved today"), ul);
    }
  }

  function paintBar() {
    const bar = el("session-bar");
    const inStep = screen === "warmup" || screen === "task";
    bar.hidden = !inStep;
    if (!inStep) return;
    const now = currentLine();
    sessionRoute.draw(el("session-route"), core(), now);
    const steps = stepNumbers();
    const at = now ? steps.indexOf(now) : -1;
    el("session-note").textContent = now && at >= 0 ? "Step " + (at + 1) + " of " + steps.length + " · " + now.title : "";
    paintSound();
  }

  function paintSound() {
    const button = el("session-sound");
    const muted = typeof Moments !== "undefined" && !Moments.sound.on();
    button.setAttribute("aria-pressed", muted ? "true" : "false");
    button.classList.toggle("is-muted", muted);
  }

  // The one button at the bottom of a step. On the skill screen it is always there: "I'm ready to write". Otherwise it
  // shows when the step is done (the warm-up finished, the task on screen passed or closed) and says what comes next.
  function paintAct() {
    const act = el("session-act");
    const button = el("session-act-btn");
    if (screen === "task" && taskPhase === "learn") {
      act.hidden = false;
      button.textContent = "I'm ready to write";
      return;
    }
    const ready = (screen === "warmup" && stepClosed()) || (screen === "task" && taskDone());
    act.hidden = !ready;
    if (!ready) return;
    const next = data.coreDone ? null : nextCore();
    button.textContent = next && NEXT_WORDS[next.kind] ? "Next: " + NEXT_WORDS[next.kind] : "Finish today";
  }

  // The slim strip above my writing: the skill, and "See the example" (the example and the tip, copied from the skill
  // card, so the skill card itself stays put).
  function paintStrip() {
    const strip = el("session-strip");
    const shown = screen === "task" && taskPhase === "write" && Boolean(info.skillId);
    strip.hidden = !shown;
    if (!shown) return;
    el("session-strip-title").textContent = info.skillTitle;
  }
  function toggleExample() {
    const box = el("session-strip-model");
    const button = el("session-strip-toggle");
    const opening = box.hidden;
    box.hidden = !opening;
    button.setAttribute("aria-expanded", String(opening));
    button.textContent = opening ? "Hide the example" : "See the example";
    if (!opening) return;
    box.replaceChildren();
    for (const id of ["model-topic", "model", "tip"]) {
      const source = el(id);
      if (!source || source.textContent.trim() === "") continue;
      const copy = source.cloneNode(true);
      copy.removeAttribute("id");
      box.append(copy);
    }
  }

  // Everything that depends on the list: redrawn after a tick, and the screen stays where it is.
  function paintData() {
    if (screen === "start") paintStart();
    if (screen === "done") paintDone();
    paintAfter();
    paintBar();
    paintStrip();
    paintAct();
  }

  function paint() {
    const body = document.body;
    for (const name of SCREENS) body.classList.toggle("s-" + name, name === screen);
    body.classList.toggle("s-step", screen === "warmup" || screen === "task");
    body.classList.toggle("t-learn", screen === "task" && taskPhase === "learn");
    body.classList.toggle("t-write", screen === "task" && taskPhase === "write");
    el("session").hidden = screen !== "start";
    el("session-done").hidden = screen !== "done";
    paintData();
  }

  const HEADINGS = { start: "session-title", done: "session-done-title", warmup: "daily-warmup" };
  const ANNOUNCE = { start: "Your session today.", done: "Day done!", warmup: "Warm-up." };

  // A coached skill has tabs (The skill, Think first): the skill screen opens on The skill, Think first is the page after.
  function skillTab() {
    if (screen === "task" && taskPhase === "learn" && typeof thinkFirst !== "undefined" && thinkFirst.isOn()) thinkFirst.selectTab("skill");
  }

  // Moves the keyboard and the screen reader to the top of what is new on screen.
  function arrive() {
    skillTab();
    window.scrollTo(0, 0);
    const id = screen === "task" ? (taskPhase === "learn" ? "skill-title" : "write-step") : HEADINGS[screen];
    const heading = el(id);
    if (heading) {
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    }
    el("session-announce").textContent = screen === "task" ? (taskPhase === "learn" ? "Read this before you write." : "Your task.") : ANNOUNCE[screen];
  }

  function show(next) {
    const fromStep = screen === "warmup" || screen === "task";
    screen = next === "start" && data.coreDone ? "done" : next;
    paint();
    arrive();
    if (screen !== "done") return;
    playDayDone();
    if (fromStep && (data.passedToday || []).length > 0) {
      // The ladder on this page is from before the pass: Today draws it again, then it lights up (draw() below).
      lightPending = true;
      document.dispatchEvent(new CustomEvent("session:reload"));
    } else {
      lightLadder();
    }
  }

  // The skills I passed today light up on the journey card, one after the other (once a day; reduced motion: no light).
  function lightLadder() {
    const ids = data.passedToday || [];
    if (ids.length === 0 || memory().lit === true) return;
    remember({ lit: true });
    ids.forEach((id, i) => {
      const tick = document.querySelector('#ladder .tick[data-skill="' + CSS.escape(id) + '"]');
      if (!tick) return;
      tick.style.setProperty("--lit-delay", i * 140 + "ms");
      tick.classList.add("lit");
    });
  }

  // The "Your focus" line on the journey card (start and Day done): it shows on the skill screen, where the panel is.
  function openFocus() {
    if (!on || !data || data.coreDone) return;
    taskPhase = "learn";
    show("task");
  }

  // "I'm ready to write": from the skill to my writing.
  function showWrite() {
    taskPhase = "write";
    paint();
    arrive();
  }

  // The day's big moment, once a day (moments.js keeps the date), on the screen that shows it.
  function playDayDone() {
    if (typeof Moments === "undefined") return;
    const words = el("session-done-words");
    queueMicrotask(() => Moments.dayDone({ draw: words, burst: words }));
  }

  // ---- Moving ----

  // Opens a line of the list: an in-page step shows here, any other line is a page.
  function goTo(item) {
    if (!item) {
      show("task");
      return;
    }
    tellOpened(item.key, "card");
    const step = stepOf(item);
    if (step === "task" && screen === "task" && taskDone()) {
      // The task on screen is done and today's list has another one (a review, then today's skill): ask Today for it.
      markStarted();
      nextTask();
    } else if (step) {
      markStarted();
      show(step);
    } else if (item.link && item.link.href) {
      markStarted();
      // A practice or the level check is a page: it wears the session bar and comes back to the session.
      const toPage = ["practice", "level"].includes(item.kind) && !item.link.href.includes("?");
      window.location.href = item.link.href + (toPage ? "?from=session" : "");
    } else {
      show("start");
    }
  }

  // Today draws the next task (the page's load()); draw() below then shows it as a new skill screen.
  function nextTask() {
    pendingTask = true;
    document.dispatchEvent(new CustomEvent("session:reload"));
  }

  function onAct() {
    if (screen === "task" && taskPhase === "learn") showWrite();
    else finish();
  }

  function begin() {
    markStarted();
    goTo(nextCore() || core().find((item) => !closed(item) && item.kind !== "word") || null);
  }

  function finish() {
    if (data.coreDone) show("done");
    else begin();
  }

  // The click of a line in a list (todo-next.js): inside a session a line of Today opens its step instead of
  // scrolling. Returns true when it did, so the caller leaves the click alone.
  function open(item, event) {
    if (!on || !item || !item.link || !item.link.scroll) return false;
    const step = STEP_OF_SCROLL[item.link.scroll];
    if (!step) return false;
    if (event) event.preventDefault();
    if (item.key === "more-task") {
      // "Next skill" under "Want more?": the next task is not the one on screen.
      markStarted();
      nextTask();
      return true;
    }
    if (step === "warmup" && !warmupOpen()) {
      show("start");
      return true;
    }
    markStarted();
    show(step);
    return true;
  }

  // ---- Starting and stopping ----

  function build() {
    if (built) return;
    built = true;
    el("session-start").addEventListener("click", begin);
    el("session-act-btn").addEventListener("click", onAct);
    el("session-strip-toggle").addEventListener("click", toggleExample);
    // The feedback column only exists once there is feedback: before a check my writing has the screen to itself.
    const verdict = el("verdict");
    const watchVerdict = () => document.body.classList.toggle("fb-on", verdict.childElementCount > 0);
    new MutationObserver(watchVerdict).observe(verdict, { childList: true });
    watchVerdict();
    el("session-pause").addEventListener("click", () => show("start"));
    el("session-sound").addEventListener("click", () => {
      if (typeof Moments === "undefined") return;
      Moments.sound.set(!Moments.sound.on());
      paintSound();
    });
    // After something that can tick a line (a warm-up finished or skipped, a check): ask again. The screen stays.
    document.addEventListener("todo:refresh", () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refresh, 250);
    });
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) refresh();
    });
  }

  async function refresh() {
    if (!on) return;
    const fresh = await fetchTodo();
    if (!fresh || !on) return;
    data = fresh;
    paintData();
  }

  function stopSession() {
    on = false;
    screen = null;
    for (const name of SCREENS) document.body.classList.remove("s-" + name);
    document.body.classList.remove("session-on", "s-step", "show-todo", "t-learn", "t-write", "fb-on");
    for (const id of ["session", "session-done", "session-after", "session-bar", "session-act", "session-strip"]) {
      const node = el(id);
      if (node) node.hidden = true;
    }
  }

  // todo = page.todo from GET /api/today (null on a practice task or when there is no list). Returns true when a
  // session is on. A problem in here never stops Today: the page falls back to the whole page.
  function draw(todo, task = {}) {
    data = todo && Array.isArray(todo.items) ? todo : null;
    info = { skillId: null, skillTitle: "", started: false, ...task };
    try {
      if (!data || !data.items.some((item) => !item.extra) || !wanted()) {
        if (on) stopSession();
        return false;
      }
      if (!on) {
        on = true;
        document.body.classList.add("session-on");
        build();
        forgetOldDays();
        screen = firstScreen();
        taskPhase = wantWrite || info.started || !info.skillId || taskDone() ? "write" : "learn";
      } else if (pendingTask || info.skillId !== lastSkillId) {
        // The page has drawn another task: its skill screen first, unless I have already started it.
        if (pendingTask) screen = "task";
        taskPhase = info.started || !info.skillId ? "write" : "learn";
      }
      pendingTask = false;
      lastSkillId = info.skillId;
      paint();
      skillTab();
      if (screen === "done") {
        playDayDone(); // Today opened with the day done: the moment runs here, once a day
        lightPending = false;
        lightLadder();
      }
      return true;
    } catch (error) {
      stopSession();
      throw error;
    }
  }

  return { draw, open, openFocus, skillTab, isOn: () => on };
})();
