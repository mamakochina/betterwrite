// "Words for this topic" and its "More words" button, shared by Today (today.js) and Free write
// (before-write.js). The first 6 words come from POST /api/words/topic; each press of "More words"
// asks POST /api/words/more for the next set of 6 NEW words on the same topic (the small model
// writes a set once; a set made before is free). After the last set the button says "Back to the
// first words" and shows the first 6 again. Needs word-chips.js (saveChip, savedPhrases, phraseKey).

const MORE_WORDS_FAILED = "No new words just now. The words on screen stay.";

// Fills a word list: each word is a save chip with its meaning under it.
// data = { topic, words: [{ phrase, meaning, saved }] }; status = the role="status" line.
function drawTopicWordList(list, data, status) {
  list.textContent = "";
  for (const word of data.words) {
    if (word.saved) savedPhrases.add(phraseKey(word.phrase));
    const li = document.createElement("li");
    const meaning = document.createElement("span");
    meaning.className = "meaning";
    meaning.textContent = word.meaning;
    li.append(saveChip(word.phrase, { source: "topic", topic: data.topic, phrase: word.phrase }, status), meaning);
    list.append(li);
  }
}

// Wires up a "More words" button. api(path, body) is the page's own fetch helper (it throws an
// Error when the answer is not OK). Returns { start(topic), stop() }: start once the first 6 words
// of a topic are on screen (the button shows), stop when the list is cleared (the button hides).
// The button is never disabled while it waits, so the keyboard stays on it.
function moreWordsButton({ button, list, status, api }) {
  let topic = null; // the topic the list on screen is for
  let set = 0; // the set on screen (0 = the first 6 words)
  let last = false; // true = no newer set: the next press goes back to the first words
  let busy = false;

  function label() {
    button.textContent = last ? "Back to the first words" : "More words";
    button.classList.toggle("back", last);
  }

  button.addEventListener("click", async () => {
    if (busy || topic === null) return;
    const asked = topic;
    busy = true;
    button.setAttribute("aria-busy", "true");
    if (!last) showSaveNote(status, "Finding new words…", true);
    try {
      const data = await api("/api/words/more", { topic: asked, set: last ? 0 : set + 1 });
      if (asked !== topic) return; // the topic changed while waiting
      drawTopicWordList(list, data, status);
      set = data.set;
      last = data.last === true;
      label();
      showSaveNote(status, set === 0 ? "The first words again." : "6 new words for this topic.");
    } catch (error) {
      console.error("More words:", error.message);
      if (asked === topic) showSaveNote(status, MORE_WORDS_FAILED, true);
    } finally {
      busy = false;
      button.removeAttribute("aria-busy");
    }
  });

  return {
    start(name) {
      topic = name;
      set = 0;
      last = false;
      label();
      button.hidden = false;
    },
    stop() {
      topic = null;
      button.hidden = true;
    },
  };
}
