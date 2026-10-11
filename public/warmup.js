// The warm-up page: loads today's sentences, sends my fixes, shows the verdicts.
const form = document.getElementById("warmup-form");
const itemsBox = document.getElementById("items");
const intro = document.getElementById("intro");
const nothing = document.getElementById("nothing");
const message = document.getElementById("message");
const submitButton = document.getElementById("submit");

let warmupId = null;

function showMessage(text, kind) {
  message.textContent = text;
  message.className = kind || "";
}

// Makes a small element with text. textContent keeps any HTML in the text inert.
function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function showWarmup(data) {
  itemsBox.textContent = "";
  warmupId = data.id;

  if (data.items.length === 0) {
    let text = "Nothing to practice right now.";
    if (data.nextDue) text += " Your next warm-up is ready on " + new Date(data.nextDue).toLocaleString() + ".";
    nothing.textContent = text;
    nothing.hidden = false;
    return;
  }

  intro.hidden = false;
  form.hidden = false;
  data.items.forEach((item, index) => {
    const card = document.createElement("section");
    card.className = "pattern";
    card.appendChild(makeElement("h3", item.pattern.replaceAll("_", " ")));
    card.appendChild(makeElement("p", "“" + item.sentence + "”"));

    const box = document.createElement("textarea");
    box.rows = 2;
    box.id = "answer-" + index;
    box.value = item.sentence; // start from the sentence, so I only change what is wrong
    box.setAttribute("aria-label", "Your corrected sentence " + (index + 1));
    card.appendChild(box);

    card.appendChild(makeElement("p", "", "verdict"));
    itemsBox.appendChild(card);
  });
}

function showResults(data) {
  const cards = itemsBox.querySelectorAll(".pattern");
  data.results.forEach((result, index) => {
    const verdict = cards[index].querySelector(".verdict");
    verdict.textContent = (result.correct ? "Correct. " : "Not yet. ") + result.note;
    verdict.className = "verdict " + (result.correct ? "ok" : "warning");
    cards[index].querySelector("textarea").disabled = true;
  });
  submitButton.hidden = true;
  const right = data.results.filter((r) => r.correct).length;
  let text = right + " of " + data.results.length + " correct.";
  if (data.nextDue) text += " These patterns come back on " + new Date(data.nextDue).toLocaleString() + " or later.";
  showMessage(text, "ok");
}

async function loadWarmup() {
  try {
    const response = await fetch("/api/warmup");
    const data = await response.json();
    if (!response.ok) {
      showMessage(data.error || "Could not load the warm-up.", "warning");
      return;
    }
    showWarmup(data);
  } catch (error) {
    showMessage("Could not load the warm-up. Is the server running?", "warning");
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const answers = [...itemsBox.querySelectorAll("textarea")].map((box) => box.value.trim());
  if (answers.some((a) => a === "")) {
    showMessage("Please fix every sentence before submitting.", "warning");
    return;
  }
  submitButton.disabled = true;
  showMessage("Checking...", "");
  try {
    const response = await fetch("/api/warmup/answers", {
      method: "POST",
      body: JSON.stringify({ id: warmupId, answers }),
    });
    const data = await response.json();
    if (!response.ok) {
      showMessage(data.error || "Could not check your answers.", "warning");
      submitButton.disabled = false;
      return;
    }
    showResults(data);
  } catch (error) {
    showMessage("Could not check your answers. Is the server running?", "warning");
    submitButton.disabled = false;
  }
});

loadWarmup();
