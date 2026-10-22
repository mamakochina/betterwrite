// The web routes for the placement check and the C1 level check. server.js hands requests to
// handleLevelRoute().
//   GET  /api/placement        -> the placement page: its 3 topics, or what it found (no AI)
//   POST /api/placement/check  -> checks my placement paragraph with the strong model, once
//   POST /api/placement/skip   -> no placement: I start at skill 1 (no AI)
//   GET  /api/level-check      -> the question for a new level check, and my last band (no AI)
//   POST /api/level-check      -> judges my essay on the whole C1 level with the strong model
// Code decides what a result means: which skills count as one pass (placement.js), and the band
// only goes to the progress page. Neither check ever changes my target.
const crypto = require("node:crypto");
const { AnalysisError } = require("./analyze");
const { getLadder, attemptsOfSkills } = require("./ladder");
const { placementPage, placementAttempts, canTakePlacement, shownSkills } = require("./placement");
const { nextQuestion, levelTask } = require("./level-check");
const { getPlacement, savePlacement, saveLevelCheck, getLevelChecks } = require("./level-store");
const { saveAttempt, getAttempts } = require("./task-store");
const { saveFreeWritingMistakes } = require("./ledger-store");
const { checkDailyLimit } = require("./cost-guard");
const { squash } = require("./validate");
const { logUsage, logRouteError } = require("./usage-log");
const { summarisePlacement, summariseLevelCheck } = require("./check-summary");
const { currentUserId } = require("./people");


function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

// My tries on THIS level's skills (tries of another level are ignored: each level has its own ladder).
function levelAttempts(curriculum) {
  return attemptsOfSkills(getAttempts(currentUserId()), curriculum.skills);
}

// Placement is only for a fresh start: once, before any task was checked.
function checkPlacementOpen(curriculum) {
  if (!canTakePlacement(getPlacement(currentUserId()), levelAttempts(curriculum))) {
    throw new AnalysisError("The placement check is only for a fresh start, and you have already started.", 409);
  }
}

// POST /api/placement/check { topic, text } -> the placement page with what it found, plus wordNote.
async function placementCheck(body, curriculum, ai) {
  checkPlacementOpen(curriculum);
  if (!curriculum.placement.topics.includes(body.topic)) throw new AnalysisError("Choose one of the three topics.", 400);
  checkDailyLimit(currentUserId());

  // The AI judges; checkPlacement() refuses empty or far too long text without calling it.
  const started = Date.now();
  const checked = await ai.checkPlacement({ curriculum, topic: body.topic, text: body.text, userId: currentUserId() });
  const ms = Date.now() - started;

  // Saved in this order: the placement row first, so a second request can never add passes again.
  const id = crypto.randomUUID();
  const date = new Date().toISOString();
  savePlacement(currentUserId(), { status: "done", topic: body.topic, text: body.text, result: checked.result, date });
  for (const attempt of placementAttempts(curriculum, checked.result, { taskId: id, topic: body.topic, text: body.text, date })) {
    saveAttempt(currentUserId(), attempt);
  }
  logUsage(currentUserId(), "check", "placement", summarisePlacement({
    result: checked.result,
    skillsFound: shownSkills(curriculum, checked.result).length,
    text: body.text,
    ms,
  }));
  try {
    saveFreeWritingMistakes(currentUserId(), "placement-" + id, checked.result.mistakes);
  } catch (error) {
    // The placement worked and is saved, so still show it even if the ledger failed.
    console.error("Could not save ledger events for the placement:", error);
  }
  return { ...placementPage(curriculum, getPlacement(currentUserId()), levelAttempts(curriculum)), wordNote: checked.wordNote };
}

// POST /api/placement/skip {} -> the placement page (status "skipped").
function placementSkip(body, curriculum) {
  checkPlacementOpen(curriculum);
  savePlacement(currentUserId(), { status: "skipped" });
  return placementPage(curriculum, getPlacement(currentUserId()), levelAttempts(curriculum));
}

// My level checks on THIS level's questions (a check on another level's question is not one of these).
function levelChecksOf(curriculum) {
  return getLevelChecks(currentUserId()).filter((c) => curriculum.levelCheck.questions.includes(c.question));
}

// The level check page: the question for a new check, its task text and limits, whether the
// ladder is done (then the Today page offers the check too), and my newest check, or null.
function levelPage(curriculum) {
  const checks = levelChecksOf(curriculum);
  const question = nextQuestion(curriculum.levelCheck.questions, checks);
  const last = checks[checks.length - 1];
  return {
    level: curriculum.level, // "C1" or "B2": the page says it
    question,
    task: levelTask(curriculum, question),
    words: curriculum.levelCheck.words,
    ladderDone: getLadder(curriculum.skills, levelAttempts(curriculum)).ladderDone,
    last: last ? { question: last.question, band: last.band, date: last.date } : null,
  };
}

// POST /api/level-check { question, text } -> { question, text, result, wordNote, reused? }
async function levelCheck(body, curriculum, ai) {
  if (!curriculum.levelCheck.questions.includes(body.question)) throw new AnalysisError("Unknown question. Reload the page.", 400);

  // Same text as my newest check (spaces and line breaks aside): show that result again.
  // No AI call, and nothing new is saved.
  const checks = levelChecksOf(curriculum);
  const last = checks[checks.length - 1];
  if (last && typeof body.text === "string" && squash(body.text) === squash(last.text)) {
    logUsage(currentUserId(), "action", "reused", { where: "level_check" });
    return { question: last.question, text: last.text, result: last.result, wordNote: null, reused: true };
  }

  checkDailyLimit(currentUserId());
  // The AI judges; checkLevel() refuses empty or far too long text without calling it.
  const started = Date.now();
  const checked = await ai.checkLevel({ curriculum, question: body.question, text: body.text, userId: currentUserId() });
  const ms = Date.now() - started;
  saveLevelCheck(currentUserId(), { question: body.question, text: body.text, result: checked.result });
  logUsage(currentUserId(), "check", "level_check", summariseLevelCheck({ result: checked.result, text: body.text, ms }));
  return { question: body.question, text: body.text, result: checked.result, wordNote: checked.wordNote };
}

const POST_ROUTES = {
  "/api/placement/check": placementCheck,
  "/api/placement/skip": placementSkip,
  "/api/level-check": levelCheck,
};

const GET_ROUTES = {
  "/api/placement": (curriculum) => placementPage(curriculum, getPlacement(currentUserId()), levelAttempts(curriculum)),
  "/api/level-check": levelPage,
};

// Returns true if the request was for one of our routes (and has been answered).
// readBody is the body reader from server.js; content = { curriculum, ... } (from curriculum.js);
// ai holds { checkPlacement, checkLevel }.
function handleLevelRoute(request, response, urlPath, readBody, content, ai) {
  const { curriculum } = content;
  const isGet = request.method === "GET" && GET_ROUTES[urlPath] !== undefined;
  const isPost = request.method === "POST" && POST_ROUTES[urlPath] !== undefined;
  if (!isGet && !isPost) return false;

  (async () => {
    try {
      if (isGet) {
        sendJson(response, 200, GET_ROUTES[urlPath](curriculum));
        return;
      }
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null) throw new AnalysisError("Send a JSON object.", 400);
      sendJson(response, 200, await POST_ROUTES[urlPath](body, curriculum, ai));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: "That request was not valid JSON." });
      } else if (typeof error.status === "number") {
        sendJson(response, error.status, { error: error.message }); // AnalysisError, or "too long" from readBody
      } else {
        console.error("Unexpected error:", error);
        sendJson(response, 500, { error: "Something went wrong on the server. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handleLevelRoute };
