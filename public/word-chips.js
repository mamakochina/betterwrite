// Saving phrases to my word bank, shared by the Today page and the Word bank page.
// A phrase chip is a round button: "+" to save, then a tick once it is in my bank.
// "Saved to your word bank" appears briefly in a status line; no pop-ups.
// The server decides what may be saved (POST /api/words/save); this file only asks.

// The phrases already in my bank, by key. The page fills it when it loads.
const savedPhrases = new Set();
const SAVED_NOTE_MS = 2500;

// The same rule as phraseKey() in word-bank.js: capitals, spaces and "..." gaps do not matter.
function phraseKey(phrase) {
  return String(phrase)
    .replace(/\.\.\.|…/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .toLowerCase();
}

function isSaved(phrase) {
  return savedPhrases.has(phraseKey(phrase));
}

// Saves one phrase. request = the body for /api/words/save, for example
// { source: "core", id } or { source: "skill", skillId, phrase }. Throws an Error to show.
async function saveToBank(request) {
  let response;
  try {
    response = await fetch("/api/words/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
  } catch {
    throw new Error("Could not reach the server. Check that it is running (npm start), then try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error((data && data.error) || "That did not work. Try again.");
  savedPhrases.add(phraseKey(data.phrase));
  return data;
}

// Shows a short line in a status node, then clears it (an error stays until the next try).
function showSaveNote(status, text, stays) {
  if (!status) return;
  status.textContent = text;
  clearTimeout(status.noteTimer);
  if (!stays) status.noteTimer = setTimeout(() => (status.textContent = ""), SAVED_NOTE_MS);
}

// A phrase chip that saves "phrase" with "request". status = a role="status" node for the
// short note. onSaved (optional) runs after a save.
function saveChip(phrase, request, status, onSaved) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "chip save";
  const words = document.createElement("span");
  words.textContent = phrase;
  const mark = document.createElement("span");
  mark.className = "chip-mark";
  mark.setAttribute("aria-hidden", "true");
  chip.append(words, mark);

  // A saved chip stays focusable (so the keyboard is not lost), but does nothing more.
  const show = (saved) => {
    chip.classList.toggle("saved", saved);
    mark.textContent = saved ? "✓" : "+";
    chip.setAttribute("aria-label", saved ? phrase + ": saved in your word bank" : "Save " + phrase + " to your word bank");
    if (saved) chip.setAttribute("aria-disabled", "true");
  };
  show(isSaved(phrase));

  chip.addEventListener("click", async () => {
    if (chip.classList.contains("saved") || chip.dataset.busy) return;
    chip.dataset.busy = "1";
    try {
      await saveToBank(request);
      show(true);
      showSaveNote(status, "Saved to your word bank.");
      if (onSaved) onSaved();
    } catch (error) {
      showSaveNote(status, error.message, true);
    } finally {
      delete chip.dataset.busy;
    }
  });
  return chip;
}
