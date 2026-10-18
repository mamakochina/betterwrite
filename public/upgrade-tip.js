// The blue underline on a weak word (like "big") when I have started a stronger C1 word for it
// in Learn words (practising or learned). Used by Free write (script.js) and Today (today.js).
// The words to look for come from GET /api/learn/learned; the matching is findWeakWords() in
// upgrade-hints.js (plain rules, no AI). Words are always added as text, never as HTML.

// The words I started: [{ weak: [...], c1, meaning, status }]. An empty list when it cannot load.
async function loadLearnedUpgrades() {
  try {
    const response = await fetch("/api/learn/learned");
    if (!response.ok) return [];
    return (await response.json()).upgrades || [];
  } catch {
    return [];
  }
}

// A <mark class="up"> for one weak word. It holds the text and, in data attributes, where it
// is and which learned words can replace it (so the tip can read them).
function makeUpgradeMark(text, span) {
  const mark = document.createElement("mark");
  mark.className = "up";
  mark.textContent = text.slice(span.start, span.end);
  mark.dataset.start = String(span.start);
  mark.dataset.end = String(span.end);
  mark.dataset.suggest = span.suggestions.join(" / ");
  mark.dataset.learning = (span.learning || []).join(" / ");
  return mark;
}

// Today: fills a layer behind the textarea with the same text, the weak words marked.
function drawUpgradeLayer(layer, text, spans) {
  layer.replaceChildren();
  let position = 0;
  for (const span of spans) {
    layer.append(text.slice(position, span.start), makeUpgradeMark(text, span));
    position = span.end;
  }
  layer.append(text.slice(position) + "\n");
}

// Shows a small tip over a blue underline: when the pointer is on it, when I tap it, or when
// the caret is in it (keyboard). box = the textarea, layer = the element behind it that holds
// the <mark class="up"> marks (they sit exactly under the words of the textarea).
function setupUpgradeTip(box, layer) {
  const tip = document.createElement("div");
  tip.className = "upgrade-tip";
  tip.setAttribute("role", "status");
  tip.hidden = true;
  document.body.append(tip);
  let hideTimer = null;

  function hide() {
    clearTimeout(hideTimer);
    tip.hidden = true;
  }

  function show(mark, rect) {
    tip.replaceChildren();
    // Words I have learned and words I am still learning get their own line.
    const learning = mark.dataset.learning ? mark.dataset.learning.split(" / ") : [];
    const learned = mark.dataset.suggest.split(" / ").filter((word) => !learning.includes(word));
    const lines = [
      [learned, "you learned"],
      [learning, "you are learning"],
    ].filter(([words]) => words.length > 0);
    lines.forEach(([words, how], index) => {
      if (index > 0) tip.append(document.createElement("br"));
      tip.append(words.length > 1 ? "Stronger words " + how + ": " : "Stronger word " + how + ": ");
      const strong = document.createElement("strong");
      strong.textContent = words.join(" / ");
      tip.append(strong);
    });
    tip.hidden = false;
    const width = tip.offsetWidth;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = rect.bottom + 6;
    tip.style.left = left + "px";
    tip.style.top = (below + tip.offsetHeight > window.innerHeight ? rect.top - tip.offsetHeight - 6 : below) + "px";
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, 5000); // a tap on a phone has no "mouse leave"
  }

  // The underline under a screen point, with the line box it is on.
  function markAt(x, y) {
    for (const mark of layer.querySelectorAll("mark.up")) {
      for (const rect of mark.getClientRects()) {
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return { mark, rect };
      }
    }
    return null;
  }

  // The underline the caret is in (for the keyboard).
  function markAtCaret() {
    const at = box.selectionStart;
    for (const mark of layer.querySelectorAll("mark.up")) {
      if (at >= Number(mark.dataset.start) && at <= Number(mark.dataset.end)) return { mark, rect: mark.getClientRects()[0] };
    }
    return null;
  }

  box.addEventListener("mousemove", (event) => {
    const hit = markAt(event.clientX, event.clientY);
    if (hit) show(hit.mark, hit.rect);
    else hide();
  });
  box.addEventListener("mouseleave", hide);
  box.addEventListener("input", hide);
  box.addEventListener("scroll", hide);
  box.addEventListener("blur", hide);
  box.addEventListener("click", (event) => {
    const hit = markAt(event.clientX, event.clientY) || markAtCaret();
    if (hit && hit.rect) show(hit.mark, hit.rect);
    else hide();
  });
  box.addEventListener("keyup", (event) => {
    if (event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End") {
      const hit = markAtCaret();
      if (hit && hit.rect) show(hit.mark, hit.rect);
      else hide();
    }
  });
}
