// The two web routes for the guided fix. server.js hands requests to handleGuidedFixRoute().
//   POST /api/hint    -> one rung of the hint ladder for one issue
//   POST /api/attempt -> judges the user's rewrite and saves it as a practice event
const { getHint, judgeAttempt, GuidedFixError } = require("./guided-fix");
const { savePracticeEvent } = require("./ledger-store");
const { PATTERN_IDS } = require("./patterns");
const { getProfile } = require("./profile"); // my target level sets the English of the hints
const { logRouteError } = require("./usage-log");

const USER_ID = 1; // the only user until we add login

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

function isText(value, max) {
  return typeof value === "string" && value.trim() !== "" && value.length <= max;
}

// Checks the fields both routes need. Throws a 400 error if something is wrong.
function readIssueFields(body) {
  if (!PATTERN_IDS.includes(body.pattern)) throw new GuidedFixError("Unknown pattern.", 400);
  if (!isText(body.sentence, 600)) throw new GuidedFixError("The sentence is missing or too long.", 400);
  return { pattern: body.pattern, sentence: body.sentence };
}

async function hint(body, ai) {
  const issue = readIssueFields(body);
  issue.quote = typeof body.quote === "string" ? body.quote.slice(0, 300) : "";
  issue.explanation = typeof body.explanation === "string" ? body.explanation.slice(0, 500) : "";
  issue.level = getProfile(USER_ID);
  return getHint(ai.askModel, issue, body.rung);
}

async function attempt(body, ai) {
  const { pattern, sentence } = readIssueFields(body);
  if (!isText(body.fixId, 64)) throw new GuidedFixError("fixId is missing.", 400);
  const result = await judgeAttempt(ai.askModel, { pattern, sentence, attempt: body.attempt, level: getProfile(USER_ID), userId: USER_ID });
  // The AI only labels the attempt. Code saves it as a practice event.
  savePracticeEvent(USER_ID, { pattern, sentence: body.attempt.trim(), outcome: result.outcome, sessionId: body.fixId });
  return result;
}

const ROUTES = { "/api/hint": hint, "/api/attempt": attempt };

// Returns true if the request was for one of our routes (and has been answered).
// "readBody" is the body reader from server.js. "ai" holds { askModel }.
function handleGuidedFixRoute(request, response, urlPath, readBody, ai) {
  const work = ROUTES[urlPath];
  if (request.method !== "POST" || !work) return false;

  (async () => {
    try {
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null) throw new GuidedFixError("Send a JSON object.", 400);
      sendJson(response, 200, await work(body, ai));
    } catch (error) {
      logRouteError(USER_ID, urlPath, error);
      if (error instanceof GuidedFixError) {
        sendJson(response, error.status, { error: error.message });
      } else if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: "That request was not valid JSON." });
      } else if (typeof error.status === "number") {
        sendJson(response, error.status, { error: error.message }); // e.g. "too long" from readBody
      } else {
        console.error("Unexpected error:", error);
        sendJson(response, 500, { error: "Something went wrong on the server. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handleGuidedFixRoute };
