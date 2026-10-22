// "Your focus" (focus.js on the server picks it from my last tries; code only, no AI): my main
// thinking habit, how often it stopped me, a few of my own words next to the C1 words for them,
// the one-line test and a grammar mistake that keeps coming back. Shared by Today (one line on the
// journey card that opens this card in the side panel) and Progress ("Where you are").
// focus = page.focus from GET /api/today, or null.

function focusMake(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The one line on Today's journey card, as a button: "Your focus: say the exact change, not a
// general result · 16 of your last 19 tries →". On phones style.css shows the short habit
// ("Focus: the exact change · 16 of 19 tries →"), so it stays one line. onClick opens the focus.
function focusLineButton(focus, onClick) {
  const line = focusMake("button", "focus-line");
  line.type = "button";
  const text = focusMake("span", "focus-line-text");
  const name = focus.habit.name.charAt(0).toLowerCase() + focus.habit.name.slice(1);
  text.append(
    focusMake("span", "focus-wide", "Your focus: " + name + " · " + focus.stopped + " of your last " + focus.of + " tries"),
    focusMake("span", "focus-narrow", "Focus: " + focus.habit.short + " · " + focus.stopped + " of " + focus.of + " tries"),
  );
  const arrow = focusMake("span", "focus-arrow", "→");
  arrow.setAttribute("aria-hidden", "true");
  line.append(text, arrow);
  line.setAttribute("aria-label", "Your focus: " + name + ". It stopped " + focus.stopped + " of your last " + focus.of + " tries. Open it.");
  line.addEventListener("click", onClick);
  return line;
}

// Fills box with the focus, short enough to read in ten seconds: the habit in one bold sentence,
// the count, at most 3 pairs "You wrote: ... → C1: ...", the test, and the grammar line last.
// options.level = "C1" or "B2" (the tag before the level words); options.titleId = the id of the habit sentence (for aria-labelledby); options.full = the
// Progress page copy, with the "Your focus" label and the habit's longer line.
function drawFocusCard(box, focus, options = {}) {
  const level = options.level || "C1"; // the level I am learning: "You wrote: ... → B2: ..."
  box.textContent = "";
  if (options.full) box.append(focusMake("p", "label", "Your focus"));
  const title = focusMake("h2");
  title.append(focusMake("span", "", focus.habit.name + "."));
  if (options.titleId) title.id = options.titleId;
  box.append(title, focusMake("p", "focus-count", "It stopped " + focus.stopped + " of your last " + focus.of + " tries." + (options.full ? " " + focus.habit.plain : "")));
  if (focus.pairs.length > 0) {
    const list = focusMake("ul", "focus-list");
    list.setAttribute("aria-label", "Your words and the " + level + " words");
    for (const pair of focus.pairs) {
      const li = focusMake("li");
      li.title = pair.skillTitle + " · " + pair.topic;
      li.append(
        focusMake("span", "focus-tag", "You wrote:"), " ", focusMake("q", "focus-mine", pair.mine),
        " → ",
        focusMake("span", "focus-tag", level + ":"), " ", focusMake("q", "focus-c1", pair.c1),
      );
      list.append(li);
    }
    box.append(list);
  }
  const test = focusMake("p", "focus-test");
  test.append(focusMake("b", "", "The test: "), focus.test);
  box.append(test);
  if (focus.grammar) {
    box.append(focusMake("p", "focus-grammar", "Also: " + focus.grammar.title + ", " + focus.grammar.errors + " slips in your writing."));
  }
}
