// Saves and loads the ladder skills I showed in Free write (the skill_uses table in db.js).
const db = require("./db");
const { useCounts } = require("./skill-uses");

// Saves the skills one Free write check showed. uses = [{ id, evidence }]. The same skill with
// the same quote is saved once: checking an unfixed text again (or an edited one that still holds
// the same words) is not new writing, so it must not add a use. Returns how many rows were saved.
function saveSkillUses(userId, sessionId, uses, date = new Date().toISOString()) {
  const same = db.prepare("SELECT 1 FROM skill_uses WHERE user_id = ? AND skill_id = ? AND evidence = ? LIMIT 1");
  const insert = db.prepare("INSERT INTO skill_uses (user_id, skill_id, session_id, evidence, date) VALUES (?, ?, ?, ?, ?)");
  let saved = 0;
  for (const use of uses) {
    if (same.get(userId, use.id, use.evidence)) continue;
    insert.run(userId, use.id, sessionId, use.evidence, date);
    saved++;
  }
  return saved;
}

// { skillId: { texts, days, last } } for every skill I have shown in Free write (see useCounts()).
function getSkillUseCounts(userId) {
  return useCounts(db.prepare("SELECT skill_id, session_id, date FROM skill_uses WHERE user_id = ?").all(userId));
}

module.exports = { saveSkillUses, getSkillUseCounts };
