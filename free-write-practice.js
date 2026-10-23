// The Practice offer on Free write (2026-10-23). Free write is where my real writing shows whether a thinking habit
// is gone, so when the SAME thinking move is thin in two checks in a row, the note about it offers 5 minutes of
// Practice for that move (the same practice as on Today and the Practice page).
//
// The rule is pure code, so it has tests (the AI never decides when to offer):
//   - a note about an idea has a thinking move (validate.js tidyThinking()): it is tagged "other" and kept questions,
//   - the move must be one of the Practice moves (move-practice.js PRACTICE_MOVES) and this level must have content
//     for it,
//   - the same move must be on an idea note of my PREVIOUS Free write check (the newest check saved before this one;
//     an older check with no tags has none, so no offer comes from it),
//   - the two checks are different texts (the same text again is never saved twice: server.js gives it its saved
//     result and offers nothing),
//   - one offer per move per check, on the first note (the AI's most important first) that has the move.
// Starting a practice (POST /api/freewrite/practice) re-checks the rule from the saved checks, then makes the set
// like the Practice page does (move-practice-set.js buildSet()), with my own weak sentences taken from the two
// Free write texts. Those sentences are treated as still open: the practice never rewrites a sentence of my Free write
// for me (golden rule 3), it only has me fix it myself in "Fix yours". Practice never counts as a pass and never
// changes progress, the ledger or the word bank (golden rule 1).
const mp = require("./move-practice");
const practiceStore = require("./move-practice-store");
const { AnalysisError } = require("./analyze");
const { attemptsOfSkills } = require("./ladder");
const { getAttempts } = require("./task-store");
const { getAnalysisById, getPreviousAnalysis } = require("./ledger-store");
const { buildSet, fillFixExamples } = require("./move-practice-set");
const { setResponse } = require("./move-practice-routes");
const { getProfile } = require("./profile");
const { checkDailyLimit } = require("./cost-guard");
const { logUsage } = require("./usage-log");
const { currentUserId } = require("./people");
const { squash } = require("./validate");

// The ids a Free write practice is saved under: one practice per move per check (the same way a point of a task has one).
const taskIdOf = (checkId) => "fw-" + checkId;
const pointKeyOf = (move) => "fw-" + move;

// The idea notes of one saved check with a thinking move: [{ index, move, fault, quote, questions }].
// `index` is the note's place in the check's issues (the page orders the notes by the words' place in the text).
function ideaNotes(analysis) {
  const notes = [];
  ((analysis && analysis.issues) || []).forEach((issue, index) => {
    const aboutIdea = issue && issue.pattern === "other" && Array.isArray(issue.questions) && issue.questions.length > 0;
    if (aboutIdea && typeof issue.move === "string" && issue.move !== "") {
      notes.push({ index, move: issue.move, fault: typeof issue.fault === "string" ? issue.fault : "", quote: issue.quote, questions: issue.questions });
    }
  });
  return notes;
}

// The offers of a check: [{ move, issueIndex, fault }]. analysis / previous = the saved results of this check and of
// the one before it (null when there is none); offerable(move) = the move has practice to offer.
function offerMoves(analysis, previous, offerable) {
  const before = new Set(ideaNotes(previous).map((note) => note.move));
  const offers = [];
  for (const note of ideaNotes(analysis)) {
    if (!before.has(note.move) || !offerable(note.move) || offers.some((o) => o.move === note.move)) continue;
    offers.push({ move: note.move, issueIndex: note.index, fault: note.fault });
  }
  return offers;
}

// Whether this level has practice content for the move.
function offerableFor(curriculum) {
  const data = mp.loadMovePractice(curriculum);
  return (move) => Boolean(data && data.moves && data.moves[move] && mp.PRACTICE_MOVES.includes(move));
}

// The offers of the saved check `checkId`, read from the database: { check, previous, offers }.
// The check must be mine; a text identical to the previous one gets none.
function offersForCheck(userId, checkId, curriculum) {
  const check = getAnalysisById(userId, checkId);
  if (!check) return { check: null, previous: null, offers: [] };
  const previous = getPreviousAnalysis(userId, check.id);
  if (!previous || squash(previous.text) === squash(check.text)) return { check, previous, offers: [] };
  return { check, previous, offers: offerMoves(check.result, previous.result, offerableFor(curriculum)) };
}

// Called after a fresh check was saved (never for a reused or past result): the offers the page draws, as
// [{ move, title, issueIndex }], and one "practice_offered" row for each in the problem log.
// A failure here is never allowed to break the check: it is logged and no offer is made.
function offersAfterCheck(userId, checkId, curriculum) {
  try {
    const found = offersForCheck(userId, checkId, curriculum);
    for (const offer of found.offers) logUsage(userId, "action", "practice_offered", { where: "free_write", move: offer.move, checkId });
    return found.offers.map((o) => ({ move: o.move, title: mp.MOVE_INFO[o.move] ? mp.MOVE_INFO[o.move].title : o.move, issueIndex: o.issueIndex }));
  } catch (error) {
    logUsage(userId, "error", "practice_offer", { route: "free write practice offer", message: error && error.message ? String(error.message) : String(error) });
    return [];
  }
}

// My weak sentences from the two Free write texts, in the shape of a task try (the practice set maker reads
// those): the previous check first, so the newest are looked at first. They are dated now, so the set maker
// treats them as open (never rewritten for me). item = the checklist item the set is about.
function weakTries(move, item, checks, now) {
  const tries = [];
  for (const check of checks) {
    for (const note of ideaNotes(check.result).filter((n) => n.move === move)) {
      tries.push({
        id: -1,
        taskId: "fw-" + check.id + "-" + note.index,
        skillId: item.skillId,
        topic: "",
        text: check.text,
        date: now.toISOString(),
        passed: false,
        revealed: false,
        result: { verdicts: [{ id: item.itemId, verdict: "not_yet", evidence: note.quote, fault: note.fault, questions: note.questions }] },
      });
    }
  }
  return tries;
}

// POST /api/freewrite/practice { move, checkId } -> the set, as the Practice page draws it (move-practice-routes.js
// setResponse()); the page then opens practice.html?set=<setId>. content = { curriculum }; ai = { askModel }.
async function startFromFreeWrite(body, content, ai) {
  const userId = currentUserId();
  const curriculum = content.curriculum;
  const data = mp.loadMovePractice(curriculum);
  if (!data) throw new AnalysisError("There is no practice for " + curriculum.level + " yet.", 409);
  if (!mp.PRACTICE_MOVES.includes(body.move) || !data.moves[body.move]) throw new AnalysisError("There is no practice for that move.", 400);
  const checkId = Number(body.checkId);
  if (!Number.isInteger(checkId) || checkId <= 0) throw new AnalysisError("Send the check the practice is about.", 400);

  const { check, previous, offers } = offersForCheck(userId, checkId, curriculum);
  if (!check) throw new AnalysisError("That check was not found.", 404);
  const offer = offers.find((o) => o.move === body.move);
  if (!offer) throw new AnalysisError("Practice is offered when the same kind of idea note shows in two checks in a row.", 409);

  // One practice per move per check: the set made before comes back.
  const taskId = taskIdOf(check.id);
  const pointKey = pointKeyOf(body.move);
  const earlier = practiceStore.setForPoint(userId, taskId, pointKey);
  if (earlier) return setResponse(userId, practiceStore.getSet(userId, earlier.id), curriculum);

  const attempts = getAttempts(userId);
  const item = mp.itemForMove(curriculum, attemptsOfSkills(attempts, curriculum.skills), body.move);
  if (!item) throw new AnalysisError("There is no practice for that move yet.", 409);
  const weak = weakTries(body.move, item, [previous, check], new Date());

  // When today's limit or the month's budget says no, the practice still starts, on the fixed content
  // (a practice always works), like the Practice page.
  let noAi = "";
  try {
    checkDailyLimit(userId);
  } catch (error) {
    noAi = error.message;
  }
  const built = await buildSet(ai.askModel, { move: body.move, curriculum, content: data, attempts: [...attempts, ...weak], item, fault: offer.fault, level: getProfile(userId), userId, noAi });
  const setId = practiceStore.createSet(userId, { move: body.move, skillId: built.skillId, itemId: built.itemId, taskId, pointKey, source: built.source, set: built.set });
  logUsage(userId, "action", "practice_started", { where: "free_write", checkId: check.id, skillId: built.skillId, move: body.move, setId, source: built.source, fromPoint: true, dropped: built.dropped.length });
  const row = practiceStore.getSet(userId, setId);
  return setResponse(userId, { ...row, set: fillFixExamples(row.set, weak) }, curriculum);
}

module.exports = { ideaNotes, offerMoves, offerableFor, offersForCheck, offersAfterCheck, startFromFreeWrite, taskIdOf, pointKeyOf };
