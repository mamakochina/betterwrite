// The real AI call for hints and for judging practice answers.
// It uses the small, cheap model (HINT_MODEL) and logs tokens and cost in ai_calls.
// guided-fix.js receives this function, so tests can pass a fake one instead.
const Anthropic = require("@anthropic-ai/sdk");
const db = require("./db");
const { HINT_MODEL } = require("./config");
const { GuidedFixError } = require("./guided-fix");
const { parseJsonAnswer, getClient, workOutCost } = require("./analyze");
const { currentUserId } = require("./people");

const insertCall = db.prepare(`
  INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

// Asks the small model and returns the parsed JSON answer.
// maxTokens (optional) = a longer answer than the usual 1000 tokens (a whole practice set needs it).
async function askSmallModel({ system, user, schema, purpose, model: chosenModel, maxTokens }, userId = currentUserId()) {
  // The shared client (analyze.js) checks the monthly budget and the API key, and has no
  // internet under tests. Its message is passed on as the error type the hint routes know.
  let client;
  try {
    client = getClient();
  } catch (error) {
    throw new GuidedFixError(error.message, error.status || 500);
  }

  let response;
  try {
    response = await client.messages.create({
      model: chosenModel || HINT_MODEL,
      max_tokens: maxTokens || 1000,
      system,
      output_config: { format: { type: "json_schema", schema } },
      messages: [{ role: "user", content: user }],
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      throw new GuidedFixError("The API key was rejected. Check ANTHROPIC_API_KEY in .env.", 500);
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new GuidedFixError("Too many requests right now. Wait a minute and try again.", 429);
    }
    // Anything else from the AI service (for example a model the provider does not offer):
    // the details go to the server window, a plain message goes to the page.
    console.error("Small model call failed (" + HINT_MODEL + "):", error.message);
    if (error instanceof Anthropic.APIConnectionError) {
      throw new GuidedFixError("Could not reach the AI service. Check your internet connection and try again.", 502);
    }
    if (error instanceof Anthropic.APIError) {
      throw new GuidedFixError("The AI service had a problem. Wait a moment and try again.", 502);
    }
    throw error;
  }

  const model = response.model;
  const { input_tokens, output_tokens } = response.usage;
  const cost = workOutCost(model, input_tokens, output_tokens);

  let answer = null;
  try {
    answer = parseJsonAnswer(response.content.find((block) => block.type === "text").text);
  } catch {
    // answer stays null; we log the failed call below
  }
  insertCall.run(userId, purpose, model, input_tokens, output_tokens, cost, answer ? 1 : 0);
  if (!answer) throw new GuidedFixError("The AI's answer was not valid JSON. Try again.", 502);
  return answer;
}

module.exports = { askSmallModel };
