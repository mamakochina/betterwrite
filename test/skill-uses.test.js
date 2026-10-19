// Tests for skill-uses.js (which skills a Free write check is asked about, and how its answer is
// tidied) and skill-use-store.js (saving and counting). In-memory database, no AI.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { loadCurriculum } = require("../curriculum");
const { skillsToJudge, buildSkillsMessage, tidySkillUses, useCounts, MAX_SKILLS_JUDGED } = require("../skill-uses");
const { saveSkillUses, getSkillUseCounts } = require("../skill-use-store");
const { buildEssayMessage } = require("../analyze");
const { ANALYSIS_SCHEMA, buildSystemPrompt } = require("../prompt");
const { todayPage } = require("../today");

const { curriculum } = loadCurriculum();
const skills = curriculum.skills;
const attempt = (skillId, passed, date) => ({ taskId: "t-" + skillId + date, skillId, topic: "x", passed, date });

test("only skills I have passed are asked about, in file order; none passed = nothing to ask", () => {
  assert.deepStrictEqual(skillsToJudge(skills, []), []);
  const attempts = [attempt(skills[1].id, true, "2026-10-01T10:00:00Z"), attempt(skills[0].id, true, "2026-10-01T09:00:00Z"), attempt(skills[2].id, false, "2026-10-01T11:00:00Z")];
  const asked = skillsToJudge(skills, attempts);
  assert.deepStrictEqual(asked.map((s) => s.id), [skills[0].id, skills[1].id]);
  assert.strictEqual(asked[0].title, skills[0].title);
  assert.ok(asked[0].checklist.length >= 2 && asked[0].checklist.every((t) => typeof t === "string"));
});

test("when more than the limit are passed, the newest skills on the ladder are asked about", () => {
  const attempts = skills.slice(0, 14).map((s) => attempt(s.id, true, "2026-10-01T10:00:00Z"));
  const asked = skillsToJudge(skills, attempts);
  assert.strictEqual(asked.length, MAX_SKILLS_JUDGED);
  assert.deepStrictEqual(asked.map((s) => s.id), skills.slice(14 - MAX_SKILLS_JUDGED, 14).map((s) => s.id));
});

test("the skills part of the message follows the essay, and the bank phrases come before it", () => {
  assert.strictEqual(buildSkillsMessage([]), "");
  const asked = skillsToJudge(skills, [attempt(skills[0].id, true, "2026-10-01T10:00:00Z")]);
  const part = buildSkillsMessage(asked);
  assert.ok(part.startsWith("\n\n<ladder_skills>\nSkill " + skills[0].id + ": " + skills[0].title + "\nGoal: "));
  assert.ok(part.endsWith("</ladder_skills>"));
  const message = buildEssayMessage("My text.", ["tend to"], asked);
  assert.ok(message.startsWith("<essay>\nMy text.\n</essay>\n\n<bank_phrases>\n- tend to\n</bank_phrases>\n\n<ladder_skills>"));
  assert.strictEqual(buildEssayMessage("My text."), "<essay>\nMy text.\n</essay>");
});

test("the prompt and the schema ask for skill_uses", () => {
  assert.ok(ANALYSIS_SCHEMA.required.includes("skill_uses"));
  assert.deepStrictEqual(Object.keys(ANALYSIS_SCHEMA.properties.skill_uses.items.properties), ["id", "evidence", "reason"]);
  assert.ok(buildSystemPrompt(null).includes("skill_uses"));
});

const sent = [{ id: "a", title: "Skill A" }, { id: "b", title: "Skill B" }];
const TEXT = "Although prices rose, demand did not fall.  Many people simply bought less.";

test("tidySkillUses keeps a real use and adds the skill title", () => {
  const notes = [];
  const kept = tidySkillUses([{ id: "a", evidence: "Although prices rose, demand did not fall.", reason: "A concession clause opens the sentence." }], sent, TEXT, [], notes);
  assert.deepStrictEqual(kept, [{ id: "a", title: "Skill A", evidence: "Although prices rose, demand did not fall.", reason: "A concession clause opens the sentence." }]);
  assert.deepStrictEqual(notes, []);
});

test("tidySkillUses ignores spaces and line breaks when it looks for the quote", () => {
  const kept = tidySkillUses([{ id: "a", evidence: "demand did not fall. Many people", reason: "x" }], sent, TEXT, []);
  assert.strictEqual(kept.length, 1);
});

test("tidySkillUses drops what cannot be trusted and says why", () => {
  const notes = [];
  const kept = tidySkillUses(
    [
      { id: "zzz", evidence: "demand did not fall", reason: "unknown skill" },
      { id: "a", evidence: "a sentence I never wrote", reason: "not in the text" },
      { id: "a", evidence: "   ", reason: "empty quote" },
      { id: "b", evidence: "Many people simply bought less.", reason: "  " },
      { id: "b", evidence: "Many people simply bought less.", reason: "Fine." },
      { id: "b", evidence: "demand did not fall", reason: "given twice" },
      null,
      "text",
    ],
    sent, TEXT, [], notes
  );
  assert.deepStrictEqual(kept.map((k) => k.id), ["b"]);
  assert.strictEqual(kept[0].evidence, "Many people simply bought less.");
  assert.strictEqual(notes.length, 7);
  assert.ok(notes.every((n) => n.startsWith("skill_uses: dropped")));
  assert.deepStrictEqual(tidySkillUses(undefined, sent, TEXT, []), []);
  assert.deepStrictEqual(tidySkillUses("nope", sent, TEXT, []), []);
});

test("a quote that holds a tagged mistake is not a correct use", () => {
  const use = { id: "a", evidence: "Many people simply bought less.", reason: "x" };
  // The mistake's wrong words are inside the quote.
  assert.strictEqual(tidySkillUses([use], sent, TEXT, [{ sentence: "Many people simply bought less.", words: "bought less" }]).length, 0);
  // Wrong words elsewhere: the quote is clean.
  assert.strictEqual(tidySkillUses([use], sent, TEXT, [{ sentence: "Other sentence.", words: "Other" }]).length, 1);
  // No wrong words known: the whole sentence counts.
  assert.strictEqual(tidySkillUses([use], sent, TEXT, [{ sentence: "Many people simply bought less.", words: "" }]).length, 0);
  assert.strictEqual(tidySkillUses([{ ...use, evidence: "simply bought" }], sent, TEXT, [{ sentence: "Many people simply bought less.", words: "" }]).length, 0);
});

test("a long reason is cut to 30 words, never rejected", () => {
  const reason = Array.from({ length: 45 }, (_, i) => "word" + i).join(" ");
  const [use] = tidySkillUses([{ id: "a", evidence: "demand did not fall", reason }], sent, TEXT, []);
  assert.strictEqual(use.reason.split(" ").length, 30);
  assert.ok(use.reason.endsWith("…"));
});

test("useCounts counts checked texts and different days per skill", () => {
  const rows = [
    { skill_id: "a", session_id: "s1", date: "2026-10-01T10:00:00.000Z" },
    { skill_id: "a", session_id: "s1", date: "2026-10-01T10:00:00.000Z" },
    { skill_id: "a", session_id: "s2", date: "2026-10-05T12:00:00.000Z" },
    { skill_id: "b", session_id: "s2", date: "2026-10-05T12:00:00.000Z" },
  ];
  const counts = useCounts(rows);
  assert.deepStrictEqual(counts.a, { texts: 2, days: 2, last: "2026-10-05T12:00:00.000Z" });
  assert.deepStrictEqual(counts.b, { texts: 1, days: 1, last: "2026-10-05T12:00:00.000Z" });
  assert.deepStrictEqual(useCounts([]), {});
});

test("the store saves each skill and quote once: the same text checked again adds no use", () => {
  const user = 41;
  require("../db").exec("INSERT OR IGNORE INTO users (user_id) VALUES (41)");
  const uses = [{ id: "a", evidence: "demand did not fall" }, { id: "b", evidence: "bought less" }];
  assert.strictEqual(saveSkillUses(user, "s1", uses), 2);
  assert.strictEqual(saveSkillUses(user, "s2", uses), 0);
  assert.strictEqual(saveSkillUses(user, "s3", [{ id: "a", evidence: "a new quote" }], "2026-10-09T08:00:00.000Z"), 1);
  const counts = getSkillUseCounts(user);
  assert.strictEqual(counts.a.texts, 2);
  assert.strictEqual(counts.b.texts, 1);
  assert.deepStrictEqual(getSkillUseCounts(42), {});
});

test("the ladder in the Today page says in how many Free write texts a skill was shown", () => {
  const attempts = [attempt(skills[0].id, true, "2026-10-01T10:00:00Z")];
  const page = todayPage(curriculum, attempts, new Date("2026-10-02T10:00:00Z"), null, { [skills[0].id]: { texts: 3, days: 2, last: "x" } });
  const flat = page.ladder.flatMap((s) => s.skills);
  assert.strictEqual(flat[0].freeWriting, 3);
  assert.ok(flat.slice(1).every((s) => s.freeWriting === 0));
  // Without the counts the page still works.
  assert.strictEqual(todayPage(curriculum, attempts, new Date("2026-10-02T10:00:00Z")).ladder[0].skills[0].freeWriting, 0);
});
