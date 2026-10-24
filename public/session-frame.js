// The coached session's bar on the pages a step opens (SESSION-PLAN.md, slice 3c): the Practice page and the level
// check, when the session sent me there (practice.html?from=session, level.html?from=session). The page loses its menu
// and gets the same slim bar as the steps on Today: a cross that goes back to the session, the route of today's steps
// with this step current, the sound switch, and one line ("Step 2 of 3 · Practise: ..."). Without ?from=session the
// page is exactly as it was. The route comes from GET /api/todo (nothing, calmly, when there is none).
// Needs session-route.js and moments.js loaded before it. The line of this step is the one of this page's kind.
(() => {
  if (new URLSearchParams(location.search).get("from") !== "session") return;
  const KIND = location.pathname.endsWith("level.html") ? "level" : "practice";
  const body = document.body;
  body.classList.add("session-frame");

  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const bar = make("div", "session-bar");
  bar.id = "session-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Your session");
  const inner = make("div", "session-bar-in");
  const back = make("a", "session-ibtn is-pause");
  back.href = "index.html";
  back.setAttribute("aria-label", "Back to your session");
  const route = make("ol", "session-route");
  route.id = "session-route";
  route.setAttribute("aria-label", "Today's steps");
  const sound = make("button", "session-ibtn is-sound");
  sound.type = "button";
  sound.setAttribute("aria-label", "Mute sounds");
  inner.append(back, route, sound);
  const note = make("p", "session-note");
  note.id = "session-note";
  bar.append(inner, note);
  const header = document.querySelector(".site-header");
  if (header) header.after(bar);
  else body.prepend(bar);

  function paintSound() {
    const muted = typeof Moments !== "undefined" && !Moments.sound.on();
    sound.setAttribute("aria-pressed", muted ? "true" : "false");
    sound.classList.toggle("is-muted", muted);
  }
  sound.addEventListener("click", () => {
    if (typeof Moments === "undefined") return;
    Moments.sound.set(!Moments.sound.on());
    paintSound();
  });
  paintSound();

  async function draw() {
    let todo = null;
    try {
      const response = await fetch("/api/todo", { cache: "no-store" });
      todo = response.ok ? await response.json() : null;
    } catch (error) {
      todo = null;
    }
    if (!todo || !Array.isArray(todo.items)) return;
    const lines = todo.items.filter((item) => !item.extra);
    const now = lines.find((item) => item.kind === KIND) || null;
    sessionRoute.draw(route, lines, now);
    const steps = lines.filter((item) => item.kind !== "word");
    const at = now ? steps.indexOf(now) : -1;
    note.textContent = now && at >= 0 ? "Step " + (at + 1) + " of " + steps.length + " · " + now.title : "";
  }
  draw();
  // The step ticks while I am here (a practice that ends Ready, a level check that is saved): ask again.
  document.addEventListener("todo:refresh", () => setTimeout(draw, 300));
})();
