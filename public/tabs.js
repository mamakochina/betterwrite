// Filter tabs with a count, shared by My ledger (and later pages).
// makeTabs(label, items, onPick) returns a <div class="tabs"> of plain buttons.
//   label: what the group is for, read out by screen readers ("Filter by status").
//   items: [{ key, label, count }]. An item with a count of 0 is left out. The first one shown starts picked.
//   onPick(key): called when a tab is picked (and not at the start). The page then sets `hidden` on its rows.
// The picked tab has aria-pressed="true". No URL state: a reload starts on the first tab again.
function makeTabs(label, items, onPick) {
  const bar = document.createElement("div");
  bar.className = "tabs";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", label);
  const buttons = [];

  items.forEach((item) => {
    if (item.count === 0) return;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.key = item.key;
    button.setAttribute("aria-pressed", String(buttons.length === 0));
    const count = document.createElement("span");
    count.className = "tab-count";
    count.textContent = String(item.count);
    const name = document.createElement("span");
    name.className = "tab-label";
    name.textContent = item.label;
    button.append(count, name);
    button.addEventListener("click", () => {
      buttons.forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
      onPick(item.key);
    });
    buttons.push(button);
    bar.append(button);
  });
  return bar;
}
