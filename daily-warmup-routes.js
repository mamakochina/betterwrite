// The web routes of the daily warm-up on the Today page (daily-warmup-store.js). server.js hands requests
// to handleDailyWarmupRoute().
//   POST /api/today/warmup/seen   -> the Today page drew the card ({ id }): logs "warmup_shown" once per warm-up
//   POST /api/today/warmup/answer -> checks one answer ({ id, n, answer }), saves it, says right or not yet
//   POST /api/today/warmup/skip   -> "Skip today" ({ id }): folds today's warm-up, it comes back tomorrow
// The warm-up itself is sent by GET /api/today (today-routes.js, the field "warmup").
// ai = { judgeAnswers, askModel }, passed in so tests can use fake ones (no real AI in any test).
const { AnalysisError } = require("./analyze");
const { answerItem, skipWarmup, markShown } = require("./daily-warmup-store");
const { logRouteError } = require("./usage-log");
const { currentUserId } = require("./people");

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

const POST_ROUTES = {
  "/api/today/warmup/seen": (body, ai, now) => markShown(currentUserId(), body, now),
  "/api/today/warmup/answer": (body, ai, now) => answerItem(currentUserId(), body, ai, now),
  "/api/today/warmup/skip": (body, ai, now) => skipWarmup(currentUserId(), body, now),
};

// Returns true if the request was for one of our routes (and has been answered). readBody is the body
// reader from server.js; now = the clock (tests move it).
function handleDailyWarmupRoute(request, response, urlPath, readBody, ai, now = () => new Date()) {
  if (request.method !== "POST" || !Object.hasOwn(POST_ROUTES, urlPath)) return false;

  (async () => {
    try {
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null || Array.isArray(body)) throw new AnalysisError("Send a JSON object.", 400);
      sendJson(response, 200, await POST_ROUTES[urlPath](body, ai, now()));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: "That request was not valid JSON." });
      } else if (typeof error.status === "number") {
        sendJson(response, error.status, { error: error.message }); // AnalysisError, or "too big" from readBody
      } else {
        console.error("Unexpected error:", error);
        sendJson(response, 500, { error: "Something went wrong on the server. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handleDailyWarmupRoute };
