// The profile: the level I want to reach and my writing goal.
// Saved in the "profile" table (one row per user). No row = first launch.
const db = require("./db");

// Two target levels (since 2026-10-25): B2 (the B1 to B2 ladder) and C1 (the B2 to C1 ladder). B1 and C2 were removed;
// db.js moves a saved B1 to B2 and a saved C2 to C1.
const TARGET_LEVELS = ["B2", "C1"];
const GOALS = ["General", "Academic", "Professional", "IELTS/TOEFL"];

// Returns { targetLevel, goal }, or null if the setup was never done.
function getProfile(userId) {
  const row = db.prepare("SELECT target_level, goal FROM profile WHERE user_id = ?").get(userId);
  return row ? { targetLevel: row.target_level, goal: row.goal } : null;
}

// Checks the values, then saves them (replacing the old ones).
// Throws an Error with a message that is safe to show if a value is not allowed.
function saveProfile(userId, targetLevel, goal) {
  if (!TARGET_LEVELS.includes(targetLevel)) {
    throw new Error("Target level must be one of: " + TARGET_LEVELS.join(", ") + ".");
  }
  if (!GOALS.includes(goal)) {
    throw new Error("Goal must be one of: " + GOALS.join(", ") + ".");
  }
  db.prepare(
    `INSERT INTO profile (user_id, target_level, goal) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET target_level = excluded.target_level, goal = excluded.goal`
  ).run(userId, targetLevel, goal);
  return { targetLevel, goal };
}

module.exports = { TARGET_LEVELS, GOALS, getProfile, saveProfile };
