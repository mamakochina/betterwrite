// A verdict that stays the same when my words stay the same (COACHING-CHECK M2 and S1, F5).
// Pure code: no database, no AI.
//
// Two checks of one task read two texts that differ in the sentences I fixed and in nothing else.
// If a checklist item changes its verdict while the sentence it quotes is word for word the same,
// the AI changed its mind about the same words (2026-10-22: the same two sentences were "a new
// result" in try 1 and 3 and "a repeat" in try 2). That is a "flip".
// - Every flip is a problem-log row (quality / verdict_flip), so the flip rate can be measured.
// - A flip is undone (the item keeps its earlier verdict, reason, questions and fix) only when
//   (a) the quoted sentence, the sentence BEFORE it and the sentence AFTER it are all unchanged, and
//   (b) the item is a language item (how it is said depends on those words), or the skill is in stage
//   1 or 2 (a one-sentence or a few-sentence task: the neighbours are the whole text). An idea item
//   in stages 3-5 depends on the whole text (a new sentence anywhere can add the missing reason), so
//   its flip is only logged, never undone. Why the sentence after matters: a NEW sentence added after
//   the quoted one can fix the item while the check still quotes the old sentence (2026-10-22).
//   The AI still judges everything that changed, and the pass is still decided by code
//   (isTaskPass() in ladder.js), after this.
// Only checklist items are kept. The accuracy line counts the slips of the whole text and "on
// topic" is about all of it, so a change anywhere can move them; they are always the AI's new verdict.
const { splitSentences } = require("./guided-fix");
const { isIdeaItem } = require("./ladder");

// Idea items are only kept in these stages (a short text, where the neighbours are most of the text).
const LAST_KEEP_STAGE_FOR_IDEAS = 2;

// A sentence with all its spaces taken out, so a space (or a line break) never makes two sentences differ.
const flat = (sentence) => String(sentence).replace(/\s+/g, "");

// The sentence of `text` that holds `quote`, the sentence before it and the sentence after it:
// { sentence, before, after } (spaces ignored; before is "" for the first sentence, after is "" for the
// last), or null when the quote is not inside one sentence of the text (a quote that crosses a full stop
// cannot be compared).
function sentenceAround(text, quote) {
  if (typeof quote !== "string" || quote.trim() === "") return null;
  const target = quote.replace(/\s+/g, " ").trim();
  const sentences = splitSentences(text);
  const at = sentences.findIndex((s) => s.includes(target));
  if (at === -1) return null;
  return {
    sentence: flat(sentences[at]),
    before: at > 0 ? flat(sentences[at - 1]) : "",
    after: at < sentences.length - 1 ? flat(sentences[at + 1]) : "",
  };
}

// The flips between two checks of one task. skill = the checked skill; oldResult / oldText = the
// earlier try; newResult / newText = this try. Returns [{ id, from, to, sentence, kept }]:
// `from` / `to` are the verdicts ("met" / "not_yet"), `kept` is true when the sentences before and after
// the quote are unchanged as well AND the item is a language item or the skill is in stage 1 or 2 (the
// flip is undone by keepEarlierVerdicts()).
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
    const sameNeighbours = was.before === is.before && was.after === is.after;
    const mayKeep = !isIdeaItem(skill, item.id) || skill.stage <= LAST_KEEP_STAGE_FOR_IDEAS;
    flips.push({ id: item.id, from: before.verdict, to: now.verdict, sentence: was.sentence, kept: sameNeighbours && mayKeep });
  }
  return flips;
}

// Undoes the flips that may be kept (same neighbours, language item or stage 1-2, see above): the
// earlier verdict of that item replaces the new one in newResult (in place), marked `kept: true`. Returns the flips (verdictFlips()), so the caller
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
