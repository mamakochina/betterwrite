// The web routes for Practice (the thinking moves; the page is practice.html). server.js hands requests
// to handleMovesRoute().
//   GET  /api/moves                 -> the Practice page: the practice "Made for you", the other moves
//                                      (Practising or Ready), my past practice
//   GET  /api/moves/set?id=&seen=   -> one set as the page draws it now (the run is rebuilt from my answers)
//   POST /api/moves/start           -> { move } from the Practice page, or { move, taskId, key } from a stuck
//                                      point (a coach point of "Fix it together", or an item of the "What to
//                                      fix" list of a skill without the coach: move-practice-offer.js): makes a
//                                      tailored set (ONE task-model call, fixed content when it fails) and
//                                      returns it. A point starts its practice once.
//   POST /api/moves/answer          -> { setId, choice } (Spot it and the easier item) or { setId, answer }
//                                      (Finish it, Fix yours, Write it: the small model judges it)
// The rules (when to offer, the steps, when I am Ready) are move-practice.js; the AI work is
// move-practice-set.js and move-practice-judge.js. Practice never counts as a pass and never changes
// progress, the ledger or the word bank: the only thing it touches outside its own tables is the coach's
// note on the point it came from (the offer is not made twice, and a Ready run starts the point's stuck
// counters again).
const { AnalysisError } = require("./analyze");
const { attemptsOfSkills, isIdeaItem } = require("./ladder");
const { getAttempts, updateAttemptResult } = require("./task-store");
const { getProfile } = require("./profile");
const { checkDailyLimit } = require("./cost-guard");
const { logUsage, logRouteError } = require("./usage-log");
const { currentUserId } = require("./people");
const { coachModeFor, taskState } = require("./today");
const mp = require("./move-practice");
const practiceStore = require("./move-practice-store");
const { offersForTask } = require("./move-practice-offer");
const { buildSet, openTaskIds, fillFixExamples } = require("./move-practice-set");
const { judgeAnswer } = require("./move-practice-judge");
const { practicePoint, changePractice, rememberPractice, finishPractice } = require("./coach");

const MINUTES = 5; // "About 5 minutes"
const MAX_PAST = 8; // finished sets listed under "Your past practice"

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

// "22 Oct": the date a practice ended, in my own calendar.
const dateLabel = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

// The checklist item a set is about (its text is what the judge uses), or an error.
function checklistItemOf(curriculum, skillId, itemId) {
  const skill = curriculum.skills.find((s) => s.id === skillId);
  const item = skill ? skill.checklist.find((i) => i.id === itemId) : null;
  if (!item) throw new AnalysisError("This practice is about a skill that is not on your ladder. Go back to Practice.", 409);
  return item;
}

// ---- The Practice page ----

// One move as a row of the page: its title, where it stands, one plain line and what the button does.
function moveRow(move, { sets, statuses, best }) {
  const started = sets.find((s) => s.move === move && s.status === "started") || null;
  const ready = sets.find((s) => s.move === move && s.status === "ready") || null;
  const row = best[move];
  const status = statuses[move];
  const line = ready
    ? "You did this right on " + dateLabel(ready.finishedAt || ready.createdAt) + "."
    : row && row.stopped > 0
      ? mp.stoppedLine(row)
      : "Nothing has stopped you here yet.";
  return {
    move,
    title: mp.MOVE_INFO[move].title,
    status,
    line,
    setId: started ? started.id : null,
    action: started ? "carry_on" : "start",
    label: started ? "Carry on" : status === "ready" ? "Practise again" : "Start the practice",
  };
}

// GET /api/moves
function home(content) {
  const userId = currentUserId();
  const curriculum = content.curriculum;
  if (!mp.loadMovePractice(curriculum)) return { available: false, level: curriculum.level, minutes: MINUTES, madeForYou: null, moves: [], past: [], current: null };
  const attempts = attemptsOfSkills(getAttempts(userId), curriculum.skills);
  // Sets of this level only (a set of another level's skills is not shown here).
  const sets = practiceStore.listSets(userId).filter((s) => curriculum.skills.some((skill) => skill.id === s.skillId));
  const shared = { sets, statuses: mp.moveStatuses(sets), best: mp.bestRows(mp.stoppedRows(curriculum, attempts)) };
  const made = mp.madeForYou(curriculum, attempts);
  const past = sets
    .filter((s) => s.status !== "started")
    .slice(0, MAX_PAST)
    .map((s) => {
      const saved = loadSet(userId, s.id);
      const run = mp.replay({ ...saved.set, move: s.move }, practiceStore.getAnswers(userId, s.id));
      return { setId: s.id, move: s.move, title: mp.MOVE_INFO[s.move].title, date: dateLabel(s.finishedAt || s.createdAt), rights: run.rights, ready: s.status === "ready" };
    });
  const current = sets.find((s) => s.status === "started");
  return {
    available: true,
    level: curriculum.level,
    minutes: MINUTES,
    madeForYou: made ? { ...moveRow(made.move, shared), line: made.line, skill: made.skillId } : null,
    moves: mp.movesFor(curriculum).filter((move) => !made || move !== made.move).map((move) => moveRow(move, shared)),
    past,
    current: current ? { setId: current.id, move: current.move, title: mp.MOVE_INFO[current.move].title } : null,
  };
}

// ---- One set ----

// One of my sets, or null; a Fix yours item saved without my example gets it back from my tries.
function loadSet(userId, id) {
  const row = practiceStore.getSet(userId, id);
  return row ? { ...row, set: fillFixExamples(row.set, getAttempts(userId)) } : null;
}

// What the page needs to draw a set now: the view of the run (no answers in it), and
//   last   my last answer on the item on screen when it was a not-yet (a second try at the same item),
//   proof  my three right answers, once I am Ready,
//   from   the task this practice came from, while that task is still open (the way back to it), or
//          { freeWrite: true } when it came from a Free write note (the way back is Free write).
function setResponse(userId, row, curriculum, seen = false) {
  const set = { ...row.set, move: row.move, source: row.source };
  const answers = practiceStore.getAnswers(userId, row.id);
  const run = answers.length > 0 || seen ? mp.replay(set, answers) : mp.emptyRun();
  const newest = answers[answers.length - 1];
  const last = !run.ended && run.wrong > 0 && newest && !newest.correct ? { answer: newest.answer, line: newest.line, question: newest.question } : null;
  const proof = [];
  if (run.ready) {
    for (const step of mp.WRITING_STEPS) {
      const right = answers.find((a) => a.step === step && !a.easier && a.correct);
      if (right) proof.push({ step: mp.STEP_NAMES[step], text: right.answer });
    }
  }
  let from = null;
  if (row.taskId && String(row.taskId).startsWith("fw-")) {
    from = { freeWrite: true }; // from a Free write note (free-write-practice.js): the way back is Free write
  } else if (row.taskId) {
    const attempts = getAttempts(userId);
    const tries = attempts.filter((a) => a.taskId === row.taskId);
    if (tries.length > 0 && openTaskIds(attempts).has(row.taskId)) from = { taskId: row.taskId, topic: tries[tries.length - 1].topic };
  }
  return { setId: row.id, move: row.move, title: mp.MOVE_INFO[row.move].title, status: mp.setStatus(run), source: row.source, view: mp.runView(set, run), last, proof, from };
}

// GET /api/moves/set?id=
function showSet(query, content) {
  const userId = currentUserId();
  const row = loadSet(userId, query.get("id"));
  if (!row) throw new AnalysisError("That practice is not here. Go back to Practice.", 404);
  return setResponse(userId, row, content.curriculum, query.get("seen") === "1");
}

// POST /api/moves/start { move, taskId?, key? }
async function start(body, content, ai) {
  const userId = currentUserId();
  const curriculum = content.curriculum;
  const data = mp.loadMovePractice(curriculum);
  if (!data) throw new AnalysisError("There is no practice for " + curriculum.level + " yet.", 409);
  if (!mp.movesFor(curriculum).includes(body.move)) throw new AnalysisError("There is no practice for that move.", 400);
  const attempts = getAttempts(userId);
  let item;
  let fault = "";
  let taskId = null;
  let pointKey = null;
  let lastTry = null;
  let coachPath = false; // the point is one of "Fix it together": the coach remembers the practice

  if (body.taskId !== undefined || body.key !== undefined) {
    // From a stuck point of a task: the point must be there, on this move, and stuck. A point starts its
    // practice once (the set made before comes back).
    if (typeof body.taskId !== "string" || typeof body.key !== "string") throw new AnalysisError("Send the task and the point.", 400);
    const tries = attempts.filter((a) => a.taskId === body.taskId);
    if (tries.length === 0) throw new AnalysisError("Unknown task. Go back to Today.", 400);
    lastTry = tries[tries.length - 1];
    const skill = curriculum.skills.find((s) => s.id === lastTry.skillId);
    if (!skill) throw new AnalysisError("Practice from a point is not on for this skill.", 409);
    if (coachModeFor(skill.id)) {
      // A point of "Fix it together": the coach says when it is stuck (coach.js).
      coachPath = true;
      const found = practicePoint(skill, curriculum, lastTry.result || {}, body.key);
      if (!found || found.point.move !== body.move) throw new AnalysisError("That point has no practice.", 400);
      const earlier = practiceStore.setForPoint(userId, body.taskId, body.key);
      if (earlier) return setResponse(userId, loadSet(userId, earlier.id), curriculum);
      if (!mp.shouldOffer({ move: body.move, stuck: found.stuck, practice: found.practice })) throw new AnalysisError("Practice is offered when you are stuck on a point.", 409);
      item = { skillId: skill.id, itemId: body.key.slice(2) };
      fault = found.point.fault || "";
    } else {
      // An item of the "What to fix" list of a skill without the coach (every B2 skill, and the C1 skills
      // outside the pilots): still not yet on the 2nd try, or after hint 2 (move-practice.js outsideOffers()).
      const checklistItem = skill.checklist.find((i) => "c-" + i.id === body.key);
      if (!checklistItem || !mp.PRACTICE_MOVES.includes(checklistItem.move) || checklistItem.move !== body.move || !isIdeaItem(skill, checklistItem.id)) {
        throw new AnalysisError("That point has no practice.", 400);
      }
      const earlier = practiceStore.setForPoint(userId, body.taskId, body.key);
      if (earlier) return setResponse(userId, loadSet(userId, earlier.id), curriculum);
      if (taskState(attempts, body.taskId).triesLeft === 0) throw new AnalysisError("This task is over. Start the practice from the Practice page.", 409);
      const offer = offersForTask({ userId, curriculum, attempts, taskId: body.taskId }).find((o) => o.key === body.key);
      if (!offer || offer.state !== "offer") throw new AnalysisError("Practice is offered when you are stuck on a point.", 409);
      item = { skillId: skill.id, itemId: checklistItem.id };
      const verdict = ((lastTry.result && lastTry.result.verdicts) || []).find((v) => v && v.id === checklistItem.id);
      fault = verdict && typeof verdict.fault === "string" ? verdict.fault : "";
    }
    taskId = body.taskId;
    pointKey = body.key;
  } else {
    // From the Practice page: the item that stopped most of my tries on this move.
    item = mp.itemForMove(curriculum, attemptsOfSkills(attempts, curriculum.skills), body.move);
    if (!item) throw new AnalysisError("There is no practice for that move yet.", 409);
  }

  // When today's limit or the month's budget says no, the practice still starts, on the fixed content
  // (it needs no AI): "a practice always works".
  let noAi = "";
  try {
    checkDailyLimit(userId);
  } catch (error) {
    noAi = error.message;
  }
  const built = await buildSet(ai.askModel, { move: body.move, curriculum, content: data, attempts, item, fault, openTaskId: taskId, level: getProfile(userId), userId, noAi });
  const setId = practiceStore.createSet(userId, { move: body.move, skillId: built.skillId, itemId: built.itemId, taskId, pointKey, source: built.source, set: built.set });
  if (coachPath) updateAttemptResult(userId, lastTry.id, (result) => changePractice(result, pointKey, (state) => rememberPractice(state, setId)));
  logUsage(userId, "action", "practice_started", { skillId: built.skillId, taskId: taskId || undefined, move: body.move, setId, source: built.source, fromPoint: pointKey !== null, dropped: built.dropped.length });
  return setResponse(userId, loadSet(userId, setId), curriculum);
}

// POST /api/moves/answer { setId, choice | answer }
async function answer(body, content, ai) {
  const userId = currentUserId();
  const curriculum = content.curriculum;
  const row = loadSet(userId, body.setId);
  if (!row) throw new AnalysisError("That practice is not here. Go back to Practice.", 404);
  const set = { ...row.set, move: row.move, source: row.source };
  const answers = practiceStore.getAnswers(userId, row.id);
  const run = mp.replay(set, answers);
  if (run.ended) throw new AnalysisError("This practice is over. Go back to Practice.", 409);
  const cur = mp.currentOf(set, run);
  if (!cur) throw new AnalysisError("Read the examples first, then press Next.", 409);

  let saved;
  let result;
  if (cur.kind === "spot") {
    // Spot it and the easier item: a choice, checked by code.
    const picked = mp.spotResult(cur.item, Number.isInteger(body.choice) ? body.choice : -1, row.move);
    if (!picked) throw new AnalysisError("Pick one of the three.", 400);
    saved = { step: cur.step, itemIndex: cur.index, easier: cur.easier, answer: String(body.choice), verdict: picked.correct ? "right" : "wrong", line: picked.line, question: "" };
    result = { kind: "choice", correct: picked.correct, rightIndex: picked.rightIndex, line: picked.line };
  } else {
    // Finish it, Fix yours, Write it: my sentence, judged by the practice judge (the small model).
    const text = typeof body.answer === "string" ? body.answer : "";
    if (text.trim() === "") throw new AnalysisError("Write a few words first.", 400);
    const item = checklistItemOf(curriculum, row.skillId, row.itemId);
    const given =
      cur.kind === "fix"
        ? { sentence: cur.item.sentence, before: cur.item.example }
        : { point: cur.item.point, example: cur.item.example, frame: cur.kind === "finish" ? mp.MOVE_INFO[row.move].frame : "" };
    checkDailyLimit(userId);
    const judged = await judgeAnswer(ai.askModel, { move: row.move, itemText: item.text, step: cur.kind, given, answer: text, level: getProfile(userId), curriculum, askedBefore: run.wrong, userId, skillId: row.skillId });
    result = { kind: "sentence", verdict: judged.verdict, line: judged.line, question: judged.question, counts: judged.counts };
    // A sentence that is too short, or my own sentence unchanged, is a nudge: it is not saved and not a try.
    if (!judged.counts) return { result, ...setResponse(userId, row, curriculum, true) };
    saved = { step: cur.step, itemIndex: cur.index, easier: false, answer: text.trim(), verdict: judged.verdict === "right" ? "right" : "wrong", line: judged.line, question: judged.question };
  }

  practiceStore.saveAnswer(userId, row.id, saved);
  const after = mp.replay(set, [...answers, { correct: saved.verdict === "right" }]);
  const status = mp.setStatus(after);
  if (status !== row.status) {
    practiceStore.saveStatus(userId, row.id, status);
    logUsage(userId, "action", status === "ready" ? "practice_ready" : "practice_ended", { skillId: row.skillId, taskId: row.taskId || undefined, move: row.move, setId: row.id, items: after.items, rights: after.rights });
  }
  // Ready after a stuck point: back in the task the point's stuck counters start again, with one coach line.
  if (status === "ready" && row.taskId && row.pointKey) {
    const tries = getAttempts(userId).filter((a) => a.taskId === row.taskId);
    const lastTry = tries[tries.length - 1];
    if (lastTry && lastTry.result) updateAttemptResult(userId, lastTry.id, (r) => changePractice(r, row.pointKey, finishPractice));
  }
  return { result, ...setResponse(userId, loadSet(userId, row.id), curriculum, true) };
}

// Returns true if the request was for one of our routes (and has been answered).
// content = { curriculum, ... } of this profile's level.
function handleMovesRoute(request, response, urlPath, readBody, content, ai) {
  const isGet = request.method === "GET" && (urlPath === "/api/moves" || urlPath === "/api/moves/set");
  const isPost = request.method === "POST" && (urlPath === "/api/moves/start" || urlPath === "/api/moves/answer");
  if (!isGet && !isPost) return false;

  (async () => {
    try {
      if (isGet) {
        const query = new URL(request.url, "http://localhost").searchParams;
        sendJson(response, 200, urlPath === "/api/moves" ? home(content) : showSet(query, content));
        return;
      }
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null) throw new AnalysisError("Send a JSON object.", 400);
      sendJson(response, 200, urlPath === "/api/moves/start" ? await start(body, content, ai) : await answer(body, content, ai));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: "That request was not valid JSON." });
      } else if (typeof error.status === "number") {
        sendJson(response, error.status, { error: error.message });
      } else {
        console.error("Unexpected error:", error);
        sendJson(response, 500, { error: "Something went wrong on the server. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handleMovesRoute, home, setResponse };
