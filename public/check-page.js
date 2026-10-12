// Small helpers shared by the placement page (placement.js) and the C1 level check page
// (level.js): making elements, the word count, talking to the server, and one evidence item.
// My text is always added as plain text, never as HTML.

const el = (id) => document.getElementById(id);

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function countWords(text) {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

// "120 words (aim for 150 to 220)".
function wordCountText(text, [min, max]) {
  const n = countWords(text);
  return n + (n === 1 ? " word" : " words") + " (aim for " + min + " to " + max + ")";
}

// The task text with its question in bold on a yellow highlighter stroke (like the Today task).
function drawTask(node, taskText, question) {
  node.textContent = "";
  const at = taskText.indexOf(question);
  if (at === -1) {
    node.textContent = taskText;
    return;
  }
  node.append(taskText.slice(0, at), make("em", "", question), taskText.slice(at + question.length));
}

// Sends JSON (POST) or reads (GET) and returns the answer. Throws an Error with a message to show.
async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the server. Check that it is running (npm start), then try again.");
  }
  const data = await response.json().catch(() => null);
  if (!data) throw new Error("The server sent an answer the page could not read. Restart it (npm start) and try again.");
  if (!response.ok) throw new Error(data.error || "That did not work. Try again.");
  return data;
}

// One item of a feedback card: a dot, a bold title, my words ("In your text: ..."), a line.
// dot = "met" (green tick), "bad" (pink number) or "flag" (blue info).
function evidenceItem(dot, title, quote, line) {
  const item = make("li", "item");
  item.append(make("span", "dot " + dot));
  const body = make("div");
  if (title) body.append(make("h3", "", title));
  if (quote) {
    const yours = make("p", "yours");
    yours.append(make("span", "", "In your text: "), make("q", "", quote));
    body.append(yours);
  }
  if (line) body.append(make("p", "", line));
  item.append(body);
  return item;
}

// A feedback card: "group" with a bold label and a list of items. kind = "met", "bad" or "flag".
function group(label, kind, items) {
  const card = make("section", "group group-" + kind);
  card.append(make("p", "label", label));
  const list = make("ul", "items");
  items.forEach((item) => list.append(item));
  card.append(list);
  return card;
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
