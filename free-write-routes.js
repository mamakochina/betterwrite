// The web routes for "Before you write" on the Free write page. server.js hands requests to
// handleFreeWriteRoute().
//   GET  /api/freewrite        -> today's topic, the level's paragraph plan and my mission for this text
//                                 (a skill, a habit and a phrase; no AI)
//   POST /api/freewrite/topic  -> { current } gives the next topic; { own } checks my own topic (no AI)
//   POST /api/freewrite/ideas  -> { topic } gives a question, 3 ideas and how to use my newest
//                                 ladder skills on this topic (one small-model call the first
//                                 time for each topic, then saved)
//   POST /api/freewrite/plan-check -> { text } checks my draft against the paragraph plan: for
//                                 each step done, thin or missing, with a note (one small-model
//                                 call; the same text as my last plan check: saved result)
//   POST /api/freewrite/practice -> { move, checkId } starts the 5-minute Practice for a thinking move that is thin in
//                                 two Free write checks in a row (free-write-practice.js); returns the set, the page
//                                 then opens practice.html?set=<setId>
//   GET  /api/freewrite/history      -> my past Free write checks, newest first (no AI)
//   GET  /api/freewrite/history/<id> -> one past check: its text and its saved result (no AI)
// "Words for this topic" uses POST /api/words/topic, like the Today page.
const { AnalysisError } = require("./analyze");
const { checkOwnTopic } = require("./ladder");
const { getLedger, getAnalysisHistory, getAnalysisById } = require("./ledger-store");
const { getBank } = require("./word-bank-store");
const { phraseKey } = require("./word-bank");
const { pickMission } = require("./mission");
const { patternTitle } = require("./public/ledger-order");
const LESSONS = require("./lessons.json");
const { getAttempts } = require("./task-store");
const { planFor, freeWriteTopics, topicOfTheDay, nextFreeWriteTopic, skillsToUse } = require("./free-write-plan");
const { ideasForTopic } = require("./free-write-ideas");
const { checkPlan } = require("./plan-check");
const { startFromFreeWrite } = require("./free-write-practice");
const { logUsage, logRouteError } = require("./usage-log");
const { currentUserId } = require("./people");


function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

// A topic from the list (spelled as in the list), or my own topic cleaned up. Throws for a bad one.
function readTopic(topics, text) {
  const listed = topics.find((t) => typeof text === "string" && phraseKey(t) === phraseKey(text));
  if (listed) return listed;
  const own = checkOwnTopic(text);
  if (own.error) throw new AnalysisError(own.error, 400);
  return own.topic;
}

// GET /api/freewrite -> { level, topic, plan, planWords, saved, mission }
// level = "C1" or "B2": the level I am learning, which the page says ("against B2"); the plan and
// its length are the level's (free-write-plan.js).
// mission = "Your mission for this text" (mission.js): { skill, habit, phrase }, each or null.
function page({ curriculum, coreWords }) {
  const bank = getBank(currentUserId());
  const plan = planFor(curriculum);
  return {
    level: curriculum.level,
    topic: topicOfTheDay(freeWriteTopics(curriculum)),
    plan: plan.steps,
    planWords: plan.words,
    saved: bank.map((e) => phraseKey(e.phrase)),
    mission: withTitles(pickMission({ skills: curriculum.skills, attempts: getAttempts(currentUserId()), rows: getLedger(currentUserId()), bank, coreWords })),
  };
}

// The habit gets its plain lesson title ("Subject-verb agreement"), as on My ledger.
function withTitles(mission) {
  if (mission.habit) mission.habit.title = patternTitle(mission.habit.pattern, LESSONS);
  return mission;
}

// POST /api/freewrite/topic { current } | { own } -> { topic }
function topic(body, { curriculum }) {
  const topics = freeWriteTopics(curriculum);
  if (body.own !== undefined) {
    const own = readTopic(topics, body.own);
    logUsage(currentUserId(), "action", "topic_changed", { where: "free_write", how: "own", topic: own });
    return { topic: own };
  }
  logUsage(currentUserId(), "action", "topic_changed", { where: "free_write", how: "swap" });
  return { topic: nextFreeWriteTopic(topics, body.current) };
}

// POST /api/freewrite/ideas { topic } -> { topic, question, angles, skills: [{ id, title, how }] }
// skills = "Skills to use on this topic": my newest ladder skills (code picks, skillsToUse())
// that have a tip for this topic.
async function ideas(body, { curriculum }, ai) {
  const name = readTopic(freeWriteTopics(curriculum), body.topic);
  const found = await ideasForTopic(name, ai.askModel, curriculum.skills, currentUserId(), curriculum);
  const skills = skillsToUse(curriculum.skills, getAttempts(currentUserId()))
    .filter((id) => found.skills[id])
    .map((id) => ({ id, title: curriculum.skills.find((s) => s.id === id).title, how: found.skills[id] }));
  return { topic: name, question: found.question, angles: found.angles, skills };
}

// POST /api/freewrite/plan-check { text } -> { steps: [{ id, title, status, quote, note }], words, reused }
function planCheck(body, content, ai) {
  return checkPlan(body.text, ai.askModel, currentUserId(), content.curriculum);
}

// POST /api/freewrite/practice { move, checkId } -> the Practice set made from a Free write note (free-write-practice.js)
function practice(body, content, ai) {
  return startFromFreeWrite(body, content, ai);
}

const POST_ROUTES = { "/api/freewrite/topic": topic, "/api/freewrite/ideas": ideas, "/api/freewrite/plan-check": planCheck, "/api/freewrite/practice": practice };

// Returns true if the request was for one of our routes (and has been answered).
// content = { curriculum, coreWords }; ai holds { askModel }.
// GET /api/freewrite/history and /api/freewrite/history/<id>. Returns the answer, or throws.
function history(urlPath) {
  if (urlPath === "/api/freewrite/history") return { checks: getAnalysisHistory(currentUserId()) };
  const id = Number(urlPath.slice("/api/freewrite/history/".length));
  const check = Number.isInteger(id) && id > 0 ? getAnalysisById(currentUserId(), id) : null;
  if (!check) throw new AnalysisError("That writing was not found.", 404);
  return check;
}

function handleFreeWriteRoute(request, response, urlPath, readBody, content, ai) {
  const isHistory = request.method === "GET" && /^\/api\/freewrite\/history(\/\d+)?$/.test(urlPath);
  const isGet = request.method === "GET" && urlPath === "/api/freewrite";
  const isPost = request.method === "POST" && POST_ROUTES[urlPath] !== undefined;
  if (!isGet && !isPost && !isHistory) return false;

  (async () => {
    try {
      if (isHistory) {
        sendJson(response, 200, history(urlPath));
        return;
      }
      if (isGet) {
        sendJson(response, 200, page(content));
        return;
      }
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null) throw new AnalysisError("Send a JSON object.", 400);
      sendJson(response, 200, await POST_ROUTES[urlPath](body, content, ai));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: "That request was not valid JSON." });
      } else if (typeof error.status === "number") {
        sendJson(response, error.status, { error: error.message }); // AnalysisError, GuidedFixError, or "too long" from readBody
      } else {
        console.error("Unexpected error:", error);
        sendJson(response, 500, { error: "Something went wrong on the server. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handleFreeWriteRoute };
