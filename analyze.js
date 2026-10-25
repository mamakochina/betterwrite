// Sends an essay to Claude, checks the answer, and logs the cost.
// The server (and later the test script in step 4) both call analyzeEssay().
const Anthropic = require("@anthropic-ai/sdk");
const db = require("./db");
const { MODEL, EFFORT, MAX_TOKENS, MIN_WORDS, MAX_WORDS, PRICES, CACHE_WRITE_PRICE, CACHE_READ_PRICE, PROVIDER_PRICE_FACTOR } = require("./config");
const { buildSystemPrompt, ANALYSIS_SCHEMA } = require("./prompt");
const { validateAnalysis, tidyAnalysisQuestions, tidyThinking } = require("./validate");
const { tidyPhraseUses } = require("./task-validate");
const { buildSkillsMessage, tidySkillUses } = require("./skill-uses");
const { findSentence } = require("./guided-fix");
const { getProfile } = require("./profile");
const { checkMonthlyBudget, checkPublicLimits, fakeAiOnly } = require("./cost-guard");
const { logUsage } = require("./usage-log");
const { currentUserId } = require("./people");

// An error whose message is safe to show to the user.
// "status" is the HTTP status code the server will send back.
class AnalysisError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function countWords(text) {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

// Reads the JSON in an AI answer. Some models wrap it in a ```json ... ``` block even when
// asked for plain JSON, so the fence is removed first. Throws if it is still not valid JSON.
function parseJsonAnswer(text) {
  const fenced = text.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return JSON.parse(fenced ? fenced[1] : text);
}

// Dollars for one call, or null if we don't know the model's price. Every AI call in the app
// works out its cost here. The list price is multiplied by PROVIDER_PRICE_FACTOR, because my
// provider charges more than the list price.
// cacheWrite and cacheRead are the input tokens written to or read from the prompt cache
// (only the task check uses caching, so they are 0 for every other call).
function workOutCost(model, inputTokens, outputTokens, cacheWrite = 0, cacheRead = 0, factor = PROVIDER_PRICE_FACTOR) {
  const price = PRICES[model];
  if (!price) return null;
  const input = inputTokens + cacheWrite * CACHE_WRITE_PRICE + cacheRead * CACHE_READ_PRICE;
  return ((input * price[0] + outputTokens * price[1]) / 1000000) * factor;
}

const insertCall = db.prepare(`
  INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

// In tests the AI client gets this in place of the internet: any call a test did not fake
// fails here, so no test can ever reach the real AI or spend money.
async function refuseRealCall() {
  throw new Error("Real AI calls are switched off in tests. Use a fake AI.");
}

// Every AI call in the app gets its client here, right before the call (hint-ai.js too).
// So this is where the monthly budget is checked: once it is used, no call goes out.
let client = null;
function getClient() {
  checkMonthlyBudget(); // throws the "budget is used" message
  checkPublicLimits(currentUserId()); // other people's daily and monthly dollar caps, and the pause switch
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new AnalysisError("The AI is not set up yet: the API key is missing. Add ANTHROPIC_API_KEY to the .env file, then restart the server.", 500);
  }
  if (!client) {
    // Reads the key from the environment. Under tests: no internet and no retries.
    client = fakeAiOnly() ? new Anthropic({ fetch: refuseRealCall, maxRetries: 0 }) : new Anthropic();
  }
  return client;
}

// The user message: my essay, and the saved word bank phrases code found in it (none = no
// <bank_phrases> part). They are here, not in the system prompt, so the cached prompt stays the same.
// skills = the ladder skills the check is asked about (skillsToJudge() in skill-uses.js).
function buildEssayMessage(text, phrases = [], skills = []) {
  let message = "<essay>\n" + text + "\n</essay>";
  if (phrases.length > 0) message += "\n\n<bank_phrases>\n" + phrases.map((p) => "- " + p).join("\n") + "\n</bank_phrases>";
  return message + buildSkillsMessage(skills);
}

// Returns { analysis, costUsd }. "purpose" is saved in ai_calls, so test runs
// can be told apart from real essays. phrases = my word bank phrases code found in the text
// (findPhraseUses() in word-bank.js); the answer says how each one is used (phrase_uses).
// skills = the ladder skills I have passed; the answer says which the text clearly shows (skill_uses).
// curriculum = the curriculum of the level I am learning, which names the bar of skill_uses (nothing = C1).
async function analyzeEssay(text, userId = currentUserId(), purpose = "essay_analysis", phrases = [], skills = [], curriculum) {
  const words = countWords(text);
  if (words < MIN_WORDS || words > MAX_WORDS) {
    const why = words < MIN_WORDS ? "Write something first." : "That is too long: " + words + " words. Keep it under " + MAX_WORDS + ".";
    throw new AnalysisError(why, 400);
  }

  const anthropic = getClient();

  let response;
  try {
    response = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      // If the model declines a request, the API retries it on another model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      // Cached: the prompt (with the band guide) is the same for every check, so a second
      // check within a few minutes reads it back at a tenth of the price.
      system: [{ type: "text", text: buildSystemPrompt(getProfile(userId), curriculum), cache_control: { type: "ephemeral" } }],
      output_config: {
        effort: EFFORT,
        format: { type: "json_schema", schema: ANALYSIS_SCHEMA },
      },
      messages: [{ role: "user", content: buildEssayMessage(text, phrases, skills) }],
    });
  } catch (error) {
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
  const model = response.model;
  const usage = response.usage;
  const cost = workOutCost(model, usage.input_tokens, usage.output_tokens, usage.cache_creation_input_tokens || 0, usage.cache_read_input_tokens || 0);
  const logCall = (success) =>
    insertCall.run(userId, purpose, model, response.usage.input_tokens, response.usage.output_tokens, cost, success ? 1 : 0);

  // Every AI slip is also written to the problem log (usage-log.js).
  const slip = (name, details) => logUsage(userId, "quality", name, { purpose, ...details });

  if (response.stop_reason === "refusal") {
    logCall(false);
    slip("refusal");
    throw new AnalysisError("The AI declined to analyze this text.", 422);
  }
  if (response.stop_reason === "max_tokens") {
    logCall(false);
    slip("max_tokens");
    throw new AnalysisError("The AI ran out of space before finishing. Try again.", 502);
  }

  let analysis;
  const textBlock = response.content.find((block) => block.type === "text");
  try {
    analysis = JSON.parse(textBlock.text);
  } catch {
    logCall(false);
    slip("bad_json", { raw: textBlock && textBlock.text });
    throw new AnalysisError("The AI's answer was not valid JSON. Try again.", 502);
  }

  const problems = validateAnalysis(analysis, text);
  if (problems.length > 0) {
    console.error("AI answer rejected:", problems);
    logCall(false);
    slip("rejected", { problems, raw: textBlock.text });
    throw new AnalysisError("The AI's answer did not pass our checks. Try again.", 502);
  }

  // The guided fix needs the whole sentence of each issue. Code finds it, not the AI.
  for (const issue of analysis.issues) issue.sentence = findSentence(text, issue.quote);

  // Phrase uses are kept only for the phrases code sent, once each. Code tidies them and
  // never rejects a check over them (as in the task check).
  const dropped = [];
  analysis.phrase_uses = tidyPhraseUses(analysis.phrase_uses, phrases, dropped);
  analysis.skill_uses = tidySkillUses(analysis.skill_uses, skills, text, analysis.mistakes, dropped);
  tidyAnalysisQuestions(analysis, text, getProfile(userId), dropped);
  tidyThinking(analysis, text, dropped); // after the questions: an idea note is one that kept its questions
  if (dropped.length > 0) slip("tidied", { notes: dropped });

  logCall(true);
  return { analysis, costUsd: cost };
}

module.exports = { analyzeEssay, buildEssayMessage, AnalysisError, countWords, getClient, parseJsonAnswer, workOutCost };
