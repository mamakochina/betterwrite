// The web routes for the Today page. server.js hands requests to handleTodayRoute().
//   GET  /api/today        -> the skill card, the task and the ladder for today (no AI)
//   POST /api/today/topic  -> another topic from the list, or my own topic (no AI)
//   POST /api/today/check  -> checks one try with the AI, saves it, says if it is a pass
// Code decides what a check means (pass, secure, what comes next). The AI only judges.
const crypto = require("node:crypto");
const { AnalysisError } = require("./analyze");
const { nextTopic, checkOwnTopic, fillTask, getLadder } = require("./ladder");
const { todayPage, planToday } = require("./today");
const { saveAttempt, getAttempts } = require("./task-store");

const USER_ID = 1; // the only user until we add login

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

function findSkill(curriculum, skillId) {
  const skill = curriculum.skills.find((s) => s.id === skillId);
  if (!skill) throw new AnalysisError("Unknown skill.", 400);
  return skill;
}

// A topic is fine when it is one of the skill's topics, or my own topic (max 80 characters).
// Returns the cleaned-up topic.
function readTopic(skill, topic) {
  if (skill.topics.includes(topic)) return topic;
  const own = checkOwnTopic(topic);
  if (own.error) throw new AnalysisError(own.error, 400);
  return own.topic;
}

// POST /api/today/topic { skillId, current } -> the next topic from the list ("Different topic")
// POST /api/today/topic { skillId, own }     -> my own topic, cleaned up ("My own topic")
function changeTopic(body, curriculum) {
  const skill = findSkill(curriculum, body.skillId);
  let topic;
  if (body.own !== undefined) {
    const own = checkOwnTopic(body.own);
    if (own.error) throw new AnalysisError(own.error, 400);
    topic = own.topic;
  } else {
    topic = nextTopic(skill, getAttempts(USER_ID), typeof body.current === "string" ? body.current : null);
  }
  return { topic, taskText: fillTask(skill, topic) };
}

// POST /api/today/check { skillId, topic, text, taskId? }
// No taskId = the first try of a new task. With a taskId = another try of that task,
// which must keep the same skill and topic (the topic is locked once I check).
async function check(body, curriculum, ai) {
  const skill = findSkill(curriculum, body.skillId);
  const attempts = getAttempts(USER_ID);
  let taskId = body.taskId;
  let topic;

  if (taskId === undefined || taskId === null) {
    // A new task may only be for the skill the Today page offers right now.
    const plan = planToday(curriculum.skills, attempts);
    if (plan.skillId !== skill.id) throw new AnalysisError("This skill is not today's task. Reload the page.", 409);
    topic = readTopic(skill, body.topic);
    taskId = crypto.randomUUID();
  } else {
    const tries = attempts.filter((a) => a.taskId === taskId);
    if (typeof taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
    if (tries[0].skillId !== skill.id || tries[0].topic !== body.topic) {
      throw new AnalysisError("The skill and topic of a task cannot change after the first check.", 400);
    }
    if (tries.some((a) => a.passed)) throw new AnalysisError("This task is already passed. Reload the page.", 409);
    topic = tries[0].topic;
  }

  // The AI judges; checkTask() refuses empty or too long text without calling it.
  const checked = await ai.checkTask({ curriculum, skill, topic, text: body.text, userId: USER_ID });
  saveAttempt(USER_ID, { taskId, skillId: skill.id, topic, text: body.text, passed: checked.passed, result: checked.result });

  // What the pass means comes from the ladder, after saving this try.
  const after = getAttempts(USER_ID);
  const state = getLadder(curriculum.skills, after).skills.find((s) => s.id === skill.id);
  return {
    taskId,
    tries: after.filter((a) => a.taskId === taskId).length,
    passed: checked.passed,
    result: checked.result,
    wordNote: checked.wordNote,
    passDays: state.passDays,
    secure: state.secure,
  };
}

// Returns true if the request was for one of our routes (and has been answered).
// readBody is the body reader from server.js; ai holds { checkTask }.
function handleTodayRoute(request, response, urlPath, readBody, curriculum, ai) {
  const isGet = request.method === "GET" && urlPath === "/api/today";
  const isPost = request.method === "POST" && (urlPath === "/api/today/topic" || urlPath === "/api/today/check");
  if (!isGet && !isPost) return false;

  (async () => {
    try {
      if (isGet) {
        sendJson(response, 200, todayPage(curriculum, getAttempts(USER_ID)));
        return;
      }
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null) throw new AnalysisError("Send a JSON object.", 400);
      const data = urlPath === "/api/today/topic" ? changeTopic(body, curriculum) : await check(body, curriculum, ai);
      sendJson(response, 200, data);
    } catch (error) {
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

module.exports = { handleTodayRoute };
