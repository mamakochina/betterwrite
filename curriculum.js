// Loads the curriculum (curriculum/C1.json) and the word bank files (vocab/C1.json,
// vocab/topics-C1.json), and checks them. Pure code: it only reads files, no database, no AI.
// Claude writes these files by hand, so the checks catch typos and missing pieces before
// the app uses them. Every problem is listed at once, so they can all be fixed in one go.
const fs = require("node:fs");
const path = require("node:path");
const { PATTERN_IDS } = require("./patterns");
const { ACCURACY_ID } = require("./ladder");

// Only C1 exists for now. The coach uses it whatever the profile says.
const LEVEL = "C1";

// The shape the files must have.
const STAGE_COUNT = 5;
const TOPICS_PER_SKILL = 5;
const MIN_CHECKLIST_ITEMS = 2;
const MAX_CHECKLIST_ITEMS = 5;
// What a checklist item is about: an "idea" (what the writing says: a claim, a reason, an
// example) or "language" (how it is said: grammar, word choice, punctuation). Only an idea
// can get thinking questions and thinking hints, because only an idea can be missing a thought.
const ITEM_KINDS = ["idea", "language"];

// Model texts are as short as the stage allows and precise: at most this many words per stage
// (stage limits in the file are 8-50, 25-90, 80-130, 150-220 and 220-300 words).
const MODEL_WORD_CAPS = { 1: 25, 2: 45, 3: 90, 4: 155, 5: 235 };

// The thinking moves an idea item can train (reasoning.js). Optional for now; if present it must be known.
const { isMove } = require("./reasoning");
const WORDS_PER_TOPIC = 6;
const MAX_MODEL_HIGHLIGHTS = 4; // key words marked in a model text on the skill card
const PLACEMENT_TOPICS = 3; // the placement check: I choose one of 3 topics
const MIN_LEVEL_QUESTIONS = 6; // the C1 level check: enough questions that each check can be new
const MIN_UPGRADE_WORDS = 30; // vocab/upgrades-C1.json: enough words for many rounds of 5

// An error that carries the full list of problems.
class CurriculumError extends Error {
  constructor(problems) {
    super("The curriculum files have problems:\n- " + problems.join("\n- "));
    this.problems = problems;
  }
}

// A non-empty string.
function isText(value) {
  return typeof value === "string" && value.trim() !== "";
}

// Same rule as countWords() in analyze.js (kept here so this file needs no AI code).
function countWords(text) {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

// Topics are compared without caring about capital letters or extra spaces.
function sameText(text) {
  return text.trim().toLowerCase();
}

// Adds a problem for each named field that is not a non-empty string.
// "See it done" in "Fix it together" (coach.js): an idea item may have two short examples of its move,
// on topics that are not in the skill's task list, with the part that does the job marked **like this**,
// and the shape in plain words (exampleShape).
const ITEM_EXAMPLES = 2;
const MAX_EXAMPLE_WORDS = 20;
function checkItemExamples(item, skill, label, problems) {
  if (item.kind !== "idea") problems.push(`${label}: only an idea item has "examples"`);
  if (typeof item.exampleShape !== "string" || item.exampleShape.trim() === "") problems.push(`${label}: "examples" need an "exampleShape" in plain words`);
  if (!Array.isArray(item.examples) || item.examples.length !== ITEM_EXAMPLES) {
    problems.push(`${label}: "examples" should list ${ITEM_EXAMPLES} short examples`);
    return;
  }
  item.examples.forEach((example, i) => {
    const where = `${label}, example ${i + 1}`;
    if (typeof example !== "string" || !/\*\*[^*]+\*\*/.test(example)) {
      problems.push(`${where}: mark the part that does the job with **...**`);
      return;
    }
    const words = example.replace(/\*\*/g, "").split(/\s+/).filter(Boolean).length;
    if (words > MAX_EXAMPLE_WORDS) problems.push(`${where}: ${words} words (at most ${MAX_EXAMPLE_WORDS})`);
    const topic = (skill.topics || []).find((t) => example.toLowerCase().includes(t.toLowerCase()));
    if (topic) problems.push(`${where}: it is on a task topic ("${topic}")`);
  });
}

function checkTextFields(object, fields, label, problems) {
  for (const field of fields) {
    if (!isText(object[field])) problems.push(`${label}: "${field}" is missing or empty`);
  }
}

// Checks curriculum/C1.json. Returns a list of problems (empty = all good).
function checkCurriculum(curriculum) {
  const problems = [];
  if (!curriculum || typeof curriculum !== "object") return ["curriculum: the file is not a JSON object"];

  if (curriculum.level !== LEVEL) problems.push(`curriculum: "level" should be "${LEVEL}"`);
  checkTextFields(curriculum, ["accuracy"], "curriculum", problems);

  // Stages: exactly 5, numbered 1 to 5, each with a name, a shape and [min, max] word limits.
  const stages = Array.isArray(curriculum.stages) ? curriculum.stages : [];
  if (stages.length !== STAGE_COUNT) problems.push(`curriculum: there should be ${STAGE_COUNT} stages, found ${stages.length}`);
  stages.forEach((stage, i) => {
    const label = `stage ${i + 1}`;
    if (stage.stage !== i + 1) problems.push(`${label}: "stage" should be ${i + 1}`);
    checkTextFields(stage, ["name", "shape"], label, problems);
    const words = stage.words;
    const goodLimits = Array.isArray(words) && words.length === 2 && words.every((n) => Number.isInteger(n) && n > 0) && words[0] < words[1];
    if (!goodLimits) problems.push(`${label}: "words" should be [min, max], two whole numbers with min below max`);
  });
  const stageByNumber = new Map(stages.map((stage) => [stage.stage, stage]));

  const skills = Array.isArray(curriculum.skills) ? curriculum.skills : [];
  if (skills.length === 0) problems.push("curriculum: there are no skills");

  // Every task topic in the file, so a model topic can be checked against all of them.
  const allTopics = new Set();
  for (const skill of skills) {
    if (Array.isArray(skill.topics)) skill.topics.filter(isText).forEach((topic) => allTopics.add(sameText(topic)));
  }

  const seenIds = new Set();
  const seenTopics = new Set();
  let lastStage = 0;
  skills.forEach((skill, i) => {
    const label = isText(skill.id) ? `skill ${skill.id}` : `skill number ${i + 1}`;

    if (!isText(skill.id)) problems.push(`${label}: "id" is missing or empty`);
    else if (seenIds.has(skill.id)) problems.push(`${label}: the id is used twice`);
    else seenIds.add(skill.id);

    // File order is teaching order, so stages may only go up.
    const stage = stageByNumber.get(skill.stage);
    if (!stage) problems.push(`${label}: "stage" ${skill.stage} is not one of the stages`);
    else if (skill.stage < lastStage) problems.push(`${label}: comes after a stage ${lastStage} skill (file order is teaching order)`);
    else lastStage = skill.stage;

    checkTextFields(skill, ["title", "canDo", "tip", "whenToUse"], label, problems);

    if (!Array.isArray(skill.usefulLanguage) || skill.usefulLanguage.length === 0 || !skill.usefulLanguage.every(isText)) {
      problems.push(`${label}: "usefulLanguage" should be a list of phrases`);
    }

    // Checklist: 2 to 5 items, each with its own id and a text the AI judges.
    if (!Array.isArray(skill.checklist)) {
      problems.push(`${label}: "checklist" is missing`);
    } else {
      if (skill.checklist.length < MIN_CHECKLIST_ITEMS || skill.checklist.length > MAX_CHECKLIST_ITEMS) {
        problems.push(`${label}: the checklist should have ${MIN_CHECKLIST_ITEMS}-${MAX_CHECKLIST_ITEMS} items, found ${skill.checklist.length}`);
      }
      const itemIds = new Set();
      skill.checklist.forEach((item, j) => {
        const itemLabel = `${label}, checklist item ${j + 1}`;
        checkTextFields(item, ["id", "name", "text"], itemLabel, problems);
        if (!ITEM_KINDS.includes(item.kind)) problems.push(`${itemLabel}: "kind" should be "idea" or "language"`);
        if (item.move !== undefined && !isMove(item.move)) problems.push(`${itemLabel}: "move" "${item.move}" is not a thinking move in reasoning.js`);
        if (item.examples !== undefined || item.exampleShape !== undefined) checkItemExamples(item, skill, itemLabel, problems);
        if (itemIds.has(item.id)) problems.push(`${itemLabel}: the id "${item.id}" is used twice`);
        // The task check judges the level's accuracy line under this id, so a checklist item can't use it.
        if (item.id === ACCURACY_ID) problems.push(`${itemLabel}: the id "${ACCURACY_ID}" is kept for the accuracy line`);
        itemIds.add(item.id);
      });
    }

    // Model: on a topic that is not a task topic, inside the stage's word limits, with its key words.
    if (!skill.model || typeof skill.model !== "object") {
      problems.push(`${label}: "model" is missing`);
    } else {
      checkTextFields(skill.model, ["topic", "text"], `${label}, model`, problems);
      if (isText(skill.model.topic) && allTopics.has(sameText(skill.model.topic))) {
        problems.push(`${label}: the model topic "${skill.model.topic}" is also a task topic`);
      }
      if (isText(skill.model.text) && stage && Array.isArray(stage.words)) {
        const count = countWords(skill.model.text);
        const [min, max] = stage.words;
        if (count < min || count > max) problems.push(`${label}: the model has ${count} words, stage ${stage.stage} needs ${min}-${max}`);
        const cap = MODEL_WORD_CAPS[stage.stage];
        if (cap && count > cap) problems.push(`${label}: the model has ${count} words, but model texts are as short as the stage allows (stage ${stage.stage}: at most ${cap})`);
      }
      // Highlight: the model's key words, marked on the skill card. Each is copied exactly from the text.
      const highlight = skill.model.highlight;
      if (!Array.isArray(highlight) || highlight.length === 0 || highlight.length > MAX_MODEL_HIGHLIGHTS || !highlight.every(isText)) {
        problems.push(`${label}, model: "highlight" should list 1-${MAX_MODEL_HIGHLIGHTS} key phrases from the text`);
      } else if (isText(skill.model.text)) {
        for (const phrase of highlight) {
          if (!skill.model.text.includes(phrase)) problems.push(`${label}, model: the highlight "${phrase}" is not in the model text`);
        }
      }
    }

    checkThink(skill, label, problems);

    if (!isText(skill.task)) problems.push(`${label}: "task" is missing or empty`);
    else if (!skill.task.includes("{topic}")) problems.push(`${label}: the task has no {topic}`);

    // Topics: exactly 5, and no topic used twice anywhere (topic words are looked up by topic).
    if (!Array.isArray(skill.topics) || skill.topics.length !== TOPICS_PER_SKILL || !skill.topics.every(isText)) {
      problems.push(`${label}: "topics" should be a list of ${TOPICS_PER_SKILL} topics`);
    } else {
      for (const topic of skill.topics) {
        if (seenTopics.has(sameText(topic))) problems.push(`${label}: the topic "${topic}" is used twice`);
        seenTopics.add(sameText(topic));
      }
    }

    // Patterns: ledger tags from patterns.js.
    if (!Array.isArray(skill.patterns)) {
      problems.push(`${label}: "patterns" should be a list of pattern tags`);
    } else {
      for (const pattern of skill.patterns) {
        if (!PATTERN_IDS.includes(pattern)) problems.push(`${label}: "${pattern}" is not a pattern in patterns.js`);
      }
    }
  });

  for (const stage of stages) {
    if (!skills.some((skill) => skill.stage === stage.stage)) problems.push(`stage ${stage.stage}: has no skills`);
  }

  // The placement check (3 topics to choose from) and the C1 level check (its questions).
  checkWritingCheck(curriculum.placement, "placement", "topics", PLACEMENT_TOPICS, PLACEMENT_TOPICS, allTopics, problems);
  checkWritingCheck(curriculum.levelCheck, "levelCheck", "questions", MIN_LEVEL_QUESTIONS, Infinity, allTopics, problems);
  return problems;
}

// Think first (optional): "think" has rows { id, label, ask, example } (optional: true for a row that may stay
// empty; backToPoint: true for a row whose job is to say the point again; needsChange: true for a row that must name a
// real change, so a label like 'enhances the environment' is not enough there) and an optional "arrow" (the small text on each arrow between two rows), and the model then needs "thinking": one short note for every row that is not optional (a note for an optional row is allowed).
function checkThink(skill, label, problems) {
  if (skill.think === undefined) {
    if (skill.model && skill.model.thinking !== undefined) problems.push(`${label}: the model has "thinking" but the skill has no "think" rows`);
    return;
  }
  const rows = skill.think && skill.think.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    problems.push(`${label}: "think" needs a list of "rows"`);
    return;
  }
  if (skill.think.arrow !== undefined && !isText(skill.think.arrow)) problems.push(`${label}: think "arrow" should be a short text`);
  const ids = new Set();
  rows.forEach((row, k) => {
    const rowLabel = `${label}, think row ${k + 1}`;
    checkTextFields(row, ["id", "label", "ask", "example"], rowLabel, problems);
    if (ids.has(row.id)) problems.push(`${rowLabel}: the id "${row.id}" is used twice`);
    if (row.backToPoint !== undefined && typeof row.backToPoint !== "boolean") problems.push(`${rowLabel}: "backToPoint" should be true or false`);
    if (row.needsChange !== undefined && typeof row.needsChange !== "boolean") problems.push(`${rowLabel}: "needsChange" should be true or false`);
    ids.add(row.id);
  });
  const needed = rows.filter((row) => !row.optional).length;
  const notes = skill.model && skill.model.thinking;
  if (!Array.isArray(notes) || !notes.every(isText) || notes.length < needed || notes.length > rows.length) {
    problems.push(`${label}: model "thinking" should have ${needed} to ${rows.length} notes (one for each row that is not optional, and optionally one for an optional row)`);
  }
}

// Checks the placement or level check part: { task with {topic}, words [min, max], and a list of
// topics or questions }. Their topics are new, so none may be a task topic or be used twice.
function checkWritingCheck(part, label, listName, min, max, taskTopics, problems) {
  if (!part || typeof part !== "object") {
    problems.push(`curriculum: "${label}" is missing`);
    return;
  }
  if (!isText(part.task)) problems.push(`${label}: "task" is missing or empty`);
  else if (!part.task.includes("{topic}")) problems.push(`${label}: the task has no {topic}`);
  const words = part.words;
  if (!(Array.isArray(words) && words.length === 2 && words.every((n) => Number.isInteger(n) && n > 0) && words[0] < words[1])) {
    problems.push(`${label}: "words" should be [min, max], two whole numbers with min below max`);
  }
  const list = part[listName];
  if (!Array.isArray(list) || list.length < min || list.length > max || !list.every(isText)) {
    const size = min === max ? `${min}` : `at least ${min}`;
    problems.push(`${label}: "${listName}" should be a list of ${size}`);
    return;
  }
  const seen = new Set();
  for (const topic of list) {
    if (seen.has(sameText(topic))) problems.push(`${label}: "${topic}" is in the list twice`);
    if (taskTopics.has(sameText(topic))) problems.push(`${label}: "${topic}" is also a task topic`);
    seen.add(sameText(topic));
  }
}

// Checks vocab/C1.json (the core word bank). skillIds = the ids from the curriculum.
function checkCoreWords(coreWords, skillIds) {
  const problems = [];
  if (!coreWords || typeof coreWords !== "object") return ["core words: the file is not a JSON object"];
  if (coreWords.level !== LEVEL) problems.push(`core words: "level" should be "${LEVEL}"`);

  // Groups: each has an id, a name, and links to real skills.
  const groups = Array.isArray(coreWords.groups) ? coreWords.groups : [];
  if (groups.length === 0) problems.push("core words: there are no groups");
  const groupIds = new Set();
  groups.forEach((group, i) => {
    const label = isText(group.id) ? `word group ${group.id}` : `word group number ${i + 1}`;
    checkTextFields(group, ["id", "name"], label, problems);
    if (groupIds.has(group.id)) problems.push(`${label}: the id is used twice`);
    groupIds.add(group.id);
    if (!Array.isArray(group.skills) || group.skills.length === 0) {
      problems.push(`${label}: "skills" should list at least one skill id`);
    } else {
      for (const id of group.skills) {
        if (!skillIds.includes(id)) problems.push(`${label}: "${id}" is not a skill in the curriculum`);
      }
    }
  });

  // Items: each phrase once, with a meaning, an example and a real group.
  const items = Array.isArray(coreWords.items) ? coreWords.items : [];
  if (items.length === 0) problems.push("core words: there are no phrases");
  const itemIds = new Set();
  const phrases = new Set();
  items.forEach((item, i) => {
    const label = isText(item.id) ? `phrase ${item.id}` : `phrase number ${i + 1}`;
    checkTextFields(item, ["id", "phrase", "meaning", "example"], label, problems);
    if (itemIds.has(item.id)) problems.push(`${label}: the id is used twice`);
    itemIds.add(item.id);
    if (isText(item.phrase)) {
      if (phrases.has(sameText(item.phrase))) problems.push(`${label}: the phrase "${item.phrase}" is in the list twice`);
      phrases.add(sameText(item.phrase));
    }
    if (!groupIds.has(item.group)) problems.push(`${label}: "${item.group}" is not one of the groups`);
  });

  for (const group of groups) {
    if (!items.some((item) => item.group === group.id)) problems.push(`word group ${group.id}: has no phrases`);
  }
  return problems;
}

// Checks vocab/topics-C1.json. taskTopics = every task topic in the curriculum.
// Every task topic needs exactly 6 words, and the file holds no other topics.
function checkTopicWords(topicWords, taskTopics) {
  const problems = [];
  if (!topicWords || typeof topicWords !== "object") return ["topic words: the file is not a JSON object"];
  if (topicWords.level !== LEVEL) problems.push(`topic words: "level" should be "${LEVEL}"`);
  const topics = topicWords.topics && typeof topicWords.topics === "object" ? topicWords.topics : {};

  for (const topic of taskTopics) {
    const label = `topic words for "${topic}"`;
    const words = topics[topic];
    if (!Array.isArray(words)) {
      problems.push(`${label}: missing`);
      continue;
    }
    if (words.length !== WORDS_PER_TOPIC) problems.push(`${label}: should have ${WORDS_PER_TOPIC} words, found ${words.length}`);
    const phrases = new Set();
    words.forEach((word, i) => {
      checkTextFields(word, ["phrase", "meaning"], `${label}, word ${i + 1}`, problems);
      if (isText(word.phrase) && phrases.has(sameText(word.phrase))) problems.push(`${label}: "${word.phrase}" is in the list twice`);
      if (isText(word.phrase)) phrases.add(sameText(word.phrase));
    });
  }

  for (const topic of Object.keys(topics)) {
    if (!taskTopics.includes(topic)) problems.push(`topic words for "${topic}": not a task topic (fix the spelling or remove it)`);
  }
  return problems;
}

// Is this phrase in the text as whole words (any capitals)?
function hasPhrase(text, phrase) {
  const escaped = phrase
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  return new RegExp("(^|[^A-Za-z])" + escaped + "(?![A-Za-z])", "i").test(text);
}

// Checks vocab/upgrades-C1.json (the Learn words list): each C1 word once, with the weak
// words it replaces, a meaning, an example with the C1 word, the same sentence with a weak
// word, and 2 wrong options for the games.
function checkUpgradeWords(upgradeWords) {
  const problems = [];
  if (!upgradeWords || typeof upgradeWords !== "object") return ["upgrade words: the file is not a JSON object"];
  if (upgradeWords.level !== LEVEL) problems.push(`upgrade words: "level" should be "${LEVEL}"`);
  const items = Array.isArray(upgradeWords.items) ? upgradeWords.items : [];
  if (items.length < MIN_UPGRADE_WORDS) problems.push(`upgrade words: there should be at least ${MIN_UPGRADE_WORDS} words, found ${items.length}`);
  const ids = new Set();
  const c1Words = new Set();
  items.forEach((item, i) => {
    const label = isText(item.id) ? `upgrade word ${item.id}` : `upgrade word number ${i + 1}`;
    checkTextFields(item, ["id", "c1", "meaning", "example", "weakSentence"], label, problems);
    if (ids.has(item.id)) problems.push(`${label}: the id is used twice`);
    ids.add(item.id);
    if (isText(item.c1)) {
      if (c1Words.has(sameText(item.c1))) problems.push(`${label}: the C1 word "${item.c1}" is in the list twice`);
      c1Words.add(sameText(item.c1));
    }
    const weak = Array.isArray(item.weak) ? item.weak : [];
    if (weak.length === 0 || !weak.every(isText)) {
      problems.push(`${label}: "weak" should list at least one weak word`);
    } else {
      if (weak.some((w) => w !== w.toLowerCase())) problems.push(`${label}: weak words should be lower case`);
      if (isText(item.c1) && weak.some((w) => sameText(w) === sameText(item.c1))) problems.push(`${label}: the C1 word is also a weak word`);
      if (isText(item.weakSentence) && !weak.some((w) => hasPhrase(item.weakSentence, w))) {
        problems.push(`${label}: "weakSentence" has none of the weak words`);
      }
    }
    if (isText(item.c1) && isText(item.example) && !hasPhrase(item.example, item.c1)) {
      problems.push(`${label}: "example" does not hold the C1 word "${item.c1}"`);
    }
    if (item.underline !== undefined && item.underline !== false) problems.push(`${label}: "underline" can only be false (leave it out otherwise)`);
    const distractors = Array.isArray(item.distractors) ? item.distractors : [];
    if (distractors.length !== 2 || !distractors.every(isText)) {
      problems.push(`${label}: "distractors" should be exactly 2 wrong words`);
    } else {
      for (const d of distractors) {
        if (isText(item.c1) && sameText(d) === sameText(item.c1)) problems.push(`${label}: a wrong word is the C1 word`);
        if (weak.some((w) => isText(w) && sameText(w) === sameText(d))) problems.push(`${label}: a wrong word is a weak word`);
      }
    }
  });
  return problems;
}

// Reads one JSON file. A missing file or broken JSON becomes a clear message with the file name.
function readJson(root, file) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
  } catch (error) {
    throw new CurriculumError([`${file}: could not be read (${error.message})`]);
  }
}

// Reads and checks all four files. Throws a CurriculumError listing every problem.
// root = the project folder (tests pass another folder).
function loadCurriculum(root = __dirname) {
  const curriculum = readJson(root, `curriculum/${LEVEL}.json`);
  const coreWords = readJson(root, `vocab/${LEVEL}.json`);
  const topicWords = readJson(root, `vocab/topics-${LEVEL}.json`);
  const upgradeWords = readJson(root, `vocab/upgrades-${LEVEL}.json`);

  const skills = Array.isArray(curriculum.skills) ? curriculum.skills : [];
  const skillIds = skills.map((skill) => skill.id);
  const taskTopics = skills.flatMap((skill) => (Array.isArray(skill.topics) ? skill.topics.filter(isText) : []));

  const problems = [
    ...checkCurriculum(curriculum),
    ...checkCoreWords(coreWords, skillIds),
    ...checkTopicWords(topicWords, taskTopics),
    ...checkUpgradeWords(upgradeWords),
  ];
  if (problems.length > 0) throw new CurriculumError(problems);
  return { curriculum, coreWords, topicWords, upgradeWords };
}

module.exports = { loadCurriculum, checkCurriculum, checkCoreWords, checkTopicWords, checkUpgradeWords, CurriculumError, LEVEL };
