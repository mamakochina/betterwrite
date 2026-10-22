// The web routes for the browser. server.js hands requests to handleLogRoute().
//   POST /api/log/error { message, page, line } -> saves one "error / browser" row in the
//   problem log (usage-log.js). public/error-report.js sends it when a script on a page breaks.
//   POST /api/log/help { taskId, itemId, what } -> saves one "action / help_opened" row: which help I
//   opened on a point of "What to fix" (an example, the right words, the "Ask yourself" questions),
//   so it is known which help is used (COACHING-CHECK S6 and S16). Hints and "I don't understand"
//   log their own row from their routes. The skill comes from the task, never from the browser.
// Each field is cut to size, and at most MAX_BROWSER_ERRORS_PER_DAY are kept per user per day
// (this computer's calendar day), so a broken page cannot flood the table. Nothing here is
// sent to the AI, and a bad request is a 400, never a server error.
const { AnalysisError } = require("./analyze");
const { logUsage, countUsageSince, MAX_BROWSER_ERRORS_PER_DAY } = require("./usage-log");
const { getAttempts } = require("./task-store");
const { currentUserId } = require("./people");

const MAX_HELP_ROWS_PER_DAY = 500; // so a broken page cannot flood the table
const HELP_KINDS = ["example", "right_words", "ask_yourself", "words"];
const MAX_ID = 100;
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

// Saves which help I opened, unless today's limit is reached. Returns true when it was saved.
function saveHelpOpened(body) {
  if (!HELP_KINDS.includes(body.what)) throw new AnalysisError("Unknown help.", 400);
  if (typeof body.taskId !== "string" || body.taskId === "" || body.taskId.length > MAX_ID) throw new AnalysisError("Send the task.", 400);
  if (typeof body.itemId !== "string" || body.itemId === "" || body.itemId.length > MAX_ID) throw new AnalysisError("Send the point.", 400);
  const userId = currentUserId();
  const last = getAttempts(userId).filter((a) => a.taskId === body.taskId).pop();
  if (!last) throw new AnalysisError("Unknown task.", 400);
  if (countUsageSince(userId, "action", "help_opened", startOfToday()) >= MAX_HELP_ROWS_PER_DAY) return false;
  logUsage(userId, "action", "help_opened", { skillId: last.skillId, taskId: body.taskId, itemId: body.itemId, what: body.what });
  return true;
}

// Returns true if the request was for one of these routes (and has been answered).
// readBody is the body reader from server.js.
function handleLogRoute(request, response, urlPath, readBody) {
  if (request.method !== "POST" || (urlPath !== "/api/log/error" && urlPath !== "/api/log/help")) return false;

  (async () => {
    try {
      let body;
      try {
        body = JSON.parse(await readBody(request));
      } catch (error) {
        if (error instanceof SyntaxError) throw new AnalysisError("That request was not valid JSON.", 400);
        throw error;
      }
      if (urlPath === "/api/log/help") {
        if (typeof body !== "object" || body === null || Array.isArray(body)) throw new AnalysisError("Send { taskId, itemId, what }.", 400);
        sendJson(response, 200, { ok: true, saved: saveHelpOpened(body) });
        return;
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
