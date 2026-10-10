const MIN_WORDS = 120;
const MAX_WORDS = 250;

const essayBox = document.getElementById("essay");
const wordCountText = document.getElementById("word-count");

// Split the text on spaces/new lines and count the pieces that are not empty.
function countWords(text) {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

function updateWordCount() {
  const count = countWords(essayBox.value);
  wordCountText.textContent = count + (count === 1 ? " word" : " words");

  const inRange = count >= MIN_WORDS && count <= MAX_WORDS;
  wordCountText.classList.toggle("in-range", inRange);
}

// Run every time the text changes.
essayBox.addEventListener("input", updateWordCount);
