// Tests for "Before you write" on Free write: the pure code (free-write-plan.js), and the
// question and ideas for a topic (free-write-ideas.js) with a fake small model: never the real AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { loadCurriculum } = require("../curriculum");
const {
  PLAN_STEPS, freeWriteTopics, topicOfTheDay, nextFreeWriteTopic, watchOutFor, checkIdeas, skillsToUse, IDEA_COUNT,
  MAX_TOPIC_SKILLS,
} = require("../free-write-plan");
const { ideasForTopic, ideasSystem } = require("../free-write-ideas");

const { curriculum } = loadCurriculum();
const GOOD = {
  question: "Has working from home made teams more productive, or only more isolated?",
  angles: ["Who saves money: the company or the worker?", "What happens to young staff who learn by watching others?", "Think of a city centre full of empty offices."],
};

test("the plan: 6 steps (the developed argument), each with an id, a title, how much to write, a tip and a frame with a gap", () => {
  assert.deepStrictEqual(PLAN_STEPS.map((s) => s.id), ["point", "reason1", "reason2", "example", "other_side", "close"]);
  for (const step of PLAN_STEPS) {
    assert.ok(step.title && step.size && step.tip && step.frame.includes("..."), JSON.stringify(step));
  }
});

test("the plan's frames start like the curriculum's useful language", () => {
  const language = curriculum.skills.flatMap((s) => s.usefulLanguage).join(" | ");
  for (const step of PLAN_STEPS) {
    const start = step.frame.split("...")[0].trim();
    assert.ok(language.includes(start), start);
  }
});

test("topics: every task topic once; a new one each day, the same all day", () => {
  const topics = freeWriteTopics(curriculum);
  assert.strictEqual(new Set(topics).size, topics.length);
  assert.ok(topics.length >= 90);
  const day1 = topicOfTheDay(topics, new Date(2026, 9, 11, 9, 0));
  assert.strictEqual(topicOfTheDay(topics, new Date(2026, 9, 11, 23, 30)), day1);
  assert.notStrictEqual(topicOfTheDay(topics, new Date(2026, 9, 12, 9, 0)), day1);
});

test("Different topic: the next one in the list, going round; my own topic gives today's", () => {
  const topics = ["a", "b", "c"];
  assert.strictEqual(nextFreeWriteTopic(topics, "a"), "b");
  assert.strictEqual(nextFreeWriteTopic(topics, "c"), "a");
  const now = new Date(2026, 9, 11);
  assert.strictEqual(nextFreeWriteTopic(topics, "my own topic", now), topicOfTheDay(topics, now));
});

test("watch out for: the ledger's focus pattern with my last slip; nothing when there is none", () => {
  assert.strictEqual(watchOutFor([]), null);
  const rows = [
    { pattern: "other", status: "Learning", errors: 9, lastSeen: "2026-10-10", examples: ["x"] },
    { pattern: "tense_error", status: "Learning", errors: 2, lastSeen: "2026-10-10", examples: ["I go there yesterday."] },
    { pattern: "missing_article", status: "Retired", errors: 5, lastSeen: "2026-10-10", examples: ["y"] },
  ];
  const watch = watchOutFor(rows);
  assert.strictEqual(watch.label, "tense error");
  assert.match(watch.what, /tense/);
  assert.strictEqual(watch.lastSlip, "I go there yesterday.");
});

const SKILL_IDS = curriculum.skills.map((s) => s.id);
// The small model's answer: the question, the ideas and one tip for every skill.
const ANSWER = {
  ...GOOD,
  skills: SKILL_IDS.map((id) => ({ id, how: "Use it on who saves money at home." })),
};
const TIPS = Object.fromEntries(SKILL_IDS.map((id) => [id, "Use it on who saves money at home."]));

test("ideas: one question, exactly 3 short, different ideas, and a tip per skill", () => {
  assert.deepStrictEqual(checkIdeas(ANSWER, SKILL_IDS), { ideas: { ...GOOD, skills: TIPS }, problems: [] });
  assert.strictEqual(IDEA_COUNT, 3);
  const bad = [
    null,
    { ...ANSWER, question: "Working from home is good." }, // not a question
    { ...ANSWER, question: "Why " + "really ".repeat(25) + "?" }, // too long
    { ...ANSWER, angles: GOOD.angles.slice(0, 2) }, // too few
    { ...ANSWER, angles: [GOOD.angles[0], GOOD.angles[0], GOOD.angles[1]] }, // repeated
    { ...ANSWER, angles: [...GOOD.angles.slice(0, 2), "word ".repeat(21)] }, // too long
    { ...ANSWER, angles: [...GOOD.angles.slice(0, 2), " "] }, // empty
    { ...ANSWER, skills: [] }, // no skill tip at all
  ];
  for (const answer of bad) {
    const { ideas, problems } = checkIdeas(answer, SKILL_IDS);
    assert.strictEqual(ideas, null, JSON.stringify(answer));
    assert.ok(problems.length > 0);
  }
});

test("ideas: a bad skill tip is left out, the rest is kept", () => {
  const skills = [
    { id: SKILL_IDS[0], how: "  Turn the rise in home working into one idea. " },
    { id: SKILL_IDS[1], how: "word ".repeat(26) }, // too long
    { id: SKILL_IDS[2], how: " " }, // empty
    { id: "made-up", how: "Not a skill." }, // unknown id
  ];
  const { ideas, problems } = checkIdeas({ ...GOOD, skills }, SKILL_IDS);
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(ideas.skills, { [SKILL_IDS[0]]: "Turn the rise in home working into one idea." });
});

// A passed try of a skill on a day (the shape task-store.js gives).
const passOn = (skillId, day) => ({ skillId, passed: true, date: "2026-10-" + day + "T09:00:00.000Z", taskId: skillId + day, topic: "x" });

test("skills to use: today's skill on day one, then the newest passed skills and today's skill", () => {
  const now = new Date("2026-10-12T12:00:00Z");
  assert.deepStrictEqual(skillsToUse(curriculum.skills, [], now), [SKILL_IDS[0]]);
  const two = [passOn(SKILL_IDS[0], 10)];
  assert.deepStrictEqual(skillsToUse(curriculum.skills, two, now), SKILL_IDS.slice(0, 2));
  const five = SKILL_IDS.slice(0, 5).map((id) => passOn(id, 10));
  assert.strictEqual(MAX_TOPIC_SKILLS, 3);
  assert.deepStrictEqual(skillsToUse(curriculum.skills, five, now), SKILL_IDS.slice(3, 6));
});

test("ideas for a topic: one small-model call the first time, then saved and reused", async () => {
  const calls = [];
  const askModel = async (request) => {
    calls.push(request);
    return { ...ANSWER, question: "  " + GOOD.question + " " };
  };
  const want = { ...GOOD, skills: TIPS };
  assert.deepStrictEqual(await ideasForTopic("working from home", askModel, curriculum.skills), want);
  assert.strictEqual(calls[0].purpose, "topic_ideas");
  assert.ok(calls[0].user.includes("<topic>working from home</topic>"));
  assert.ok(calls[0].system.includes(curriculum.skills[1].whenToUse), "the prompt lists when to use each skill");
  assert.deepStrictEqual(await ideasForTopic("Working  from Home", askModel, curriculum.skills), want, "capitals and spaces do not matter");
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM topic_ideas").get().n, 1);
});

test("ideas for a topic: ideas saved before the skill tips are written again once, with tips", async () => {
  db.prepare("INSERT INTO topic_ideas (user_id, topic_key, topic, ideas, date) VALUES (1, 'night trains', 'night trains', ?, '2026-10-11')").run(JSON.stringify(GOOD));
  let calls = 0;
  const askModel = async () => {
    calls += 1;
    return ANSWER;
  };
  assert.deepStrictEqual((await ideasForTopic("night trains", askModel, curriculum.skills)).skills, TIPS);
  await ideasForTopic("night trains", askModel, curriculum.skills);
  assert.strictEqual(calls, 1);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM topic_ideas WHERE topic = 'night trains'").get().n, 1);
});

test("ideas for a topic: a broken answer is an error and is not saved", async () => {
  const askModel = async () => ({ question: "No question here.", angles: [], skills: [] });
  await assert.rejects(ideasForTopic("city parks", askModel, curriculum.skills), (error) => error.status === 502);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM topic_ideas WHERE topic = 'city parks'").get().n, 0);
});

test("the ideas prompt lists every skill once", () => {
  const system = ideasSystem(curriculum.skills);
  for (const skill of curriculum.skills) assert.ok(system.includes("- " + skill.id + ": " + skill.title), skill.id);
});
