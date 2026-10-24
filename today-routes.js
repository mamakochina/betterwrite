// The web routes for the Today page. server.js hands requests to handleTodayRoute().
//   GET  /api/today        -> the skill card, the task and the ladder for today (no AI)
//   GET  /api/today?skill=<id> -> a practice task for a skill I passed, picked from the ladder
//   POST /api/today/topic  -> another topic from the list, or my own topic (no AI)
//   POST /api/today/check  -> checks one try with the AI (the fast check), saves it, says if it is a pass
//   POST /api/today/recheck -> "I think this is right": the same text checked once more, the kinder verdict counts (no try used)
//   POST /api/today/hint   -> one hint (small model) for the first "not yet" item of a task
//   POST /api/today/fix    -> "What to do" and an example for one point, when I open it (small model)
//   POST /api/today/reveal -> "Show me a C1 version": writes the C1 version (if needed), closes the task
//   POST /api/today/c1     -> the C1 version after a pass or my last try (usually written ahead)
//   POST /api/today/stepup -> the "one step up" version of a try that PASSED (task-stepup.js): written when I open
//                             its tab, saved with the try, so opening it again is free; refused on any try that did not pass
//   POST /api/today/upgrade -> the word upgrade of the newest try, or null: waits for the background records (no AI call)
//   POST /api/today/explain -> "I don't understand": one point explained another way (small model, task-explain.js)
//   POST /api/today/rewrite -> two short lines (small model) about my rewrite after the C1 version
//   POST /api/today/coach  -> one step of "Fix it together" (coach.js, small model; COACH_MODE_ON skills;
//                             an idea point is judged by the full check of my whole text)
// GET /api/today also sends "words": my saved phrases and up to 2 "try to use" phrases,
// "warmup": today's daily warm-up (my own old slips, a few minutes; null on a practice task and when
// nothing is due; daily-warmup-store.js, answered through daily-warmup-routes.js),
// and "grammarFix": the one recurring mistake to offer a short grammar fix for, or null
// (grammar-fix.js; the page shows it once today's task is finished), and "focus": my main
// thinking habit with my own sentences next to their C1 words, or null (focus.js, code only).
// A word upgrade in a result (the check's answer, a task left open) or in the answer of POST /api/today/upgrade
// carries `partners` ("Goes with": phrases the stronger word is normally used in) when it is a Learn list word
// that has them. A fresh check's answer has no word upgrade yet: it is written by the records call in the
// background, and the page asks for it once the verdict is on screen.
// Code decides what a check means (pass, secure, tries left, what comes next) and which item
// gets the hints. The AI only judges and words the hints.
// The C1 version of my writing is only written once I may see it: after a pass, after my last try,
// or after "Show me a C1 version" (golden rule 3). The records for the ledger (mistakes, correct
// uses, phrase uses) come from a background call the page never waits for (COACH-MODE.md, "Speed").
// Cost guards: the same text as the task's last check gets the saved result back (no AI
// call, no try used), and the daily limit of checks is enforced before any AI call. The text is
// tidied first (spaces: normaliseSpacing()), so two texts that differ only in spacing are the same
// text. From the second try, an item whose quoted sentence and the sentence before it are the same
// keeps its earlier verdict, and every flip on an unchanged sentence is logged (verdict-keep.js).
// Word bank: code finds my saved phrases in the text and sends only those to the records call,
// which says whether each one is used correctly; the uses are saved for the phrase status.
const crypto = require("node:crypto");
const { AnalysisError } = require("./analyze");
const { nextTopic, checkOwnTopic, fillTask, getLadder, wordCountNote, isIdeaItem, isTaskPass, ACCURACY_ID } = require("./ladder");
const { todayPage, planToday, taskState, firstUnmet, rightWordsOf, mergeKinder, publicResult, hasC1, canSeeC1, canPractise, coachModeFor, MAX_TRIES_PER_TASK, FREE_ANSWERS_PER_TASK, COACH_SAYS_I, FRAME_BEFORE_ANSWER, SHOW_POINT_COUNT } = require("./today");
const { coachView, runCoach, hasCoachTurn, sameFullCheck, NO_START } = require("./coach");
const { thinkNotesOf } = require("./task-check");
const { copyCheck } = require("./coach-copy");
const { normaliseSpacing } = require("./small-things");
const { keepEarlierVerdicts } = require("./verdict-keep");
const { builtInWords } = require("./topic-words");
const { saveAttempt, updateAttemptResult, setAttemptPassed, getAttempts, saveReveal, savePractice } = require("./task-store");
const { getPointFix } = require("./task-fix");
const { skillWords } = require("./task-validate");
const { explainPoint, MAX_EXPLAINS_PER_ITEM, EXPLAIN_QUESTION } = require("./task-explain");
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
const { dailyWarmupFor } = require("./daily-warmup-store");
const { todoFor, TODO_ON } = require("./todo-store");
const { findThenNow } = require("./then-now");
const { squash } = require("./validate");
const { findPhraseUses, todayWords, partnerLookup, upgradeWithPartners } = require("./word-bank");
const { logUsage, logRouteError } = require("./usage-log");
const { summariseTaskCheck } = require("./check-summary");
const { getBank, savePhraseUses, getOwnTopicWords, savePhrase } = require("./word-bank-store");
const { currentUserId } = require("./people");
const { handleThink, getLastThinkCheck } = require("./think-check");
const { offersForTask, rememberHint } = require("./move-practice-offer");


function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

// Today's daily warm-up (daily-warmup-store.js), made on the first call of the day when sentences are due.
// A problem here never stops the Today page from loading: it is logged and the page has no warm-up.
function safeWarmup(userId) {
  try {
    return dailyWarmupFor(userId, new Date());
  } catch (error) {
    console.error("Could not make the daily warm-up:", error.message);
    logUsage(userId, "error", "warmup", { message: error.message });
    return null;
  }
}

// Today's to-do (todo-store.js), made on the first call of the day and kept; warmup = the warm-up just read, so it
// is not read twice. Like the warm-up, a problem here never stops the Today page from loading: it is logged and
// the page has no to-do.
// BETTERWRITE_TODO=off leaves it out (TODO_ON in todo-store.js: only the browser tests set it).
function safeTodo(userId, content, warmup) {
  if (!TODO_ON) return null;
  try {
    return todoFor(userId, content, new Date(), warmup);
  } catch (error) {
    console.error("Could not make the to-do:", error.message);
    logUsage(userId, "error", "todo", { message: error.message });
    return null;
  }
}

// "C1 version" or "B2 version": the rewriting of my text at the level I am learning (the pages say it too).
const versionName = (curriculum) => curriculum.level + " version";

// "Goes with": the word upgrade of a try reaches the page with the phrases its stronger word is normally
// used in, when it is a word of the Learn list of my level and the list has them (word-bank.js). The
// page only draws them. The saved try is not changed, so the list can grow later. Anything else is
// sent exactly as it is. content = { upgradeWords, ... }. Used for the answer of a check, a task left open
// and POST /api/today/upgrade.
function withPartners(result, content) {
  if (!result || !Array.isArray(result.word_upgrade) || result.word_upgrade.length === 0) return result;
  const partnersOf = partnerLookup(content.upgradeWords ? content.upgradeWords.items : []);
  const upgrades = result.word_upgrade.map((upgrade) => upgradeWithPartners(upgrade, partnersOf));
  return upgrades.some((upgrade, i) => upgrade !== result.word_upgrade[i]) ? { ...result, word_upgrade: upgrades } : result;
}

// The answer of a check as the page gets it: its result goes through withPartners().
const answerForPage = (answer, content) => ({ ...answer, result: withPartners(answer.result, content) });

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
    // A C1 version can always be written for a try that is not passed ("Show me a C1 version").
    c1Available: !lastPassed,
    // Hints only while there is a try left to use them in.
    hintItem: task.triesLeft > 0 ? firstUnmet(skill, lastResult.verdicts) : null,
    wordNote: wordCountNote(curriculum.stages.find((s) => s.stage === skill.stage), text),
    passDays: state.passDays,
    secure: state.secure,
    // "Fix it together" (coach.js): the points one at a time, or null when it does not take this check.
    coachMode: coachModeFor(skill.id),
    coach: coachFor(curriculum, skill, lastResult, task, text),
    // Practice for the thinking moves in the "What to fix" list of a skill without the coach: the items that
    // are stuck (still not yet on the 2nd try, or after hint 2), or already practised (move-practice-offer.js).
    ...practiceField(offersForTask({ userId: currentUserId(), curriculum, attempts: after, taskId, noteOffers: true })),
    // "Then and now": after a pass, my old sentence next to today's (then-now.js; code only, no AI).
    ...thenNowField(skill, after, taskId, lastPassed),
    ...extra,
  };
}

// The page gets `thenNow` only after a pass that has a pair. A problem here never fails a check: it is logged and
// the card is simply not shown.
function thenNowField(skill, attempts, taskId, passed) {
  if (!passed) return {};
  try {
    const mine = attempts.filter((a) => a.taskId === taskId);
    const pair = findThenNow({ skill, attempts, passing: mine[mine.length - 1], now: new Date() });
    return pair ? { thenNow: pair } : {};
  } catch (error) {
    console.error("Could not make the then-and-now pair:", error.message);
    logUsage(currentUserId(), "error", "then_now", { message: error.message });
    return {};
  }
}

// The page gets `practice` only when there is an offer to draw (a missing field is an empty list).
const practiceField = (offers) => (offers.length > 0 ? { practice: offers } : {});

// The "Fix it together" dialogue of a check (coach.js), or null: coach mode is off for the skill, or
// the task is over (passed, closed or every try used). task = taskState() of the task.
const COACH_SETTINGS = { sayI: COACH_SAYS_I, frameBeforeAnswer: FRAME_BEFORE_ANSWER, showCount: SHOW_POINT_COUNT };
// writing = the text of the try: the lead line quotes the good words and every quote shown as mine is
// checked against it.
function coachFor(curriculum, skill, result, task, writing) {
  if (!coachModeFor(skill.id) || !result || task.triesLeft === 0) return null;
  const userId = currentUserId();
  const focus = focusView(curriculum, getAttempts(userId), getReasoningEvents(userId), getEvents(userId), LESSONS);
  return coachView({ skill, curriculum, result, focus, settings: COACH_SETTINGS, writing });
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
async function check(sent, curriculum, ai, content) {
  // The text with its spacing tidied (COACHING-CHECK F5): this is the text that is checked and saved.
  // The page puts it back in the box when it differs from what I typed (check.text).
  const body = { ...sent, text: normaliseSpacing(sent.text) };
  const typed = typeof sent.text === "string" ? sent.text : "";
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
      throw new AnalysisError("You have seen the " + versionName(curriculum) + " of this task, so it is closed. Try the skill on a new topic.", 409);
    }
    if (state.usedUp) {
      throw new AnalysisError("You have used your " + MAX_TRIES_PER_TASK + " tries for this task. Reload the page to start it again on a new topic.", 409);
    }
    topic = tries[0].topic;

    // Same text as the last check (spaces and line breaks aside): show the saved result
    // again. No AI call, and no try is used.
    const last = tries[tries.length - 1];
    if (typeof body.text === "string" && last.result && squash(normaliseSpacing(body.text)) === squash(normaliseSpacing(last.text))) {
      logUsage(currentUserId(), "action", "reused", { skillId: skill.id, taskId, where: "task" });
      return answerForPage(checkAnswer(curriculum, skill, taskId, last.text, last.result, last.passed, { reused: true }), content);
    }
  }

  // A pass needs my own writing: a near-copy of a C1 version I have been shown is never
  // checked (coach-copy.js). Refused before any AI call or save, so no try is used.
  if (typeof body.text === "string" && copyCheck(attempts, body.text, suggestedPhrases(content, skill, topic, attempts)).copy) {
    logUsage(currentUserId(), "action", "copy_refused", { skillId: skill.id, taskId: body.taskId });
    throw new AnalysisError("That is the coach's " + versionName(curriculum) + ". Write it in your own words.", 409);
  }

  checkDailyLimit(currentUserId());
  const userId = currentUserId();

  // The AI judges (the fast check); checkTask() refuses empty or too long text without calling it.
  // When "Fix it together" already ran the full check on this very text, that answer is this try's
  // check (no second call), so "Check my sentences" can never say something else than the coach.
  const kind = taskKind(curriculum, attempts, skill.id, taskId, body.practice);
  const tryNumber = attempts.filter((a) => a.taskId === taskId).length + 1;
  // My Think first notes are the plan for my FIRST draft: only the first check of a task reads them.
  // After that the check reads my paragraph as it is now. 23 Oct (live try 136): the coach had helped me
  // swap my example for a better one, and every later check still said my old note "gave me a break
  // from the mundane everyday classes" was missing, a phrase no longer in my paragraph.
  const notes = skill.think && tryNumber === 1 ? body.notes : undefined;
  const started = Date.now();
  const coached = coachChecked(attempts, taskId, body.text, notes);
  if (coached) logUsage(userId, "action", "coach_check_reused", { skillId: skill.id, taskId });
  const checked = coached || (await ai.checkTask({ curriculum, skill, topic, text: body.text, rawText: typed, notes, userId }));
  const ms = Date.now() - started;
  // Tries 2 and 3...: an item whose quoted sentence and the sentence before it did not change keeps its
  // earlier verdict; every flip on an unchanged sentence is a problem-log row. The pass is worked out
  // again from the verdicts (isTaskPass(): the AI judges, code decides).
  const earlier = attempts.filter((a) => a.taskId === taskId);
  const previous = earlier[earlier.length - 1];
  let sinceLastMs;
  if (previous) sinceLastMs = Math.max(0, Date.now() - new Date(previous.date).getTime());
  // Not on the coach's own full check: the coach already kept what it may keep (coach.js,
  // keepRightPoints()), and keeping again here could turn a point the coach just called right back
  // into "not yet" (a new sentence at the end fixes a chain whose quoted sentence did not change), so
  // "Check my sentences" would say something else than the coach (one judge).
  if (!coached && previous && previous.result && Array.isArray(previous.result.verdicts) && checked.result && Array.isArray(checked.result.verdicts)) {
    const flips = keepEarlierVerdicts(skill, previous.result, previous.text, checked.result, body.text);
    for (const flip of flips) {
      logUsage(userId, "quality", "verdict_flip", { skillId: skill.id, taskId, itemId: flip.id, from: flip.from, to: flip.to, kept: flip.kept, tryNumber: earlier.length + 1, sentence: flip.sentence });
    }
    if (flips.some((flip) => flip.kept)) checked.passed = isTaskPass(skill, checked.result, body.text);
  }
  // A pass after the coach gave answers for more than FREE_ANSWERS_PER_TASK points ("Show me the
  // answer", coach.js) closes the task but does not count toward moving up (my rule, 2026-10-22): it
  // is saved as not passed, marked helped_pass, and the task is closed like a revealed one, so the
  // skill comes back on a new topic. One or two answers: the pass counts as usual.
  const helpedPass = checked.passed && coachAnswers(attempts, taskId) > FREE_ANSWERS_PER_TASK;
  const passed = checked.passed && !helpedPass;
  const result = helpedPass ? { ...checked.result, helped_pass: true } : checked.result;
  const attemptId = saveAttempt(userId, { taskId, skillId: skill.id, topic, text: body.text, passed, result });
  if (helpedPass) saveReveal(userId, taskId);
  logUsage(userId, "check", "task", {
    skillId: skill.id,
    taskId,
    ...summariseTaskCheck({ result, text: body.text, passed, tryNumber, kind, ms, sinceLastMs }),
    ...(helpedPass ? { helpedPass: true } : {}),
    outputTokens: checked.outputTokens,
  });
  if (body.practice === true && body.taskId == null) savePractice(userId, taskId);
  try {
    saveTaskFaults(userId, taskId, skill, checked.result);
  } catch (error) {
    console.error("Could not save the thinking faults for the task:", error);
  }

  // After the answer is sent: the records for the ledger (and the word upgrade, which the page asks for with
  // POST /api/today/upgrade), and the C1 version when I may see it now (a pass or my last try), written ahead
  // so it is ready when the page asks for it.
  startRecords(curriculum, ai, userId, skill, { id: attemptId, taskId, topic, text: body.text });
  if (canSeeC1(taskState(getAttempts(userId), taskId))) {
    const attempt = getAttempts(userId).find((a) => a.id === attemptId);
    inBackground(ensureC1(curriculum, ai, userId, skill, attempt));
  }

  // What the pass means comes from the ladder, after saving this try.
  return answerForPage(
    checkAnswer(curriculum, skill, taskId, body.text, result, passed, {
      ...(helpedPass ? { helpedPass: true } : {}),
      // The text as it was checked, when tidying its spacing changed it: the page shows this one.
      ...(body.text !== typed ? { text: body.text } : {}),
    }),
    content
  );
}

// POST /api/today/recheck { taskId } -> the same answer as POST /api/today/check, plus recheck: { flipped, agreed }
// "I think this is right" (2026-10-24): the newest try of the task is checked once more, on the very same text,
// and the kinder verdict of the two counts (mergeKinder() in today.js; the pass is still isTaskPass(), code).
// The audit of my live tries found the same text judged pass and not yet on one day, so the model's own noise
// should cost me a button, not a try: no try is used, the try's saved result is replaced by the merged one and
// its pass set by code. Once per try (change something and check again for a new verdict); only while the
// task is open (a try left, not passed, not revealed). The second check counts as a check in the daily limit
// and the cost log (purpose task_recheck). A pass here is like any pass (C1 version written ahead, the
// coach's answers rule), and the coach's own full check of this text follows the merged verdicts, so
// "Check my sentences" and the coach never disagree with it.
async function recheck(body, curriculum, ai, content) {
  const userId = currentUserId();
  const attempts = getAttempts(userId);
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  const last = tries[tries.length - 1];
  const state = taskState(attempts, body.taskId);
  if (state.passed) throw new AnalysisError("This task is already passed.", 409);
  if (state.revealed || state.usedUp) throw new AnalysisError("This task is closed. Try the skill on a new topic.", 409);
  if (!last.result || !Array.isArray(last.result.verdicts)) throw new AnalysisError("There is no check to look at again. Check your writing first.", 409);
  if (last.result.recheck) throw new AnalysisError("This text was already checked twice. Change something, then check again.", 409);
  checkDailyLimit(userId);
  const skill = findSkill(curriculum, last.skillId);

  const started = Date.now();
  const second = await ai.checkTask({ curriculum, skill, topic: last.topic, text: last.text, userId, purpose: "task_recheck" });
  const ms = Date.now() - started;
  const { result: merged, flipped } = mergeKinder(last.result, second.result);
  merged.recheck = { flipped, agreed: flipped.length === 0, date: new Date().toISOString() };
  const wouldPass = isTaskPass(skill, merged, last.text);
  // A pass after the coach gave more than FREE_ANSWERS_PER_TASK answers does not count (as in check()).
  const helpedPass = wouldPass && coachAnswers(attempts, body.taskId) > FREE_ANSWERS_PER_TASK;
  const passed = wouldPass && !helpedPass;
  if (helpedPass) merged.helped_pass = true;
  // The coach's own full check of this very text follows the kinder verdicts too (one judge).
  if (merged.coach && merged.coach.checked && merged.coach.checked.result && sameFullCheck(merged.coach.checked, last.text, merged.coach.checked.notes)) {
    merged.coach.checked.result = mergeKinder(merged.coach.checked.result, second.result).result;
    merged.coach.checked.passed = wouldPass;
  }
  updateAttemptResult(userId, last.id, (saved) => {
    saved.verdicts = merged.verdicts;
    saved.on_topic = merged.on_topic;
    saved.summary = merged.summary;
    saved.recheck = merged.recheck;
    if (merged.coach) saved.coach = merged.coach;
    if (helpedPass) saved.helped_pass = true;
  });
  setAttemptPassed(userId, last.id, passed);
  if (helpedPass) saveReveal(userId, body.taskId);
  for (const id of flipped) {
    logUsage(userId, "quality", "verdict_flip", { skillId: skill.id, taskId: body.taskId, itemId: id, from: "not_yet", to: "met", kept: false, where: "recheck", tryNumber: tries.length });
  }
  logUsage(userId, "action", "recheck", { skillId: skill.id, taskId: body.taskId, tryNumber: tries.length, flipped, agreed: flipped.length === 0, passed, ms, ...(helpedPass ? { helpedPass: true } : {}) });
  if (canSeeC1(taskState(getAttempts(userId), body.taskId))) {
    const attempt = getAttempts(userId).find((a) => a.id === last.id);
    inBackground(ensureC1(curriculum, ai, userId, skill, attempt));
  }
  const saved = getAttempts(userId).find((a) => a.id === last.id);
  return answerForPage(
    checkAnswer(curriculum, skill, body.taskId, last.text, saved.result, passed, {
      recheck: { flipped, agreed: flipped.length === 0 },
      ...(helpedPass ? { helpedPass: true } : {}),
    }),
    content
  );
}

// How many answers the coach showed on all tries of this task (coach.js, store.answers; a store
// saved with the older yes/no flag `answered` counts as one).
function coachAnswers(attempts, taskId, exceptId = null) {
  return attempts
    .filter((a) => a.taskId === taskId && a.id !== exceptId && a.result && a.result.coach)
    .reduce((n, a) => n + (Number(a.result.coach.answers) || (a.result.coach.answered === true ? 1 : 0)), 0);
}

// The full check "Fix it together" ran on this very text and notes in the task's newest try
// (coach.js, store.checked), as the answer of checkTask() ({ result, passed }), or null.
function coachChecked(attempts, taskId, text, notes) {
  const tries = attempts.filter((a) => a.taskId === taskId);
  const last = tries[tries.length - 1];
  const checked = last && last.result && last.result.coach ? last.result.coach.checked : null;
  if (!checked || !checked.result || !sameFullCheck(checked, text, thinkNotesOf(notes))) return null;
  return { result: JSON.parse(JSON.stringify(checked.result)), passed: checked.passed === true };
}

// ---- Work that goes on after the answer was sent ----
// The records of a try (mistakes, correct uses, phrase uses, the word upgrade) and a C1 version written
// ahead are saved when they arrive. A failure there never fails the check: it is only logged.
const running = new Set();
function inBackground(promise) {
  const job = promise
    .catch((error) => {
      console.error("Background work for a task failed:", error.message);
      logUsage(currentUserId(), "error", "task_background", { message: error.message });
    })
    .finally(() => running.delete(job));
  running.add(job);
  return job;
}

// Waits until all background work is done (tests use it before they look at the ledger).
async function settleBackground() {
  while (running.size > 0) await Promise.allSettled([...running]);
}

// The records of a try start in the background (check()), and the page can wait for them: the word upgrade
// is one of them (POST /api/today/upgrade). The promise never rejects (inBackground() logs a failure), and
// the job leaves the map when it is done. attempt = { id, taskId, topic, text }.
const recordsJobs = new Map(); // attempt id -> the promise of its records
function startRecords(curriculum, ai, userId, skill, attempt) {
  const job = inBackground(saveRecords(curriculum, ai, userId, skill, attempt)).finally(() => recordsJobs.delete(attempt.id));
  recordsJobs.set(attempt.id, job);
}

// The records of one try for the ledger, from the background call: saved into the try's result (with the
// word upgrade), as ledger events and as word bank uses. attempt = { id, taskId, topic, text }.
async function saveRecords(curriculum, ai, userId, skill, attempt) {
  // My saved phrases in the text (code finds them; the records call says if each is used correctly).
  const found = findPhraseUses(getBank(userId), attempt.text);
  const { records } = await ai.checkTaskRecords({ curriculum, skill, topic: attempt.topic, text: attempt.text, phrases: found.map((f) => f.phrase), userId });
  updateAttemptResult(userId, attempt.id, (result) => Object.assign(result, records));
  saveTaskEvents(userId, attempt.taskId, records);
  saveFoundPhrases(userId, attempt.taskId, found, records);
  logUsage(userId, "check", "task_records", { skillId: skill.id, taskId: attempt.taskId, mistakes: (records.mistakes || []).map((m) => ({ pattern: m.pattern, sentence: m.sentence })) });
}

// Saves the word bank phrases I used in this try, as the records call judged them. A phrase only
// there by chance ("not_used"), or not judged, is not saved.
function saveFoundPhrases(userId, taskId, found, records) {
  const judged = Array.isArray(records.phrase_uses) ? records.phrase_uses : [];
  const uses = [];
  for (const f of found) {
    const use = judged.find((u) => u.phrase === f.phrase);
    if (use && use.use !== "not_used") uses.push({ phraseId: f.id, sentence: f.sentence, correct: use.use === "correct" });
  }
  savePhraseUses(userId, taskId, "task", uses);
}

// The C1 version of one try: the saved one, the one being written right now, or a new one (the C1
// call, then saved into the try's result). attempt = a row of getAttempts(). Returns the C1 version.
const c1Jobs = new Map(); // attempt id -> the promise of its C1 version
function ensureC1(curriculum, ai, userId, skill, attempt) {
  if (hasC1(attempt.result)) return Promise.resolve(attempt.result.c1_version);
  if (!c1Jobs.has(attempt.id)) {
    const job = ai
      .writeTaskC1({ curriculum, skill, topic: attempt.topic, text: attempt.text, result: attempt.result, userId })
      .then(({ c1Version }) => {
        updateAttemptResult(userId, attempt.id, (result) => {
          result.c1_version = c1Version;
        });
        return c1Version;
      })
      .finally(() => c1Jobs.delete(attempt.id));
    c1Jobs.set(attempt.id, job);
  }
  return c1Jobs.get(attempt.id);
}

// POST /api/today/hint { taskId, rung } -> { rung, hint, lastRung, name, itemId } (name = the rung's name)
// The hint is always about the newest try of the task, and about its first "not yet" item.
async function hint(body, curriculum, ai) {
  const attempts = getAttempts(currentUserId());
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  const state = taskState(attempts, body.taskId);
  if (state.passed) throw new AnalysisError("This task is already passed.", 409);
  if (state.revealed) throw new AnalysisError("No more hints: you have seen the " + versionName(curriculum) + " of this task.", 409);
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
    idea, questions: verdict.questions, level: getProfile(currentUserId()), goal: curriculum.level, userId: currentUserId(), skillId: skill.id,
    // The first question of an idea item never ends in an error: the check's own question or a plain one by the move.
    move: (skill.checklist.find((i) => i.id === itemId) || {}).move, questionFallback: true,
  };
  // The first hint of a language item skips "Locate" when the reason already names my words (firstRung()).
  const rung = body.rung === 1 ? firstRung(verdict.reason, last.text, idea) : body.rung;
  const answer = await getTaskHint(ai.askModel, item, rung);
  logUsage(currentUserId(), "action", "hint", { skillId: skill.id, taskId: body.taskId, itemId, rung: answer.rung });
  logUsage(currentUserId(), "action", "help_opened", { skillId: skill.id, taskId: body.taskId, itemId: "c-" + itemId, what: "hint", rung: answer.rung });
  // The rung is kept with the try, so "after hint 2 on that item" survives a reload and the server can check it
  // when a practice starts. A skill without the coach may then offer practice on this item (practice).
  rememberHint(currentUserId(), last.id, itemId, answer.rung);
  const practice = offersForTask({ userId: currentUserId(), curriculum, attempts: getAttempts(currentUserId()), taskId: body.taskId, noteOffers: true });
  return { ...answer, itemId, ...practiceField(practice) };
}

// POST /api/today/reveal { taskId } -> { taskId, c1Version, closed }
// closed = true when this reveal closed the task (false when it was already passed or used up).
// "Show me a C1 version": sends the C1 version of the newest try, written now if it is not there
// yet (the C1 call). Before a pass or the last try, this closes the task: no more checks or hints,
// and it stays not passed. The same skill then comes back as a new task on a new topic. The task
// is only closed once the C1 version is written: if that fails, nothing changes and I can ask again.
async function reveal(body, curriculum, ai) {
  const userId = currentUserId();
  const attempts = getAttempts(userId);
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) {
    throw new AnalysisError("Check your writing first. The " + versionName(curriculum) + " comes after you have tried.", 400);
  }
  const last = tries[tries.length - 1];
  if (!last.result || !Array.isArray(last.result.verdicts)) {
    throw new AnalysisError("There is no " + versionName(curriculum) + " for this try. Check your writing again to get one.", 409);
  }
  const c1Version = await ensureC1(curriculum, ai, userId, findSkill(curriculum, last.skillId), last);
  const state = taskState(getAttempts(userId), body.taskId);
  const closed = !state.passed && !state.usedUp && !state.revealed; // a passed or used-up task is already over
  if (closed) saveReveal(userId, body.taskId);
  logUsage(userId, "action", "reveal", {
    skillId: last.skillId,
    taskId: body.taskId,
    when: state.passed ? "after_pass" : state.usedUp ? "after_last_try" : "open",
  });
  return { taskId: body.taskId, c1Version, closed: closed || state.revealed };
}

// POST /api/today/c1 { taskId } -> { taskId, c1Version }
// The C1 version of the newest try, once I may see it (a pass or my last try; after "Show me a C1
// version" too). Usually written ahead right after the check, so this only waits for it.
async function c1(body, curriculum, ai) {
  const userId = currentUserId();
  const attempts = getAttempts(userId);
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  if (!canSeeC1(taskState(attempts, body.taskId))) {
    throw new AnalysisError("The " + versionName(curriculum) + " comes after a pass, after your last try, or when you ask for it.", 409);
  }
  const last = tries[tries.length - 1];
  const c1Version = await ensureC1(curriculum, ai, userId, findSkill(curriculum, last.skillId), last);
  return { taskId: body.taskId, c1Version };
}

// The one-step-up version of one try: the saved one, the one being written right now, or a new one (the
// step-up call, then saved into the try's result as step_up). attempt = a row of getAttempts() that passed.
// Counted like the C1 version (its own ai_calls purpose, not a daily check), but the budget gate still runs
// before the call. Returns { myBand, band, touches, bandReason, text, changes }.
const stepUpJobs = new Map(); // attempt id -> the promise of its step-up version
function ensureStepUp(curriculum, ai, userId, skill, attempt) {
  if (attempt.result && attempt.result.step_up && attempt.result.step_up.text) return Promise.resolve(attempt.result.step_up);
  if (!stepUpJobs.has(attempt.id)) {
    checkDailyLimit(userId);
    const job = ai
      .writeTaskStepUp({ curriculum, skill, topic: attempt.topic, text: attempt.text, result: attempt.result, userId })
      .then(({ stepUp: written }) => {
        updateAttemptResult(userId, attempt.id, (result) => {
          result.step_up = written;
        });
        logUsage(userId, "action", "stepup_written", { skillId: skill.id, taskId: attempt.taskId, myBand: written.myBand, band: written.band });
        return written;
      })
      .finally(() => stepUpJobs.delete(attempt.id));
    stepUpJobs.set(attempt.id, job);
  }
  return stepUpJobs.get(attempt.id);
}

// POST /api/today/stepup { taskId } -> { taskId, stepUp }
// Only on a try that passed (also a practice pass): after a "not yet", the last try or "Show me a C1 version"
// there is nothing to show (golden rule 3), and a pass the coach helped too much with is saved as not passed,
// so it has none either. It never changes progress, the ledger or the word bank.
async function stepUp(body, curriculum, ai) {
  const userId = currentUserId();
  const tries = getAttempts(userId).filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  const last = tries[tries.length - 1];
  if (!last.passed || !last.result || !Array.isArray(last.result.verdicts)) {
    throw new AnalysisError("The next-step version comes only after you pass a task.", 409);
  }
  const written = await ensureStepUp(curriculum, ai, userId, findSkill(curriculum, last.skillId), last);
  return { taskId: body.taskId, stepUp: written };
}

// POST /api/today/upgrade { taskId } -> { taskId, word_upgrade }
// The word upgrade of the newest try of the task: { from, to, meaning, partners? } (partners: "Goes with", see
// withPartners()) or null. The records call that writes it runs in the background after the check answer was
// sent (startRecords()), so this waits for it, like /api/today/c1 waits for the C1 version. The upgrade is a
// bonus: no upgrade, an unknown task or a records call that failed (logged, never shown) all answer null,
// never an error. No AI call here.
// The answer also carries `slips`: the right words for the try's slips ([{ words, fix }], rightWordsOf() in
// today.js), from the same records, so the page can show them under the accuracy line and the other issues.
async function upgrade(body, curriculum, ai, content) {
  if (typeof body.taskId !== "string") throw new AnalysisError("Send a taskId.", 400);
  const userId = currentUserId();
  const last = getAttempts(userId).filter((a) => a.taskId === body.taskId).pop();
  if (!last) return { taskId: body.taskId, word_upgrade: null, slips: [] };
  await recordsJobs.get(last.id); // never rejects
  const saved = getAttempts(userId).find((a) => a.id === last.id);
  const upgrades = saved && saved.result ? withPartners({ word_upgrade: saved.result.word_upgrade }, content).word_upgrade : null;
  return { taskId: body.taskId, word_upgrade: Array.isArray(upgrades) && upgrades.length > 0 ? upgrades[0] : null, slips: rightWordsOf(saved && saved.result) };
}

// POST /api/today/fix { taskId, key } -> { key, how_to_fix, example, correct, questions }
// "What to do" for one point of the newest try, written when I open it (task-fix.js, small model).
// key = "c-<item id>" (a checklist item or "c-accuracy") or "o-<n>" (other issue number n).
// Saved into the try's result, so opening it again (or after a reload) costs nothing.
async function fix(body, curriculum, ai) {
  const userId = currentUserId();
  const attempts = getAttempts(userId);
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  const last = tries[tries.length - 1];
  const result = last.result || {};
  const skill = findSkill(curriculum, last.skillId);
  const key = typeof body.key === "string" ? body.key : "";
  const issueAt = /^o-(\d+)$/.exec(key);
  const entry = key.startsWith("c-")
    ? (result.verdicts || []).find((v) => "c-" + v.id === key && v.verdict === "not_yet")
    : issueAt ? (result.other_issues || [])[Number(issueAt[1])] : null;
  if (!entry) throw new AnalysisError("There is nothing to fix for this point.", 400);
  const saved = (e) => ({ key, how_to_fix: e.how_to_fix, example: e.example || "", correct: e.correct || "", questions: e.questions || [] });
  if (typeof entry.how_to_fix === "string" && entry.how_to_fix !== "") return saved(entry);

  const isItem = key.startsWith("c-");
  const itemId = key.slice(2);
  const idea = isItem && isIdeaItem(skill, itemId);
  const answer = await getPointFix(ai.askModel, {
    kind: isItem ? "item" : "issue",
    skillTitle: skill.title,
    point: isItem ? (itemId === ACCURACY_ID ? curriculum.accuracy : skill.checklist.find((i) => i.id === itemId).text) : "",
    title: isItem ? "" : entry.title,
    quote: isItem ? entry.evidence : entry.quote,
    reason: isItem ? entry.reason : entry.explanation,
    writing: last.text,
    topic: last.topic,
    idea,
    askQuestions: idea && !(Array.isArray(entry.questions) && entry.questions.length > 0),
    c1Text: hasC1(result) ? result.c1_version.text : "",
    level: getProfile(userId),
    goal: curriculum.level,
    userId,
    skillId: skill.id,
    skillWords: skillWords(skill),
  });
  const updated = updateAttemptResult(userId, last.id, (r) => {
    const target = isItem ? r.verdicts.find((v) => "c-" + v.id === key) : r.other_issues[Number(issueAt[1])];
    target.how_to_fix = answer.how_to_fix;
    target.example = answer.example;
    if (!isItem) target.correct = answer.correct;
    if (answer.questions.length > 0) target.questions = answer.questions;
  });
  logUsage(userId, "action", "fix_opened", { skillId: skill.id, taskId: body.taskId, itemId: key });
  const now = isItem ? updated.verdicts.find((v) => "c-" + v.id === key) : updated.other_issues[Number(issueAt[1])];
  return saved(now);
}

// POST /api/today/explain { taskId, key } -> { key, answer, fallback, index, left }
// "I don't understand" on one point of "What to fix": the small model explains it another way
// (task-explain.js), for the newest try of the task. key = "c-<item id>" (a not-yet checklist item or
// "c-accuracy") or "o-<n>" (other issue number n). At most MAX_EXPLAINS_PER_ITEM per point; the replies
// are saved in the try's result (`explained`), so a reload brings them back. Counts toward the daily limit.
async function explain(body, curriculum, ai) {
  const userId = currentUserId();
  const attempts = getAttempts(userId);
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  const last = tries[tries.length - 1];
  const result = last.result || {};
  const skill = findSkill(curriculum, last.skillId);
  const key = typeof body.key === "string" ? body.key : "";
  const issueAt = /^o-(\d+)$/.exec(key);
  const isItem = key.startsWith("c-");
  const entry = isItem
    ? (result.verdicts || []).find((v) => "c-" + v.id === key && v.verdict === "not_yet")
    : issueAt ? (result.other_issues || [])[Number(issueAt[1])] : null;
  if (!entry) throw new AnalysisError("There is nothing to explain for this point.", 400);
  const earlier = Array.isArray((result.explained || {})[key]) ? result.explained[key] : [];
  if (earlier.length >= MAX_EXPLAINS_PER_ITEM) {
    throw new AnalysisError("That is " + MAX_EXPLAINS_PER_ITEM + " explanations of this point. Press “See an example”, or change your words and check again.", 429);
  }
  checkDailyLimit(userId);
  const itemId = key.slice(2);
  const askModel = (request, forUser) => ai.askModel({ ...request, purpose: "explain_item" }, forUser);
  const answer = await explainPoint(
    askModel,
    {
      point: isItem ? (itemId === ACCURACY_ID ? curriculum.accuracy : skill.checklist.find((i) => i.id === itemId).text) : "",
      quote: isItem ? entry.evidence : entry.quote,
      reason: isItem ? entry.reason : entry.explanation,
      writing: last.text,
      level: getProfile(userId),
      content: curriculum,
      idea: isItem && isIdeaItem(skill, itemId),
      userId,
      skillId: skill.id,
    },
    earlier.map((e) => ({ question: EXPLAIN_QUESTION, answer: e.answer }))
  );
  updateAttemptResult(userId, last.id, (r) => {
    r.explained = r.explained && typeof r.explained === "object" ? r.explained : {};
    (r.explained[key] = Array.isArray(r.explained[key]) ? r.explained[key] : []).push({ answer: answer.answer, fallback: answer.fallback });
  });
  logUsage(userId, "action", "explain_item", { skillId: skill.id, taskId: body.taskId, itemId: key, fallback: answer.fallback, n: earlier.length + 1 });
  logUsage(userId, "action", "help_opened", { skillId: skill.id, taskId: body.taskId, itemId: key, what: "explain" });
  return { key, answer: answer.answer, fallback: answer.fallback, index: earlier.length, left: MAX_EXPLAINS_PER_ITEM - earlier.length - 1 };
}

// POST /api/today/coach { taskId, key, action, answer?, text?, direction? } -> { ...reply, coach }
// One step of "Fix it together" (coach.js) on the newest try of the task. action = "start" (the
// opening question of a point that has none), "answer", "dont_know", "direction" (a choice on rung 3),
// "check_sentence" (text = my whole edited text), "explain" ("I don't understand") or "practice_keep" ("Keep
// trying the task": turns the offer to practise down, no call; see move-practice.js). The dialogue is
// saved in the try's result (`coach`), so a reload comes back to the same point. It never changes a
// pass: only the full check and isTaskPass() decide.
async function coach(sent, curriculum, ai) {
  // My text is tidied here too (spaces, COACHING-CHECK F5), so the full check, the saved text and the
  // same-text comparisons of the chat all read the same text as the check of the try.
  const body = typeof sent.text === "string" ? { ...sent, text: normaliseSpacing(sent.text) } : sent;
  const userId = currentUserId();
  const attempts = getAttempts(userId);
  const tries = attempts.filter((a) => a.taskId === body.taskId);
  if (typeof body.taskId !== "string" || tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  const task = taskState(attempts, body.taskId);
  if (task.passed) throw new AnalysisError("This task is already passed.", 409);
  if (task.revealed) throw new AnalysisError("You have seen the " + versionName(curriculum) + " of this task, so it is closed.", 409);
  if (task.usedUp) throw new AnalysisError("Every try of this task is used.", 409);
  const last = tries[tries.length - 1];
  const skill = findSkill(curriculum, last.skillId);
  if (!coachModeFor(skill.id)) throw new AnalysisError("Fix it together is not on for this skill.", 409);
  // An idea point is judged by the full check of my whole text, exactly like "Check my sentences" on a
  // later try (purpose coach_full_check in ai_calls). It reads my paragraph as it is now, never my Think
  // first notes: they were the plan for my first draft, and the coach may have helped me change it since
  // (23 Oct, live try 136). A notes field an older page still sends is ignored.
  const notes = [];
  const ctx = {
    skill, curriculum, result: last.result || {}, writing: last.text, topic: last.topic, level: getProfile(userId), userId, taskId: body.taskId,
    c1Text: hasC1(last.result) ? last.result.c1_version.text : "",
    notes,
    fullCheck: (text) => ai.checkTask({ curriculum, skill, topic: last.topic, text, notes, userId, purpose: "coach_full_check" }),
    // "Show me the answer": the answers already shown on the task's earlier tries, and how many are free.
    answersBefore: coachAnswers(attempts, body.taskId, last.id),
    freeAnswers: FREE_ANSWERS_PER_TASK,
  };
  const { store, reply } = await runCoach(ai.askModel, ctx, body);
  // A "start" must leave the point with a coach line: never save or answer a start that said nothing
  // (the page would wait for a line that never comes).
  if (body.action === "start" && !hasCoachTurn(store.points[body.key])) throw new AnalysisError(NO_START, 500);
  // A frame I used right goes into my word bank (source "coach"): the next tasks offer it under
  // "Try to use", and the usual Saved, Tried, Owned rules apply.
  if (reply.frame) {
    const saved = savePhrase(userId, { phrase: reply.frame.phrase, meaning: reply.frame.meaning, source: "coach", skillId: skill.id });
    reply.savedFrame = saved.alreadySaved ? "" : reply.frame.phrase;
  }
  delete reply.frame;
  const result = updateAttemptResult(userId, last.id, (r) => {
    r.coach = store;
  });
  logUsage(userId, "action", "coach", { skillId: skill.id, taskId: body.taskId, itemId: body.key, step: body.action, outcome: reply.outcome || reply.answered });
  return { ...reply, coach: coachFor(curriculum, skill, result, task, last.text) };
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
  // The rewrite is judged against the version it is about: the C1 version, or (version "stepup") the
  // one-step-up version of a try that passed.
  const stepUpVersion = body.version === "stepup";
  const version = stepUpVersion ? last.result && last.result.step_up : last.result && last.result.c1_version;
  if (!(version && version.text) || !canSeeC1(taskState(attempts, body.taskId)) || (stepUpVersion && !last.passed)) {
    throw new AnalysisError("Rewriting comes after you have seen the " + (stepUpVersion ? "next-step version" : versionName(curriculum)) + ".", 409);
  }
  checkDailyLimit(currentUserId());
  const skill = findSkill(curriculum, last.skillId);
  const c1 = version;
  const feedback = await getRewriteFeedback(ai.askModel, {
    skillTitle: skill.title,
    canDo: skill.canDo,
    original: last.text,
    c1Text: c1.text,
    changes: Array.isArray(c1.changes) ? c1.changes : [],
    rewrite: body.text,
    level: getProfile(currentUserId()),
    goal: curriculum.level,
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
  "/api/today/recheck": recheck,
  "/api/today/hint": hint,
  "/api/today/reveal": reveal,
  "/api/today/c1": c1,
  "/api/today/stepup": stepUp,
  "/api/today/upgrade": upgrade,
  "/api/today/fix": fix,
  "/api/today/explain": explain,
  "/api/today/rewrite": rewrite,
  "/api/today/coach": coach,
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
        const warmup = practiceId === null ? safeWarmup(currentUserId()) : null;
        const page = todayPage(curriculum, attempts, new Date(), practiceId, getSkillUseCounts(currentUserId()));
        // A task left open comes back with its checked result: the word upgrade goes with its partner phrases.
        if (page.open) page.open.result = withPartners(page.open.result, content);
        // A task left in the middle of "Fix it together" comes back at the same point.
        if (page.open && page.coachMode) {
          page.open.coach = coachFor(curriculum, findSkill(curriculum, page.skill.id), page.open.result, taskState(attempts, page.open.taskId), page.open.text);
        }
        // A task left in the middle of the "What to fix" list: the items that offer practice come back too.
        if (page.open && !page.coachMode) {
          Object.assign(page.open, practiceField(offersForTask({ userId: currentUserId(), curriculum, attempts, taskId: page.open.taskId })));
        }
        sendJson(response, 200, {
          ...page,
          words: todayWords(getBank(currentUserId()), coreWords, page.skill ? page.skill.id : null),
          // Today's daily warm-up (my own old slips) and the day's to-do, never on a practice task.
          warmup,
          todo: practiceId === null ? safeTodo(currentUserId(), content, warmup) : null,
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

module.exports = { handleTodayRoute, settleBackground };
