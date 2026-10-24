// The task check: sends one try of a task to the AI, checks the answer, logs the cost, and lets
// code (ladder.js) decide whether it is a pass. The AI only judges each item; it never decides
// whether I move up (golden rule 1).
//
// A try is checked in parts (task-prompt.js), so the page waits only for the first one:
// - checkTask(): the fast check (verdicts, reasons, on topic, other issues, the first questions).
//   The pass is decided from it.
// - writeTaskC1(): the C1 version, only once I may see it (a pass, the last try, "Show me a C1 version").
// - checkTaskRecords(): the mistakes, correct uses and phrase uses for the ledger, in the background.
// What to do about one point is written when I open it (task-fix.js, small model).
//
// Each function takes the function that talks to the AI as its second argument, so the tests can
// pass a fake one and never call the real API. Every call is logged in ai_calls with its own purpose.
const Anthropic = require("@anthropic-ai/sdk");
const db = require("./db");
const { TASK_MODEL, TASK_EFFORT, RECORDS_MODEL, MAX_TOKENS } = require("./config");
const { AnalysisError, countWords, getClient, workOutCost, parseJsonAnswer } = require("./analyze");
const { isTaskPass, markSlips, fillTask, wordCountNote } = require("./ladder");
const prompts = require("./task-prompt");
const { validateTaskCheck, tidyTaskCheck, tidyRecords, tidyC1 } = require("./task-validate");
const { findSmallThings, normaliseSpacing } = require("./small-things");
const { getProfile } = require("./profile");
const { contentLevel } = require("./reader-level");
const { logUsage } = require("./usage-log");
const { currentUserId } = require("./people");

// A safety and cost cap only. The real word limits are per stage and only give a quiet note.
const MAX_TASK_WORDS = 600;
// The records and the C1 version are short answers: a smaller cap keeps a runaway answer cheap.
const MAX_EXTRA_TOKENS = 4000;

const insertCall = db.prepare(`
  INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

// The real AI call. Tests replace it with a fake.
function callTheApi(params) {
  return getClient().beta.messages.create(params);
}

// Everything the API needs for the fast check. The system prompt is one block marked for caching:
// the second try of the same skill can read it back from the cache at a tenth of the price.
// level = my target level (or my profile): the English the feedback is written in.
function buildRequest(curriculum, skill, taskText, text, level, notes = []) {
  const stage = curriculum.stages.find((s) => s.stage === skill.stage);
  return {
    model: TASK_MODEL,
    max_tokens: MAX_TOKENS,
    // If the model declines a request, the API retries it on another model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: prompts.buildTaskSystemPrompt(curriculum, skill, stage, level), cache_control: { type: "ephemeral" } }],
    output_config: {
      effort: TASK_EFFORT,
      format: { type: "json_schema", schema: prompts.buildTaskSchema(skill) },
    },
    messages: [{ role: "user", content: prompts.buildTaskUserMessage(taskText, text, notes) }],
  };
}

// The C1 version request: the same mid model, with what the fast check said.
function buildC1Request(curriculum, skill, taskText, text, level, result) {
  const stage = curriculum.stages.find((s) => s.stage === skill.stage);
  return {
    model: TASK_MODEL,
    max_tokens: MAX_EXTRA_TOKENS,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: prompts.buildC1SystemPrompt(curriculum, skill, stage, level), cache_control: { type: "ephemeral" } }],
    output_config: { effort: TASK_EFFORT, format: { type: "json_schema", schema: prompts.buildC1Schema() } },
    messages: [{ role: "user", content: prompts.buildC1UserMessage(taskText, text, result) }],
  };
}

// The records request: the small model, the same system prompt for every task of a level.
// curriculum = the level's curriculum (nothing = C1).
function buildRecordsRequest(taskText, text, phrases, curriculum) {
  return {
    model: RECORDS_MODEL,
    max_tokens: MAX_EXTRA_TOKENS,
    system: [{ type: "text", text: prompts.buildRecordsSystemPrompt(curriculum), cache_control: { type: "ephemeral" } }],
    output_config: { format: { type: "json_schema", schema: prompts.buildRecordsSchema() } },
    messages: [{ role: "user", content: prompts.buildRecordsUserMessage(taskText, text, phrases) }],
  };
}

// Sends one request and returns { answer, cost, cacheRead, ms, logCall, slip }: the parsed JSON
// answer, its cost, how many cached tokens were read, how long it took, a function that logs the
// call in ai_calls (success true / false), and one that writes an AI slip to the problem log.
// Throws an AnalysisError with a plain message when the call or its JSON fails (the failed call
// is logged first: we pay either way).
async function ask(createMessage, request, { userId, purpose, skillId }) {
  const slip = (name, details) => logUsage(userId, "quality", name, { skillId, purpose, ...details });
  const started = Date.now();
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
  const ms = Date.now() - started;

  // input_tokens in ai_calls is all input: normal + written to the cache + read from it.
  const usage = response.usage;
  const cacheWrite = usage.cache_creation_input_tokens || 0;
  const cacheRead = usage.cache_read_input_tokens || 0;
  const cost = workOutCost(response.model, usage.input_tokens, usage.output_tokens, cacheWrite, cacheRead);
  const logCall = (success) =>
    insertCall.run(userId, purpose, response.model, usage.input_tokens + cacheWrite + cacheRead, usage.output_tokens, cost, success ? 1 : 0);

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
  const rawText = (response.content.find((block) => block.type === "text") || {}).text;
  let answer;
  try {
    // The small model may wrap its JSON in a ```json fence; parseJsonAnswer() reads both.
    answer = parseJsonAnswer(rawText);
  } catch {
    logCall(false);
    slip("bad_json", { raw: rawText });
    throw new AnalysisError("The AI's answer was not valid JSON. Try again.", 502);
  }
  return { answer, rawText, cost, cacheRead, ms, outputTokens: usage.output_tokens, logCall, slip };
}

// Think first notes (pilot skills) as the check reads them: a short list of short strings, or [].
function thinkNotesOf(notes) {
  return Array.isArray(notes) ? notes.filter((n) => typeof n === "string" && n.trim() !== "").map((n) => n.trim().slice(0, 200)).slice(0, 6) : [];
}

// Checks one try (the fast check). input = { curriculum, skill, topic, text, notes?, rawText?, userId?, purpose?, level? }.
// notes = my Think first notes (pilot skills). level = my target level; when not given, it comes
// from my profile (reader-level.js). The AI reads the text with its spacing tidied (normaliseSpacing(),
// COACHING-CHECK F5): two texts that differ only in spaces are one text. rawText = the text as I typed
// it (default: text), which the small things are found in, so a double space is still a quiet note.
// Returns { result, passed, wordNote, costUsd, cacheReadTokens, ms, outputTokens }:
// - result: the checked answer (verdicts, on_topic, other_issues, summary; the word upgrade comes with the records), plus
//   small_things (found by code in small-things.js). No C1 version and no records yet.
// - passed: decided by code (isTaskPass): every checklist item, accuracy and on topic are
//   "met", and no small thing blocks
// - wordNote: a quiet note when the length is outside the stage's limits, otherwise null
async function checkTask(input, createMessage = callTheApi) {
  const { curriculum, skill, topic, userId = currentUserId(), purpose = "task_check" } = input;
  const typed = typeof input.rawText === "string" ? input.rawText : input.text;
  const text = normaliseSpacing(input.text);
  const thinkNotes = thinkNotesOf(input.notes);
  const level = input.level || getProfile(userId);

  // Never call the AI for empty text (cost guard).
  const words = typeof text === "string" ? countWords(text) : 0;
  if (words === 0) throw new AnalysisError("Write something first.", 400);
  if (words > MAX_TASK_WORDS) {
    throw new AnalysisError("That is too long for a task: " + words + " words. Keep it under " + MAX_TASK_WORDS + ".", 400);
  }

  const request = buildRequest(curriculum, skill, fillTask(skill, topic), text, level, thinkNotes);
  const { answer: result, rawText, cost, cacheRead, ms, outputTokens, logCall, slip } = await ask(createMessage, request, { userId, purpose, skillId: skill.id });

  const problems = validateTaskCheck(result, skill, text);
  if (problems.length > 0) {
    console.error("AI answer rejected:", problems);
    logCall(false);
    slip("rejected", { problems, raw: rawText });
    throw new AnalysisError("The AI's answer did not pass our checks. Try again.", 502);
  }

  // Smaller problems are fixed instead of rejected (a broken question, a hard grammar word).
  const notes = tidyTaskCheck(result, text, level, skill);
  if (notes.length > 0) {
    console.error("AI answer tidied:", notes);
    slip("tidied", { notes });
  }
  result.small_things = findSmallThings(typed);
  markSlips(skill, result); // stages 1-2: a not-yet accuracy line is "Good to fix", it does not stop the pass

  logCall(true);
  return {
    result,
    passed: isTaskPass(skill, result, text),
    wordNote: wordCountNote(curriculum.stages.find((s) => s.stage === skill.stage), text),
    costUsd: cost,
    cacheReadTokens: cacheRead,
    ms,
    outputTokens,
  };
}

// Writes the C1 version of one checked try. input = { curriculum, skill, topic, text, result,
// userId?, level?, purpose? } (result = that try's fast check). Returns { c1Version, costUsd }.
// A broken C1 version (a "from" not in my text, a "to" not in the C1 text) is an error: the page
// says so and I can ask again.
async function writeTaskC1(input, createMessage = callTheApi) {
  const { curriculum, skill, topic, text, result, userId = currentUserId(), purpose = "task_c1" } = input;
  const level = input.level || getProfile(userId);
  const request = buildC1Request(curriculum, skill, fillTask(skill, topic), text, level, result);
  const { answer, rawText, cost, logCall, slip } = await ask(createMessage, request, { userId, purpose, skillId: skill.id });
  // The check says every point is met: the new idea of a change, if any, is only an optional polish.
  const allMet = Boolean(result) && Array.isArray(result.verdicts) && result.verdicts.length > 0 && result.verdicts.every((v) => v.verdict === "met") && (!result.on_topic || result.on_topic.verdict === "met");
  const { c1, notes } = tidyC1(answer, text, level, allMet);
  if (!c1) {
    logCall(false);
    slip("rejected", { problems: notes, raw: rawText });
    throw new AnalysisError("The " + contentLevel(curriculum) + " version did not come out right. Try again.", 502);
  }
  if (notes.length > 0) slip("tidied", { notes });
  logCall(true);
  return { c1Version: c1, costUsd: cost };
}

// The records of one try for the ledger. input = { curriculum, skill, topic, text, phrases?, userId?, purpose? }
// (phrases = my saved word bank phrases code found in the text). Returns { records, costUsd }:
// records = { mistakes, correct_uses, phrase_uses, word_upgrade }, only entries that are really in my text
// (word_upgrade: at most one, in a list). The word upgrade is written by this call, not by the fast check.
async function checkTaskRecords(input, createMessage = callTheApi) {
  const { curriculum, skill, topic, text, phrases = [], userId = currentUserId(), purpose = "task_records" } = input;
  const request = buildRecordsRequest(fillTask(skill, topic), text, phrases, curriculum);
  const { answer, cost, logCall, slip } = await ask(createMessage, request, { userId, purpose, skillId: skill.id });
  const records = answer && typeof answer === "object" && !Array.isArray(answer) ? answer : {};
  const notes = tidyRecords(records, text, phrases);
  if (notes.length > 0) slip("tidied", { notes });
  logCall(true);
  return { records: { mistakes: records.mistakes, correct_uses: records.correct_uses, phrase_uses: records.phrase_uses, word_upgrade: records.word_upgrade }, costUsd: cost };
}

// ask(), callTheApi() and MAX_EXTRA_TOKENS are shared with task-stepup.js (the one-step-up version).
module.exports = { checkTask, writeTaskC1, checkTaskRecords, buildRequest, buildC1Request, buildRecordsRequest, thinkNotesOf, MAX_TASK_WORDS, ask, callTheApi, MAX_EXTRA_TOKENS };
