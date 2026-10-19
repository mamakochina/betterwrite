// "Ask yourself: ..." under a piece of feedback: a few short questions about my own text that lead
// to the thought it is missing (they never give the thought). One small helper, so Today (a "What
// to fix" item), Free write (a note, the target feedback) and "Check my plan" (a step) all look
// the same: the `.ask` panel in style.css. The questions are added as plain text, never as HTML.
function askYourself(questions) {
  const ask = document.createElement("div");
  ask.className = "ask";
  const label = document.createElement("b");
  label.textContent = "Ask yourself:";
  const list = document.createElement("ul");
  for (const question of questions) {
    const item = document.createElement("li");
    item.textContent = question;
    list.append(item);
  }
  ask.append(label, list);
  return ask;
}
