// The two strong-model calls of build step 9: the placement check and the C1 level check.
// Each sends my writing to the AI, checks the answer, and logs the cost. Code decides what the
// answer means (placement.js, level-check.js); the AI never moves me on the ladder.
//
// Both take the function that talks to the AI as their last argument, so the tests can pass a
// fake one and never call the real API.
const Anthropic = require("@anthropic-ai/sdk");
const db = require("./db");
const { MODEL, EFFORT, MAX_TOKENS } = require("./config");
const { AnalysisError, countWords, getClient, workOutCost } = require("./analyze");
const { wordCountNote } = require("./ladder");
const { placementTask } = require("./placement");
const { levelTask } = require("./level-check");
const { buildPlacementSystemPrompt, buildPlacementSchema, buildLevelSystemPrompt, buildLevelUserMessage, LEVEL_SCHEMA } = require("./level-prompt");
const { validatePlacement, tidyPlacement, validateLevelCheck, tidyLevelCheck } = require("./level-validate");
const { getProfile } = require("./profile"); // my target level sets the English of the answer
const { logUsage } = require("./usage-log");
const { currentUserId } = require("./people");

// Safety and cost caps only. The real word limits are in the curriculum and only give a quiet note.
const MAX_PLACEMENT_WORDS = 400;
const MAX_LEVEL_WORDS = 500;

const insertCall = db.prepare(`
  INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

// The real AI call. Tests replace it with a fake.
function callTheApi(params) {
  return getClient().beta.messages.create(params);
}

// Never call the AI for empty or far too long text (cost guard).
function checkLength(text, max, what) {
  const words = typeof text === "string" ? countWords(text) : 0;
  if (words === 0) throw new AnalysisError("Write something first.", 400);
  if (words > max) throw new AnalysisError("That is too long for " + what + ": " + words + " words. Keep it under " + max + ".", 400);
}

// A quiet note when the length is outside the limits (never a block), otherwise null.
// part = curriculum.placement or curriculum.levelCheck ({ words: [min, max] }).
function lengthNote(part, text) {
  const note = wordCountNote(part, text);
  return note && { ...note, note: note.count + " words: aim for " + note.min + "-" + note.max + "." };
}

// The request for one check: the strong model, a system prompt, a schema, my writing.
function buildRequest(system, schema, taskText, text) {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    // If the model declines a request, the API retries it on another model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    output_config: { effort: EFFORT, format: { type: "json_schema", schema } },
    messages: [{ role: "user", content: buildLevelUserMessage(taskText, text) }],
  };
}

// Writes an AI slip to the problem log (usage-log.js).
const slip = (userId, name, details) => logUsage(userId, "quality", name, details);

// Sends the request, logs the cost (we pay either way), and returns { answer, cost, logCall }.
// logCall(success) must be called once the answer is checked.
async function ask(request, createMessage, userId, purpose) {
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

  const cost = workOutCost(response.model, response.usage.input_tokens, response.usage.output_tokens);
  const logCall = (success) =>
    insertCall.run(userId, purpose, response.model, response.usage.input_tokens, response.usage.output_tokens, cost, success ? 1 : 0);

  if (response.stop_reason === "refusal") {
    logCall(false);
    slip(userId, "refusal", { purpose });
    throw new AnalysisError("The AI declined to check this text.", 422);
  }
  if (response.stop_reason === "max_tokens") {
    logCall(false);
    slip(userId, "max_tokens", { purpose });
    throw new AnalysisError("The AI ran out of space before finishing. Try again.", 502);
  }
  const rawText = (response.content.find((block) => block.type === "text") || {}).text;
  try {
    return { answer: JSON.parse(rawText), cost, logCall };
  } catch {
    logCall(false);
    slip(userId, "bad_json", { purpose, raw: rawText });
    throw new AnalysisError("The AI's answer was not valid JSON. Try again.", 502);
  }
}

// Rejects the answer (and logs a failed call) when there are problems.
// log = { userId, purpose, answer }: for the problem log.
function rejectIf(problems, logCall, log) {
  if (problems.length === 0) return;
  console.error("AI answer rejected:", problems);
  logCall(false);
  slip(log.userId, "rejected", { purpose: log.purpose, problems, raw: JSON.stringify(log.answer) });
  throw new AnalysisError("The AI's answer did not pass our checks. Try again.", 502);
}

// The placement check. input = { curriculum, topic, text, userId?, purpose?, level? } (level = my target
// level, the English of the answer; when not given it comes from my profile).
// Returns { result, wordNote, costUsd }. result: { skills: [{ id, shown, evidence, reason }],
// band, band_reason, mistakes, summary }. Which skills count as passes is decided by placement.js.
async function checkPlacement(input, createMessage = callTheApi) {
  const { curriculum, topic, text, userId = currentUserId(), purpose = "placement_check" } = input;
  const level = input.level || getProfile(userId);
  checkLength(text, MAX_PLACEMENT_WORDS, "the placement paragraph");

  const system = buildPlacementSystemPrompt(curriculum, level);
  const request = buildRequest(system, buildPlacementSchema(curriculum), placementTask(curriculum, topic), text);
  const { answer, cost, logCall } = await ask(request, createMessage, userId, purpose);
  const log = { userId, purpose, answer };
  rejectIf(validatePlacement(answer, curriculum), logCall, log);

  const notes = tidyPlacement(answer, text);
  if (notes.length > 0) {
    console.error("AI answer tidied:", notes);
    slip(userId, "tidied", { purpose, notes });
  }
  logCall(true);
  return { result: answer, wordNote: lengthNote(curriculum.placement, text), costUsd: cost };
}

// The level check (C1 or B2, by the curriculum). input = { curriculum, question, text, userId?, purpose?, level? }.
// Returns { result, wordNote, costUsd }. result: { band, band_reason, evidence: [{ quote, point,
// kind }], missing, summary }.
async function checkLevel(input, createMessage = callTheApi) {
  const { curriculum, question, text, userId = currentUserId(), purpose = "level_check" } = input;
  const level = input.level || getProfile(userId);
  checkLength(text, MAX_LEVEL_WORDS, "the level check");

  const request = buildRequest(buildLevelSystemPrompt(curriculum, level), LEVEL_SCHEMA, levelTask(curriculum, question), text);
  const { answer, cost, logCall } = await ask(request, createMessage, userId, purpose);
  const log = { userId, purpose, answer };
  rejectIf(validateLevelCheck(answer), logCall, log);

  const { notes, usable } = tidyLevelCheck(answer, text);
  if (notes.length > 0) {
    console.error("AI answer tidied:", notes);
    slip(userId, "tidied", { purpose, notes });
  }
  rejectIf(usable ? [] : ["no evidence quote is in the writing"], logCall, log);
  logCall(true);
  return { result: answer, wordNote: lengthNote(curriculum.levelCheck, text), costUsd: cost };
}

module.exports = { checkPlacement, checkLevel, MAX_PLACEMENT_WORDS, MAX_LEVEL_WORDS };
