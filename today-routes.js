// The web routes for the Today page. server.js hands requests to handleTodayRoute().
//   GET  /api/today        -> the skill card, the task and the ladder for today (no AI)
//   GET  /api/today?skill=<id> -> a practice task for a skill I passed, picked from the ladder
//   POST /api/today/topic  -> another topic from the list, or my own topic (no AI)
//   POST /api/today/check  -> checks one try with the AI, saves it, says if it is a pass
//   POST /api/today/hint   -> one hint (small model) for the first "not yet" item of a task
//   POST /api/today/reveal -> "Show me a C1 version": closes the task and sends its C1 version (no AI)
//   POST /api/today/rewrite -> two short lines (small model) about my rewrite after the C1 version
// GET /api/today also sends "words": my saved phrases and up to 2 "try to use" phrases.
// and "grammarFix": the one recurring mistake to offer a short grammar fix for, or null
// (grammar-fix.js; the page shows it once today's task is finished), and "focus": my main
// thinking habit with my own sentences next to their C1 words, or null (focus.js, code only).
// Code decides what a check means (pass, secure, tries left, what comes next) and which item
// gets the hints. The AI only judges and words the hints.
// The C1 version of my writing comes with each check, but the server keeps it until I may
// see it: after a pass, after my last try, or after "Show me a C1 version" (golden rule 3).
// Cost guards: the same text as the task's last check gets the saved result back (no AI
// call, no try used), and the daily limit of checks is enforced before any AI call.
// Word bank: code finds my saved phrases in the text and sends only those to the check, which
// says whether each one is used correctly; the uses are saved for the phrase status.
const crypto = require("node:crypto");
const { AnalysisError } = require("./analyze");
const { nextTopic, checkOwnTopic, fillTask, getLadder, wordCountNote, isIdeaItem, ACCURACY_ID } = require("./ladder");
const { todayPage, planToday, taskState, firstUnmet, publicResult, hasC1, canSeeC1, canPractise, MAX_TRIES_PER_TASK } = require("./today");
const { copyCheck } = require("./coach-copy");
const { builtInWords } = require("./topic-words");
const { saveAttempt, getAttempts, saveReveal, savePractice } = require("./task-store");
const { getSkillUseCounts } = require("./skill-use-store");
const { getTaskHint, firstRung } = require("./task-hint");
const { getRewriteFeedback } = require("./task-rewrite");
const { getProfile } = require("./profile"); // my target level sets the English of hints and feedback
const { saveTaskEvents, getEvents } = require("./ledger-store");
const { saveTaskFaults, getReasoningEvents } = require("./reasoning-store");
const { focusView } = require("./focus");
const { pickGrammarFix } = require("./grammar-fix");
const { LESSONS } = require("./practice");
const { checkDailyLimit } = require("./cost-guard");
const { squash } = require("./validate");
const { findPhraseUses, todayWords } = require("./word-bank");
const { logUsage, logRouteError } = require("./usage-log");
const { summariseTaskCheck } = require("./check-summary");
const { getBank, savePhraseUses, getOwnTopicWords } = require("./word-bank-store");
const { currentUserId } = require("./people");
const { handleThink, getLastThinkCheck } = require("./think-check");


function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

// Practice is only for a skill I have passed (picked from the ladder).
function checkPractice(curriculum, attempts, skillId) {
  if (!canPractise(curriculum.skills, attempts, skillId)) {
    throw new AnalysisError("You can practise a skill once you have passed it.", 400);
  }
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
    topic = nextTopic(skill, getAttempts(currentUserId()), typeof body.current === "string" ? body.current : null);
  }
  const own = body.own !== undefined;
  logUsage(currentUserId(), "action", "topic_changed", { skillId: skill.id, where: "today", how: own ? "own" : "swap", topic: own ? topic : undefined });
  return { topic, taskText: fillTask(skill, topic) };
}

// Every phrase the app suggested to me, so the copy check leaves them out: the skill card's
// useful language, the core word bank, the words for this topic, my saved phrases and the
// word upgrades the checks gave me.
function suggestedPhrases(content, skill, topic, attempts) {
  const topicWords = builtInWords(content.topicWords, topic) || getOwnTopicWords(currentUserId(), topic) || [];
  const upgrades = attempts.flatMap((a) => (a.result && Array.isArray(a.result.word_upgrade) ? a.result.word_upgrade : []));
  return [
    ...skill.usefulLanguage,
    ...content.coreWords.items.map((i) => i.phrase),
    ...topicWords.map((w) => w.phrase),
    ...getBank(currentUserId()).map((e) => e.phrase),
    ...upgrades.map((u) => u.to),
  ].filter((p) => typeof p === "string");
}

// The answer to a check, from the tries saved so far. lastResult/lastPassed = the newest try.
function checkAnswer(curriculum, skill, taskId, text, lastResult, lastPassed, extra = {}) {
  const after = getAttempts(currentUserId());
  const state = getLadder(curriculum.skills, after).skills.find((s) => s.id === skill.id);
  const task = taskState(after, taskId);
  return {
    taskId,
    tries: task.tries,
    triesLeft: task.triesLeft,
    passed: lastPassed,
    result: publicResult(lastResult, task),
    c1Available: hasC1(lastResult),
    // Hints only while there is a try left to use them in.
    hintItem: task.triesLeft > 0 ? firstUnmet(skill, lastResult.verdicts) : null,
    wordNote: wordCountNote(curriculum.stages.find((s) => s.stage === skill.stage), text),
    passDays: state.passDays,
    secure: state.secure,
    ...extra,
  };
}

// "learn" (a new skill), "review" (a skill I had passed before this task) or "practice" (a passed
// skill I picked from the ladder). Only for the problem log. attempts = my attempts before this try.
function taskKind(curriculum, attempts, skillId, taskId, practice) {
  if (practice === true || attempts.some((a) => a.taskId === taskId && a.practice)) return "practice";
  const others = attempts.filter((a) => a.taskId !== taskId);
  const state = getLadder(curriculum.skills, others).skills.find((s) => s.id === skillId);
  return state && state.passed ? "review" : "learn";
}

// POST /api/today/check { skillId, topic, text, taskId?, practice? }
// No taskId = the first try of a new task. With a taskId = another try of that task,
// which must keep the same skill and topic (the topic is locked once I check).
// practice: true = a new task for a passed skill I picked from the ladder.
async function check(body, curriculum, ai, content) {
  const skill = findSkill(curriculum, body.skillId);
  const attempts = getAttempts(currentUserId());
  let taskId = body.taskId;
  let topic;

  if (taskId === undefined || taskId === null) {
    // A new task may only be for the skill the Today page offers right now, or for a
    // passed skill I picked to practise.
    if (body.practice === true) {
      checkPractice(curriculum, attempts, skill.id);
    } else if (planToday(curriculum.skills, attempts).skillId !== skill.id) {
      throw new AnalysisError("This skill is not today's task. Reload the page.", 409);
    }
    topic = readTopic(skill, body.topic);
    taskId = crypto.randomUUID();
  } else {
    const tries = attempts.filter((a) => a.taskId === taskId);
    if (typeof taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
    if (tries[0].skillId !== skill.id || tries[0].topic !== body.topic) {
      throw new AnalysisError("The skill and topic of a task cannot change after the first check.", 400);
    }
    const state = taskState(attempts, taskId);
    if (state.passed) throw new AnalysisError("This task is already passed. Reload the page.", 409);
    if (state.revealed) {
      throw new AnalysisError("You have seen the C1 version of this task, so it is closed. Try the skill on a new topic.", 409);
    }
    if (state.usedUp) {
      throw new AnalysisError("You have used your " + MAX_TRIES_PER_TASK + " tries for this task. Reload the page to start it again on a new topic.", 409);
    }
    topic = tries[0].topic;

    // Same text as the last check (spaces and line breaks aside): show the saved result
    // again. No AI call, and no try is used.
    const last = tries[tries.length - 1];
    if (typeof body.text === "string" && last.result && squash(body.text) === squash(last.text)) {
      logUsage(currentUserId(), "action", "reused", { skillId: skill.id, taskId, where: "task" });
      return checkAnswer(curriculum, skill, taskId, last.text, last.result, last.passed, { reused: true });
    }
  }

  // A pass needs my own writing: a near-copy of a C1 version I have been shown is never
  // checked (coach-copy.js). Refused before any AI call or save, so no try is used.
  if (typeof body.text === "string" && copyCheck(attempts, body.text, suggestedPhrases(content, skill, topic, attempts)).copy) {
    logUsage(currentUserId(), "action", "copy_refused", { skillId: skill.id, taskId: body.taskId });
    throw new AnalysisError("That is the coach's C1 version. Write it in your own words.", 409);
  }

  checkDailyLimit(currentUserId());

  // My saved phrases in the text (code finds them; the check says if each is used correctly).
  const found = typeof body.text === "string" ? findPhraseUses(getBank(currentUserId()), body.text) : [];

  // The AI judges; checkTask() refuses empty or too long text without calling it.
  const kind = taskKind(curriculum, attempts, skill.id, taskId, body.practice);
  const tryNumber = attempts.filter((a) => a.taskId === taskId).length + 1;
  const started = Date.now();
  const checked = await ai.checkTask({ curriculum, skill, topic, text: body.text, phrases: found.map((f) => f.phrase), notes: skill.think ? body.notes : undefined, userId: currentUserId() });
  const ms = Date.now() - started;
  saveAttempt(currentUserId(), { taskId, skillId: skill.id, topic, text: body.text, passed: checked.passed, result: checked.result });
  logUsage(currentUserId(), "check", "task", {
    skillId: skill.id,
    taskId,
    ...summariseTaskCheck({ result: checked.result, text: body.text, passed: checked.passed, tryNumber, kind, ms }),
  });
  if (body.practice === true && body.taskId == null) savePractice(currentUserId(), taskId);
  try {
    saveTaskEvents(currentUserId(), taskId, checked.result);
  } catch (error) {
    // The check worked and the try is saved, so still show it even if the ledger failed.
    console.error("Could not save ledger events for the task:", error);
  }
  try {
    saveTaskFaults(currentUserId(), taskId, skill, checked.result);
  } catch (error) {
    console.error("Could not save the thinking faults for the task:", error);
  }
  try {
    saveFoundPhrases(taskId, found, checked.result);
  } catch (error) {
    console.error("Could not save the word bank uses for the task:", error);
  }

  // What the pass means comes from the ladder, after saving this try.
  return checkAnswer(curriculum, skill, taskId, body.text, checked.result, checked.passed);
}

// Saves the word bank phrases I used in this try, as the check judged them. A phrase the check
// says is only there by chance ("not_used"), or did not judge, is not saved.
function saveFoundPhrases(taskId, found, result) {
  const judged = Array.isArray(result.phrase_uses) ? result.phrase_uses : [];
  const uses = [];
  for (const f of found) {
    const use = judged.find((u) => u.phrase === f.phrase);
    if (use && use.use !== "not_used") uses.push({ phraseId: f.id, sentence: f.sentence, correct: use.use === "correct" });
  }
  savePhraseUses(currentUserId(), taskId, "task", uses);
}

// POST /api/today/hint { taskId, rung } -> { rung, hint, lastRung, name, itemId } (name = the rung's name)
// The hint is always about the newest try of the task, and about its first "not yet" item.
async function hint(body, curriculum, ai) {
  const attempts = getAttempts(currentUserId());
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  const state = taskState(attempts, body.taskId);
  if (state.passed) throw new AnalysisError("This task is already passed.", 409);
  if (state.revealed) throw new AnalysisError("No more hints: you have seen the C1 version of this task.", 409);
  if (state.usedUp) throw new AnalysisError("No more hints: every try of this task is used.", 409);

  const last = tries[tries.length - 1];
  const skill = findSkill(curriculum, last.skillId);
  const itemId = firstUnmet(skill, last.result && last.result.verdicts);
  if (!itemId) throw new AnalysisError("There is nothing to hint at.", 409);

  const verdict = last.result.verdicts.find((v) => v.id === itemId);
  const point = itemId === ACCURACY_ID ? curriculum.accuracy : skill.checklist.find((i) => i.id === itemId).text;
  // An idea item (a missing thought) gets the thinking ladder, and the questions the check
  // already asked, so the first hint is a new one.
  const idea = isIdeaItem(skill, itemId);
  const item = {
    skillTitle: skill.title, point, evidence: verdict.evidence, reason: verdict.reason, writing: last.text, topic: last.topic,
    idea, questions: verdict.questions, level: getProfile(currentUserId()), userId: currentUserId(), skillId: skill.id,
  };
  // The first hint of a language item skips "Locate" when the reason already names my words (firstRung()).
  const rung = body.rung === 1 ? firstRung(verdict.reason, last.text, idea) : body.rung;
  const answer = await getTaskHint(ai.askModel, item, rung);
  logUsage(currentUserId(), "action", "hint", { skillId: skill.id, taskId: body.taskId, itemId, rung: answer.rung });
  return { ...answer, itemId };
}

// POST /api/today/reveal { taskId } -> { taskId, c1Version, closed }
// closed = true when this reveal closed the task (false when it was already passed or used up).
// "Show me a C1 version": sends the C1 version of the newest try. Before a pass or the last
// try, this closes the task: no more checks or hints, and it stays not passed. The same skill
// then comes back as a new task on a new topic. No AI call: the version came with the check.
function reveal(body) {
  const attempts = getAttempts(currentUserId());
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) {
    throw new AnalysisError("Check your writing first. The C1 version comes after you have tried.", 400);
  }
  const last = tries[tries.length - 1];
  if (!hasC1(last.result)) {
    throw new AnalysisError("There is no C1 version for this try. Check your writing again to get one.", 409);
  }
  const state = taskState(attempts, body.taskId);
  const closed = !state.passed && !state.usedUp; // a passed or used-up task is already over
  if (closed) saveReveal(currentUserId(), body.taskId);
  logUsage(currentUserId(), "action", "reveal", {
    skillId: last.skillId,
    taskId: body.taskId,
    when: state.passed ? "after_pass" : state.usedUp ? "after_last_try" : "open",
  });
  return { taskId: body.taskId, c1Version: last.result.c1_version, closed };
}

// POST /api/today/rewrite { taskId, text } -> { good, fix }
// "Rewrite it yourself": brief feedback on my rewrite, only once I may see the C1 version of the
// newest try. Practice only: nothing is saved except the cost, and it never changes my progress.
// It counts toward the daily check limit, like a check.
async function rewrite(body, curriculum, ai) {
  const attempts = getAttempts(currentUserId());
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  const last = tries[tries.length - 1];
  if (!hasC1(last.result) || !canSeeC1(taskState(attempts, body.taskId))) {
    throw new AnalysisError("Rewriting comes after you have seen the C1 version.", 409);
  }
  checkDailyLimit(currentUserId());
  const skill = findSkill(curriculum, last.skillId);
  const c1 = last.result.c1_version;
  const feedback = await getRewriteFeedback(ai.askModel, {
    skillTitle: skill.title,
    canDo: skill.canDo,
    original: last.text,
    c1Text: c1.text,
    changes: Array.isArray(c1.changes) ? c1.changes : [],
    rewrite: body.text,
    level: getProfile(currentUserId()),
    userId: currentUserId(),
    skillId: skill.id,
  });
  logUsage(currentUserId(), "action", "rewrite_checked", { skillId: skill.id, taskId: body.taskId });
  return feedback;
}

// POST /api/today/think { skillId, topic, taskId?, notes } -> { rows, arrows, ready, toFix, reused, checksLeft }
// "Think first" (pilot skills): the small model reads my planning notes (think-check.js).
async function think(body, curriculum, ai) {
  return handleThink(body, curriculum, ai.askModel, currentUserId());
}

const POST_ROUTES = {
  "/api/today/topic": changeTopic,
  "/api/today/think": think,
  "/api/today/check": check,
  "/api/today/hint": hint,
  "/api/today/reveal": reveal,
  "/api/today/rewrite": rewrite,
};

// Returns true if the request was for one of our routes (and has been answered).
// readBody is the body reader from server.js; content = { curriculum, coreWords } (from
// curriculum.js); ai holds { checkTask, askModel }.
function handleTodayRoute(request, response, urlPath, readBody, content, ai) {
  const { curriculum, coreWords } = content;
  const isGet = request.method === "GET" && urlPath === "/api/today";
  const isPost = request.method === "POST" && POST_ROUTES[urlPath] !== undefined;
  if (!isGet && !isPost) return false;

  (async () => {
    try {
      if (isGet) {
        // The page, plus what it needs from my word bank (saved phrases, "try to use").
        // ?skill=<id> = a passed skill I picked from the ladder to practise.
        const attempts = getAttempts(currentUserId());
        const practiceId = new URL(request.url, "http://localhost").searchParams.get("skill");
        if (practiceId !== null) checkPractice(curriculum, attempts, practiceId);
        const page = todayPage(curriculum, attempts, new Date(), practiceId, getSkillUseCounts(currentUserId()));
        sendJson(response, 200, {
          ...page,
          words: todayWords(getBank(currentUserId()), coreWords, page.skill ? page.skill.id : null),
          grammarFix: pickGrammarFix(getEvents(currentUserId()), LESSONS),
          // "Your focus": my main thinking habit from my last tries, or null (focus.js, code only).
          focus: focusView(curriculum, attempts, getReasoningEvents(currentUserId()), getEvents(currentUserId()), LESSONS),
          // My last Think first check for this task (pilot skills only): { notes, result } or null.
          thinkCheck:
            page.skill && page.skill.think
              ? getLastThinkCheck(currentUserId(), page.skill.id, page.topic, page.open ? page.open.taskId : null)
              : null,
        });
        return;
      }
      const body = JSON.parse(await readBody(request));
      if (typeof body !== "object" || body === null) throw new AnalysisError("Send a JSON object.", 400);
      sendJson(response, 200, await POST_ROUTES[urlPath](body, curriculum, ai, content));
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

module.exports = { handleTodayRoute };
