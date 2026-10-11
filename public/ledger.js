// The ledger page: shows each pattern from /api/ledger, and handles JSON import.
const patternsBox = document.getElementById("patterns");
const emptyNote = document.getElementById("empty");
const message = document.getElementById("message");
const importFile = document.getElementById("import-file");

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

function showLedger(rows) {
  patternsBox.textContent = "";
  emptyNote.hidden = rows.length > 0;

  for (const row of rows) {
    const card = document.createElement("section");
    card.className = "pattern";

    card.appendChild(makeElement("h3", row.pattern.replaceAll("_", " ")));
    card.appendChild(makeElement("p", "Status: " + row.status, "status " + row.status.toLowerCase()));

    const lastSeen = new Date(row.lastSeen).toLocaleDateString();
    let numbers = "Errors: " + row.errors + " | Opportunities: " + row.opportunities + " | Last seen: " + lastSeen;
    if (row.avoided > 0) numbers += " | Avoided: " + row.avoided;
    card.appendChild(makeElement("p", numbers));

    const list = document.createElement("ul");
    for (const sentence of row.examples) {
      list.appendChild(makeElement("li", "“" + sentence + "”"));
    }
    card.appendChild(list);

    // Only patterns that are still Learning offer the lesson and quiz.

    if (row.status === "Learning") addPractice(card, row.pattern);

    patternsBox.appendChild(card);
  }
}

async function loadLedger() {
  try {
    const response = await fetch("/api/ledger");
    if (!response.ok) throw new Error("bad status");
    showLedger(await response.json());
  } catch (error) {
    showMessage("Could not load the ledger. Is the server running?", "warning");
  }
}

importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  if (!file) return;
  try {
    const response = await fetch("/api/import", { method: "POST", body: await file.text() });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      showMessage("Import failed: " + (data.error || "the server rejected the file."), "warning");
    } else {
      showMessage("Imported " + data.added + " events (" + data.skipped + " already there).", "ok");
      loadLedger();
    }
  } catch (error) {
    showMessage("Could not import that file.", "warning");
  }
  importFile.value = ""; // lets you pick the same file again
});

loadLedger();
