// The prompts of the C1 level must stay word for word as they were before the app got a second
// level (B2). test/fixtures/c1-prompts.json holds every C1 prompt as it was; this test makes the
// prompts again and compares. To make the fixture again on purpose (a prompt was changed):
//   WRITE_PROMPT_FIXTURE=1 node --test test/level-prompts.test.js
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { loadCurriculum } = require("../curriculum");
const taskPrompt = require("../task-prompt");
const levelPrompt = require("../level-prompt");
const { buildSystemPrompt } = require("../prompt");
const { getPointFix } = require("../task-fix");
const { getTaskHint } = require("../task-hint");
const { getRewriteFeedback } = require("../task-rewrite");
const { judgeOwnSentence } = require("../learn-sentence");
const { topicWordsSystem } = require("../topic-words");
const { planCheckSystem } = require("../plan-check");
const { ideasSystem } = require("../free-write-ideas");

const FIXTURE = path.join(__dirname, "fixtures", "c1-prompts.json");
const { curriculum } = loadCurriculum();
const reader = { targetLevel: "C1" };

// A fake small model: remembers the request (system and user message) and answers the reply.
function capture(out, name, reply) {
  return async (request) => {
    out[name + ":system"] = request.system;
    out[name + ":user"] = request.user;
    return reply;
  };
}

// Every prompt a C1 learner gets, made the way the app makes it. Keys are stable names.
async function makeAllPrompts() {
  const out = {};
  const stageOf = (skill) => curriculum.stages.find((s) => s.stage === skill.stage);
  for (const id of ["c1-noun-phrase", "c1-cause-chain", "c1-developed-argument", "c1-essay-conclusion"]) {
    const skill = curriculum.skills.find((s) => s.id === id) || curriculum.skills[0];
    out["task:" + skill.id] = taskPrompt.buildTaskSystemPrompt(curriculum, skill, stageOf(skill), reader);
    out["c1version:" + skill.id] = taskPrompt.buildC1SystemPrompt(curriculum, skill, stageOf(skill), reader);
  }
  out["task:b2-reader"] = taskPrompt.buildTaskSystemPrompt(curriculum, curriculum.skills[0], stageOf(curriculum.skills[0]), { targetLevel: "B2" });
  out["records"] = taskPrompt.buildRecordsSystemPrompt();
  out["fix-rules"] = taskPrompt.FIX_RULES;

  const first = curriculum.skills[0];
  const item = { skillTitle: first.title, point: "The subject packs an idea.", evidence: "Online shopping", reason: "The subject is a simple noun.", writing: "Online shopping destroys small shops in every town. People buy everything on their phones now.", topic: "online shopping", level: reader };
  const hints = {};
  for (const rung of [1, 2, 3, 4]) {
    await getTaskHint(capture(hints, "hint" + rung, { hint: rung === 4 ? "___ destroys small shops in every town." : "Look at the start of your first sentence." }), item, rung);
  }
  await getTaskHint(capture(hints, "hint-idea", { hint: "What does that change for a shop owner?" }), { ...item, idea: true }, 1);
  Object.assign(out, hints);

  await getPointFix(
    capture(out, "fix", { how_to_fix: "Add one word after 'shopping'.", example: "", correct: "", questions: [] }),
    { kind: "item", skillTitle: first.title, point: "The subject packs an idea.", quote: "Online shopping", reason: "Too plain.", writing: item.writing, topic: "online shopping", idea: false, askQuestions: false, level: reader }
  );
  await getPointFix(
    capture(out, "fix-issue", { how_to_fix: "Add one word after 'shopping'.", example: "", correct: "", questions: [] }),
    { kind: "issue", skillTitle: first.title, title: "Missing 'the'", quote: "in every town", reason: "A word is missing.", writing: item.writing, topic: "online shopping", idea: false, askQuestions: false, level: reader }
  );
  await getRewriteFeedback(capture(out, "rewrite", { good: "Your 'forced shops to close' shows the cause.", fix: "" }), {
    skillTitle: first.title, canDo: first.canDo, original: item.writing, c1Text: "Online shopping is forcing small shops to close in every town.",
    changes: [{ from: "destroys", to: "is forcing", why: "It shows the process." }], rewrite: "Online shopping forces small shops to close in every town.", level: reader,
  });
  await judgeOwnSentence(capture(out, "sentence", { verdict: "correct", reason: "'substantial' fits a meal.", how_to_fix: "" }), {
    item: { c1: "substantial", meaning: "large in size or amount", example: "We ate a substantial breakfast." }, text: "She ate a substantial breakfast.", level: reader,
  });

  out["topic-words"] = topicWordsSystem(reader);
  out["plan-check"] = planCheckSystem(reader);
  out["ideas"] = ideasSystem(curriculum.skills, reader);
  out["free-write"] = buildSystemPrompt({ targetLevel: "C1", goal: "academic" });
  out["free-write-no-profile"] = buildSystemPrompt(null);
  out["placement"] = levelPrompt.buildPlacementSystemPrompt(curriculum, reader);
  out["level-check"] = levelPrompt.buildLevelSystemPrompt(curriculum, reader);
  return out;
}

test("every C1 prompt is word for word as it was before the B2 level", async () => {
  const now = await makeAllPrompts();
  if (process.env.WRITE_PROMPT_FIXTURE) {
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, JSON.stringify(now, null, 1) + "\n");
    return;
  }
  const before = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  assert.deepStrictEqual(Object.keys(now), Object.keys(before), "the same prompts are made");
  for (const key of Object.keys(before)) assert.strictEqual(now[key], before[key], key + " changed for a C1 learner");
});
