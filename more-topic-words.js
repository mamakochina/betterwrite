// "More words" under "Words for this topic" (Today and Free write): each press shows 6 NEW words
// for the same topic, for inspiration. They never repeat a word already shown for that topic.
// - Set 0 = the first 6 words (topic-words.js: the vocab file, or my own topic's saved words).
// - Sets 1 to MAX_MORE_SETS: the small model writes each one once, with the same rules as the
//   first words, and is told every word shown before. Code checks them (checkTopicWords() in
//   word-bank.js drops repeats and bad phrases) and saves them per user, level and topic
//   (more_topic_words), so going back to a set already made costs nothing.
// - After the last set, the button goes back to set 0.
//
// "askModel" is the small-model function from hint-ai.js. Tests pass a fake one.
const { AnalysisError } = require("./analyze");
const { checkTopicWords } = require("./word-bank");
const { getMoreTopicWords, saveMoreTopicWords } = require("./word-bank-store");
const { wordsForTopic, topicWordsPrompt, TOPIC_WORDS_SCHEMA, TOPIC_WORDS_ASKED } = require("./topic-words");
const { getProfile } = require("./profile");
const { languageRules, contentLevel, levelBelow } = require("./reader-level");
const { TOPIC_MODEL } = require("./config");
const { logUsage } = require("./usage-log");
const { currentUserId } = require("./people");

const MAX_MORE_SETS = 4; // extra sets of 6 words per topic, after the first 6
const MORE_WORDS_ASKED = TOPIC_WORDS_ASKED; // the model writes 8, code keeps the first 6 good new ones (a repeat can be dropped)

// Which set to give when set "asked" is wanted and "made" extra sets are saved: never a set
// number that skips one (the next new set is made + 1), never more than MAX_MORE_SETS.
function setToGive(asked, made) {
  return Math.max(0, Math.min(asked, made + 1, MAX_MORE_SETS));
}

// The prompt: the rules of the first words, for 8 words, and never one already shown.
function moreWordsSystem(level, content) {
  return (
    topicWordsPrompt(contentLevel(content), levelBelow(content), MORE_WORDS_ASKED) +
    "\n\nThe learner has already seen the words inside <already_shown> tags for this topic and wants new ones for inspiration. " +
    "Give completely different words: never one of those, nor the same word with another article, ending or small change. " +
    "Look for other sides of the topic (causes, effects, people involved, solutions, judgements).\n\n" +
    languageRules(level, content)
  );
}

function moreWordsUser(topic, shown) {
  return "<topic>" + topic + "</topic>\n<already_shown>\n" + shown.map((phrase) => "- " + phrase).join("\n") + "\n</already_shown>";
}

// The words of set "asked" for a topic: { set, last, words: [{ phrase, meaning }] }.
// topicWords = the level's vocab/topics-<level>.json; content = the level's curriculum.
// Only a set never made before calls the AI (one small-model call, purpose "topic_words_more").
async function moreWordsForTopic(topicWords, topic, asked, askModel, userId = currentUserId(), content) {
  const level = contentLevel(content);
  const first = await wordsForTopic(topicWords, topic, askModel, userId, content);
  const made = getMoreTopicWords(userId, level, topic);
  const set = setToGive(asked, made.length);
  const answer = (words) => ({ set, last: set === MAX_MORE_SETS, words });
  if (set === 0) return answer(first);
  if (set <= made.length) return answer(made[set - 1]);

  const shown = [first, ...made].flat().map((w) => w.phrase);
  const reply = await askModel(
    { system: moreWordsSystem(getProfile(userId), content), user: moreWordsUser(topic, shown), schema: TOPIC_WORDS_SCHEMA, purpose: "topic_words_more", model: TOPIC_MODEL },
    userId
  );
  const { words, problems } = checkTopicWords(reply, { shown });
  if (problems.length > 0) {
    console.error("More topic words rejected:", problems);
    logUsage(userId, "quality", "rejected", { purpose: "topic_words_more", problems, raw: JSON.stringify(reply) });
    throw new AnalysisError("No new words just now. Try again in a moment.", 502);
  }
  saveMoreTopicWords(userId, level, topic, set, words);
  return answer(getMoreTopicWords(userId, level, topic)[set - 1]); // the saved set (the first one wins)
}

module.exports = { moreWordsForTopic, setToGive, moreWordsSystem, moreWordsUser, MAX_MORE_SETS, MORE_WORDS_ASKED };
