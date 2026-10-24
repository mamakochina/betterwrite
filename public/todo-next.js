// The day's to-do outside its card (TODO-PLAN.md, slice 2; moment D of design/todo-sketch.html).
// - todoParts: what the card on Today (todo.js) and the handoff below share: one line of the list as a row (a
//   ring, the icon and the name, why it is there or what happened, the time, "Start" on the next line), the way a
//   line opens (a line on Today scrolls there, any other is a link), and the note to the server that I opened it.
// - todoNext.show(box, { from }): "Next on your to-do" at the end of an activity (the warm-up, a task, Learn's
//   round, a practice, a Free write check, a grammar fix, the level check): the next line of today's list in one
//   tap, so I never have to go back to Today to find it. It asks GET /api/todo, so the line I just finished is
//   already ticked. Nothing when there is no list today; one quiet line when everything is done.
// The server decides everything (todo.js and todo-store.js); my data is only ever added as plain text.
const todoParts = (() => {
  const KIND_CLASS = { warmup: "k-warmup", practice: "k-practice", review: "k-task", task: "k-task", word: "k-word", learn: "k-learn", write: "k-write", fix: "k-fix", level: "k-level" };
  const STATE_CLASS = { done: "is-done", off: "is-off", skipped: "is-off", missed: "is-off" };
  // The places a line can be opened from, for the problem log ("card" = the to-do card on Today, "nav" = the to-do
  // under the menu on every page: todo-nav.js).
  const FROM = ["card", "nav", "warmup", "task", "learn", "practice", "write", "fix", "level"];

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Text with “quoted words” (a phrase, a skill title) set in the writing font. The quotes stay real text, so a
  // screen reader reads them and copying keeps them.
  function quoted(node, text) {
    for (const part of String(text || "").split(/(“[^”]*”)/)) {
      if (part === "") continue;
      if (part.startsWith("“") && part.endsWith("”")) node.append(h("span", "todo-q", part));
      else node.append(part);
    }
    return node;
  }

  // The server keeps a note of which line I opened, and from where. Never waited for, never in the way.
  function tellOpened(key, from) {
    try {
      const body = JSON.stringify({ key, from: FROM.includes(from) ? from : "card" });
      fetch("/api/todo/opened", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
    } catch (error) {
      // nothing to do
    }
  }

  // Scrolls to a part of this page and gives it the keyboard. The writing card is hidden on a day with nothing more
  // to write: the calm card in its place is the answer. Returns false when the part is not on this page.
  function scrollTo(id) {
    const shown = (name) => {
      const node = document.getElementById(name);
      return node && !node.hidden && node.offsetParent !== null ? node : null;
    };
    const target = shown(id) || (id === "write-step" ? shown("rest") : null);
    if (!target) return false;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    target.focus({ preventScroll: true });
    return true;
  }

  // A line on Today (the warm-up, my task) scrolls there when I am on Today, and goes to Today from any other page.
  const onToday = () => Boolean(document.getElementById("todo"));
  const hrefOf = (item) => item.link.href || (onToday() ? "#" : "index.html#") + item.link.scroll;

  // One line as a row: <li class="todo-item k-..."> with the link inside. from = where the row is shown.
  function row(item, from) {
    const li = h("li", "todo-item " + (KIND_CLASS[item.kind] || "k-task"));
    li.dataset.key = item.key;
    if (item.next) li.classList.add("is-next");
    if (STATE_CLASS[item.state]) li.classList.add(STATE_CLASS[item.state]);
    const link = h("a", "todo-row");
    link.href = hrefOf(item);
    if (item.next) link.setAttribute("aria-current", "step");
    const ring = h("span", "todo-state");
    ring.setAttribute("aria-hidden", "true");
    const text = h("span", "todo-text");
    text.append(quoted(h("span", "todo-name"), item.title), quoted(h("span", "todo-why"), item.state === "todo" ? item.why : item.result));
    const side = h("span", "todo-side");
    side.append(h("span", "todo-min", item.minutes > 0 ? item.minutes + " min" : "In your task"));
    if (item.next) {
      const go = h("span", "todo-go", "Start");
      go.append(h("span", "todo-go-arrow", " →"));
      side.append(go);
    } else {
      const chevron = h("span", "todo-chev");
      chevron.setAttribute("aria-hidden", "true");
      side.append(chevron);
    }
    link.append(ring, text, side);
    link.addEventListener("click", (event) => {
      tellOpened(item.key, from);
      // Inside a coached session (session.js, only on Today) a line of Today opens its step.
      if (typeof coachedSession !== "undefined" && coachedSession.open(item, event)) return;
      if (item.link.scroll && onToday()) {
        event.preventDefault();
        scrollTo(item.link.scroll);
      }
    });
    li.append(link);
    return li;
  }

  return { h, quoted, tellOpened, scrollTo, row };
})();

const todoNext = (() => {
  const { h, row } = todoParts;
  // The line of the activity I just finished does not come back as "next" while it still waits (a Learn round with
  // fewer than 5 typed words, a review that is not passed yet): the next line is the one after it.
  const SAME = { warmup: ["warmup"], task: ["task", "review"], learn: ["learn"], practice: ["practice"], write: ["write"], fix: ["fix"], level: ["level"] };

  async function fetchTodo() {
    try {
      const response = await fetch("/api/todo", { cache: "no-store" });
      if (!response.ok) return null;
      return await response.json();
    } catch (error) {
      return null;
    }
  }

  // box = an empty element at the end of the activity; from = the activity ("learn", "practice", ...).
  // Fills the box (or leaves it empty) and returns the line it shows, "done", or null.
  async function show(box, { from }) {
    if (!box) return null;
    box.replaceChildren();
    box.hidden = true; // an empty box takes no room (no gap in a grid or flex parent) until it has something to show
    // In a coached session (session.js) the button at the bottom of the step says what comes next, and the Day done
    // screen is where the day ends: no second "Next" row, and no "Day done!" moment played on a hidden one.
    if (typeof coachedSession !== "undefined" && coachedSession.isOn()) return null;
    if (document.body.classList.contains("session-frame")) return null; // a page a step opened: the bar's cross leads back
    const todo = await fetchTodo();
    if (!todo || !Array.isArray(todo.items) || todo.items.length === 0) return null;
    // Only a box with something in it gets the look (a rule above it): an empty one stays invisible.
    const filled = (value) => {
      box.hidden = false;
      box.classList.add("todo-next"); // a class of the page's own (closed-action on Today) stays
      box.setAttribute("aria-label", "Next on your to-do");
      return value;
    };
    if (todo.allDone) {
      const words = h("b", "", "Day done!");
      const line = h("p", "todo-next-done");
      line.append(words, " Everything on your to-do is done. ");
      const link = h("a", "", "See what moved");
      link.href = "index.html#todo";
      link.addEventListener("click", () => todoParts.tellOpened("all-done", from));
      line.append(link);
      box.append(line);
      // The last activity of the day finished the to-do: the day's big moment (once a day, moments.js).
      if (typeof Moments !== "undefined") Moments.dayDone({ swipe: words, burst: words });
      return filled("done");
    }
    const skip = SAME[from] || [];
    const next = todo.items.find((item) => item.state === "todo" && item.kind !== "word" && !skip.includes(item.kind));
    if (!next) return null;
    const head = h("p", "todo-next-head");
    const whole = h("a", "", "See the whole list");
    whole.href = "index.html#todo";
    head.append(h("span", "", "Next on your to-do · " + todo.done + " of " + todo.total + " done"), whole);
    const list = h("ol", "todo-list");
    list.append(row({ ...next, next: true }, from));
    box.append(head, list);
    return filled(next.key);
  }

  return { show };
})();
