// "Is this the coach's C1 version, copied?" Pure code: no database, no AI.
// A pass needs my own writing (golden rule 3), so a check is refused when my text is a
// near-copy of a C1 version the coach has SHOWN me. Rules:
// - Only C1 versions I have actually seen count: the newest try of a task that is passed,
//   used up or revealed ("Show me a C1 version"). A C1 version the server still holds back
//   was never on my screen, so writing the same words is my own work.
// - Phrases the app suggested (skill card, core word bank, topic words, my saved phrases,
//   word upgrades) are taken out of both texts first: using them is the point, not copying.
// - What is left is compared word by word. Only a near-identical text counts as a copy.
const { stem } = require("./task-validate");
const { phrasePattern, wordsOf, findPart } = require("./word-bank");
const { taskState, canSeeC1, hasC1 } = require("./today");

const COPY_THRESHOLD = 0.9; // word similarity at or above this = a copy of the C1 version
const MIN_PART_LETTERS = 4; // a one-word phrase part shorter than this ("a", "the") is not removed

// The C1 version texts I have seen: the newest try of every task whose C1 version may be shown.
function shownC1Texts(attempts) {
  const taskIds = [...new Set(attempts.map((a) => a.taskId))];
  const texts = [];
  for (const taskId of taskIds) {
    if (!canSeeC1(taskState(attempts, taskId))) continue;
    const tries = attempts.filter((a) => a.taskId === taskId);
    const last = tries[tries.length - 1];
    if (hasC1(last.result)) texts.push(last.result.c1_version.text);
  }
  return texts;
}

// The word stems of a text, without the words of any suggested phrase it holds.
function ownWords(text, phrases) {
  const stems = wordsOf(String(text)).map(stem);
  const removed = new Array(stems.length).fill(false);
  for (const phrase of phrases) {
    for (const part of phrasePattern(phrase)) {
      if (part.length === 1 && part[0].every((w) => w.length < MIN_PART_LETTERS)) continue;
      let at = 0;
      for (let i = findPart(stems, part, at); i !== -1; i = findPart(stems, part, at)) {
        for (let j = i; j < i + part.length; j++) removed[j] = true;
        at = i + part.length;
      }
    }
  }
  return stems.filter((_, i) => !removed[i]);
}

// How alike two word lists are, from 0 to 1: 1 - (word edits needed) / (longer length).
// Two empty lists (nothing of my own left) are 0: there is nothing to have copied.
function wordSimilarity(a, b) {
  const longer = Math.max(a.length, b.length);
  if (longer === 0) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return 1 - row[b.length] / longer;
}

// The highest similarity of my text to a C1 version I have seen, and whether it is a copy.
// Returns { score, copy }; score is 0 when I have seen no C1 version.
function copyCheck(attempts, text, phrases) {
  // Text I wrote myself in an earlier try is never a copy: the C1 version was built from it.
  const tidy = (x) => String(x).replace(/\s+/g, " ").trim().toLowerCase();
  const same = (a, b) => tidy(a) === tidy(b);
  if (attempts.some((a) => same(a.text, text))) return { score: 0, copy: false };
  const mine = ownWords(text, phrases);
  let score = 0;
  for (const c1 of shownC1Texts(attempts)) score = Math.max(score, wordSimilarity(mine, ownWords(c1, phrases)));
  // A text at least as close to one of my own earlier texts as to the C1 version grew out of my
  // own writing, not out of the C1 version. 24 Oct (live): a practice try on a skill I had passed
  // was refused, because my new text was close to my own passed text, which its C1 version had
  // only polished a little.
  let own = 0;
  for (const a of attempts) own = Math.max(own, wordSimilarity(mine, ownWords(a.text, phrases)));
  return { score, copy: score >= COPY_THRESHOLD && score > own };
}

module.exports = { copyCheck, shownC1Texts, ownWords, wordSimilarity, COPY_THRESHOLD };
