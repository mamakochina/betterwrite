// The web routes of the daily to-do on Today (todo-store.js; the rules are in todo.js). server.js hands requests
// to handleTodoRoute().
//   GET  /api/todo            -> today's to-do: made on the first visit of the day, then kept; the ticks are worked
//                                out again on every call. The Today page also gets it with GET /api/today ("todo").
//   POST /api/todo/not-today  -> { key, back? }: an extra ("If you have time") waits for another day, or comes
//                                back (back: true); answers with the to-do again
//   POST /api/todo/opened     -> { key }: I opened a line (logged only)
// No AI, no cost.
const { AnalysisError } = require("./analyze");
const { todoFor, setNotToday, markOpened, TODO_ON } = require("./todo-store");
const { logRouteError } = require("./usage-log");
const { currentUserId } = require("./people");

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

const POST_ROUTES = {
  "/api/todo/not-today": (body, content, now) => setNotToday(currentUserId(), content, body, now),
  "/api/todo/opened": (body, content, now) => markOpened(currentUserId(), content, body, now),
};

// Returns true if the request was for one of our routes (and has been answered). readBody is the body reader from
// server.js; content = the curriculum and word lists of my level; now = the clock (tests move it).
function handleTodoRoute(request, response, urlPath, readBody, content, now = () => new Date()) {
  const isGet = request.method === "GET" && urlPath === "/api/todo";
  const isPost = request.method === "POST" && Object.hasOwn(POST_ROUTES, urlPath);
  if (!isGet && !isPost) return false;

  (async () => {
    try {
      if (isGet) {
        sendJson(response, 200, TODO_ON ? todoFor(currentUserId(), content, now()) : null);
        return;
      }
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null || Array.isArray(body)) throw new AnalysisError("Send a JSON object.", 400);
      sendJson(response, 200, POST_ROUTES[urlPath](body, content, now()));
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

module.exports = { handleTodoRoute };
