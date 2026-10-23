// The warm-up web routes: GET /api/warmup and POST /api/warmup/answers.
// server.js hands these requests over. "ai" is passed in so tests can use a fake one.
const { AnalysisError } = require("./analyze");
const { getWarmup, submitWarmup } = require("./warmup-store");
const { logRouteError } = require("./usage-log");
const { currentUserId } = require("./people");

const MAX_BODY_BYTES = 20 * 1024;

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    request.setEncoding("utf8"); // a letter cut in two between pieces stays whole (see server.js)
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY_BYTES) {
        request.destroy();
        reject(new AnalysisError("That request is too big.", 413));
      }
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

// Returns true if the request was a warm-up route (and has been answered).
function handleWarmup(request, response, urlPath, ai, now = () => new Date()) {
  const isGet = request.method === "GET" && urlPath === "/api/warmup";
  const isPost = request.method === "POST" && urlPath === "/api/warmup/answers";
  if (!isGet && !isPost) return false;

  (async () => {
    try {
      if (isGet) {
        sendJson(response, 200, await getWarmup(currentUserId(), ai, now()));
      } else {
        const body = JSON.parse(await readBody(request)) ?? {}; // a body of "null" is a bad request, not a server error
        sendJson(response, 200, await submitWarmup(currentUserId(), body.id, body.answers, ai, now()));
      }
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      if (error instanceof AnalysisError) {
        sendJson(response, error.status, { error: error.message });
      } else if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: "That request was not valid JSON." });
      } else {
        console.error("Warm-up error:", error);
        sendJson(response, 500, { error: "Something went wrong with the warm-up. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handleWarmup };
