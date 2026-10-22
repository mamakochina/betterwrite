// The level a page names to me: "C1" or "B2". The pages are written for C1 (their fixed texts say
// "C1"), and the server tells which level my profile is learning in the answers the pages already
// load (`level`). These helpers swap the word "C1" for that level, so a B2 learner reads
// "Meets B2", "Show me a B2 version", "Core B2 phrases". They never touch the band names
// (low B1 ... high C1) or the target-level choice in Setup and Settings: those are not marked.

// "C1" in a text becomes the level. Nothing changes for C1 (or when the level is not known yet).
function levelName(text, level) {
  return level && level !== "C1" ? String(text).replace(/\bC1\b/g, level) : String(text);
}

// Every element marked data-level-text (and the page title) names the level. Safe to call twice.
function applyLevel(level, root = document) {
  if (!level || level === "C1") return;
  for (const element of root.querySelectorAll("[data-level-text]")) {
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) node.textContent = levelName(node.textContent, level);
  }
  if (root === document) document.title = levelName(document.title, level);
}

// For pages with several scripts (Free write): the level, once the page's data says it. setPageLevel()
// also updates the marked texts; the other scripts read pageLevel when they write a text.
let pageLevel = "C1";
function setPageLevel(level) {
  pageLevel = level || "C1";
  applyLevel(pageLevel);
}
