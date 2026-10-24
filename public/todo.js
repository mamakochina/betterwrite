// The day's to-do on Today (TODO-PLAN.md, approved sketch design/todo-sketch.html): the coach's short list of what
// to do today, right after the journey card. The server (todo-store.js; the rules are in todo.js) makes the list
// once a day and works out which lines are done; this file only draws it, opens a line and sends "Not today".
// Lines tick themselves: there is nothing to tick by hand.
// - Open: "Your to-do today", how many are done and the minutes left, the coach's line, then one row per line in
//   the colour of the part of the app it opens (an icon, the name, why it is there, the time). The next line is
//   marked and says "Start". Extras sit under "If you have time" and can wait for another day ("Not today").
// - Folded: one line ("To-do · 2 of 5 done · Next: ..."). When the page loads after something is done, the card
//   starts folded, so the writing box is higher up; a tap opens it, and "Hide" folds it again. My choice is kept in
//   this browser for the day. A line that ticks while I am on the page never folds the card by itself.
// - All done: what moved today, and "Want more?" (rows that are not on the list). Shown open once, folded after.
// today.js calls todoCard.draw(page.todo) when the page loads (null on a practice task). Other scripts on Today send
// the event "todo:refresh" after something that can tick a line (a warm-up finished or skipped, a check, a C1
// version shown). My data is only ever added as plain text, never as HTML.
const todoCard = (() => {
  const box = document.getElementById("todo");
  const { h, quoted } = todoParts; // shared with "Next on your to-do" (todo-next.js, loaded first)
  const KEY = "betterwrite-todo" + (window.profileKeySuffix ? window.profileKeySuffix() : "");
  let data = null; // the to-do on screen, as the server sent it
  let open = null; // whether the list is open: decided when the page loads, then only my taps change it
  let busy = false;
  let refreshTimer = null;

  // What this browser remembers about today's list: { open } (my choice) and { seenAllDone }. Storage can be
  // blocked (a private window): the card then works the same, it only does not remember.
  const dayKey = () => KEY + "-" + data.day + "-" + data.level;
  function remembered() {
    try {
      return JSON.parse(localStorage.getItem(dayKey()) || "{}");
    } catch (error) {
      return {};
    }
  }
  function remember(changes) {
    try {
      localStorage.setItem(dayKey(), JSON.stringify({ ...remembered(), ...changes }));
    } catch (error) {
      // storage is blocked: nothing to keep
    }
  }
  // Another day's notes are of no use any more.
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

  async function send(method, path, payload) {
    let response;
    try {
      response = await fetch(path, method === "GET" ? {} : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    } catch (error) {
      throw new Error("That did not reach the server. Check your connection and try again.");
    }
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(answer.error || "That did not work just now. Try again in a moment.");
    return answer;
  }

  // ---- One line ----

  // "Not today" on an extra, or "Put it back" on one I put aside.
  function skipButton(item) {
    const back = item.state === "off";
    const button = h("button", "todo-skip", back ? "Put it back" : "Not today");
    button.type = "button";
    button.setAttribute("aria-label", (back ? "Put it back: " : "Not today: ") + item.title);
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      button.disabled = true;
      try {
        data = await send("POST", "/api/todo/not-today", back ? { key: item.key, back: true } : { key: item.key });
        paint();
        const again = box.querySelector('.todo-item[data-key="' + item.key + '"] .todo-skip');
        if (again) again.focus();
      } catch (error) {
        button.disabled = false;
        note(error.message);
      } finally {
        busy = false;
      }
    });
    return button;
  }

  // A line as a row (todoParts.row, shared with "Next on your to-do"), and "Not today" beside an extra.
  function row(item) {
    const li = todoParts.row(item, "card");
    if (item.extra && (item.state === "todo" || item.state === "off")) li.append(skipButton(item));
    return li;
  }

  function list(items) {
    const ol = h("ol", "todo-list");
    for (const item of items) ol.append(row(item));
    return ol;
  }

  // One small bar per line, green when it is done. Only about today's list: nothing is kept from other days.
  function pips() {
    const bar = h("span", "todo-pips");
    bar.setAttribute("aria-hidden", "true");
    for (const item of data.items) bar.append(h("i", item.state === "done" ? "on" : ""));
    return bar;
  }

  const metaText = () => data.done + " of " + data.total + " done" + (data.minutesLeft > 0 ? " · about " + data.minutesLeft + " min" : "");

  // A calm line in the card when "Not today" could not be saved.
  function note(text) {
    let line = box.querySelector(".todo-note");
    if (!line) {
      line = h("p", "todo-note");
      line.setAttribute("role", "status");
      box.append(line);
    }
    line.textContent = text;
  }

  function hideButton() {
    const button = h("button", "todo-hide", "Hide");
    button.type = "button";
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-label", "Hide the to-do");
    button.addEventListener("click", () => {
      open = false;
      remember({ open: false });
      paint();
      const fold = box.querySelector(".todo-fold");
      if (fold) fold.focus();
    });
    return button;
  }

  // ---- The three looks ----

  function paintFolded() {
    box.classList.add("is-folded");
    const button = h("button", "todo-fold");
    button.type = "button";
    button.setAttribute("aria-expanded", "false");
    const label = h("span", "todo-fold-label");
    const word = h("span", "", "To-do");
    word.id = "todo-title";
    label.append(word);
    const line = h("span", "todo-fold-next");
    const next = data.items.find((item) => item.next);
    if (data.allDone) {
      const done = h("span", "todo-day-done", "Day done!");
      line.append(done);
      // The day's big moment, once a day (moments.js keeps the date), wherever I first see it.
      if (typeof Moments !== "undefined") queueMicrotask(() => Moments.dayDone({ swipe: done, burst: done }));
    } else {
      line.append(data.done + " of " + data.total + " done" + (next ? " · Next: " : ""));
      if (next) line.append(quoted(h("b"), next.title));
    }
    const chevron = h("span", "todo-chev");
    chevron.setAttribute("aria-hidden", "true");
    button.append(label, pips(), line, chevron);
    button.addEventListener("click", () => {
      open = true;
      remember({ open: true });
      paint();
      const hide = box.querySelector(".todo-hide");
      if (hide) hide.focus();
    });
    box.append(button);
  }

  function paintOpen() {
    const head = h("div", "todo-head");
    const title = h("h2", "todo-title");
    title.id = "todo-title";
    title.append(h("span", "", "Your to-do today"));
    const meta = h("span", "todo-meta");
    meta.append(pips(), metaText());
    head.append(title, meta, hideButton());
    box.append(head);
    if (data.coach) {
      const coach = h("p", "todo-coach");
      coach.append(quoted(h("span"), data.coach));
      box.append(coach);
    }
    const core = data.items.filter((item) => !item.extra);
    const extras = data.items.filter((item) => item.extra);
    if (core.length > 0) box.append(list(core));
    if (extras.length > 0) box.append(h("p", "todo-sub", "If you have time"), list(extras));
  }

  function paintAllDone() {
    box.classList.add("is-all-done");
    remember({ seenAllDone: true });
    const tick = h("div", "todo-tick");
    tick.setAttribute("aria-hidden", "true");
    const title = h("h2", "todo-done-title");
    title.id = "todo-title";
    const words = h("span", "", "Day done!");
    title.append(words);
    // The day's big moment, once a day (moments.js keeps the date), wherever I first see it.
    if (typeof Moments !== "undefined") queueMicrotask(() => Moments.dayDone({ draw: words, burst: words }));
    const lead = h("p", "todo-lead", "Your next to-do comes tomorrow. ");
    lead.append(hideButton());
    box.append(tick, title, lead);
    if (data.moved.length > 0) {
      const moved = h("div", "todo-moved");
      const ul = h("ul");
      for (const text of data.moved) {
        const li = h("li");
        li.append(quoted(h("span"), text));
        ul.append(li);
      }
      moved.append(h("h3", "", "What moved today"), ul);
      box.append(moved);
    }
    // My old sentence next to the one I passed with today (then-now.js on the server; then-now.js in public draws it).
    if (data.thenNow && typeof drawThenNow === "function") box.append(drawThenNow(data.thenNow, data.level, { headingTag: "h3" }));
    if (data.more.length > 0) {
      const more = h("div", "todo-more");
      more.append(h("p", "", "Want more? (not on your list)"), list(data.more.map((rowItem) => ({ ...rowItem, state: "todo", next: false, extra: false }))));
      box.append(more);
    }
  }

  function paint() {
    box.replaceChildren();
    box.className = "todo";
    if (!data || data.items.length === 0) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    if (!open) paintFolded();
    else if (data.allDone) paintAllDone();
    else paintOpen();
  }

  // Folded when the page loads after something is done (or after I saw "All done" once), unless I chose today.
  // An extra I put aside with "Not today" is not something done.
  function startsOpen(todo) {
    const memory = remembered();
    if (typeof memory.open === "boolean") return memory.open;
    if (todo.allDone) return !memory.seenAllDone;
    return !todo.items.some((item) => item.state === "done" || item.state === "skipped");
  }

  // todo = page.todo from GET /api/today, or null (no list today, or a practice task).
  function draw(todo) {
    data = todo;
    if (!data || !Array.isArray(data.items)) {
      data = null;
      paint();
      return;
    }
    forgetOldDays();
    // Arriving from another page ("See the whole list" or a line of "Next on your to-do": index.html#todo,
    // #daily-warmup or #write-step): #todo opens the list, and once Today has drawn, the page goes to that part and
    // the mark leaves the address (a reload starts at the top).
    const target = location.hash.slice(1);
    if (["todo", "daily-warmup", "write-step"].includes(target)) {
      if (target === "todo") open = true;
      setTimeout(() => {
        todoParts.scrollTo(target);
        history.replaceState(null, "", location.pathname + location.search);
      }, 0);
    }
    if (open === null) open = startsOpen(data);
    paint();
  }

  // After something that can tick a line: ask again. A list that just became all done opens, so I see what moved.
  async function refresh() {
    if (!data) return;
    try {
      const fresh = await send("GET", "/api/todo");
      if (fresh.allDone && !data.allDone) open = true;
      data = fresh;
      paint();
    } catch (error) {
      // the old list stays: it is only a little out of date
    }
  }

  // "Show it on Today" in the pop-up of the menu's to-do (todo-nav.js): open the list and go to it.
  document.addEventListener("todo:open", () => {
    if (!data) return;
    open = true;
    paint();
    todoParts.scrollTo("todo");
  });

  document.addEventListener("todo:refresh", () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 250); // a few events at once ask once
  });
  // Back from another page (Learn, Practice) through the browser's back button: the lines may have ticked.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) refresh();
  });

  return { draw, refresh };
})();
