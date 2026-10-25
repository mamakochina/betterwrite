// Tests for the profile (target level and goal): saving, loading, the prompt, the blueprint.
// The AI is never called: the one place that would call it is replaced by a fake.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-not-real";

const test = require("node:test");
const assert = require("node:assert");
const { getProfile, saveProfile } = require("../profile");
const { buildSystemPrompt, SYSTEM_PROMPT, ANALYSIS_SCHEMA } = require("../prompt");
const { framesFor, makeBlueprint, FRAMES, ADVANCED_FRAMES } = require("../blueprint");
const { targetLine } = require("../blueprint-ai");
const { validateAnalysis } = require("../validate");
const { analyzeEssay, getClient } = require("../analyze");

test("no profile before the first setup", () => {
  assert.strictEqual(getProfile(1), null);
});

test("a saved profile is loaded back, and saving again replaces it", () => {
  saveProfile(1, "B2", "Academic");
  assert.deepStrictEqual(getProfile(1), { targetLevel: "B2", goal: "Academic" });
  saveProfile(1, "C1", "IELTS/TOEFL");
  assert.deepStrictEqual(getProfile(1), { targetLevel: "C1", goal: "IELTS/TOEFL" });
});

test("B1 and C2 are no longer target levels: saving them is refused", () => {
  for (const level of ["B1", "C2", "A2"]) assert.throws(() => saveProfile(1, level, "General"), /Target level must be one of: B2, C1./, level);
});

test("a profile saved with B1 or C2 before they were removed is moved to B2 or C1 when the database opens", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { DatabaseSync } = require("node:sqlite");
  const { execFileSync } = require("node:child_process");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bw-levels-")), "old.db");
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE profile (user_id INTEGER PRIMARY KEY, target_level TEXT NOT NULL, goal TEXT NOT NULL)");
  old.exec("INSERT INTO profile VALUES (1, 'B1', 'General'), (2, 'C2', 'Academic'), (3, 'B2', 'General'), (4, 'C1', 'General')");
  old.close();
  execFileSync(process.execPath, ["-e", "require('./db')"], { cwd: path.join(__dirname, ".."), env: { ...process.env, BETTERWRITE_DB: file } });
  const after = new DatabaseSync(file, { readOnly: true });
  const levels = after.prepare("SELECT user_id, target_level FROM profile ORDER BY user_id").all().map((row) => row.target_level);
  after.close();
  assert.deepStrictEqual(levels, ["B2", "C1", "B2", "C1"]);
});

test("profiles belong to a user_id", () => {
  assert.strictEqual(getProfile(2), null);
});

test("values that are not on the lists are refused and nothing changes", () => {
  assert.throws(() => saveProfile(1, "A1", "General"), /Target level/);
  assert.throws(() => saveProfile(1, "B2", "Poetry"), /Goal/);
  assert.throws(() => saveProfile(1, undefined, undefined));
  assert.deepStrictEqual(getProfile(1), { targetLevel: "C1", goal: "IELTS/TOEFL" });
});

test("the analysis prompt contains the target and the goal", () => {
  const prompt = buildSystemPrompt({ targetLevel: "C1", goal: "Professional" });
  assert.match(prompt, /target level is C1/);
  assert.match(prompt, /goal is Professional/);
  assert.match(prompt, /target_feedback/);
  assert.match(prompt, /never changes the band/);
});

test("without a profile the prompt has no target and still works", () => {
  assert.doesNotMatch(SYSTEM_PROMPT, /target level is/);
  assert.match(buildSystemPrompt(null), /not set a target level/);
});

test("the schema asks for target_feedback, and the validator checks it only when present", () => {
  assert.ok(ANALYSIS_SCHEMA.required.includes("target_feedback"));
  const base = { band: "solid B1", band_evidence: "E.", strengths: ["a", "b"], issues: [], mistakes: [] };
  assert.deepStrictEqual(validateAnalysis(base, "essay"), []);
  assert.deepStrictEqual(validateAnalysis({ ...base, target_feedback: "Closer to B2." }, "essay"), []);
  assert.strictEqual(validateAnalysis({ ...base, target_feedback: "  " }, "essay").length, 1);
});

test("analyzeEssay sends the saved profile in the system prompt", async () => {
  saveProfile(1, "B2", "Academic");
  const seen = [];
  getClient().beta.messages.create = async (request) => {
    // The prompt is one cached block (analyze.js).
    assert.deepStrictEqual(request.system[0].cache_control, { type: "ephemeral" });
    seen.push(request.system[0].text);
    return {
      model: "claude-opus-5-5",
      usage: { input_tokens: 1, output_tokens: 1 },
      stop_reason: "end_turn",
      content: [
        {
          type: "text",
          text: JSON.stringify({
            band: "solid B1",
            band_evidence: "E.",
            target_feedback: "Toward B2, vary your sentences.",
            strengths: ["a", "b"],
            issues: [],
            mistakes: [],
          }),
        },
      ],
    };
  };
  const essay = Array.from({ length: 130 }, (_, i) => "word" + i).join(" ");
  const { analysis } = await analyzeEssay(essay);
  assert.strictEqual(analysis.target_feedback, "Toward B2, vary your sentences.");
  assert.match(seen[0], /target level is B2/);
  assert.match(seen[0], /goal is Academic/);

  saveProfile(1, "C1", "General"); // changing the profile changes the next prompt
  await analyzeEssay(essay);
  assert.match(seen[1], /target level is C1/);
});

const learning = [
  { pattern: "discuss_about", status: "Learning", errors: 2, lastSeen: "2026-10-01T00:00:00Z", examples: ["x"] },
];

test("C1 and C2 targets get harder frames; B1 and B2 get the normal ones", () => {
  const general = (targetLevel) => ({ targetLevel, goal: "General" });
  assert.deepStrictEqual(framesFor("discuss_about", general("B1")), FRAMES.discuss_about);
  assert.deepStrictEqual(framesFor("discuss_about", general("B2")), FRAMES.discuss_about);
  assert.deepStrictEqual(framesFor("discuss_about", general("C1")), ADVANCED_FRAMES.discuss_about);
  assert.deepStrictEqual(framesFor("discuss_about", general("C2")), ADVANCED_FRAMES.discuss_about);
  assert.deepStrictEqual(framesFor("discuss_about", null), FRAMES.discuss_about);
});

test("every pattern with normal frames also has harder frames of the same count", () => {
  for (const id of Object.keys(FRAMES)) {
    assert.strictEqual(ADVANCED_FRAMES[id].length, FRAMES[id].length, id);
  }
});

test("the blueprint passes the profile to the topic writer and uses the harder frames", async () => {
  const seen = [];
  const profile = { targetLevel: "C1", goal: "Academic" };
  const blueprint = await makeBlueprint(
    learning,
    async (...args) => {
      seen.push(args);
      return "A topic.";
    },
    profile
  );
  assert.deepStrictEqual(seen, [["discuss_about", profile]]);
  assert.deepStrictEqual(blueprint.frames, ADVANCED_FRAMES.discuss_about);
});

test("the topic request mentions target and goal (and nothing when there is no profile)", () => {
  assert.match(targetLine({ targetLevel: "C1", goal: "Academic" }), /C1.*Academic/);
  assert.strictEqual(targetLine(null), "");
});

test("the blueprint gives vocabulary for the target level and the goal; none without a profile", async () => {
  const { vocabFor, LEVEL_VOCAB, GOAL_VOCAB } = require("../blueprint");
  const b1 = vocabFor({ targetLevel: "B1", goal: "General" });
  const c1 = vocabFor({ targetLevel: "C1", goal: "Academic" });
  assert.ok(LEVEL_VOCAB.B1.every((w) => b1.includes(w)));
  assert.ok(GOAL_VOCAB.General.every((w) => b1.includes(w)));
  assert.ok(LEVEL_VOCAB.C1.every((w) => c1.includes(w)));
  assert.ok(GOAL_VOCAB.Academic.every((w) => c1.includes(w)));
  assert.ok(!c1.includes(LEVEL_VOCAB.B1[0])); // different level, different words
  assert.deepStrictEqual(vocabFor(null), []);

  const profile = { targetLevel: "C2", goal: "Professional" };
  assert.deepStrictEqual((await makeBlueprint(learning, async () => "T", profile)).vocab, vocabFor(profile));
  assert.deepStrictEqual((await makeBlueprint([], async () => "T", profile)).vocab, vocabFor(profile));
  assert.deepStrictEqual((await makeBlueprint(learning, async () => "T")).vocab, []);
});
