// "I don't understand" on every point of "What to fix" (COACHING-CHECK M3 and F4) and in the Fix it
// together chat (coach.js, its "explain" step): the learner asks the coach to explain ONE point another
// way. It reuses the Free write coach (askCoach() in guided-fix.js) with the explain question
// (EXPLAIN_QUESTION, below), and adds rules that the live trials of 22 Oct showed were needed:
// - the reply must quote at least one of the learner's own words (code checks it, and asks once more),
// - an example must be on another topic and show the RIGHT pattern for the same rule as the point (a rule in
//   the prompt); for a language point or an other issue (not an idea point) code also throws away a reply
//   whose example sentence repeats two words in a row of the learner's wrong words (exampleRepeatsMistake(),
//   22 Oct smoke test: 'She did a choice ...' for 'did a decision'),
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
- Show the rule in ONE example: a full sentence on a completely different topic, in single quotes, ending with a full stop. It shows the CORRECT pattern for the same rule as the point (the right way to write the kind of words the learner got wrong; a sentence that shows another rule is useless). It must never contain the learner's mistake, and never two of the learner's wrong words in a row; it may share at most the one key word. Do not quote a word or a short phrase from it on its own.
- Single quotes are only for the learner's own words and for that one example sentence. Never put any other word or phrase in quotes.
- Never write a corrected version of the learner's sentence, and never write a whole sentence of their text.`;

// The quoted parts of a reply: 'like this', "like this" or with curly quotes. A single quote only opens a
// quote after a space or a bracket, and an apostrophe between two letters stays inside the quote (so
// 'Don't leave early.' is one quote).
const QUOTED = /(?:^|[\s(])['‘]((?:[^'’]|(?<=\p{L})['’](?=\p{L}))+)['’]|["“]([^"”]+)["”]/gu;

// A quoted stretch this long (or one that looks like a sentence) is an example sentence, not a word pairing.
function isExampleQuote(q) {
  return (/^\p{Lu}.*[.!?]$/u.test(q)) || toWords(q).length >= EXAMPLE_WORDS;
}

// The quoted parts of a reply, trimmed.
function quotedParts(reply) {
  return [...String(reply).matchAll(QUOTED)].map((m) => (m[1] || m[2]).trim()).filter(Boolean);
}

// The words that would replace the learner's words (golden rule 3): every quoted word or short phrase (1 to
// 4 words) of the reply that is not a stretch of the learner's own writing and is not part of a quoted
// example sentence (5 or more words, or a capital letter at the start and . ! or ? at the end). Returns the
// phrases found.
function replacementPhrases(reply, writing) {
  const mine = " " + toWords(writing).join(" ") + " ";
  const quoted = quotedParts(reply);
  const isExample = isExampleQuote;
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

// Small words that do not make a two-word stretch a copy of the mistake on their own ("in the", "of the").
const ARTICLES = new Set(["a", "an", "the"]);
const FUNCTION_WORDS = new Set(["a", "an", "the", "of", "in", "on", "at", "to", "for", "by", "with", "from", "and", "or", "but", "is", "are", "was", "were", "be", "it", "its", "that", "this", "as"]);

// The two-word stretches of the learner's quoted wrong words (case and spaces ignored) that an example
// sentence of the reply repeats. The example is a quoted sentence that is not a stretch of the learner's own
// writing. One shared key word is fine ('depends' in 'It depends on how well ...'); two in a row ("did a")
// means the example repeats the mistake. Not counted: a stretch of two small words ("of the"), and an article
// plus a word ("a decision"): that is still the one key word, and the right example for "did a decision"
// ('She made a decision ...') contains it (real-AI smoke test, 22 Oct: it was refused for exactly that).
function repeatedMistakeWords(reply, writing, wrongWords) {
  const pairs = [];
  // wrongWords: one quote, or a list of quotes (the small slips point holds several); a pair never crosses two quotes.
  for (const quoteText of [].concat(wrongWords || [])) {
    const wrong = toWords(String(quoteText || ""));
    for (let i = 0; i + 1 < wrong.length; i++) {
      if (ARTICLES.has(wrong[i]) || (FUNCTION_WORDS.has(wrong[i]) && FUNCTION_WORDS.has(wrong[i + 1]))) continue;
      pairs.push(wrong[i] + " " + wrong[i + 1]);
    }
  }
  if (pairs.length === 0) return [];
  const mine = " " + toWords(writing).join(" ") + " ";
  const examples = quotedParts(reply)
    .filter((q) => isExampleQuote(q) && !mine.includes(" " + toWords(q).join(" ") + " "))
    .map((q) => " " + toWords(q).join(" ") + " ");
  return [...new Set(pairs)].filter((p) => examples.some((e) => e.includes(" " + p + " ")));
}

// The problem list for the retry (empty = fine). Only for a language point or an other issue: an idea point
// shows the same MOVE on another topic, so its example may share a word pair with the learner's writing.
function exampleRepeatsMistake(reply, writing, wrongWords) {
  const found = repeatedMistakeWords(reply, writing, wrongWords);
  if (found.length === 0) return [];
  return ["The example repeats the mistake: it uses " + found.map((f) => "'" + f + "'").join(", ") + " from the learner's wrong words. The one example sentence must show the CORRECT pattern on another topic, without two of the learner's wrong words in a row."];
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
// ("explain_item" for the list, "coach_explain" for the chat). idea = the point is an idea point (the
// example-repeats-the-mistake check is only for a language point or an other issue); wrong = the learner's
// wrong words that check reads (one quote or a list of quotes; default: quote). Returns
// { answer, fallback } (fallback: true when the text came from code, not the model).
async function explainWithFallback(askModel, { issue, writing, earlier = [], reason = "", quote = "", wrong, idea = false, userId, skillId, taskId, purpose }) {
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
        extraProblems: (reply) => [...replacementProblem(reply, writing), ...(idea ? [] : exampleRepeatsMistake(reply, writing, wrong || quote || issue.quote))],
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

// point = { point (what the checklist item asks for, or ""), quote, reason, writing, level, idea?, userId, skillId }.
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
    content: point.content,
  };
  return explainWithFallback(askModel, {
    issue,
    writing: point.writing,
    earlier,
    reason: point.reason,
    quote: point.quote,
    idea: Boolean(point.idea),
    userId: point.userId,
    skillId: point.skillId,
    purpose: "explain_item",
  });
}

module.exports = { explainPoint, explainWithFallback, fallbackText, replacementPhrases, replacementProblem, exampleRepeatsMistake, repeatedMistakeWords, tidyExplain, quotedParts, MAX_EXPLAINS_PER_ITEM, EXPLAIN_RULES, EXPLAIN_QUESTION };
