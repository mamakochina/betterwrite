// Loads the curriculum (curriculum/<level>.json) and the word bank files of a level
// (vocab/<level>.json, vocab/topics-<level>.json, vocab/upgrades-<level>.json), and checks them.
// Pure code: it only reads files, no database, no AI. Claude writes these files by hand, so the
// checks catch typos and missing pieces before the app uses them. Every problem is listed at
// once, so they can all be fixed in one go.
// The app teaches more than one level (CURRICULUM_LEVELS). loadLevels() loads every level that
// has a file, contentFor() picks the one a learner gets from the target level in their profile.
const fs = require("node:fs");
const path = require("node:path");
const { PATTERN_IDS } = require("./patterns");
const { ACCURACY_ID } = require("./ladder");

// C1 is the main level and always exists. It is also what a learner gets when nothing else fits.
const LEVEL = "C1";
// The levels that have (or may have) their own files, easiest first. A level is only on when its
// curriculum file exists; C1 must exist. A fixed list: the folder is never scanned.
const CURRICULUM_LEVELS = ["B2", "C1"];
// The CEFR levels in order, to find the nearest level that has files (a B1 learner gets B2).
const LEVEL_ORDER = ["A1", "A2", "B1", "B2", "C1", "C2"];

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
// of each level (C1 stage limits in the file are 8-50, 25-90, 80-130, 150-220 and 220-280 words).
const MODEL_WORD_CAPS = {
  C1: { 1: 25, 2: 45, 3: 90, 4: 155, 5: 235 },
  B2: { 1: 25, 2: 40, 3: 80, 4: 130, 5: 200 },
};

// The thinking moves an idea item can train (reasoning.js). Optional for now; if present it must be known.
const { isMove, isFault, isPlanLink, PLAN_LINKS, RELATIONS } = require("./reasoning");
const WORDS_PER_TOPIC = 6;
const MAX_MODEL_HIGHLIGHTS = 4; // key words marked in a model text on the skill card
const PLACEMENT_TOPICS = 3; // the placement check: I choose one of 3 topics
const MIN_LEVEL_QUESTIONS = 6; // the level check: enough questions that each check can be new
const MIN_UPGRADE_WORDS = 30; // vocab/upgrades-<level>.json: enough words for many rounds of 5
// vocab/upgrades-<level>.json: each word also lists 2 or 3 partner phrases of 2 to 5 words, the stronger word
// with its most common partners ("a substantial increase"), so Learn can teach the whole phrase.
const MIN_PARTNERS = 2;
const MAX_PARTNERS = 3;
const MIN_PARTNER_WORDS = 2;
const MAX_PARTNER_WORDS = 5;
// A partner phrase never holds these: the word bank could never find "someone" or "your" in a learner's text.
const PARTNER_PLACEHOLDERS = ["someone", "someone's", "something", "one's", "you", "your"];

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

// Every id in a level's files starts with the level ("b2-"), so a skill, word group, phrase or Learn
// word of one level can never clash with another level's in the database. C1 keeps the ids it had.
function idPrefix(level) {
  return level === LEVEL ? "" : level.toLowerCase() + "-";
}

// Adds a problem when an id does not start with the level's prefix (nothing to check for C1).
function checkIdPrefix(id, level, label, problems) {
  const prefix = idPrefix(level);
  if (prefix !== "" && isText(id) && !id.startsWith(prefix)) problems.push(`${label}: the id should start with "${prefix}"`);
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

// Checks curriculum/<level>.json. Returns a list of problems (empty = all good).
function checkCurriculum(curriculum, level = LEVEL) {
  const problems = [];
  if (!curriculum || typeof curriculum !== "object") return ["curriculum: the file is not a JSON object"];

  if (curriculum.level !== level) problems.push(`curriculum: "level" should be "${level}"`);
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
    checkIdPrefix(skill.id, level, label, problems);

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
        if (item.faults !== undefined) {
          if (item.kind !== "idea") problems.push(`${itemLabel}: only an idea item has "faults"`);
          if (!Array.isArray(item.faults) || !item.faults.every((id) => isFault(id))) problems.push(`${itemLabel}: "faults" should be a list of fault ids from reasoning.js (an empty list means no fault tag)`);
        }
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
        const cap = (MODEL_WORD_CAPS[level] || {})[stage.stage];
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

    checkThink(skill, label, problems, allTopics);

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

  // The placement check (3 topics to choose from) and the level check (its questions).
  checkWritingCheck(curriculum.placement, "placement", "topics", PLACEMENT_TOPICS, PLACEMENT_TOPICS, allTopics, problems);
  checkWritingCheck(curriculum.levelCheck, "levelCheck", "questions", MIN_LEVEL_QUESTIONS, Infinity, allTopics, problems);
  return problems;
}

// Think first (optional): "think" has rows { id, label, ask, example } (optional: true for a row that may stay
// empty; backToPoint: true for a row whose job is to say the point again; needsChange: true for a row that must name a
// real change, so a label like 'enhances the environment' is not enough there) and an optional "arrow" (the small text on each arrow between two rows), and the model then needs "thinking": one short note for every row that is not optional (a note for an optional row is allowed).
//
// More optional fields (COACH-SPREAD): "relation" says how the notes relate ("cause" is the default, "contrast" or "add"
// for the linked-sentence skills, "plan" for the plan of a paragraph or an essay: each row after the first has a "link",
// what that note does for the note before it, see PLAN_LINKS in reasoning.js), "faults" lists the fault ids the check may name (reasoning.js), "tests" replaces the
// self-tests of the skill's moves ({ name, ask } each), "linking" lists the linking words of each arrow, and a row may
// have a "move" (the thinking move its note shows in the model: "See the move" in Fix it together reads it; it should
// be a move of one of the skill's items; "item" says which idea item (an id, or a list of ids) the row's note shows, which
// is how "See the move" finds the note when several items share a move). A row's example is never on a task topic.
function checkThink(skill, label, problems, taskTopics = new Set()) {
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
  if (skill.think.relation !== undefined && !RELATIONS.includes(skill.think.relation)) problems.push(`${label}: think "relation" should be one of ${RELATIONS.join(", ")}`);
  if (skill.think.faults !== undefined) {
    if (!Array.isArray(skill.think.faults) || skill.think.faults.length === 0) problems.push(`${label}: think "faults" should be a list of fault ids`);
    else for (const id of skill.think.faults) if (!isFault(id)) problems.push(`${label}: think fault "${id}" is not a fault in reasoning.js`);
  }
  if (skill.think.tests !== undefined) {
    if (!Array.isArray(skill.think.tests) || skill.think.tests.length === 0 || !skill.think.tests.every((t) => t && isText(t.name) && isText(t.ask))) {
      problems.push(`${label}: think "tests" should be a list of { name, ask }`);
    }
  }
  if (skill.think.linking !== undefined) {
    const lists = skill.think.linking;
    if (!Array.isArray(lists) || lists.length === 0 || lists.length > rows.length - 1 || !lists.every((words) => Array.isArray(words) && words.length > 0 && words.every(isText))) {
      problems.push(`${label}: think "linking" should be one list of linking words for each arrow (at most ${rows.length - 1})`);
    }
  }
  const itemMoves = (skill.checklist || []).map((item) => item.move).filter(Boolean);
  const ids = new Set();
  rows.forEach((row, k) => {
    const rowLabel = `${label}, think row ${k + 1}`;
    checkTextFields(row, ["id", "label", "ask", "example"], rowLabel, problems);
    if (ids.has(row.id)) problems.push(`${rowLabel}: the id "${row.id}" is used twice`);
    // A "plan" skill: every row after the first says what it does for the note before it (reasoning.js PLAN_LINKS).
    if (skill.think.relation === "plan" && k > 0 && !isPlanLink(row.link)) problems.push(`${rowLabel}: a plan row after the first needs a "link" (one of ${Object.keys(PLAN_LINKS).join(", ")})`);
    if (row.item !== undefined) {
      const ids = [].concat(row.item);
      const ideaIds = (skill.checklist || []).filter((item) => item.kind === "idea").map((item) => item.id);
      if (ids.length === 0 || !ids.every((id) => ideaIds.includes(id))) problems.push(`${rowLabel}: "item" should name an idea item of the skill (one of ${ideaIds.join(", ")})`);
    }
    if (row.link !== undefined && skill.think.relation !== "plan") problems.push(`${rowLabel}: only the rows of a "plan" skill have a "link"`);
    if (row.backToPoint !== undefined && typeof row.backToPoint !== "boolean") problems.push(`${rowLabel}: "backToPoint" should be true or false`);
    if (row.needsChange !== undefined && typeof row.needsChange !== "boolean") problems.push(`${rowLabel}: "needsChange" should be true or false`);
    if (row.move !== undefined) {
      if (!isMove(row.move)) problems.push(`${rowLabel}: "move" "${row.move}" is not a thinking move in reasoning.js`);
      else if (!itemMoves.includes(row.move)) problems.push(`${rowLabel}: the move "${row.move}" is not the move of any checklist item of the skill`);
    }
    if (isText(row.example)) {
      const topic = [...taskTopics].find((t) => row.example.toLowerCase().includes(t));
      if (topic) problems.push(`${rowLabel}: the example is on a task topic ("${topic}")`);
    }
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

// Checks vocab/<level>.json (the core word bank). skillIds = the ids from the curriculum.
function checkCoreWords(coreWords, skillIds, level = LEVEL) {
  const problems = [];
  if (!coreWords || typeof coreWords !== "object") return ["core words: the file is not a JSON object"];
  if (coreWords.level !== level) problems.push(`core words: "level" should be "${level}"`);

  // Groups: each has an id, a name, and links to real skills.
  const groups = Array.isArray(coreWords.groups) ? coreWords.groups : [];
  if (groups.length === 0) problems.push("core words: there are no groups");
  const groupIds = new Set();
  groups.forEach((group, i) => {
    const label = isText(group.id) ? `word group ${group.id}` : `word group number ${i + 1}`;
    checkTextFields(group, ["id", "name"], label, problems);
    checkIdPrefix(group.id, level, label, problems);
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
    checkIdPrefix(item.id, level, label, problems);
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

// Checks vocab/topics-<level>.json. taskTopics = every task topic in the curriculum.
// Every task topic needs exactly 6 words, and the file holds no other topics.
function checkTopicWords(topicWords, taskTopics, level = LEVEL) {
  const problems = [];
  if (!topicWords || typeof topicWords !== "object") return ["topic words: the file is not a JSON object"];
  if (topicWords.level !== level) problems.push(`topic words: "level" should be "${level}"`);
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

// The words of a text, lower case, with ' or - inside a word ("long-term").
// Same rule as wordsOf() in word-bank.js (kept here so this file needs no other code).
function lowerWords(text) {
  return String(text).toLowerCase().replace(/[’‘]/g, "'").match(/[a-z]+(?:['-][a-z]+)*/g) || [];
}

// A word and its simple forms: "mitigate" -> mitigates, mitigated, mitigating; "stem" -> stemmed,
// stemming; "primary" -> primarily; "substantial" -> substantially.
function simpleForms(word) {
  const forms = new Set([word, word + "s", word + "es", word + "d", word + "ed", word + "ing", word + "ly"]);
  const last = word[word.length - 1];
  forms.add(word + last + "ed").add(word + last + "ing"); // a doubled last letter
  if (word.endsWith("e")) forms.add(word.slice(0, -1) + "ing");
  if (word.endsWith("y")) for (const end of ["ies", "ied", "ily"]) forms.add(word.slice(0, -1) + end);
  return forms;
}

// Does the phrase hold the stronger word (one word or several) next to each other, each as itself
// or a simple form? "a substantial increase" holds "substantial"; "disputed" is a form of "dispute".
function holdsWord(phrase, stronger) {
  const words = lowerWords(phrase);
  const wanted = lowerWords(stronger);
  if (wanted.length === 0) return false;
  for (let i = 0; i + wanted.length <= words.length; i++) {
    if (wanted.every((w, k) => simpleForms(w).has(words[i + k]))) return true;
  }
  return false;
}

// Checks the partner phrases of one Learn word: 2 or 3 phrases of 2 to 5 words, each with the stronger
// word (or a simple form of it), none twice, no placeholder word, and at least one word for word in
// the example. (That the phrases differ in their partner word is checked on the real files in
// test/curriculum.test.js.)
function checkPartners(item, label, problems) {
  const partners = item.partners;
  if (!Array.isArray(partners) || partners.length < MIN_PARTNERS || partners.length > MAX_PARTNERS || !partners.every(isText)) {
    problems.push(`${label}: "partners" should list ${MIN_PARTNERS} or ${MAX_PARTNERS} partner phrases`);
    return;
  }
  const seen = new Set();
  for (const phrase of partners) {
    const where = `${label}, partner "${phrase}"`;
    const count = countWords(phrase);
    if (count < MIN_PARTNER_WORDS || count > MAX_PARTNER_WORDS) {
      problems.push(`${where}: should have ${MIN_PARTNER_WORDS} to ${MAX_PARTNER_WORDS} words, found ${count}`);
    }
    if (isText(item.c1) && !holdsWord(phrase, item.c1)) problems.push(`${where}: does not hold the stronger word "${item.c1}"`);
    const placeholder = lowerWords(phrase).find((w) => PARTNER_PLACEHOLDERS.includes(w));
    if (placeholder) problems.push(`${where}: has the placeholder word "${placeholder}"`);
    if (seen.has(sameText(phrase))) problems.push(`${where}: is in the list twice`);
    seen.add(sameText(phrase));
  }
  if (isText(item.example) && !partners.some((phrase) => hasPhrase(item.example, phrase))) {
    problems.push(`${label}: none of the "partners" is word for word in the example`);
  }
}

// Checks vocab/upgrades-<level>.json (the Learn words list): each stronger word once, with the weak
// words it replaces, a meaning, an example with the stronger word, the same sentence with a weak
// word, 2 wrong options for the games and 2 or 3 partner phrases. The key that holds the stronger
// word is called "c1" in every level's file (a name from history).
function checkUpgradeWords(upgradeWords, level = LEVEL) {
  const problems = [];
  if (!upgradeWords || typeof upgradeWords !== "object") return ["upgrade words: the file is not a JSON object"];
  if (upgradeWords.level !== level) problems.push(`upgrade words: "level" should be "${level}"`);
  const items = Array.isArray(upgradeWords.items) ? upgradeWords.items : [];
  if (items.length < MIN_UPGRADE_WORDS) problems.push(`upgrade words: there should be at least ${MIN_UPGRADE_WORDS} words, found ${items.length}`);
  const ids = new Set();
  const c1Words = new Set();
  items.forEach((item, i) => {
    const label = isText(item.id) ? `upgrade word ${item.id}` : `upgrade word number ${i + 1}`;
    checkTextFields(item, ["id", "c1", "meaning", "example", "weakSentence"], label, problems);
    checkIdPrefix(item.id, level, label, problems);
    if (ids.has(item.id)) problems.push(`${label}: the id is used twice`);
    ids.add(item.id);
    if (isText(item.c1)) {
      if (c1Words.has(sameText(item.c1))) problems.push(`${label}: the stronger word "${item.c1}" is in the list twice`);
      c1Words.add(sameText(item.c1));
    }
    const weak = Array.isArray(item.weak) ? item.weak : [];
    if (weak.length === 0 || !weak.every(isText)) {
      problems.push(`${label}: "weak" should list at least one weak word`);
    } else {
      if (weak.some((w) => w !== w.toLowerCase())) problems.push(`${label}: weak words should be lower case`);
      if (isText(item.c1) && weak.some((w) => sameText(w) === sameText(item.c1))) problems.push(`${label}: the stronger word is also a weak word`);
      if (isText(item.weakSentence) && !weak.some((w) => hasPhrase(item.weakSentence, w))) {
        problems.push(`${label}: "weakSentence" has none of the weak words`);
      }
    }
    if (isText(item.c1) && isText(item.example) && !hasPhrase(item.example, item.c1)) {
      problems.push(`${label}: "example" does not hold the stronger word "${item.c1}"`);
    }
    checkPartners(item, label, problems);
    if (item.underline !== undefined && item.underline !== false) problems.push(`${label}: "underline" can only be false (leave it out otherwise)`);
    const distractors = Array.isArray(item.distractors) ? item.distractors : [];
    if (distractors.length !== 2 || !distractors.every(isText)) {
      problems.push(`${label}: "distractors" should be exactly 2 wrong words`);
    } else {
      for (const d of distractors) {
        if (isText(item.c1) && sameText(d) === sameText(item.c1)) problems.push(`${label}: a wrong word is the stronger word`);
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

// Reads and checks the four files of one level. Throws a CurriculumError listing every problem.
// root = the project folder (tests pass another folder); level = "C1" or "B2".
function loadCurriculum(root = __dirname, level = LEVEL) {
  const curriculum = readJson(root, `curriculum/${level}.json`);
  const coreWords = readJson(root, `vocab/${level}.json`);
  const topicWords = readJson(root, `vocab/topics-${level}.json`);
  const upgradeWords = readJson(root, `vocab/upgrades-${level}.json`);

  const skills = Array.isArray(curriculum.skills) ? curriculum.skills : [];
  const skillIds = skills.map((skill) => skill.id);
  const taskTopics = skills.flatMap((skill) => (Array.isArray(skill.topics) ? skill.topics.filter(isText) : []));

  const problems = [
    ...checkCurriculum(curriculum, level),
    ...checkCoreWords(coreWords, skillIds, level),
    ...checkTopicWords(topicWords, taskTopics, level),
    ...checkUpgradeWords(upgradeWords, level),
  ];
  if (problems.length > 0) throw new CurriculumError(problems);
  return { curriculum, coreWords, topicWords, upgradeWords };
}

// Loads every level that has files: { C1: content, B2: content }. C1 is required. Another level is
// on when its curriculum file exists, and then all four of its files must exist and pass, so a
// broken file stops the server with the full list of problems (like C1 always did).
function loadLevels(root = __dirname) {
  const levels = {};
  for (const level of CURRICULUM_LEVELS) {
    if (level !== LEVEL && !fs.existsSync(path.join(root, "curriculum", `${level}.json`))) continue;
    levels[level] = loadCurriculum(root, level);
  }
  return levels;
}

// The content a learner gets for the target level in their profile (undefined = no profile yet):
// that level when it has files, else the nearest level that does (B1 gets B2, C2 gets C1), and C1
// when there is no profile. On a tie the higher level wins. levels = loadLevels().
function contentFor(levels, targetLevel) {
  if (levels[targetLevel]) return levels[targetLevel];
  const at = LEVEL_ORDER.indexOf(targetLevel);
  if (at === -1) return levels[LEVEL];
  let best = LEVEL;
  let bestDistance = Infinity;
  for (const name of Object.keys(levels)) {
    const distance = Math.abs(LEVEL_ORDER.indexOf(name) - at);
    if (distance < bestDistance || (distance === bestDistance && LEVEL_ORDER.indexOf(name) > LEVEL_ORDER.indexOf(best))) {
      best = name;
      bestDistance = distance;
    }
  }
  return levels[best];
}

module.exports = { loadCurriculum, loadLevels, contentFor, checkCurriculum, checkCoreWords, checkTopicWords, checkUpgradeWords, CurriculumError, LEVEL, CURRICULUM_LEVELS, MODEL_WORD_CAPS };
