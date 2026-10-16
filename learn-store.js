// Saves and loads my answers in the Learn words games (the word_answers table in db.js).
// The rules that use these rows live in learn-words.js; this file only reads and writes them.
const db = require("./db");

// Saves one answer. correct is true or false (the server decided).
function saveAnswer(userId, wordId, game, correct, date = new Date().toISOString()) {
  db.prepare("INSERT INTO word_answers (user_id, word_id, game, correct, date) VALUES (?, ?, ?, ?, ?)").run(
    userId,
    wordId,
    game,
    correct ? 1 : 0,
    date
  );
}

// All my answers, grouped by word: { wordId: [{ game, correct, date }] }, oldest first.
function getAnswers(userId) {
  const byWord = {};
  for (const row of db.prepare("SELECT * FROM word_answers WHERE user_id = ? ORDER BY date, id").all(userId)) {
    (byWord[row.word_id] = byWord[row.word_id] || []).push({ game: row.game, correct: row.correct === 1, date: row.date });
  }
  return byWord;
}

module.exports = { saveAnswer, getAnswers };
