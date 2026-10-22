// "I don't understand" on every point of "What to fix" (COACHING-CHECK M3 and F4): the learner asks the
// coach to explain ONE point another way. It reuses the Free write coach (askCoach() in guided-fix.js)
// with the coach's own explain question (EXPLAIN_QUESTION in coach.js), and adds rules that the live
// trial of 22 Oct showed were needed:
// - the reply must quote at least one of the learner's own words (code checks it, and asks once more),
// - an example must be on another topic and show the SAME fault as the point (a rule in the prompt),
// - no whole sentence of the learner's writing, original or fixed (askCoach()'s own guard),
// - grammar words too hard for the learner's level are swapped for plain words (plain-words.js, in askCoach()),
// - when the small model cannot give a reply that follows the rules, a text from code is shown instead,
//   so the button never ends in an error.
// "askModel" is the small-model function from hint-ai.js; tests pass a fake one. The route
// (POST /api/today/explain in today-routes.js) saves the replies in the try's result and counts them.
const { askCoach, GuidedFixError, findSentence } = require("./guided-fix");
const { EXPLAIN_QUESTION } = require("./coach");
const { logUsage } = require("./usage-log");

const MAX_EXPLAINS_PER_ITEM = 3; // explanations of one point on one try
const FALLBACK_WORDS = 40; // the reason in the fallback text is cut to this many words

const EXPLAIN_RULES = `Extra rules for this explanation:
- Quote at least one stretch of the learner's own words in single quotes ('...'), so they can see which words you mean. An explanation that quotes none of their words is useless.
- Explain the point in another way than the first note did: say what a reader sees or cannot see, then what to do. Do not repeat the note.
- If you give an example, it must be on a completely different topic and show the SAME fault as the point and the same fix (a sentence that is only correct, or that shows another fault, is useless).
- Never write a corrected version of the learner's sentence, and never write a whole sentence of their text.`;

// What the learner sees when the small model cannot give a reply that follows the rules: the check's own
// reason in other words (code), their words, and where the example is. Never an error.
function fallbackText(point) {
  const reason = String(point.reason || "").trim().split(/\s+/).slice(0, FALLBACK_WORDS).join(" ");
  const quote = String(point.quote || "").trim();
  return (
    "Here it is another way. " +
    (quote ? "Look at ‘" + quote + "’ in your text. " : "") +
    (reason ? "The check found this: " + reason.replace(/[.!?]*$/, ".") + " " : "") +
    "Read the example on another topic (press “See an example”), then change your own words in the same way."
  );
}

// point = { point (what the checklist item asks for, or ""), quote, reason, writing, level, userId, skillId }.
// earlier = the replies already given for this point on this try: [{ question, answer }].
// Returns { answer, fallback } (fallback: true when the text came from code, not the model).
async function explainPoint(askModel, point, earlier = []) {
  const issue = {
    pattern: "",
    point: point.point || "",
    quote: point.quote || "",
    sentence: findSentence(point.writing, point.quote) || point.writing,
    writing: point.writing,
    explanation: point.reason || "",
    level: point.level,
  };
  try {
    const { answer } = await askCoach(askModel, { issue, question: EXPLAIN_QUESTION, earlier, mustQuote: true, extraRules: EXPLAIN_RULES, holdBack: null }, point.userId);
    return { answer, fallback: false };
  } catch (error) {
    if (!(error instanceof GuidedFixError) || error.status < 500) throw error;
    logUsage(point.userId, "quality", "explain_fallback", { skillId: point.skillId, purpose: "explain_item", message: error.message });
    return { answer: fallbackText(point), fallback: true };
  }
}

module.exports = { explainPoint, fallbackText, MAX_EXPLAINS_PER_ITEM, EXPLAIN_RULES, EXPLAIN_QUESTION };
