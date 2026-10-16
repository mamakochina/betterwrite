// The progress page: "Where you are" (from /api/today and /api/ledger), then band over time
// and retired patterns, from /api/progress.
const messageText = document.getElementById("message");

function add(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.appendChild(element);
  return element;
}

// "12 Oct", or "12 Oct 2025" for another year (the same format as My ledger). The spaces do not break.
function shortDate(iso) {
  const date = new Date(iso);
  const options = { day: "numeric", month: "short" };
  if (date.getFullYear() !== new Date().getFullYear()) options.year = "numeric";
  return date.toLocaleDateString("en-GB", options).replaceAll(" ", " ");
}

// One bar per entry. The bar length is the band's place on the A1-C2 scale.
// label (optional) names where the band came from ("Placement", "Level check").
function showBands(listId, emptyId, entries, maxLevel, label) {
  const list = document.getElementById(listId);
  list.textContent = "";
  document.getElementById(emptyId).hidden = entries.length > 0;
  for (const entry of entries) {
    const item = add(list, "li", "");
    add(item, "span", shortDate(entry.date), "band-date");
    add(item, "strong", entry.band, "band-name");
    const track = add(item, "span", "", "band-track");
    const bar = add(track, "span", "", "band-bar");
    bar.style.width = ((entry.level + 1) / (maxLevel + 1)) * 100 + "%";
    if (label) add(item, "span", label(entry), "band-kind");
  }
}

function showProgress(progress) {
  // The placement band and the C1 level checks, then the Free write essays.
  const kind = (entry) => (entry.kind === "placement" ? "Placement" : "Level check");
  showBands("levels", "levels-empty", progress.levels || [], progress.maxLevel, kind);
  showBands("bands", "bands-empty", progress.bands, progress.maxLevel);

  const counts = progress.patterns;
  document.getElementById("pattern-counts").textContent =
    counts.retired + " retired, " + counts.improving + " improving, " + counts.learning + " learning.";

  const retiredList = document.getElementById("retired");
  retiredList.textContent = "";
  document.getElementById("retired-empty").hidden = counts.retiredPatterns.length > 0;
  for (const pattern of counts.retiredPatterns) add(retiredList, "li", pattern.replaceAll("_", " "));
}

// ---- Where you are: the summary strip at the top ----

// "C1 Stage 1 of 5: Sentence" and "Skill 2 of 19", the same words as the journey on Today,
// then a small ladder bar (passed = green, the current skill = yellow). today = /api/today.
function showWhereLadder(today) {
  const box = document.getElementById("where-ladder");
  box.textContent = "";
  const all = today.ladder.flatMap((stage) => stage.skills);
  const current = today.current;

  const line = add(box, "div", "", "progress-line");
  const where = add(line, "span", "");
  add(where, "b", "C1");
  if (current) {
    where.append(" Stage " + current.stage.stage + " of " + today.ladder.length + ": " + current.stage.name);
    add(line, "span", "Skill " + current.position + " of " + today.totalSkills);
  } else {
    where.append(" ladder");
    add(line, "span", all.filter((s) => s.passed).length + " of " + today.totalSkills + " skills passed");
  }
  if (current) add(box, "p", current.title, "where-skill");

  const bar = add(box, "div", "", "bar");
  bar.setAttribute("aria-hidden", "true");
  for (const stage of today.ladder) {
    const group = add(bar, "div", "", "st");
    group.style.setProperty("--n", stage.skills.length);
    const ticks = add(group, "div", "", "st-ticks");
    for (const skill of stage.skills) {
      const tick = add(ticks, "i", "", "tick");
      if (current && skill.id === current.id) tick.classList.add("now");
      else if (skill.passed) tick.classList.add("done");
    }
  }
}

// How many patterns are Learning, Improving and Retired (from /api/progress), and the one to
// work on first (the top card on My ledger, firstToWorkOn() in ledger-order.js).
function showWherePatterns(counts, rows, lessons) {
  const list = document.getElementById("where-counts");
  list.textContent = "";
  document.getElementById("where-no-patterns").hidden = rows.length > 0;
  list.hidden = rows.length === 0;
  const tiles = [
    [counts.learning, "Still learning", "learning"],
    [counts.improving, "Improving", "improving"],
    [counts.retired, "Retired", "retired"],
  ];
  for (const [n, label, kind] of tiles) {
    const item = add(list, "li", "", kind);
    add(item, "strong", String(n));
    add(item, "span", label);
  }

  const first = firstToWorkOn(rows);
  document.getElementById("where-first").hidden = !first;
  if (first) document.getElementById("where-first-link").textContent = patternTitle(first.pattern, lessons);
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("bad status");
  return response.json();
}

// Nothing passed and no mistakes saved yet: one friendly line and "Go to Today".
async function loadWhere(counts) {
  let today, rows;
  try {
    [today, rows] = await Promise.all([getJson("/api/today"), getJson("/api/ledger")]);
  } catch {
    return; // the rest of the page still shows
  }
  // The lesson titles name the patterns in plain words. Without them the strip still shows.
  const lessons = await getJson("/api/lessons").catch(() => null);

  const started = rows.length > 0 || today.ladder.some((stage) => stage.skills.some((s) => s.passed));
  document.getElementById("where-empty").hidden = started;
  document.getElementById("where-ladder").hidden = !started;
  document.getElementById("where-patterns").hidden = !started;
  if (started) {
    showWhereLadder(today);
    showWherePatterns(counts, rows, lessons);
  }
  document.getElementById("where").hidden = false;
}

async function loadProgress() {
  let progress;
  try {
    progress = await getJson("/api/progress");
    showProgress(progress);
  } catch {
    messageText.textContent = "Could not load progress. Is the server running?";
    messageText.className = "warning";
    return;
  }
  loadWhere(progress.patterns);
}

loadProgress();
