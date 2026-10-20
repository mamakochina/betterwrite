// The task check: sends one try of a task to the AI, checks the answer, logs the cost,
// and lets code (ladder.js) decide whether it is a pass. The AI only judges each item;
// it never decides whether I move up (golden rule 1).
//
// checkTask() takes the function that talks to the AI as its second argument, so the
// tests can pass a fake one and never call the real API.
const Anthropic = require("@anthropic-ai/sdk");
const db = require("./db");
const { TASK_MODEL, TASK_EFFORT, MAX_TOKENS } = require("./config");
const { AnalysisError, countWords, getClient, workOutCost } = require("./analyze");
const { isTaskPass, fillTask, wordCountNote } = require("./ladder");
const { buildTaskSystemPrompt, buildTaskUserMessage, buildTaskSchema } = require("./task-prompt");
const { validateTaskCheck, tidyTaskCheck } = require("./task-validate");
const { findSmallThings } = require("./small-things");
const { getProfile } = require("./profile");
const { logUsage } = require("./usage-log");
const { currentUserId } = require("./people");

// A safety and cost cap only. The real word limits are per stage and only give a quiet note.
const MAX_TASK_WORDS = 600;

const insertCall = db.prepare(`
  INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

// The real AI call. Tests replace it with a fake.
function callTheApi(params) {
  return getClient().beta.messages.create(params);
}

// Everything the API needs for one check. The system prompt is one block marked for
// caching: the second try of the same skill reads it back from the cache at a tenth of the price.
// level = my target level (or my profile): the English the feedback is written in.
function buildRequest(curriculum, skill, taskText, text, phrases = [], level, notes = []) {
  const stage = curriculum.stages.find((s) => s.stage === skill.stage);
  return {
    model: TASK_MODEL,
    max_tokens: MAX_TOKENS,
    // If the model declines a request, the API retries it on another model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: buildTaskSystemPrompt(curriculum, skill, stage, level), cache_control: { type: "ephemeral" } }],
    output_config: {
      effort: TASK_EFFORT,
      format: { type: "json_schema", schema: buildTaskSchema(skill) },
    },
    messages: [{ role: "user", content: buildTaskUserMessage(taskText, text, phrases, notes) }],
  };
}

// Checks one try. input = { curriculum, skill, topic, text, phrases?, userId?, purpose?, level? }.
// phrases = my saved word bank phrases that code found in the text (the AI says how each is used).
// level = my target level; when not given, it comes from my profile (reader-level.js).
// Returns { result, passed, wordNote, costUsd, cacheReadTokens }:
// - result: the AI's checked answer (verdicts, on_topic, other_issues, mistakes, correct_uses,
//   phrase_uses, word_upgrade, summary, c1_version), plus small_things (found by code in small-things.js)
// - passed: decided by code (isTaskPass): every checklist item, accuracy and on topic are
//   "met", and no small thing blocks
// - wordNote: a quiet note when the length is outside the stage's limits, otherwise null
async function checkTask(input, createMessage = callTheApi) {
  const { curriculum, skill, topic, text, phrases = [], userId = currentUserId(), purpose = "task_check" } = input;
  // Think first notes (pilot skills): a short list of short strings, or nothing.
  const thinkNotes = Array.isArray(input.notes) ? input.notes.filter((n) => typeof n === "string" && n.trim() !== "").map((n) => n.trim().slice(0, 200)).slice(0, 6) : [];
  const level = input.level || getProfile(userId);

  // Never call the AI for empty text (cost guard).
  const words = typeof text === "string" ? countWords(text) : 0;
  if (words === 0) throw new AnalysisError("Write something first.", 400);
  if (words > MAX_TASK_WORDS) {
    throw new AnalysisError("That is too long for a task: " + words + " words. Keep it under " + MAX_TASK_WORDS + ".", 400);
  }

  const request = buildRequest(curriculum, skill, fillTask(skill, topic), text, phrases, level, thinkNotes);

  let response;
  try {
    response = await createMessage(request);
  } catch (error) {
    if (error instanceof AnalysisError) throw error;
    if (error instanceof Anthropic.AuthenticationError) {
      throw new AnalysisError("The API key was rejected. Check ANTHROPIC_API_KEY in .env.", 500);
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new AnalysisError("Too many requests right now. Wait a minute and try again.", 429);
    }
    console.error("AI call failed:", error);
    if (error instanceof Anthropic.APIConnectionError) {
      throw new AnalysisError("Could not reach the AI service. Check your internet connection and try again.", 502);
    }
    throw new AnalysisError("The AI service had a problem. Wait a moment and try again.", 502);
  }

  // Log tokens and cost first, whatever happens next (we pay either way).
  // input_tokens in ai_calls is all input: normal + written to the cache + read from it.
  const usage = response.usage;
  const cacheWrite = usage.cache_creation_input_tokens || 0;
  const cacheRead = usage.cache_read_input_tokens || 0;
  const cost = workOutCost(response.model, usage.input_tokens, usage.output_tokens, cacheWrite, cacheRead);
  const logCall = (success) =>
    insertCall.run(userId, purpose, response.model, usage.input_tokens + cacheWrite + cacheRead, usage.output_tokens, cost, success ? 1 : 0);

  // Every AI slip is also written to the problem log (usage-log.js), with the skill.
  const slip = (name, details) => logUsage(userId, "quality", name, { skillId: skill.id, purpose, ...details });

  if (response.stop_reason === "refusal") {
    logCall(false);
    slip("refusal");
    throw new AnalysisError("The AI declined to check this text.", 422);
  }
  if (response.stop_reason === "max_tokens") {
    logCall(false);
    slip("max_tokens");
    throw new AnalysisError("The AI ran out of space before finishing. Try again.", 502);
  }

  let result;
  const rawText = (response.content.find((block) => block.type === "text") || {}).text;
  try {
    result = JSON.parse(rawText);
  } catch {
    logCall(false);
    slip("bad_json", { raw: rawText });
    throw new AnalysisError("The AI's answer was not valid JSON. Try again.", 502);
  }

  const problems = validateTaskCheck(result, skill, text);
  if (problems.length > 0) {
    console.error("AI answer rejected:", problems);
    logCall(false);
    slip("rejected", { problems, raw: rawText });
    throw new AnalysisError("The AI's answer did not pass our checks. Try again.", 502);
  }

  // Smaller problems are fixed instead of rejected: an example that uses my own words is
  // removed, and a broken C1 version is dropped. The rest of the check is still good.
  const notes = tidyTaskCheck(result, text, phrases, level, skill);
  if (notes.length > 0) {
    console.error("AI answer tidied:", notes);
    slip("tidied", { notes });
  }
  result.small_things = findSmallThings(text);

  logCall(true);
  return {
    result,
    passed: isTaskPass(skill, result, text),
    wordNote: wordCountNote(curriculum.stages.find((s) => s.stage === skill.stage), text),
    costUsd: cost,
    cacheReadTokens: cacheRead,
  };
}

module.exports = { checkTask, buildRequest, MAX_TASK_WORDS };
