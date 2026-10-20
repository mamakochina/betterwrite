// The reasoning ledger: pure counting of thinking faults (REASONING-PLAN.md, section 6).
// The AI tags a not-yet idea item with a fault; code saves it (reasoning-store.js) and counts here.
// The AI never decides what the counts mean (golden rule 1).
const { faultById } = require("./reasoning");

// A fault offers a "thinking fix" when it was found in this many DIFFERENT tasks.
const THINKING_FIX_MIN_TASKS = 3;

// Which faults one task check adds. result = the task check's answer; skill = the skill checked;
// earlier = the rows already saved for this task ({ itemId, fault }). One session per task: the same
// fault on the same item is saved once, even if I did not fix it in the next try.
// Returns a list of { itemId, move, fault, quote }.
function pickTaskFaults(result, skill, earlier = []) {
  const picked = [];
  for (const v of result.verdicts || []) {
    if (v.verdict !== "not_yet" || !v.fault) continue;
    const fault = faultById(v.fault);
    if (!fault) continue;
    const item = (skill.checklist || []).find((c) => c.id === v.id);
    if (!item) continue;
    const same = (e) => e.itemId === v.id && e.fault === v.fault;
    if (earlier.some(same) || picked.some(same)) continue;
    picked.push({ itemId: v.id, move: item.move || fault.move, fault: v.fault, quote: typeof v.evidence === "string" ? v.evidence : "" });
  }
  return picked;
}

// events = rows with { fault, move, taskId }. Returns { fault id: number of events }.
function countByFault(events) {
  const counts = {};
  for (const e of events) counts[e.fault] = (counts[e.fault] || 0) + 1;
  return counts;
}

function countByMove(events) {
  const counts = {};
  for (const e of events) counts[e.move] = (counts[e.move] || 0) + 1;
  return counts;
}

// The fault to offer a thinking fix for: found in THINKING_FIX_MIN_TASKS or more different tasks,
// the most events first (then the most tasks, then the fault's id). Returns
// { fault, move, events, tasks } or null.
function thinkingFixOffer(events) {
  const found = {};
  for (const e of events) {
    const f = (found[e.fault] = found[e.fault] || { fault: e.fault, move: e.move, events: 0, tasks: new Set() });
    f.events++;
    f.tasks.add(e.taskId);
  }
  const ready = Object.values(found)
    .filter((f) => f.tasks.size >= THINKING_FIX_MIN_TASKS)
    .map((f) => ({ fault: f.fault, move: f.move, events: f.events, tasks: f.tasks.size }));
  ready.sort((a, b) => b.events - a.events || b.tasks - a.tasks || (a.fault < b.fault ? -1 : 1));
  return ready[0] || null;
}

module.exports = { THINKING_FIX_MIN_TASKS, pickTaskFaults, countByFault, countByMove, thinkingFixOffer };
