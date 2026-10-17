// The web route for browser errors. server.js hands requests to handleLogRoute().
//   POST /api/log/error { message, page, line } -> saves one "error / browser" row in the
//   problem log (usage-log.js). public/error-report.js sends it when a script on a page breaks.
// Each field is cut to size, and at most MAX_BROWSER_ERRORS_PER_DAY are kept per user per day
// (this computer's calendar day), so a broken page cannot flood the table. Nothing here is
// sent to the AI, and a bad request is a 400, never a server error.
const { AnalysisError } = require("./analyze");
const { logUsage, countUsageSince, MAX_BROWSER_ERRORS_PER_DAY } = require("./usage-log");
const { currentUserId } = require("./people");

const MAX_MESSAGE = 300;
const MAX_PAGE = 100;

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

// The start of today on this computer, as an ISO date (the rows' dates are ISO text).
function startOfToday(now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
}

// Saves the error unless today's limit is reached. Returns true when it was saved.
function saveBrowserError(body) {
  if (countUsageSince(currentUserId(), "error", "browser", startOfToday()) >= MAX_BROWSER_ERRORS_PER_DAY) return false;
  logUsage(currentUserId(), "error", "browser", {
    message: body.message.slice(0, MAX_MESSAGE),
    page: typeof body.page === "string" ? body.page.slice(0, MAX_PAGE) : "",
    line: Number.isFinite(body.line) ? Math.floor(body.line) : null,
  });
  return true;
}

// Returns true if the request was for this route (and has been answered).
// readBody is the body reader from server.js.
function handleLogRoute(request, response, urlPath, readBody) {
  if (request.method !== "POST" || urlPath !== "/api/log/error") return false;

  (async () => {
    try {
      let body;
      try {
        body = JSON.parse(await readBody(request));
      } catch (error) {
        if (error instanceof SyntaxError) throw new AnalysisError("That request was not valid JSON.", 400);
        throw error;
      }
      if (typeof body !== "object" || body === null || Array.isArray(body) || typeof body.message !== "string" || body.message === "") {
        throw new AnalysisError("Send { message, page, line }.", 400);
      }
      sendJson(response, 200, { ok: true, saved: saveBrowserError(body) });
    } catch (error) {
      sendJson(response, typeof error.status === "number" ? error.status : 400, { error: error.message });
    }
  })();
  return true;
}

module.exports = { handleLogRoute, startOfToday };
