// The placement page (placement.html): first launch, right after setup, once.
// I choose one of 3 questions and write one paragraph, or skip and start at skill 1.
// The server decides everything that counts: which skills the paragraph clearly shows (each
// counts as ONE pass) and where I start. This file only draws it and sends my writing.

const draft = el("draft");
const result = el("placement-result");
let page = null; // what GET /api/placement sent

function chosenTopic() {
  const input = document.querySelector('input[name="topic"]:checked');
  return input ? input.value : null;
}

function updateCount() {
  el("count").textContent = wordCountText(draft.value, page.words);
}

function showTask() {
  const topic = chosenTopic();
  drawTask(el("task"), page.task.split("{topic}").join(topic), topic);
}

// The form: the 3 questions (the first one chosen), the task, the composer.
function showForm() {
  const fieldset = el("questions");
  page.topics.forEach((topic, i) => {
    const label = make("label");
    const input = make("input");
    input.type = "radio";
    input.name = "topic";
    input.value = topic;
    input.checked = i === 0;
    input.addEventListener("change", showTask);
    label.append(input, " " + topic);
    fieldset.append(label);
  });
  const [min, max] = page.words;
  el("task-meta").textContent = "Your task: one paragraph, " + min + " to " + max + " words";
  showTask();
  updateCount();
  el("placement-form").hidden = false;
}

// A calm message instead of the form (skipped, or the ladder already started), with a way on.
function showNote(title, text) {
  result.textContent = "";
  const card = make("section", "rest");
  card.append(make("h2", "", title), make("p", "", text));
  const btns = make("p", "btns");
  const go = make("a", "btn", "Go to today's task");
  go.href = "index.html";
  btns.append(go);
  card.append(btns);
  result.append(card);
}

// What the placement found: the starting band, the skills it showed, where I start.
// scroll = true right after a check (the result comes into view), false on a reload.
function showResult(data, scroll) {
  el("placement-form").hidden = true;
  result.textContent = "";

  const banner = make("section", "verdict-box met band-box");
  banner.append(make("p", "label", "Your starting band"), make("p", "verdict-word", data.band), make("p", "", data.bandReason));
  if (data.summary) banner.append(make("p", "small", data.summary));
  result.append(banner);

  if (data.wordNote) result.append(make("p", "quiet-note", data.wordNote.note));

  if (data.shown.length > 0) {
    const items = data.shown.map((s) => evidenceItem("met", s.title, s.evidence, s.reason));
    const card = group("Skills you already show (" + data.shown.length + ")", "met", items);
    card.append(make("p", "small group-foot", "Each one counts as one pass: it comes back once as a quick review on another day, instead of a full lesson."));
    result.append(card);
  } else {
    result.append(make("p", "quiet-note", levelName("The paragraph did not clearly show a C1 skill yet, so you start at the beginning of the ladder.", page.level)));
  }

  const start = make("section", "start-card");
  start.append(make("p", "label", "You start at"), make("h2", "", data.start ? data.start.title : "A review"));
  const left = data.notShown.length;
  start.append(make("p", "small", left + (left === 1 ? " skill" : " skills") + " of stages 1 to 3 to learn, then stages 4 and 5 (full paragraphs and essays) for everyone."));
  const btns = make("p", "btns");
  const go = make("a", "btn", "Go to today's task");
  go.href = "index.html";
  btns.append(go);
  start.append(btns);
  result.append(start);

  if (scroll) banner.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
}

draft.addEventListener("input", updateCount);

el("check").addEventListener("click", async () => {
  const check = el("check");
  el("message").textContent = "";
  if (countWords(draft.value) === 0) {
    el("message").textContent = "Write your paragraph first.";
    return;
  }
  check.disabled = true;
  el("skip").disabled = true;
  check.textContent = "Checking...";
  try {
    showResult(await api("/api/placement/check", { topic: chosenTopic(), text: draft.value }), true);
  } catch (error) {
    el("message").textContent = error.message;
  } finally {
    check.disabled = budgetWatch.paused;
    el("skip").disabled = false;
    check.textContent = "Check my paragraph";
  }
});

el("skip").addEventListener("click", async () => {
  el("message").textContent = "";
  try {
    await api("/api/placement/skip", {});
    window.location.href = "index.html";
  } catch (error) {
    el("message").textContent = error.message;
  }
});

async function load() {
  try {
    page = await api("/api/placement");
  } catch (error) {
    el("page-message").textContent = "Could not load the placement check. " + error.message;
    el("page-message").hidden = false;
    return;
  }
  applyLevel(page.level); // the lead names the level
  if (page.status === "open") showForm();
  else if (page.status === "done") showResult(page, false);
  else if (page.status === "skipped") showNote("You skipped the placement check", "You start at skill 1 and work up the ladder.");
  else showNote("You have already started", "The placement check is only for a fresh start. Your ladder already holds your passes.");
}

load();
