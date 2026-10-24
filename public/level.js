// The C1 level check page (level.html): one essay on a new question, judged on the whole C1 level.
// The server picks the question and keeps the band for the progress page. The band never changes
// my ladder or my target. This file only draws the page and sends my essay.

const draft = el("draft");
const result = el("level-result");
let page = null; // what GET /api/level-check sent

function updateCount() {
  el("count").textContent = wordCountText(draft.value, page.words);
}

function niceDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// The result: the band banner, the evidence from my text, what is still missing, then the way on.
function showResult(data) {
  result.textContent = "";
  const r = data.result;

  const banner = make("section", "verdict-box met band-box");
  banner.append(make("p", "label", "Your band"), make("p", "verdict-word", r.band), make("p", "", r.band_reason));
  if (r.summary) banner.append(make("p", "small", r.summary));
  result.append(banner);

  if (data.reused) result.append(make("p", "quiet-note", "This is the same essay as your last check, so here is that result again. No new check was used."));
  if (data.wordNote) result.append(make("p", "quiet-note", data.wordNote.note));

  const items = r.evidence.map((e) => evidenceItem(e.kind === "limit" ? "flag" : "met", e.kind === "limit" ? "Holds it back" : "Shows the level", e.quote, e.point));
  result.append(group("Evidence from your text", "met", items));

  if (r.missing.length > 0) {
    result.append(group(levelName("Still missing for C1", page.level), "bad", r.missing.map((line) => evidenceItem("bad", "", "", line))));
  }

  const next = make("section", "start-card");
  next.append(make("p", "label", "Saved"), make("p", "", "Your band is on the Progress page, next to your earlier checks. The next level check has a new question."));
  const btns = make("p", "btns");
  const progress = make("a", "btn", "See my band over time");
  progress.href = "progress.html";
  const again = make("a", "btn quiet", "Start a new level check");
  again.href = "level.html";
  btns.append(progress, again);
  next.append(btns);
  // The next line of the day's to-do (todo-next.js), in one tap.
  if (typeof todoNext !== "undefined") {
    const todo = make("div");
    next.append(todo);
    todoNext.show(todo, { from: "level" });
  }
  result.append(next);

  // The essay stays on the page as it was checked; a new check starts on a new question.
  draft.readOnly = true;
  el("check").hidden = true;
  banner.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
}

draft.addEventListener("input", updateCount);

el("check").addEventListener("click", async () => {
  const check = el("check");
  el("message").textContent = "";
  if (countWords(draft.value) === 0) {
    el("message").textContent = "Write your essay first.";
    return;
  }
  check.disabled = true;
  check.textContent = "Checking...";
  try {
    showResult(await api("/api/level-check", { question: page.question, text: draft.value }));
  } catch (error) {
    el("message").textContent = error.message;
  } finally {
    check.disabled = budgetWatch.paused;
    check.textContent = "Check my essay";
  }
});

async function load() {
  try {
    page = await api("/api/level-check");
  } catch (error) {
    el("page-message").textContent = "Could not load the level check. " + error.message;
    el("page-message").hidden = false;
    return;
  }
  applyLevel(page.level); // the title, the heading and the lead name the level
  const [min, max] = page.words;
  el("task-meta").textContent = "Your task: a short essay, " + min + " to " + max + " words";
  drawTask(el("task"), page.task, page.question);
  el("level-done").hidden = !page.ladderDone;
  if (page.last) {
    el("level-last").textContent = "Your last level check: " + page.last.band + " (" + niceDate(page.last.date) + ").";
    el("level-last").hidden = false;
  }
  updateCount();
  el("level-form").hidden = false;
}

load();
