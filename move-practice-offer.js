// The Practice offer in the "What to fix" list of a skill WITHOUT "Fix it together" (23 Oct: every B2 skill, and
// the C1 skills outside the two pilots). The rule is pure code in move-practice.js (outsideOffers()); this file
// is the glue to the database and the Today routes:
//   - offersForTask() reads the tries of an open task, the hint rungs saved with the newest try and the practice
//     sets made for the task's points, and returns the offers the page draws under the items,
//   - rememberHint() saves the highest hint rung asked for an item in a try (result.hint_rungs), because "after
//     hint 2 on that item" has to survive a reload and be checked by the server when the practice starts.
// A skill with "Fix it together" has its own offer inside the dialogue (coach.js), so it gets none here.
// Practice never counts as a pass and never changes progress, the ledger or the word bank (golden rule 1):
// the only thing written here is a note in the try's saved check (hint_rungs, practice_offered).
// Both functions are on the path of a check and of a hint, so a failure in here (a broken practice file, a
// database slip) is never allowed to break them: it is logged as one error row and the offer is just not made.
const mp = require("./move-practice");
const practiceStore = require("./move-practice-store");
const { taskState, coachModeFor } = require("./today");
const { updateAttemptResult } = require("./task-store");
const { logUsage } = require("./usage-log");

// The offers of one task: [{ key, itemId, move, title, state, setId }] (move-practice.js outsideOffers()), or []
// when there is none to make: a skill with the coach, a ladder with no practice content, a task that is over (no
// tries left, passed or revealed) or a try with no check, or when something fails (logged). attempts =
// getAttempts(userId) (any level). noteOffers: the first time an item is offered in this task, the problem log
// gets one "practice_offered" row (the same row the coach writes) and the try's check remembers it, so the row
// is written once per item per task.
function offersForTask(input) {
  try {
    return findOffers(input);
  } catch (error) {
    logUsage(input.userId, "error", "practice_offer", { route: "practice offer", taskId: input.taskId, message: error && error.message ? String(error.message) : String(error) });
    return [];
  }
}

function findOffers({ userId, curriculum, attempts, taskId, noteOffers = false }) {
  const tries = attempts.filter((a) => a.taskId === taskId);
  if (tries.length === 0) return [];
  const last = tries[tries.length - 1];
  const skill = curriculum.skills.find((s) => s.id === last.skillId);
  if (!skill || coachModeFor(skill.id) || !mp.loadMovePractice(curriculum)) return [];
  if (taskState(attempts, taskId).triesLeft === 0) return [];
  if (!last.result || !Array.isArray(last.result.verdicts)) return [];
  const offers = mp.outsideOffers({ skill, tries, hintRungs: last.result.hint_rungs || {}, sets: practiceStore.setsForTask(userId, taskId) });
  if (noteOffers) {
    const fresh = offers.filter((o) => o.state === "offer" && !tries.some((t) => t.result && t.result.practice_offered && t.result.practice_offered[o.key]));
    if (fresh.length > 0) {
      updateAttemptResult(userId, last.id, (result) => {
        result.practice_offered = { ...(result.practice_offered || {}), ...Object.fromEntries(fresh.map((o) => [o.key, true])) };
      });
      for (const o of fresh) logUsage(userId, "action", "practice_offered", { skillId: skill.id, taskId, itemId: o.itemId, move: o.move, where: "fix_list" });
    }
  }
  return offers;
}

// Saves that hint `rung` was asked for `itemId` in this try (the highest rung stays). attemptId = the try's row.
// Returns true when it was saved; a failure is logged and never thrown (the hint itself is already made).
function rememberHint(userId, attemptId, itemId, rung) {
  try {
    const saved = updateAttemptResult(userId, attemptId, (result) => {
      const rungs = result.hint_rungs && typeof result.hint_rungs === "object" ? result.hint_rungs : {};
      rungs[itemId] = Math.max(Number(rungs[itemId]) || 0, Number(rung) || 0);
      result.hint_rungs = rungs;
    });
    return saved !== null;
  } catch (error) {
    logUsage(userId, "error", "practice_offer", { route: "practice offer", message: error && error.message ? String(error.message) : String(error) });
    return false;
  }
}

module.exports = { offersForTask, rememberHint };
