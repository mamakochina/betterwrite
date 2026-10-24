// Tests for the curriculum loader and its checks (curriculum.js).
// Each test starts from a fresh copy of the real files and breaks one thing.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { loadCurriculum, checkCurriculum, checkCoreWords, checkTopicWords, checkUpgradeWords, CurriculumError, CURRICULUM_LEVELS, MODEL_WORD_CAPS } = require("../curriculum");
const { findPhrase } = require("../word-bank");
const { stem } = require("../task-validate");

const ROOT = path.join(__dirname, "..");
const readReal = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
const REAL = {
  curriculum: readReal("curriculum/C1.json"),
  coreWords: readReal("vocab/C1.json"),
  topicWords: readReal("vocab/topics-C1.json"),
  upgradeWords: readReal("vocab/upgrades-C1.json"),
};

// Fresh copies, so one test's changes never leak into another.
const curriculumCopy = () => structuredClone(REAL.curriculum);
const coreWordsCopy = () => structuredClone(REAL.coreWords);
const topicWordsCopy = () => structuredClone(REAL.topicWords);
const upgradeWordsCopy = () => structuredClone(REAL.upgradeWords);
const skillIds = REAL.curriculum.skills.map((s) => s.id);
const taskTopics = REAL.curriculum.skills.flatMap((s) => s.topics);

// Passes when at least one problem contains the given text.
function assertProblem(problems, text) {
  assert.ok(problems.some((p) => p.includes(text)), `expected a problem with "${text}", got:\n${problems.join("\n")}`);
}

// ---- The real files ----

test("the real files load with no problems", () => {
  const { curriculum, coreWords, topicWords } = loadCurriculum();
  assert.strictEqual(curriculum.level, "C1");
  assert.ok(coreWords.items.length > 0);
  assert.ok(Object.keys(topicWords.topics).length > 0);
});

test("the real C1 curriculum has 21 skills: 6, 5, 4, 3, 3 per stage (punctuation and abstract idea were added on 22 Oct)", () => {
  const perStage = [1, 2, 3, 4, 5].map((n) => REAL.curriculum.skills.filter((s) => s.stage === n).length);
  assert.deepStrictEqual(perStage, [6, 5, 4, 3, 3]);
  const ids = REAL.curriculum.skills.map((s) => s.id);
  assert.strictEqual(ids[ids.indexOf("c1-contrast-linkers") + 1], "c1-punctuation", "punctuation is the last skill of stage 2");
  assert.strictEqual(ids[ids.indexOf("c1-problem-solution") + 1], "c1-abstract-idea", "abstract idea is the last skill of stage 3");
});

test("the real C1 stage 5 is 220-280 words, and the level check stays 220-300", () => {
  assert.deepStrictEqual(REAL.curriculum.stages[4].words, [220, 280]);
  assert.deepStrictEqual(REAL.curriculum.levelCheck.words, [220, 300]);
  for (const skill of REAL.curriculum.skills.filter((s) => s.stage === 5)) assert.ok(skill.task.includes("(220-280 words)"), skill.id);
});

test("the real word bank has 103 phrases in 13 groups, and 105 topics have words", () => {
  assert.strictEqual(REAL.coreWords.items.length, 103);
  assert.strictEqual(REAL.coreWords.groups.length, 13);
  assert.strictEqual(Object.keys(REAL.topicWords.topics).length, 105);
});

test("every skill of both ladders is linked to at least one group of core phrases", () => {
  for (const level of ["C1", "B2"]) {
    const { curriculum, coreWords } = realOf(level);
    for (const skill of curriculum.skills) {
      assert.ok(coreWords.groups.some((g) => g.skills.includes(skill.id)), level + ": " + skill.id + " has no group of core phrases");
    }
  }
});

// ---- Curriculum checks ----

test("a missing skill field is reported with the skill id", () => {
  const c = curriculumCopy();
  delete c.skills[0].tip;
  assertProblem(checkCurriculum(c), `skill ${c.skills[0].id}: "tip" is missing`);
});

test("a skill without \"when to use it\" is reported", () => {
  const c = curriculumCopy();
  delete c.skills[1].whenToUse;
  assertProblem(checkCurriculum(c), `skill ${c.skills[1].id}: "whenToUse" is missing`);
});

test("a missing accuracy line is reported", () => {
  const c = curriculumCopy();
  c.accuracy = "  ";
  assertProblem(checkCurriculum(c), '"accuracy" is missing');
});

test("a task without {topic} is reported", () => {
  const c = curriculumCopy();
  c.skills[2].task = "Write one sentence about anything.";
  assertProblem(checkCurriculum(c), "the task has no {topic}");
});

test("a checklist with 1 or 6 items is reported", () => {
  const c = curriculumCopy();
  c.skills[0].checklist = c.skills[0].checklist.slice(0, 1);
  const item = c.skills[1].checklist[0];
  c.skills[1].checklist = [1, 2, 3, 4, 5, 6].map((n) => ({ id: item.id + n, text: item.text }));
  const problems = checkCurriculum(c);
  assertProblem(problems, "found 1");
  assertProblem(problems, "found 6");
});

test("two checklist items with the same id are reported", () => {
  const c = curriculumCopy();
  c.skills[0].checklist[1].id = c.skills[0].checklist[0].id;
  assertProblem(checkCurriculum(c), "is used twice");
});

test('a checklist item with the id "accuracy" is reported (kept for the accuracy line)', () => {
  const c = curriculumCopy();
  c.skills[0].checklist[0].id = "accuracy";
  assertProblem(checkCurriculum(c), "kept for the accuracy line");
});

test('every checklist item has a kind, "idea" or "language"; a missing or other kind is reported', () => {
  const kinds = REAL.curriculum.skills.flatMap((s) => s.checklist.map((item) => item.kind));
  assert.ok(kinds.every((kind) => kind === "idea" || kind === "language"));
  assert.ok(kinds.includes("idea") && kinds.includes("language"));
  const c = curriculumCopy();
  delete c.skills[0].checklist[0].kind;
  c.skills[0].checklist[1].kind = "grammar";
  const problems = checkCurriculum(c);
  assertProblem(problems, `skill ${c.skills[0].id}, checklist item 1: "kind" should be "idea" or "language"`);
  assertProblem(problems, `skill ${c.skills[0].id}, checklist item 2: "kind" should be "idea" or "language"`);
});

test("skill 9 (example and comment): the example item is an idea, the comment needs a reason, the model has a because", () => {
  const skill = REAL.curriculum.skills.find((s) => s.id === "c1-example-comment");
  const comment = skill.checklist.find((item) => item.id === "comment");
  assert.strictEqual(comment.kind, "idea");
  assert.ok(comment.text.includes("because"), "the comment item asks for a reason");
  assert.ok(skill.model.text.includes("because") && skill.model.highlight.includes("because"));
});

test("a skill id used twice is reported", () => {
  const c = curriculumCopy();
  c.skills[1].id = c.skills[0].id;
  assertProblem(checkCurriculum(c), "the id is used twice");
});

test("an unknown stage is reported", () => {
  const c = curriculumCopy();
  c.skills[0].stage = 9;
  assertProblem(checkCurriculum(c), '"stage" 9 is not one of the stages');
});

test("a skill out of teaching order is reported", () => {
  const c = curriculumCopy();
  const last = c.skills.pop(); // a stage 5 skill
  c.skills.unshift(last);
  assertProblem(checkCurriculum(c), "file order is teaching order");
});

test("wrong word limits on a stage are reported", () => {
  const c = curriculumCopy();
  c.stages[2].words = [130, 80];
  assertProblem(checkCurriculum(c), 'stage 3: "words" should be [min, max]');
});

test("an unknown pattern tag is reported", () => {
  const c = curriculumCopy();
  c.skills[0].patterns.push("bad_spelling");
  assertProblem(checkCurriculum(c), '"bad_spelling" is not a pattern');
});

test("a model topic that is also a task topic is reported", () => {
  const c = curriculumCopy();
  c.skills[0].model.topic = "Fast Fashion"; // a task topic of skill 1, other capitals
  assertProblem(checkCurriculum(c), "is also a task topic");
});

test("a model text outside the stage word limits is reported", () => {
  const c = curriculumCopy();
  c.skills[0].model.text = "Too short.";
  assertProblem(checkCurriculum(c), "the model has 2 words, stage 1 needs 8-50");
});

test("a model highlight that is missing, too long a list, or not in the text is reported", () => {
  const c = curriculumCopy();
  delete c.skills[0].model.highlight;
  c.skills[1].model.highlight = ["a", "b", "c", "d", "e"];
  c.skills[2].model.highlight = ["words that are not there"];
  const problems = checkCurriculum(c);
  assertProblem(problems, `skill ${c.skills[0].id}, model: "highlight" should list 1-4`);
  assertProblem(problems, `skill ${c.skills[1].id}, model: "highlight" should list 1-4`);
  assertProblem(problems, 'the highlight "words that are not there" is not in the model text');
});

test("a checklist item without a short name is reported", () => {
  const c = curriculumCopy();
  delete c.skills[0].checklist[1].name;
  assertProblem(checkCurriculum(c), `skill ${c.skills[0].id}, checklist item 2: "name" is missing`);
});

test("a skill with 4 topics, or a topic used twice, is reported", () => {
  const c = curriculumCopy();
  c.skills[0].topics.pop();
  c.skills[2].topics[0] = c.skills[1].topics[0];
  const problems = checkCurriculum(c);
  assertProblem(problems, `skill ${c.skills[0].id}: "topics" should be a list of 5`);
  assertProblem(problems, `the topic "${c.skills[1].topics[0]}" is used twice`);
});

test("a stage with no skills is reported", () => {
  const c = curriculumCopy();
  c.skills = c.skills.filter((s) => s.stage !== 4);
  assertProblem(checkCurriculum(c), "stage 4: has no skills");
});

// ---- Core word bank checks ----

test("a word group linked to a skill that does not exist is reported", () => {
  const w = coreWordsCopy();
  w.groups[0].skills.push("c1-no-such-skill");
  assertProblem(checkCoreWords(w, skillIds), '"c1-no-such-skill" is not a skill in the curriculum');
});

test("a word group with no skills is reported", () => {
  const w = coreWordsCopy();
  w.groups[0].skills = [];
  assertProblem(checkCoreWords(w, skillIds), "should list at least one skill id");
});

test("a phrase with a missing meaning, or in an unknown group, is reported", () => {
  const w = coreWordsCopy();
  delete w.items[0].meaning;
  w.items[1].group = "nowhere";
  const problems = checkCoreWords(w, skillIds);
  assertProblem(problems, '"meaning" is missing');
  assertProblem(problems, '"nowhere" is not one of the groups');
});

test("the same phrase twice is reported", () => {
  const w = coreWordsCopy();
  w.items[1].phrase = w.items[0].phrase.toUpperCase();
  assertProblem(checkCoreWords(w, skillIds), "is in the list twice");
});

// ---- Topic word checks ----

test("a task topic with 5 words is reported", () => {
  const t = topicWordsCopy();
  t.topics[taskTopics[0]].pop();
  assertProblem(checkTopicWords(t, taskTopics), `"${taskTopics[0]}": should have 6 words, found 5`);
});

test("a task topic with no words is reported", () => {
  const t = topicWordsCopy();
  delete t.topics[taskTopics[3]];
  assertProblem(checkTopicWords(t, taskTopics), `"${taskTopics[3]}": missing`);
});

test("a topic in the words file that is not a task topic is reported", () => {
  const t = topicWordsCopy();
  t.topics["space travel"] = t.topics[taskTopics[0]];
  assertProblem(checkTopicWords(t, taskTopics), '"space travel": not a task topic');
});

// ---- The loader ----

// ---- Placement and level check ----

test("the real placement has 3 topics and the level check at least 6 questions, none a task topic", () => {
  assert.strictEqual(REAL.curriculum.placement.topics.length, 3);
  assert.ok(REAL.curriculum.levelCheck.questions.length >= 6);
  for (const topic of [...REAL.curriculum.placement.topics, ...REAL.curriculum.levelCheck.questions]) {
    assert.ok(!taskTopics.includes(topic), topic);
  }
});

test("a missing placement or level check is reported", () => {
  const c = curriculumCopy();
  delete c.placement;
  delete c.levelCheck;
  const problems = checkCurriculum(c);
  assertProblem(problems, 'curriculum: "placement" is missing');
  assertProblem(problems, 'curriculum: "levelCheck" is missing');
});

test("placement needs exactly 3 topics and a task with {topic}", () => {
  const c = curriculumCopy();
  c.placement.topics.pop();
  c.placement.task = "Write a paragraph.";
  const problems = checkCurriculum(c);
  assertProblem(problems, 'placement: "topics" should be a list of 3');
  assertProblem(problems, "placement: the task has no {topic}");
});

test("a level check question that is a task topic, or is there twice, is reported", () => {
  const c = curriculumCopy();
  c.levelCheck.questions[0] = taskTopics[0];
  c.levelCheck.questions[1] = c.levelCheck.questions[2];
  const problems = checkCurriculum(c);
  assertProblem(problems, "is also a task topic");
  assertProblem(problems, "is in the list twice");
});

test("level check word limits must be [min, max]", () => {
  const c = curriculumCopy();
  c.levelCheck.words = [300, 220];
  assertProblem(checkCurriculum(c), 'levelCheck: "words" should be [min, max]');
});

// Writes the four files into a temporary folder, so loadCurriculum() can read them.
function writeFolder({ curriculum, coreWords, topicWords, upgradeWords = JSON.stringify(REAL.upgradeWords) }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "betterwrite-curriculum-"));
  fs.mkdirSync(path.join(root, "curriculum"));
  fs.mkdirSync(path.join(root, "vocab"));
  fs.writeFileSync(path.join(root, "curriculum/C1.json"), curriculum);
  fs.writeFileSync(path.join(root, "vocab/C1.json"), coreWords);
  fs.writeFileSync(path.join(root, "vocab/topics-C1.json"), topicWords);
  fs.writeFileSync(path.join(root, "vocab/upgrades-C1.json"), upgradeWords);
  return root;
}

test("the loader lists every problem from all four files at once", () => {
  const c = curriculumCopy();
  c.skills[0].task = "No topic here.";
  const w = coreWordsCopy();
  w.groups[0].skills.push("c1-no-such-skill");
  const t = topicWordsCopy();
  delete t.topics[taskTopics[0]];
  const u = upgradeWordsCopy();
  u.items[0].distractors = ["only one"];
  const root = writeFolder({ curriculum: JSON.stringify(c), coreWords: JSON.stringify(w), topicWords: JSON.stringify(t), upgradeWords: JSON.stringify(u) });
  assert.throws(() => loadCurriculum(root), (error) => {
    assert.ok(error instanceof CurriculumError);
    assert.strictEqual(error.problems.length, 4);
    return true;
  });
});

test("broken JSON gives a message with the file name", () => {
  const root = writeFolder({ curriculum: "{ not json", coreWords: "{}", topicWords: "{}" });
  assert.throws(() => loadCurriculum(root), /curriculum\/C1\.json: could not be read/);
});

test("topic words: no placeholder words (one's, someone, something) that the word bank could never find in my text", () => {
  for (const [topic, words] of Object.entries(REAL.topicWords.topics)) {
    for (const w of words) {
      assert.doesNotMatch(w.phrase, /\b(one's|oneself|someone'?s?|something)\b/i, `"${w.phrase}" (${topic})`);
    }
  }
});

// ---- Upgrade words (vocab/upgrades-C1.json, the Learn words games) ----

test("the real upgrade words have at least 30 words", () => {
  assert.ok(REAL.upgradeWords.items.length >= 30);
  assert.deepStrictEqual(checkUpgradeWords(REAL.upgradeWords), []);
});

test("upgrade words: an id or a C1 word used twice is a problem", () => {
  const u = upgradeWordsCopy();
  u.items[1].id = u.items[0].id;
  u.items[2].c1 = u.items[0].c1.toUpperCase();
  const problems = checkUpgradeWords(u);
  assertProblem(problems, "the id is used twice");
  assertProblem(problems, "is in the list twice");
});

test("upgrade words: the example must hold the C1 word, the weak sentence a weak word", () => {
  const u = upgradeWordsCopy();
  u.items[0].example = "This sentence has no such word.";
  u.items[1].weakSentence = "This sentence has none either.";
  const problems = checkUpgradeWords(u);
  assertProblem(problems, "does not hold the stronger word");
  assertProblem(problems, "has none of the weak words");
});

test("upgrade words: exactly 2 wrong words, never the C1 word or a weak word", () => {
  const u = upgradeWordsCopy();
  u.items[0].distractors = [u.items[0].c1, "other"];
  u.items[1].distractors = [u.items[1].weak[0], "other"];
  u.items[2].distractors = ["one", "two", "three"];
  const problems = checkUpgradeWords(u);
  assertProblem(problems, "a wrong word is the stronger word");
  assertProblem(problems, "a wrong word is a weak word");
  assertProblem(problems, "exactly 2 wrong words");
});

test("upgrade words: underline can only be false", () => {
  const u = upgradeWordsCopy();
  u.items[0].underline = true;
  u.items[1].underline = false;
  const problems = checkUpgradeWords(u);
  assert.strictEqual(problems.filter((p) => p.includes('"underline" can only be false')).length, 1);
});

test("upgrade words: weak words are lower case and never the C1 word", () => {
  const u = upgradeWordsCopy();
  u.items[0].weak = ["Big"];
  u.items[1].weak = [u.items[1].c1];
  const problems = checkUpgradeWords(u);
  assertProblem(problems, "weak words should be lower case");
  assertProblem(problems, "the stronger word is also a weak word");
});

// ---- Partner phrases ("partners" in vocab/upgrades-<level>.json: the stronger word with its common partners) ----
// A copy of the C1 list with one item found by its stronger word.
const upgradeItem = (list, c1) => list.items.find((i) => i.c1 === c1);

test("upgrade words: partners must be a list of 2 or 3 phrases", () => {
  const u = upgradeWordsCopy();
  delete u.items[0].partners;
  u.items[1].partners = ["a beneficial effect"];
  u.items[2].partners = ["a detrimental effect", "detrimental to health", "a detrimental impact", "detrimental to society"];
  u.items[3].partners = "play a crucial role";
  u.items[4].partners = ["clearly demonstrate", ""];
  const problems = checkUpgradeWords(u);
  assert.strictEqual(problems.filter((p) => p.includes('"partners" should list 2 or 3 partner phrases')).length, 5);
  assertProblem(problems, "upgrade word up-substantial: \"partners\" should list");
});

test("upgrade words: a partner phrase has 2 to 5 words", () => {
  const u = upgradeWordsCopy();
  u.items[0].partners = ["a substantial increase", "substantial", "a substantial increase in profits last year"];
  const problems = checkUpgradeWords(u);
  assertProblem(problems, 'partner "substantial": should have 2 to 5 words, found 1');
  assertProblem(problems, "should have 2 to 5 words, found 7");
  assert.strictEqual(problems.length, 2);
});

test("upgrade words: a partner phrase holds the stronger word", () => {
  const u = upgradeWordsCopy();
  upgradeItem(u, "dispute").partners = ["dispute the claim", "hotly disputed", "a big argument"];
  const problems = checkUpgradeWords(u);
  assertProblem(problems, 'partner "a big argument": does not hold the stronger word "dispute"');
  assert.strictEqual(problems.length, 1);
});

test("upgrade words: a partner phrase may hold a simple form of the stronger word (-s, -ed, -ing, -ly, y to ies)", () => {
  const u = upgradeWordsCopy();
  upgradeItem(u, "substantial").partners = ["a substantial increase", "substantially higher", "substantial amounts"];
  upgradeItem(u, "mitigate").partners = ["mitigate the effects", "mitigated the damage", "mitigating the risk"];
  upgradeItem(u, "stem from").partners = ["stem from a lack of", "stems from poverty", "stemming from the fact"];
  upgradeItem(u, "primary").partners = ["the primary reason", "primarily responsible", "a primary concern"];
  upgradeItem(u, "prospect").partners = ["the prospect of", "career prospects", "poor prospects"];
  assert.deepStrictEqual(checkUpgradeWords(u), []);
});

test("upgrade words: a partner phrase is never in the list twice, whatever the capitals", () => {
  const u = upgradeWordsCopy();
  const [first, second] = u.items[0].partners;
  u.items[0].partners = [first, first.toUpperCase(), second];
  const problems = checkUpgradeWords(u);
  assertProblem(problems, "is in the list twice");
  assert.strictEqual(problems.length, 1);
});

test("upgrade words: a partner phrase has no placeholder word (someone, something, one's, you, your)", () => {
  const u = upgradeWordsCopy();
  u.items[0].partners = ["a substantial increase", "give someone a substantial increase", "substantial changes to your"];
  const problems = checkUpgradeWords(u);
  assertProblem(problems, 'has the placeholder word "someone"');
  assertProblem(problems, 'has the placeholder word "your"');
  assert.strictEqual(problems.length, 2);
});

test("upgrade words: at least one partner phrase is word for word in the example (capitals do not matter)", () => {
  const u = upgradeWordsCopy();
  // The example of "substantial" is "The company reported a substantial increase in profits."
  u.items[0].partners = ["a substantial amount", "substantial evidence"];
  assertProblem(checkUpgradeWords(u), 'none of the "partners" is word for word in the example');
  u.items[0].example = "A Substantial Increase in profits was reported.";
  u.items[0].partners = ["a substantial increase", "substantial evidence"];
  assert.deepStrictEqual(checkUpgradeWords(u), []);
});

// ---- Thinking moves and Think first frames (reasoning.js) ----
const skillOf = (curriculum, id) => curriculum.skills.find((s) => s.id === id);

test("the pilot skills have a move on every idea item, think rows and model notes", () => {
  for (const id of ["c1-cause-chain", "c1-example-comment"]) {
    const skill = skillOf(REAL.curriculum, id);
    for (const item of skill.checklist.filter((i) => i.kind === "idea")) assert.ok(item.move, `${id}/${item.id} has a move`);
    assert.ok(skill.think.rows.length >= 3);
  }
  assert.deepStrictEqual(skillOf(REAL.curriculum, "c1-example-comment").checklist.filter((i) => i.move).map((i) => i.move), ["point", "picture", "so_what"]);
  assert.deepStrictEqual(checkCurriculum(REAL.curriculum), []);
});

test("an unknown move is rejected", () => {
  const c = curriculumCopy();
  skillOf(c, "c1-cause-chain").checklist[0].move = "magic";
  assertProblem(checkCurriculum(c), 'is not a thinking move');
});

test("a think row without a label or ask is rejected", () => {
  const c = curriculumCopy();
  delete skillOf(c, "c1-cause-chain").think.rows[1].ask;
  assertProblem(checkCurriculum(c), '"ask" is missing');
});

test("a think row without an example is rejected; the arrow text is optional but must be text", () => {
  const c = curriculumCopy();
  delete skillOf(c, "c1-cause-chain").think.rows[0].example;
  assertProblem(checkCurriculum(c), '"example" is missing');
  const d = curriculumCopy();
  skillOf(d, "c1-cause-chain").think.arrow = 5;
  assertProblem(checkCurriculum(d), 'think "arrow"');
  const e = curriculumCopy();
  delete skillOf(e, "c1-example-comment").think.arrow;
  assert.deepStrictEqual(checkCurriculum(e), []);
});

test("the model needs one thinking note for every row that is not optional", () => {
  const c = curriculumCopy();
  skillOf(c, "c1-cause-chain").model.thinking.splice(2);
  assertProblem(checkCurriculum(c), "should have 3 to 4 notes");
  const ok = curriculumCopy();
  skillOf(ok, "c1-cause-chain").model.thinking.pop();
  assert.deepStrictEqual(checkCurriculum(ok), []);
  const d = curriculumCopy();
  delete skillOf(d, "c1-example-comment").model.thinking;
  assertProblem(checkCurriculum(d), "should have 4 to 4 notes");
});

test("model thinking without think rows is rejected", () => {
  const c = curriculumCopy();
  delete skillOf(c, "c1-cause-chain").think;
  assertProblem(checkCurriculum(c), 'no "think" rows');
});

test("model texts are as short as the stage allows: a word cap per stage, for every level that has files", () => {
  // The caps of each level (see MODEL_WORD_CAPS in curriculum.js), spelled out here on purpose.
  assert.deepStrictEqual(MODEL_WORD_CAPS, {
    C1: { 1: 25, 2: 45, 3: 90, 4: 155, 5: 235 },
    B2: { 1: 25, 2: 40, 3: 80, 4: 130, 5: 200 },
  });
  for (const level of REAL_LEVELS) {
    const caps = MODEL_WORD_CAPS[level];
    for (const skill of realOf(level).curriculum.skills) {
      const words = skill.model.text.trim().split(/\s+/).length;
      assert.ok(words <= caps[skill.stage], level + " " + skill.id + " has " + words + " words, cap " + caps[skill.stage]);
    }
  }
  // The loader enforces it: a model one word over its stage cap is a problem, in each level.
  for (const level of REAL_LEVELS) {
    const c = realOf(level).curriculum;
    const skill = c.skills.find((s) => s.stage === 2);
    const cap = MODEL_WORD_CAPS[level][2];
    skill.model.text = Array(cap + 1).fill("word").join(" ").replace(/^word/, "That");
    skill.model.highlight = ["That"];
    assertProblem(checkCurriculum(c, level), "as short as the stage allows (stage 2: at most " + cap + ")");
  }
});

test("a think row's backToPoint must be true or false", () => {
  const c = curriculumCopy();
  skillOf(c, "c1-example-comment").think.rows[3].backToPoint = "yes";
  assertProblem(checkCurriculum(c), '"backToPoint" should be true or false');
  assert.strictEqual(skillOf(curriculumCopy(), "c1-example-comment").think.rows[3].backToPoint, true);
});

test("a think row's needsChange must be true or false; the change rows of the pilot skills have it", () => {
  const c = curriculumCopy();
  skillOf(c, "c1-cause-chain").think.rows[0].needsChange = "yes";
  assertProblem(checkCurriculum(c), '"needsChange" should be true or false');
  const marked = (id) => skillOf(curriculumCopy(), id).think.rows.filter((r) => r.needsChange).map((r) => r.id);
  assert.deepStrictEqual(marked("c1-cause-chain"), ["start", "then1", "then2", "then3"]);
  assert.deepStrictEqual(marked("c1-example-comment"), ["shows"], "the point and the point-again rows may be general");
});

test("no checklist item tells the question writer to ask for a number, a date or a real name (22 Oct)", () => {
  for (const skill of curriculumCopy().skills) {
    for (const item of skill.checklist) {
      const ask = (item.text.match(/Questions for this item[^.]*\./) || [""])[0];
      assert.ok(!/how much|how many|which city|what year/i.test(ask), skill.id + " / " + item.id + ": " + ask);
    }
  }
  const example = skillOf(curriculumCopy(), "c1-example-comment").checklist.find((i) => i.id === "specific-example");
  assert.ok(example.text.includes("Never ask for a real name, number or date they would have to know or look up."));
});

// ---- Batch 2 of the skills check (22 Oct): new and changed items and skills ----

test("22 Oct batch 2: the new items are in the C1 curriculum, as language items where Think first and the coach must not be affected", () => {
  const skill = (id) => REAL.curriculum.skills.find((s) => s.id === id);
  const item = (skillId, itemId) => skill(skillId).checklist.find((i) => i.id === itemId);
  assert.strictEqual(item("c1-summary-nouns", "refer-two-ways").kind, "language");
  assert.strictEqual(item("c1-summary-nouns", "refer-two-ways").name, "Refer back in two ways");
  // The cause-chain "strength" item is a language item and its think rows did not change.
  assert.strictEqual(item("c1-cause-chain", "strength").kind, "language");
  assert.strictEqual(item("c1-cause-chain", "strength").name, "Say how strong the cause is");
  assert.deepStrictEqual(skill("c1-cause-chain").think.rows.map((r) => r.id), ["start", "then1", "then2", "then3"]);
  assert.deepStrictEqual(skill("c1-cause-chain").checklist.filter((i) => i.kind === "idea").map((i) => i.id), ["chain", "logical"]);
  // C1-S5 was reverted (2026-10-22): a modal is a hedge at C1; degree and scope words are good examples, not required.
  assert.match(item("c1-hedging", "hedged").text, /A modal alone is enough/);
  assert.match(item("c1-hedging", "hedged").text, /names a degree or scope/);
  assert.doesNotMatch(item("c1-hedging", "hedged").text, /not only a bare/);
  assert.match(item("c1-concession", "linked").text, /C1 form/);
  // The new skills.
  assert.deepStrictEqual(skill("c1-punctuation").checklist.map((i) => [i.id, i.kind, i.move]), [["joins", "language", undefined], ["commas", "language", undefined], ["long", "language", undefined], ["point", "idea", "point"]]);
  assert.deepStrictEqual(skill("c1-abstract-idea").checklist.map((i) => [i.id, i.kind, i.move]), [["define", "idea", "point"], ["distinguish", "idea", "limit"], ["case", "idea", "picture"], ["precise", "language", undefined]]);
  assert.match(skill("c1-punctuation").task, /semicolon or colon/);
  assert.deepStrictEqual(skill("c1-punctuation").patterns, ["comma_splice", "word_order", "relative_clause_error"]);
  assert.deepStrictEqual(skill("c1-abstract-idea").patterns, ["missing_article", "word_form", "pronoun_reference"]);
  // The core "examples" group is linked to the new abstract idea skill.
  assert.ok(REAL.coreWords.groups.find((g) => g.id === "examples").skills.includes("c1-abstract-idea"));
});

test("22 Oct batch 2: the skill cards teach what is now judged, and the models show it", () => {
  const skill = (id) => REAL.curriculum.skills.find((s) => s.id === id);
  const has = (skillId, text) => assert.ok(skill(skillId).usefulLanguage.some((u) => u.toLowerCase().includes(text)), skillId + ": " + text);
  for (const text of ["largely due to", "partly because", "is likely to"]) has("c1-cause-chain", text);
  for (const text of ["the latter", "doing so", "which"]) has("c1-summary-nouns", text);
  for (const text of ["in many cases", "to some extent", "tend to", "significant minority"]) has("c1-hedging", text);
  for (const text of ["admittedly", "granted", "while it is true that", "much as", "even if"]) has("c1-concession", text);
  // A plain "Although" or "Despite the fact that" is no longer offered as the goal of the concession skill.
  assert.ok(!skill("c1-concession").usefulLanguage.some((u) => /^(although|despite|even though)/i.test(u)));
  // The tip says the new point; each model meets it and its highlight is in the model text.
  assert.match(skill("c1-cause-chain").tip, /how sure you are/);
  assert.match(skill("c1-summary-nouns").tip, /doing so/);
  assert.match(skill("c1-hedging").tip, /how far the claim reaches/);
  assert.match(skill("c1-hedging").tip, /already a careful claim/);
  assert.match(skill("c1-concession").tip, /Admittedly/);
  assert.match(skill("c1-cause-chain").model.text, /is likely to/);
  assert.match(skill("c1-summary-nouns").model.text, /This shift[\s\S]*which/);
  assert.match(skill("c1-concession").model.text, /^Admittedly,[\s\S]*but/);
  assert.ok(skill("c1-cause-chain").model.highlight.includes("is likely to"));
  assert.ok(skill("c1-summary-nouns").model.highlight.includes("which is easy to overlook"));
});

// ---- Every level that has files (C1 and B2), read from the real files (22 Oct) ----

const REAL_LEVELS = CURRICULUM_LEVELS.filter((level) => fs.existsSync(path.join(ROOT, "curriculum", `${level}.json`)));
const realOf = (level) => ({
  curriculum: readReal(`curriculum/${level}.json`),
  coreWords: readReal(`vocab/${level}.json`),
  topicWords: readReal(`vocab/topics-${level}.json`),
  upgradeWords: readReal(`vocab/upgrades-${level}.json`),
});
// A phrase as plain lower-case words: "..." and "/" and brackets become spaces.
const wordsOf = (text) => text.toLowerCase().replace(/\.\.\.|[/()+]/g, " ").replace(/[^a-z' ]+/g, " ").split(/\s+/).filter(Boolean);
// Are the words of `part` one after the other, as whole words, somewhere in the words of `whole`?
function containsWords(whole, part) {
  if (part.length === 0) return false;
  for (let i = 0; i + part.length <= whole.length; i++) {
    if (part.every((word, j) => whole[i + j] === word)) return true;
  }
  return false;
}

test("both levels are on: C1 and B2 each have all four files", () => {
  assert.deepStrictEqual(REAL_LEVELS, ["B2", "C1"]);
});

for (const level of REAL_LEVELS) {
  test(`${level}: the real files load with no problems`, () => {
    const loaded = loadCurriculum(ROOT, level);
    assert.strictEqual(loaded.curriculum.level, level);
  });

  // C1 has two more skills than B2 since 22 Oct (punctuation, abstract idea): 21 skills and 105 task topics.
  const SKILLS_PER_STAGE = level === "C1" ? [6, 5, 4, 3, 3] : [6, 4, 3, 3, 3];
  const SKILL_COUNT = SKILLS_PER_STAGE.reduce((a, b) => a + b, 0);
  test(`${level}: ${SKILL_COUNT} skills, ${SKILLS_PER_STAGE.join(", ")} per stage, and ${SKILL_COUNT * 5} task topics with 6 words each`, () => {
    const { curriculum, topicWords } = realOf(level);
    assert.strictEqual(curriculum.skills.length, SKILL_COUNT);
    const perStage = [1, 2, 3, 4, 5].map((n) => curriculum.skills.filter((s) => s.stage === n).length);
    assert.deepStrictEqual(perStage, SKILLS_PER_STAGE);
    const topics = curriculum.skills.flatMap((s) => s.topics);
    assert.strictEqual(topics.length, SKILL_COUNT * 5);
    assert.strictEqual(new Set(topics).size, SKILL_COUNT * 5, "no task topic is used twice");
    assert.strictEqual(Object.keys(topicWords.topics).length, SKILL_COUNT * 5);
    for (const topic of topics) assert.strictEqual(topicWords.topics[topic]?.length, 6, topic);
  });

  test(`${level}: placement has 3 topics, the level check at least 6 questions, none a task topic`, () => {
    const { curriculum } = realOf(level);
    const taskTopicsOfLevel = new Set(curriculum.skills.flatMap((s) => s.topics));
    assert.strictEqual(curriculum.placement.topics.length, 3);
    assert.ok(curriculum.levelCheck.questions.length >= 6);
    for (const topic of [...curriculum.placement.topics, ...curriculum.levelCheck.questions]) {
      assert.ok(!taskTopicsOfLevel.has(topic), `"${topic}" is also a task topic`);
    }
    assert.ok(curriculum.placement.task.includes("{topic}") && curriculum.levelCheck.task.includes("{topic}"));
  });

  test(`${level}: topic words have no placeholder or personal word inside a phrase`, () => {
    // These could never be found in my text (one's, someone) or sound odd for every learner (you, my).
    // "its" is checked for B2 only: two C1 phrases use it ("lose its authentic charm"), and C1 content is not changed.
    const shared = ["one's", "oneself", "someone", "someone's", "something", "you", "your", "yours", "yourself", "my", "their", "his", "her"];
    const banned = level === "B2" ? [...shared, "its"] : shared;
    for (const [topic, words] of Object.entries(realOf(level).topicWords.topics)) {
      for (const w of words) {
        const found = wordsOf(w.phrase).filter((word) => banned.includes(word));
        assert.deepStrictEqual(found, [], `"${w.phrase}" (${topic})`);
      }
    }
  });

  test(`${level}: no checklist item asks the learner for how much, how many, which city or what year`, () => {
    const ask = /how much|how many|which city|what year/i;
    for (const skill of realOf(level).curriculum.skills) {
      for (const item of skill.checklist) {
        const sentence = (item.text.match(/Questions for this item[^.]*\./) || [""])[0];
        assert.ok(!ask.test(sentence), `${skill.id} / ${item.id}: ${sentence}`);
        // B2 texts never mention it at all; one C1 item names it only to forbid it.
        if (level === "B2") assert.ok(!ask.test(item.text), `${skill.id} / ${item.id}`);
      }
    }
  });
}

test("B2: at least 150 Learn words", () => {
  assert.ok(realOf("B2").upgradeWords.items.length >= 150);
});

// Think first and the examples of Fix it together are spread stage by stage (COACH-SPREAD): until a stage is
// done its skills have neither. Stages 2 and 3 of B2 have them (test/stage2-content.test.js and test/stage3-content.test.js).
const B2_WITH_THINK = ["b2-add-contrast", "b2-example", "b2-cause-result", "b2-main-idea", "b2-pros-cons", "b2-problem-solution", "b2-argue-opinion", "b2-other-view", "b2-essay-intro", "b2-essay-body", "b2-essay-conclusion"];
const B2_WITH_EXAMPLES = ["b2-add-contrast", "b2-example", "b2-cause-result", "b2-refer-back", "b2-main-idea", "b2-pros-cons", "b2-problem-solution", "b2-argue-opinion", "b2-other-view", "b2-formal-style", "b2-essay-intro", "b2-essay-body", "b2-essay-conclusion"];
test("B2: only the skills of the coach have Think first rows and item examples (stages 2 to 5)", () => {
  for (const skill of realOf("B2").curriculum.skills) {
    if (!B2_WITH_THINK.includes(skill.id)) {
      assert.strictEqual(skill.think, undefined, `${skill.id}: think`);
      assert.strictEqual(skill.model.thinking, undefined, `${skill.id}: model.thinking`);
    }
    assert.strictEqual(skill.examples, undefined, `${skill.id}: examples`);
    assert.strictEqual(skill.exampleShape, undefined, `${skill.id}: exampleShape`);
    if (!B2_WITH_EXAMPLES.includes(skill.id)) {
      for (const item of skill.checklist) {
        assert.strictEqual(item.examples, undefined, `${skill.id} / ${item.id}: examples`);
        assert.strictEqual(item.exampleShape, undefined, `${skill.id} / ${item.id}: exampleShape`);
      }
    }
  }
});

test("B2: no B2 stronger word is also a stronger word of the C1 Learn list", () => {
  const c1Words = new Set(realOf("C1").upgradeWords.items.map((i) => i.c1.trim().toLowerCase()));
  for (const item of realOf("B2").upgradeWords.items) {
    assert.ok(!c1Words.has(item.c1.trim().toLowerCase()), `"${item.c1}" is a C1 word`);
  }
});

for (const level of ["B2", "C1"]) {
  test(`${level}: a Learn word that is underlined has no weak form inside a core phrase or useful language of the ladder`, () => {
    // The blue underline marks a weak word while I write. A weak form that sits inside a phrase the
    // course teaches would mark words the course itself asks me to write. (C1: checked on 22 Oct, batch 2.)
    const { curriculum, coreWords, upgradeWords } = realOf(level);
    const taught = [...coreWords.items.map((i) => i.phrase), ...curriculum.skills.flatMap((s) => s.usefulLanguage)].map(wordsOf);
    for (const item of upgradeWords.items) {
      if (item.underline === false) continue;
      for (const weak of item.weak) {
        const part = wordsOf(weak);
        const hit = taught.find((whole) => containsWords(whole, part));
        assert.ok(!hit, `${item.id}: the weak form "${weak}" is inside "${hit && hit.join(" ")}"`);
      }
    }
  });
}

// ---- Partner phrases on the real files of both levels (slice 2 of the proven-method plan) ----

// What makes a partner phrase different from the other phrases of its Learn word: its words without the
// stronger word and without small words (a, the, of, to ...). A partner that is only a small word
// ("evident FROM") counts by that word.
const SMALL_WORDS = new Set("a an the of to in on for with by at from and or as is are be been being was were it its this that these those into than over about up out not no".split(" "));
function partnerWordsOf(phrase, stronger) {
  const c1Stems = new Set(wordsOf(stronger).map(stem));
  const others = wordsOf(phrase).filter((w) => !c1Stems.has(stem(w)));
  for (const skipped of [SMALL_WORDS, new Set(["a", "an", "the"]), new Set()]) {
    const left = others.filter((w) => !skipped.has(w));
    if (left.length > 0) return left;
  }
  return [];
}

for (const level of REAL_LEVELS) {
  test(`${level}: every Learn word has 2 or 3 partner phrases, and the word bank can find the stronger word in each`, () => {
    const { upgradeWords } = realOf(level);
    assert.deepStrictEqual(checkUpgradeWords(upgradeWords, level), []);
    for (const item of upgradeWords.items) {
      assert.ok(Array.isArray(item.partners) && item.partners.length >= 2 && item.partners.length <= 3, item.id);
      for (const phrase of item.partners) {
        assert.ok(findPhrase(item.c1, phrase), `${item.id}: the word bank does not find "${item.c1}" in "${phrase}"`);
      }
    }
  });

  test(`${level}: the partner phrases of one Learn word differ in their partner word`, () => {
    for (const item of realOf(level).upgradeWords.items) {
      const sets = item.partners.map((phrase) => new Set(partnerWordsOf(phrase, item.c1)));
      sets.forEach((set, i) => {
        assert.ok(set.size > 0, `${item.id}: "${item.partners[i]}" has no partner word`);
        for (let j = i + 1; j < sets.length; j++) {
          const shared = [...set].filter((w) => sets[j].has(w));
          assert.deepStrictEqual(shared, [], `${item.id}: "${item.partners[i]}" and "${item.partners[j]}" share ${shared.join(", ")}`);
        }
      });
    }
  });
}

test("B2: every value of the skeleton in B2-PLAN.md is still in curriculum/B2.json", () => {
  const plan = fs.readFileSync(path.join(ROOT, "B2-PLAN.md"), "utf8");
  const block = plan.match(/```json\r?\n([\s\S]*?)\r?\n```/);
  assert.ok(block, "B2-PLAN.md has no json block");
  const skeleton = JSON.parse(block[1]);
  const { curriculum } = realOf("B2");
  assert.strictEqual(curriculum.level, skeleton.level);
  assert.deepStrictEqual(curriculum.stages, skeleton.stages);
  assert.deepStrictEqual(curriculum.placement.topics, skeleton.placement.topics);
  assert.deepStrictEqual(curriculum.placement.words, skeleton.placement.words);
  assert.deepStrictEqual(curriculum.levelCheck.questions, skeleton.levelCheck.questions);
  assert.deepStrictEqual(curriculum.levelCheck.words, skeleton.levelCheck.words);
  assert.deepStrictEqual(curriculum.skills.map((s) => s.id), skeleton.skills.map((s) => s.id), "same skills in the same order");
  for (const planned of skeleton.skills) {
    const real = curriculum.skills.find((s) => s.id === planned.id);
    for (const key of ["stage", "title", "canDo", "topics", "patterns"]) assert.deepStrictEqual(real[key], planned[key], `${planned.id}: ${key}`);
    assert.deepStrictEqual(
      real.checklist.map(({ id, name, kind, move }) => ({ id, name, kind, move })),
      planned.checklist.map(({ id, name, kind, move }) => ({ id, name, kind, move })),
      `${planned.id}: checklist`
    );
  }
});

// ---- Coaching check, applied 2026-10-22: C1-S4 and C1-S5 reverted, a thinking move on every idea item ----

test("C1-S4 reverted: the paragraph skill has no round-off item and its tip does not ask for one", () => {
  const skill = REAL.curriculum.skills.find((s) => s.id === "c1-controlling-idea");
  assert.deepStrictEqual(skill.checklist.map((i) => i.id), ["topic-sentence", "unity", "development"]);
  assert.doesNotMatch(skill.tip, /last sentence that says what all the details add up to/);
});

test("S11: every idea item of both levels has a thinking move, and every move is a known one", () => {
  for (const { curriculum } of [REAL, loadCurriculum(ROOT, "B2")]) {
    for (const skill of curriculum.skills) {
      for (const item of skill.checklist.filter((i) => i.kind === "idea")) {
        assert.ok(item.move, skill.id + "/" + item.id + " has no move");
      }
    }
  }
});
