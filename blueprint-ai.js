// Asks a small AI model to word ONE writing topic for a focus pattern.
// The AI does not choose the pattern (blueprint.js does that in code) and it
// never sees the user's writing. It only gets the pattern name and description.
const db = require("./db");
const { TOPIC_MODEL } = require("./config");
const { PATTERNS } = require("./patterns");
const { getClient, workOutCost } = require("./analyze");
const { currentUserId } = require("./people");

const SYSTEM_PROMPT = `You write one short writing topic for an adult English learner.
The topic must be a plain subject to write about, under 20 words, in one line.
It should naturally give the learner chances to use the language point they are practicing.
Give ONLY the topic. Do not give ideas, arguments, opinions, an outline, advice or example sentences.
Do not mention the language point itself.
If a target level and a writing goal are given, the topic should suit that goal and be demanding enough for that level
(B1 = everyday subjects, B2 = familiar but abstract subjects, C1/C2 = subjects that need nuance and careful argument).
Academic = an essay-style subject, Professional = a workplace subject, IELTS/TOEFL = an exam-style prompt, General = everyday life.`;

const TIMEOUT_MS = 20000;

// "Target level: C1. Writing goal: Academic." (empty when no profile)
function targetLine(profile) {
  return profile ? " Target level: " + profile.targetLevel + ". Writing goal: " + profile.goal + "." : "";
}

// Returns the AI's topic text (blueprint.js cleans and checks it). Throws on failure.
async function writeTopic(patternId, profile = null, userId = currentUserId()) {
  const pattern = PATTERNS.find((p) => p.id === patternId);
  const response = await getClient().messages.create(
    {
      model: TOPIC_MODEL,
      max_tokens: 200,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: "Language point: " + (pattern ? pattern.description : patternId) + targetLine(profile) }],
    },
    { timeout: TIMEOUT_MS, maxRetries: 0 }
  );

  // Log tokens and cost, like every AI call.
  const { input_tokens, output_tokens } = response.usage;
  const cost = workOutCost(response.model, input_tokens, output_tokens);
  const block = response.content.find((b) => b.type === "text");
  db.prepare(
    "INSERT INTO ai_calls (user_id, purpose, model, input_tokens, output_tokens, cost_usd, success) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(userId, "blueprint_topic", response.model, input_tokens, output_tokens, cost, block ? 1 : 0);

  if (!block) throw new Error("The AI sent no text.");
  return block.text;
}

module.exports = { writeTopic, targetLine };
