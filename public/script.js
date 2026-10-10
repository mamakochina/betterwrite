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
// Typing also clears any old message, so the page stays quiet while you write.
essayBox.addEventListener("input", function () {
  updateWordCount();
  showMessage("", "");
});

const submitButton = document.getElementById("submit");
const messageText = document.getElementById("message");

// Shows a message under the button. "kind" is "warning", "ok", or "" (for none).
function showMessage(text, kind) {
  messageText.textContent = text;
  messageText.className = kind;
}

// When Submit is clicked, check the length and explain what is wrong.
// (Nothing is sent anywhere yet. The AI comes in step 3.)
submitButton.addEventListener("click", function () {
  const count = countWords(essayBox.value);

  if (count < MIN_WORDS) {
    showMessage("Too short: " + count + " words. Write at least " + MIN_WORDS + ".", "warning");
  } else if (count > MAX_WORDS) {
    showMessage("Too long: " + count + " words. Keep it under " + MAX_WORDS + ".", "warning");
  } else {
    showMessage("Ready to analyze. (AI analysis comes in step 3.)", "ok");
  }
});
