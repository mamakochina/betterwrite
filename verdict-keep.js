// A verdict that stays the same when my words stay the same (COACHING-CHECK M2 and S1, F5).
// Pure code: no database, no AI.
//
// Two checks of one task read two texts that differ in the sentences I fixed and in nothing else.
// If a checklist item changes its verdict while the sentence it quotes is word for word the same,
// the AI changed its mind about the same words (2026-10-22: the same two sentences were "a new
// result" in try 1 and 3 and "a repeat" in try 2). That is a "flip".
// - Every flip is a problem-log row (quality / verdict_flip), so the flip rate can be measured.
// - A flip where the sentence BEFORE the quoted one is the same too is undone: the item keeps its
//   earlier verdict (and its earlier reason, questions and fix), because nothing the verdict can
//   depend on has changed. The AI still judges everything that changed, and the pass is still
//   decided by code (isTaskPass() in ladder.js), after this.
// Only checklist items are kept. The accuracy line counts the slips of the whole text and "on
// topic" is about all of it, so a change anywhere can move them; they are always the AI's new verdict.
const { splitSentences } = require("./guided-fix");

// A sentence with all its spaces taken out, so a space (or a line break) never makes two sentences differ.
const flat = (sentence) => String(sentence).replace(/\s+/g, "");

// The sentence of `text` that holds `quote`, and the sentence before it: { sentence, before } (spaces
// ignored; before is "" for the first sentence), or null when the quote is not inside one sentence of
// the text (a quote that crosses a full stop cannot be compared).
function sentenceAround(text, quote) {
  if (typeof quote !== "string" || quote.trim() === "") return null;
  const target = quote.replace(/\s+/g, " ").trim();
  const sentences = splitSentences(text);
  const at = sentences.findIndex((s) => s.includes(target));
  if (at === -1) return null;
  return { sentence: flat(sentences[at]), before: at > 0 ? flat(sentences[at - 1]) : "" };
}

// The flips between two checks of one task. skill = the checked skill; oldResult / oldText = the
// earlier try; newResult / newText = this try. Returns [{ id, from, to, sentence, kept }]:
// `from` / `to` are the verdicts ("met" / "not_yet"), `kept` is true when the sentence before the
// quote is unchanged as well (the flip is undone by keepEarlierVerdicts()).
function verdictFlips(skill, oldResult, oldText, newResult, newText) {
  const flips = [];
  const oldVerdicts = oldResult && Array.isArray(oldResult.verdicts) ? oldResult.verdicts : [];
  const newVerdicts = newResult && Array.isArray(newResult.verdicts) ? newResult.verdicts : [];
  for (const item of skill.checklist) {
    const before = oldVerdicts.find((v) => v.id === item.id);
    const now = newVerdicts.find((v) => v.id === item.id);
    if (!before || !now || before.verdict === now.verdict) continue;
    const was = sentenceAround(oldText, before.evidence);
    const is = sentenceAround(newText, now.evidence);
    if (!was || !is || was.sentence !== is.sentence) continue;
    flips.push({ id: item.id, from: before.verdict, to: now.verdict, sentence: was.sentence, kept: was.before === is.before });
  }
  return flips;
}

// Undoes the flips that have the same neighbour too: the earlier verdict of that item replaces the new
// one in newResult (in place), marked `kept: true`. Returns the flips (verdictFlips()), so the caller
// can log them. The caller works the pass out again afterwards.
function keepEarlierVerdicts(skill, oldResult, oldText, newResult, newText) {
  const flips = verdictFlips(skill, oldResult, oldText, newResult, newText);
  for (const flip of flips) {
    if (!flip.kept) continue;
    const old = oldResult.verdicts.find((v) => v.id === flip.id);
    const at = newResult.verdicts.findIndex((v) => v.id === flip.id);
    newResult.verdicts[at] = { ...JSON.parse(JSON.stringify(old)), kept: true };
  }
  return flips;
}

module.exports = { verdictFlips, keepEarlierVerdicts, sentenceAround };
