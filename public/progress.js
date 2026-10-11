// The progress page: band over time and retired patterns, from /api/progress.
const messageText = document.getElementById("message");

function add(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.appendChild(element);
  return element;
}

function showProgress(progress) {
  // One bar per essay. The bar length is the band's place on the A1-C2 scale.
  const bandList = document.getElementById("bands");
  bandList.textContent = "";
  document.getElementById("bands-empty").hidden = progress.bands.length > 0;
  for (const entry of progress.bands) {
    const item = add(bandList, "li", "");
    add(item, "span", new Date(entry.date).toLocaleDateString(), "band-date");
    add(item, "strong", entry.band, "band-name");
    const track = add(item, "span", "", "band-track");
    const bar = add(track, "span", "", "band-bar");
    bar.style.width = ((entry.level + 1) / (progress.maxLevel + 1)) * 100 + "%";
  }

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
