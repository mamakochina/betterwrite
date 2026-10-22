// Tests for tag-check.js (the tag check used by npm run test-tasks) and for the shared tag rule.
const test = require("node:test");
const assert = require("node:assert");
const { checkTags } = require("../tag-check");
const { TAG_RULES, PATTERN_IDS } = require("../patterns");
const { SYSTEM_PROMPT } = require("../prompt");
const { buildTaskSystemPrompt, buildRecordsSystemPrompt } = require("../task-prompt");
const { loadCurriculum } = require("../curriculum");
const fs = require("node:fs");
const path = require("node:path");

const mistakes = [
  { pattern: "spelling", sentence: "Reach their local nusiness.", words: "nusiness" },
  { pattern: "collocation_error", sentence: "Buyers are demanding solutions to housing.", words: "demanding solutions to" },
];

test("no expectations means no problem", () => {
  assert.strictEqual(checkTags(undefined, mistakes), "");
  assert.strictEqual(checkTags([], mistakes), "");
});

test("oneOf and not are checked against the mistake that points at the words", () => {
  assert.strictEqual(checkTags([{ words: "nusiness", oneOf: ["spelling"] }], mistakes), "");
  assert.strictEqual(checkTags([{ words: "demanding solutions", not: ["other"] }], mistakes), "");
  assert.match(checkTags([{ words: "nusiness", not: ["spelling"] }], mistakes), /should not be/);
  assert.match(checkTags([{ words: "demanding solutions", oneOf: ["wrong_preposition"] }], mistakes), /expected wrong_preposition/);
});

test("a missing mistake is reported; the sentence is used when the words do not match", () => {
  assert.match(checkTags([{ words: "journmalism", oneOf: ["spelling"] }], mistakes), /no mistake found/);
  assert.strictEqual(checkTags([{ words: "local nusiness", oneOf: ["spelling"] }], mistakes), "");
});

test("every test-task with tags uses real tag ids", () => {
  const folder = path.join(__dirname, "..", "test-tasks");
  for (const file of fs.readdirSync(folder).filter((f) => f.endsWith(".json"))) {
    const answer = JSON.parse(fs.readFileSync(path.join(folder, file), "utf8"));
    for (const want of answer.tags || []) {
      assert.ok(want.words, file);
      for (const id of [...(want.oneOf || []), ...(want.not || [])]) assert.ok(PATTERN_IDS.includes(id), file + ": " + id);
      assert.ok(answer.text.toLowerCase().includes(want.words.toLowerCase()), file + ": the words are not in the text");
    }
  }
});

test("both the task check and Free write prompts carry the rule about other, spelling and several mistakes in one sentence", () => {
  const { curriculum } = loadCurriculum();
  const skill = curriculum.skills[0];
  const stage = curriculum.stages.find((s) => s.stage === skill.stage) || curriculum.stages[0];
  // Free write and the records call tag every mistake, so they carry the full rule. The fast check
  // only tags its 2 other issues with short labels and a one-line rule (to keep it cheap).
  for (const prompt of [SYSTEM_PROMPT, buildRecordsSystemPrompt()]) {
    assert.ok(prompt.includes(TAG_RULES));
  }
  assert.ok(buildTaskSystemPrompt(curriculum, skill, stage).includes("the most specific one that fits"));
  assert.ok(TAG_RULES.includes("use the most specific one"));
  assert.ok(TAG_RULES.includes("spelling"));
  assert.ok(!/tag it "other"/.test(TAG_RULES), "spelling slips must not go to other");
  assert.ok(TAG_RULES.includes("list each one separately"));
});
