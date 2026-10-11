// Shows the pre-writing blueprint from /api/blueprint at the top of the writing page.
// The text is added with textContent, so nothing from the server can run as code.
const blueprintBox = document.getElementById("blueprint");

function add(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.appendChild(element);
  return element;
}

function addList(parent, tag, items) {
  const list = document.createElement(tag);
  for (const item of items) add(list, "li", item);
  parent.appendChild(list);
}

function showBlueprint(blueprint) {
  blueprintBox.textContent = "";
  add(blueprintBox, "h2", "Before you write");

  if (blueprint.focus) {
    add(blueprintBox, "p", "Focus: " + blueprint.focus.label + " (" + blueprint.focus.status + ")", "blueprint-focus");
  } else {
    add(blueprintBox, "p", "No focus pattern yet. Write an essay and your ledger will choose one.", "blueprint-focus");
  }

  add(blueprintBox, "h3", "Topic");
  add(blueprintBox, "p", blueprint.topic, "blueprint-topic");

  add(blueprintBox, "h3", "Structure");
  addList(blueprintBox, "ol", blueprint.structure);

  add(blueprintBox, "h3", "Language frames");
  addList(blueprintBox, "ul", blueprint.frames);

  if (blueprint.vocab && blueprint.vocab.length > 0) {
    add(blueprintBox, "h3", "Useful vocabulary for your level");
    addList(blueprintBox, "ul", blueprint.vocab);
  }

  add(blueprintBox, "h3", "Your challenge");
  add(blueprintBox, "p", blueprint.challenge.text);
  if (blueprint.challenge.lastSlip) {
    add(blueprintBox, "p", "Your last slip: “" + blueprint.challenge.lastSlip + "”", "blueprint-slip");
  }
}

async function loadBlueprint() {
  try {
    const response = await fetch("/api/blueprint");
    if (!response.ok) throw new Error("bad status");
    showBlueprint(await response.json());
  } catch {
    // The blueprint is optional help, so a failure never blocks writing.
    blueprintBox.textContent = "The blueprint could not be loaded, but you can still write.";
  }
}

loadBlueprint();
