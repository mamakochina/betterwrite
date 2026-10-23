// The Practice offer under a Free write note (free-write-practice.js decides when: the same thinking move was thin
// in my last two checks). One quiet line and the button, like the offer in Today's "What to fix" list. The
// button makes the 5-minute practice from my own sentences (about 15 to 30 seconds), keeps my draft first (the
// writing box is saved in this browser, so it is back when I return), then opens the Practice page on step 1.
const PRACTICE_LINE = "Stuck on this? Practise it for 5 minutes.";
const PRACTICE_BUTTON = "Practise it now (5 min)";

// offer = { move, title }; checkId = the saved check the note belongs to; saveDraft = saves the writing box now.
function practiceOffer(offer, checkId, saveDraft) {
  const slot = document.createElement("div");
  slot.className = "pr-today";
  const line = document.createElement("p");
  line.className = "pr-today-line";
  line.textContent = PRACTICE_LINE;
  const status = document.createElement("p");
  status.className = "pr-today-status";
  status.setAttribute("role", "status");
  const go = document.createElement("button");
  go.type = "button";
  go.className = "btn quiet";
  go.textContent = PRACTICE_BUTTON;
  go.addEventListener("click", async () => {
    go.disabled = true;
    status.textContent = "Making your practice… this usually takes 15 to 30 seconds.";
    saveDraft();
    try {
      const response = await fetch("/api/freewrite/practice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ move: offer.move, checkId }),
      }).catch(() => null);
      if (!response) throw new Error("Could not reach the server. Check that it is running (npm start), then try again.");
      const data = await response.json().catch(() => null);
      if (!data) throw new Error("The server sent an answer the page could not read. Restart it (npm start) and try again.");
      if (!response.ok) throw new Error(data.error || "That did not work. Try again.");
      window.location.href = "practice.html?set=" + data.setId;
    } catch (error) {
      go.disabled = false;
      status.textContent = error.message;
    }
  });
  slot.append(line, go, status);
  return slot;
}
