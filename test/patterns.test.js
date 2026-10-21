// Tests for the list of mistake tags (patterns.js) and that both prompts use all of them.
const test = require("node:test");
const assert = require("node:assert");
const { PATTERNS, PATTERN_IDS, CORRECT_USE_IDS } = require("../patterns");
const { SYSTEM_PROMPT, ANALYSIS_SCHEMA } = require("../prompt");
const { buildTaskSystemPrompt, buildTaskSchema, buildRecordsSystemPrompt, buildRecordsSchema } = require("../task-prompt");
const { loadCurriculum } = require("../curriculum");

// The 7 tags from before step 8. Saved events use them, so they must never disappear.
const OLD = ["discuss_about", "missing_article", "subject_verb_agreement", "overused_i_think", "repetitive_sentence_openers", "wrong_preposition", "tense_error"];
// The 12 tags added in build step 8.
const NEW = ["comma_splice", "word_order", "collocation_error", "word_form", "uncountable_noun", "gerund_infinitive", "relative_clause_error", "pronoun_reference", "missing_subject", "conditional_form", "passive_form", "register_slip"];
// The tag added after the first problem-log report (2026-10-15): half of "other" was spelling.
const LATER = ["spelling"];

test("20 tags plus other, no doubles, the old ones kept", () => {
  assert.deepStrictEqual([...PATTERN_IDS].sort(), [...OLD, ...NEW, ...LATER, "other"].sort());
  assert.strictEqual(new Set(PATTERN_IDS).size, PATTERN_IDS.length);
  assert.strictEqual(PATTERN_IDS[PATTERN_IDS.length - 1], "other", "other stays last");
});

test("every tag has a description; every one except other, spelling and the two style tags has a correct use", () => {
  for (const pattern of PATTERNS) assert.ok(pattern.description.length > 10, pattern.id);
  const noCorrectUse = PATTERN_IDS.filter((id) => !CORRECT_USE_IDS.includes(id)).sort();
  assert.deepStrictEqual(noCorrectUse, ["other", "overused_i_think", "repetitive_sentence_openers", "spelling"]);
});

test("the Free write prompt and schema know every tag", () => {
  for (const id of PATTERN_IDS) assert.ok(SYSTEM_PROMPT.includes("- " + id + ": "), id);
  assert.deepStrictEqual(ANALYSIS_SCHEMA.properties.mistakes.items.properties.pattern.enum, PATTERN_IDS);
  assert.deepStrictEqual(ANALYSIS_SCHEMA.properties.correct_uses.items.properties.pattern.enum, CORRECT_USE_IDS);
});

test("the task check prompt and schema know every tag", () => {
  const { curriculum } = loadCurriculum();
  const skill = curriculum.skills[0];
  const stage = curriculum.stages.find((s) => s.stage === skill.stage) || curriculum.stages[0];
  const prompt = buildTaskSystemPrompt(curriculum, skill, stage);
  for (const id of PATTERN_IDS) assert.ok(prompt.includes("- " + id + ": "), id);
  assert.ok(prompt.includes("use the most specific one"));
  // The fast check tags its other issues; the records call tags every mistake.
  assert.deepStrictEqual(buildTaskSchema(skill).properties.other_issues.items.properties.pattern.enum, PATTERN_IDS);
  const records = buildRecordsSystemPrompt();
  for (const id of PATTERN_IDS) assert.ok(records.includes("- " + id + ": "), id);
  assert.ok(records.includes("use the most specific one"));
  assert.deepStrictEqual(buildRecordsSchema().properties.mistakes.items.properties.pattern.enum, PATTERN_IDS);
  assert.deepStrictEqual(buildRecordsSchema().properties.correct_uses.items.properties.pattern.enum, CORRECT_USE_IDS);
});
