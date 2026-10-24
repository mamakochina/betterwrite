// "Then and now" (design/session-sketch.html, the Day done screen): one old sentence of mine next to the sentence I
// wrote today for the same point, so I see my progress in my own words. The server finds the pair (then-now.js:
// code only, no AI); this file only draws it. It is one small function so that every screen can use it: Today
// draws it under the verdict after a pass, and the to-do's "Day done!" card draws it under "What moved today".
// Both sentences are my own words, added as plain text, never as HTML.
//
// pair = { then: { label, sentence }, now: { sentence }, changed: [{ start, end }], sameTopic }.
// level = "C1" or "B2": the closing line names the level I am learning.
// options.headingTag = "h2" (default) or "h3", to fit the headings of the screen it sits on.
// The words of today's sentence that are new are in <span class="tn-new">; the pass moment sweeps them with a
// green highlighter (today.js, celebrate()).
function drawThenNow(pair, level, options = {}) {
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const named = (text) => (typeof levelName === "function" ? levelName(text, level) : text);

  const card = make("section", "then-now");
  card.setAttribute("aria-label", "Then and now");
  card.append(make(options.headingTag || "h2", "then-now-title", "Then and now"));

  const then = make("div", "tn-row tn-then");
  then.append(make("span", "tn-when", pair.then.label), make("p", "", pair.then.sentence));

  // Today's sentence, with the new words marked. Spans that do not fit the sentence are ignored.
  const now = make("div", "tn-row tn-now");
  const sentence = make("p");
  const text = pair.now.sentence;
  let at = 0;
  for (const span of pair.changed || []) {
    if (!(span.start >= at && span.end > span.start && span.end <= text.length)) continue;
    if (span.start > at) sentence.append(text.slice(at, span.start));
    sentence.append(make("span", "tn-new", text.slice(span.start, span.end)));
    at = span.end;
  }
  if (at < text.length) sentence.append(text.slice(at));
  now.append(make("span", "tn-when", "Today"), sentence);

  const arrow = make("div", "tn-arrow");
  arrow.setAttribute("aria-hidden", "true");
  const note = pair.sameTopic
    ? "Same idea, now said like a C1 writer. That is your progress, in your own words."
    : "Same skill, now said like a C1 writer. That is your progress, in your own words.";
  card.append(then, arrow, now, make("p", "tn-note", named(note)));
  return card;
}
