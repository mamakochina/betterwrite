// The route of today's steps in the coached session's slim bar (SESSION-PLAN.md): one bar per line of the day's to-do
// that is not an extra, each in its part's highlighter while it is the current step, green when done. Shared by the
// bar on Today (session.js) and the bar on the pages a step opens (session-frame.js: Practice and the level check).
// The server decides the lines and their states (todo.js); this only draws them. Plain text only.
const sessionRoute = (() => {
  const CLOSED = ["done", "skipped", "off", "missed"]; // a line in one of these does not wait for me any more
  const KIND_CLASS = { warmup: "k-warmup", practice: "k-practice", review: "k-task", task: "k-task", word: "k-word", learn: "k-learn", write: "k-write", fix: "k-fix", level: "k-level" };
  const LABEL = { warmup: "Warm-up", practice: "Practise", review: "Review", task: "Skill", word: "Word", level: "Level check" };

  function node(tag, className, text) {
    const made = document.createElement(tag);
    if (className) made.className = className;
    if (text !== undefined) made.textContent = text;
    return made;
  }

  // list = the <ol class="session-route">; lines = the core lines of the to-do; now = the line of the current step
  // (or null). A line that was done or skipped is green, one that was closed without being done (a word not used) is
  // a darker grey.
  function draw(list, lines, now) {
    list.replaceChildren();
    for (const item of lines) {
      const state = item.state === "done" || item.state === "skipped" ? "done" : CLOSED.includes(item.state) ? "missed" : item === now ? "now" : "later";
      const li = node("li", (KIND_CLASS[item.kind] || "k-task") + " " + state);
      const label = node("span", "lab", LABEL[item.kind] || "");
      label.append(node("span", "sr-only", " " + (state === "done" ? "done" : state === "missed" ? "not used" : state === "now" ? "now" : "later")));
      const fill = node("span", "bar");
      fill.append(node("i"));
      li.append(fill, label);
      list.append(li);
    }
  }

  return { CLOSED, KIND_CLASS, LABEL, draw };
})();
