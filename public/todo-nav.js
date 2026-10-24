// The day's to-do on every page (TODO-PLAN.md, slice 3): a small block under the menu in the left sidebar on wide
// screens, a "To-do 2/5" button in the top bar on phones (the same button, placed by style.css), and a pop-up with
// the whole list. The header HTML of the 12 pages stays the same: like the profile button, this is added by script.
// The server makes the list and ticks it (todo.js, todo-store.js); this file only draws it. Nothing when there is no
// list today (GET /api/todo answers null, or the list is empty). The rows are the same as on Today (todoParts in
// todo-next.js, loaded first); a row opened here is logged as from "nav". My data is only ever added as plain text.
(() => {
  const { h, quoted, row } = todoParts;
  let data = null; // the list on screen, as GET /api/todo sent it
  let button = null;
  let pop = null;

  const onToday = () => Boolean(document.getElementById("todo"));
  const nextOf = (todo) => todo.items.find((item) => item.next);

  async function fetchTodo() {
    try {
      const response = await fetch("/api/todo", { cache: "no-store" });
      if (!response.ok) return null;
      return await response.json();
    } catch (error) {
      return null;
    }
  }

  // One small bar per line, green when it is done (the same as on the Today card).
  function pips() {
    const bar = h("span", "todo-pips");
    bar.setAttribute("aria-hidden", "true");
    for (const item of data.items) bar.append(h("i", item.state === "done" ? "on" : ""));
    return bar;
  }

  // ---- The button: under the menu (sidebar) or in the top bar (phone) ----

  function drawButton() {
    button.replaceChildren();
    const next = nextOf(data);
    const head = h("span", "todo-nav-head");
    head.append(h("span", "todo-nav-word", "To-do"), h("span", "todo-nav-count", data.done + "/" + data.total));
    const line = h("span", "todo-nav-next");
    if (data.allDone) line.append("All done for today");
    else if (next) line.append("Next: ", quoted(h("span"), next.title));
    else line.append(data.done + " of " + data.total + " done");
    button.append(head, pips(), line);
    button.classList.toggle("is-all-done", Boolean(data.allDone));
    const said = data.allDone ? "all done for today" : data.done + " of " + data.total + " done" + (next ? ". Next: " + next.title : "");
    button.setAttribute("aria-label", "Your to-do: " + said + ". Open the list.");
  }

  // ---- The pop-up: the whole list ----

  function drawPop() {
    pop.replaceChildren();
    pop.classList.toggle("is-all-done", Boolean(data.allDone));
    const title = h("h2", "todo-pop-title");
    title.id = "todo-pop-title";
    const meta = h("p", "todo-pop-meta");
    if (data.allDone) {
      title.append(h("span", "", "All done for today"));
      meta.textContent = "Your next to-do comes tomorrow.";
    } else {
      title.append(h("span", "", "Your to-do today"));
      meta.append(pips(), data.done + " of " + data.total + " done" + (data.minutesLeft > 0 ? " · about " + data.minutesLeft + " min" : ""));
    }
    pop.append(title, meta);
    if (!data.allDone && data.coach) {
      const coach = h("p", "todo-coach");
      coach.append(quoted(h("span"), data.coach));
      pop.append(coach);
    }
    if (data.allDone && data.moved.length > 0) {
      const moved = h("ul", "todo-pop-moved");
      for (const text of data.moved) {
        const li = h("li");
        li.append(quoted(h("span"), text));
        moved.append(li);
      }
      pop.append(moved);
    }
    const core = data.items.filter((item) => !item.extra);
    const extras = data.items.filter((item) => item.extra);
    const list = (items) => {
      const ol = h("ol", "todo-list");
      for (const item of items) ol.append(row(item, "nav"));
      return ol;
    };
    if (core.length > 0) pop.append(list(core));
    if (extras.length > 0) pop.append(h("p", "todo-sub", "If you have time"), list(extras));
    const foot = h("div", "todo-pop-foot");
    if (onToday()) {
      // On Today the list is right there: open it and go to it.
      const show = h("button", "btn quiet", "Show it on Today");
      show.type = "button";
      show.addEventListener("click", () => {
        pop.hidePopover();
        document.dispatchEvent(new CustomEvent("todo:open"));
      });
      foot.append(show);
    } else {
      const open = h("a", "btn quiet", "Open Today");
      open.href = "index.html#todo";
      foot.append(open);
    }
    const close = h("button", "btn quiet", "Close");
    close.type = "button";
    close.addEventListener("click", () => pop.hidePopover());
    foot.append(close);
    pop.append(foot);
  }

  function draw(todo) {
    data = todo && Array.isArray(todo.items) && todo.items.length > 0 ? todo : null;
    const header = document.querySelector(".site-header");
    if (!data) {
      if (button) button.hidden = true;
      if (header) header.classList.remove("has-todo");
      return;
    }
    if (!button) build();
    if (!button) return; // a page without the menu
    button.hidden = false;
    if (header) header.classList.add("has-todo"); // a narrow top bar makes room for the button (style.css)
    drawButton();
    drawPop();
  }

  function build() {
    const column = document.querySelector(".site-header .col");
    if (!column) return;
    button = h("button", "todo-nav");
    button.type = "button";
    button.setAttribute("popovertarget", "todo-pop");
    // Right under the menu in the sidebar; in the phone's top bar, just before Settings.
    const settings = column.querySelector(".settings-link");
    if (settings) settings.before(button);
    else column.append(button);
    pop = h("div", "todo-pop");
    pop.id = "todo-pop";
    pop.setAttribute("popover", "");
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-labelledby", "todo-pop-title");
    // A line opened from the pop-up: the pop-up closes first, so a line on Today can take the keyboard.
    pop.addEventListener("click", (event) => {
      if (event.target.closest("a.todo-row")) pop.hidePopover();
    }, true);
    pop.addEventListener("toggle", (event) => {
      if (event.newState === "open") {
        const first = pop.querySelector(".todo-item.is-next a") || pop.querySelector("a, button");
        if (first) first.focus();
      }
    });
    document.body.append(pop);
  }

  async function refresh() {
    draw(await fetchTodo());
  }

  // Lines tick on Today (a check, the warm-up): the same event the Today card listens to.
  let timer = null;
  document.addEventListener("todo:refresh", () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 300);
  });
  // Back from another page through the browser's back button: the lines may have ticked.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) refresh();
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", refresh);
  else refresh();
})();
