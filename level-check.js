// The C1 level check: which question comes next, and my band over time.
// Pure code: no database, no AI. The AI only judges the essay and gives a band with evidence;
// it never changes my target or my ladder (CLAUDE.md).
const { BANDS } = require("./config");
const { fillTask } = require("./ladder");

// The question for a new level check. Questions I have not answered come first (file order),
// then the one I answered longest ago. checks = my saved level checks ({ question, date }).
function nextQuestion(questions, checks) {
  const lastUsed = new Map(); // question -> newest check time
  for (const check of checks) {
    const time = new Date(check.date).getTime();
    if (!lastUsed.has(check.question) || time > lastUsed.get(check.question)) lastUsed.set(check.question, time);
  }
  const unused = questions.filter((q) => !lastUsed.has(q));
  if (unused.length > 0) return unused[0];
  return [...questions].sort((a, b) => lastUsed.get(a) - lastUsed.get(b))[0];
}

// The task text with the question put in.
function levelTask(curriculum, question) {
  return fillTask(curriculum.levelCheck, question);
}

// My band over time from the placement check and the level checks, oldest first:
// [{ date, band, level, kind }]. kind is "placement" or "level_check". level is the band's place
// in the BANDS list (0 = low A1 ... 17 = high C2), like the Free write bands.
function levelHistory(placement, checks) {
  const entries = checks.map((c) => ({ date: c.date, band: c.band, kind: "level_check" }));
  if (placement && placement.status === "done") entries.push({ date: placement.date, band: placement.result.band, kind: "placement" });
  return entries
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map((entry) => ({ ...entry, level: BANDS.indexOf(entry.band) }));
}

module.exports = { nextQuestion, levelTask, levelHistory };
