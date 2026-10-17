// The web routes for lessons and the quiz ladder. server.js hands requests to handlePracticeRoute().
//   GET  /api/lessons  -> the lessons and quiz questions (no answers)
//   POST /api/practice -> grades one answer and saves it as a practice event
const { publicLessons, gradeAnswer, PracticeError } = require("./practice");
const { savePracticeEvent } = require("./ledger-store");
const { getProfile } = require("./profile"); // my target level sets the English of the feedback
const { logRouteError } = require("./usage-log");
const { currentUserId } = require("./people");


function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

async function practice(body, ai) {
  if (typeof body.quizId !== "string" || body.quizId.trim() === "" || body.quizId.length > 64) {
    throw new PracticeError("quizId is missing.", 400);
  }
  const result = await gradeAnswer(body, ai.askModel, getProfile(currentUserId()), currentUserId());
  // The AI (for "own") only labels the sentence. Code saves it as a practice event.
  // One quizId = one run through the ladder = one session for the ledger.
  savePracticeEvent(currentUserId(), {
    pattern: body.pattern,
    sentence: result.sentence,
    outcome: result.outcome,
    sessionId: "quiz-" + body.quizId,
  });
  return { outcome: result.outcome, feedback: result.feedback, expected: result.expected };
}

// Returns true if the request was for one of our routes (and has been answered).
// "readBody" is the body reader from server.js. "ai" holds { askModel }.
function handlePracticeRoute(request, response, urlPath, readBody, ai) {
  const isGet = request.method === "GET" && urlPath === "/api/lessons";
  const isPost = request.method === "POST" && urlPath === "/api/practice";
  if (!isGet && !isPost) return false;

  (async () => {
    try {
      if (isGet) {
        sendJson(response, 200, publicLessons());
        return;
      }
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null) throw new PracticeError("Send a JSON object.", 400);
      sendJson(response, 200, await practice(body, ai));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      if (typeof error.status === "number") {
        sendJson(response, error.status, { error: error.message });
      } else if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: "That request was not valid JSON." });
      } else {
        console.error("Unexpected error:", error);
        sendJson(response, 500, { error: "Something went wrong on the server. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handlePracticeRoute };
