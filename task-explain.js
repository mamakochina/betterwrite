// "I don't understand" on every point of "What to fix" (COACHING-CHECK M3 and F4) and in the Fix it
// together chat (coach.js, its "explain" step): the learner asks the coach to explain ONE point another
// way. It reuses the Free write coach (askCoach() in guided-fix.js) with the explain question
// (EXPLAIN_QUESTION, below), and adds rules that the live trials of 22 Oct showed were needed:
// - the reply must quote at least one of the learner's own words (code checks it, and asks once more),
// - an example must be on another topic and show the SAME fault as the point (a rule in the prompt),
// - no whole sentence of the learner's writing, original or fixed (askCoach()'s own guard),
// - no words that would replace the learner's words (golden rule 3): a quoted word or short phrase that is
//   not the learner's own and not part of the one example sentence is a reply the code throws away
//   (replacementProblem()); the reply is asked again once, told what was wrong,
// - the reply never opens with "Yes" (the learner did not ask a yes/no question): code takes it away,
// - grammar words too hard for the learner's level are swapped for plain words (plain-words.js, in askCoach()),
// - when the small model cannot give a reply that follows the rules, a text from code is shown instead,
//   so the button never ends in an error.
// explainWithFallback() holds all of that in one place: explainPoint() (the "What to fix" list) and the
// chat's "explain" step both call it, so the two buttons can never follow different rules.
// "askModel" is the small-model function from hint-ai.js; tests pass a fake one. The route
// (POST /api/today/explain in today-routes.js) saves the replies in the try's result and counts them.
const { askCoach, GuidedFixError, findSentence, toWords } = require("./guided-fix");
const { logUsage } = require("./usage-log");

// The question both buttons ask the coach. It lives here (not in coach.js) because coach.js uses this
// file; coach.js and today-routes.js still export / import it under the same name.
const EXPLAIN_QUESTION = "Explain this point another way, with an example on another topic.";

const MAX_EXPLAINS_PER_ITEM = 3; // explanations of one point on one try
const FALLBACK_WORDS = 40; // the reason in the fallback text is cut to this many words
const EXAMPLE_WORDS = 5; // a quoted stretch this long (or one that ends with . ! or ?) is an example sentence

const EXPLAIN_RULES = `Extra rules for this explanation:
- Start with the explanation itself. Never start with "Yes" or "No": the learner asked you to explain, not a yes/no question.
- Quote at least one stretch of the learner's own words in single quotes ('...'), so they can see which words you mean. An explanation that quotes none of their words is useless.
- Explain the point in another way than the first note did: say what a reader sees or cannot see, then what to do. Do not repeat the note.
- Never give the words that would replace the learner's words: no corrected phrase, no "say X instead", no choice between two words. For a word pairing or a small word like a preposition, say that the pairing is the problem and what the rule is, but never name the word that fits.
- Show the rule in ONE example: a full sentence on a completely different topic, in single quotes, ending with a full stop. It must show the SAME fault as the point and the same fix (a sentence that is only correct, or that shows another fault, is useless). Do not quote a word or a short phrase from it on its own.
- Single quotes are only for the learner's own words and for that one example sentence. Never put any other word or phrase in quotes.
- Never write a corrected version of the learner's sentence, and never write a whole sentence of their text.`;

// The quoted parts of a reply: 'like this', "like this" or with curly quotes. A single quote only opens a
// quote after a space or a bracket, and an apostrophe between two letters stays inside the quote (so
// 'Don't leave early.' is one quote).
const QUOTED = /(?:^|[\s(])['‘]((?:[^'’]|(?<=\p{L})['’](?=\p{L}))+)['’]|["“]([^"”]+)["”]/gu;

// The words that would replace the learner's words (golden rule 3): every quoted word or short phrase (1 to
// 4 words) of the reply that is not a stretch of the learner's own writing and is not part of a quoted
// example sentence (5 or more words, or a capital letter at the start and . ! or ? at the end). Returns the
// phrases found.
function replacementPhrases(reply, writing) {
  const mine = " " + toWords(writing).join(" ") + " ";
  const quoted = [...String(reply).matchAll(QUOTED)].map((m) => (m[1] || m[2]).trim()).filter(Boolean);
  const isExample = (q) => (/^\p{Lu}.*[.!?]$/u.test(q)) || toWords(q).length >= EXAMPLE_WORDS;
  const examples = quoted.filter(isExample).map((q) => " " + toWords(q).join(" ") + " ");
  return quoted.filter((q) => {
    if (isExample(q)) return false;
    const words = " " + toWords(q).join(" ") + " ";
    if (words === "  ") return false;
    return !mine.includes(words) && !examples.some((e) => e.includes(words));
  });
}

// The problems a reply has for the retry (empty list = fine). "Yes" at the start is not a problem here:
// tidyExplain() takes it away before the checks.
function replacementProblem(reply, writing) {
  const found = replacementPhrases(reply, writing);
  if (found.length === 0) return [];
  return ["The answer puts " + found.map((f) => "'" + f + "'").join(", ") + " in quotes: those could replace the learner's own words. Quote only the learner's own words and one example sentence on another topic."];
}

// A reply never opens with "Yes" / "Yes," / "Yes." (the learner did not ask a yes/no question): the word is
// taken away and the next letter gets a capital. "Yes-no questions ..." is not touched.
function tidyExplain(reply) {
  const text = String(reply);
  const cut = text.replace(/^\s*yes(?=[\s,.!:;–—]|$)\s*[,.!:;–—-]*\s*/i, "");
  return cut === text ? text : cut.charAt(0).toUpperCase() + cut.slice(1);
}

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

// The one place where an explanation is asked, checked and, when the model fails twice, replaced by the
// code text. issue = { sentence, quote, explanation, pattern?, point?, level, writing? } as askCoach()
// wants it; writing = the learner's text (the words a quote may come from: their own); earlier = the
// replies already given for this point on this try: [{ question, answer }]; reason and quote = what
// fallbackText() says. userId, skillId and taskId go into the problem log; purpose names the button
// ("explain_item" for the list, "coach_explain" for the chat). Returns { answer, fallback } (fallback:
// true when the text came from code, not the model).
async function explainWithFallback(askModel, { issue, writing, earlier = [], reason = "", quote = "", userId, skillId, taskId, purpose }) {
  try {
    const { answer } = await askCoach(
      askModel,
      {
        issue,
        question: EXPLAIN_QUESTION,
        earlier,
        mustQuote: true,
        extraRules: EXPLAIN_RULES,
        holdBack: null,
        tidy: tidyExplain,
        extraProblems: (reply) => replacementProblem(reply, writing),
      },
      userId
    );
    return { answer, fallback: false };
  } catch (error) {
    if (!(error instanceof GuidedFixError) || error.status < 500) throw error;
    logUsage(userId, "quality", "explain_fallback", { skillId, taskId, purpose, message: error.message });
    return { answer: fallbackText({ reason, quote }), fallback: true };
  }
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
  return explainWithFallback(askModel, {
    issue,
    writing: point.writing,
    earlier,
    reason: point.reason,
    quote: point.quote,
    userId: point.userId,
    skillId: point.skillId,
    purpose: "explain_item",
  });
}

module.exports = { explainPoint, explainWithFallback, fallbackText, replacementPhrases, replacementProblem, tidyExplain, MAX_EXPLAINS_PER_ITEM, EXPLAIN_RULES, EXPLAIN_QUESTION };
