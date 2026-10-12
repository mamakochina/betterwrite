// The progress page: band over time and retired patterns, from /api/progress.
const messageText = document.getElementById("message");

function add(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.appendChild(element);
  return element;
}

// One bar per entry. The bar length is the band's place on the A1-C2 scale.
// label (optional) names where the band came from ("Placement", "Level check").
function showBands(listId, emptyId, entries, maxLevel, label) {
  const list = document.getElementById(listId);
  list.textContent = "";
  document.getElementById(emptyId).hidden = entries.length > 0;
  for (const entry of entries) {
    const item = add(list, "li", "");
    add(item, "span", new Date(entry.date).toLocaleDateString(), "band-date");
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

async function loadProgress() {
  try {
    const response = await fetch("/api/progress");
    if (!response.ok) throw new Error("bad status");
    showProgress(await response.json());
  } catch {
    messageText.textContent = "Could not load progress. Is the server running?";
    messageText.className = "warning";
  }
}

loadProgress();
