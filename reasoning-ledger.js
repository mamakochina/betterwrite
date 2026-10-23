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

// Which thinking tags one Free write check adds (tidyThinking() in validate.js has already tidied them).
// A note about an idea (tagged "other", with questions) that has a move, and the target feedback when it has a
// move and the words it points at. Returns a list of { itemId, move, fault, quote } ("fault" may be empty: some
// moves have no fault tag). Free write has no tries, so the same rule as for the ledger's free-writing mistakes
// applies instead: `alreadySaved(move, fault, quote)` says whether these exact words were already saved with the
// same tags by an earlier check, and then nothing is added (checking an unfixed text again, or the same sentence in a
// slightly edited text, is not new writing). The same tags on the same words twice in one check are added once.
function pickFreeWriteThinking(analysis, alreadySaved = () => false) {
  const candidates = [];
  (analysis.issues || []).forEach((issue, i) => {
    const aboutIdea = issue.pattern === "other" && Array.isArray(issue.questions) && issue.questions.length > 0;
    if (aboutIdea && issue.move) candidates.push({ itemId: "note-" + (i + 1), move: issue.move, fault: issue.fault || "", quote: issue.quote || "" });
  });
  if (analysis.target_move && analysis.target_quote) {
    candidates.push({ itemId: "target", move: analysis.target_move, fault: analysis.target_fault || "", quote: analysis.target_quote });
  }
  const picked = [];
  for (const c of candidates) {
    if (c.quote === "" || alreadySaved(c.move, c.fault, c.quote)) continue;
    if (picked.some((p) => p.move === c.move && p.fault === c.fault && p.quote === c.quote)) continue;
    picked.push(c);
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
    if (!e.fault) continue; // a move with no fault tag (Free write) is not a fault to offer a fix for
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

module.exports = { THINKING_FIX_MIN_TASKS, pickTaskFaults, pickFreeWriteThinking, countByFault, countByMove, thinkingFixOffer };
