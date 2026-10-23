// "Show me the answer" (Fix it together): the shown answer is MY sentence plus a small piece, so the
// words that are not in my sentence are shown in bold and the learner sees what is new. Plain code, no AI.
// The longest run of words that both sentences share, in the same order, counts as mine; every other word
// of the answer is new. Capitals and punctuation do not matter when words are compared ("closeness," is
// "closeness"). coach.js (the page) draws the pieces; the server decides the answer (coach.js, answerProblem()).

// The word to compare: lower case, letters, digits and inner apostrophes only ("" for a dash on its own).
function answerKey(token) {
  return token.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']/gu, "");
}

// The answer cut into pieces, in order: [{ text, added }]. added is true for the words that are not in
// my sentence. Neighbouring words with the same flag are one piece, joined by a single space.
function answerPieces(answer, mine) {
  const tokens = String(answer).split(/\s+/).filter(Boolean);
  const a = tokens.map(answerKey);
  const b = String(mine).split(/\s+/).filter(Boolean).map(answerKey).filter(Boolean);
  // table[i][j] = how many words a[i..] and b[j..] share, in order
  const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] = a[i] !== "" && a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const added = new Array(a.length).fill(false);
  let i = 0;
  let j = 0;
  while (i < a.length) {
    if (a[i] === "") i++;
    else if (j < b.length && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < b.length && table[i][j + 1] >= table[i + 1][j]) j++;
    else added[i++] = true;
  }
  // A dash or a quote mark on its own goes with the word before it, so it never makes a piece alone.
  a.forEach((key, k) => {
    if (key === "") added[k] = k > 0 ? added[k - 1] : false;
  });
  const pieces = [];
  tokens.forEach((token, k) => {
    const last = pieces[pieces.length - 1];
    if (last && last.added === added[k]) last.text += " " + token;
    else pieces.push({ text: token, added: added[k] });
  });
  return pieces;
}

if (typeof module !== "undefined") {
  module.exports = { answerPieces };
}
