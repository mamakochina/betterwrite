// The thinking questions of the Free write analysis: the prompt and schema ask for them, code tidies
// them (tidyAnalysisQuestions), and analyzeEssay() keeps them on the analysis. The AI is a fake.
process.env.BETTERWRITE_DB = ":memory:";
process.env.ANTHROPIC_API_KEY = "test-key-not-real";

const test = require("node:test");
const assert = require("node:assert");
const { ANALYSIS_SCHEMA, buildSystemPrompt } = require("../prompt");
const { validateAnalysis, tidyAnalysisQuestions } = require("../validate");
const { analyzeEssay, getClient } = require("../analyze");
const { listUsage } = require("../usage-log");
const db = require("../db");

const TEXT =
  "Cities should build many more cycle lanes. Cycling is good for a city because it is a healthy and cheap way to travel. " +
  "Some people think that cycle lanes are dangerous, but this is not always true. In conclusion, cities should build many more cycle lanes.";

function analysisWith(extra = {}) {
  return {
    band: "solid B1",
    band_evidence: "Short, accurate sentences.",
    target_feedback: "To move toward B2, give a reason after 'but this is not always true'.",
    target_questions: ["Why is it not always true?", "Which lanes are safe?"],
    strengths: ["'Some people think' gives the other side."],
    issues: [
      { pattern: "other", quote: "but this is not always true", explanation: "A reader still wonders why it is not true.", questions: ["Why is it not always true?", "What makes a lane safe?"] },
      { pattern: "tense_error", quote: "Cycling is good", explanation: "Wrong tense.", questions: ["Which tense fits here?"] },
    ],
    mistakes: [],
    correct_uses: [],
    phrase_uses: [],
    skill_uses: [],
    ...extra,
  };
}

test("the prompt and the schema ask for questions on issues and for target_questions, with the shared rule", () => {
  const issue = ANALYSIS_SCHEMA.properties.issues.items;
  assert.ok(issue.required.includes("questions"));
  assert.deepStrictEqual(issue.properties.questions, { type: "array", items: { type: "string" } });
  assert.ok(ANALYSIS_SCHEMA.required.includes("target_questions"));
  const system = buildSystemPrompt(null);
  assert.ok(system.includes("At most 12 words (aim for 6 to 10"));
  assert.ok(system.includes("that note is fixed and the text moves toward the next band"));
  assert.ok(system.includes("an idea problem is tagged \"other\""));
  assert.ok(system.includes("target_questions: when the ONE main thing in target_feedback is about ideas or development"));
});

test("an old saved analysis without questions is still valid", () => {
  const old = analysisWith();
  delete old.target_questions;
  old.issues.forEach((issue) => delete issue.questions);
  assert.deepStrictEqual(validateAnalysis(old, TEXT), []);
});

test("tidy: an idea issue (tag other) keeps simple questions, at most 3; a grammar issue keeps none", () => {
  const analysis = analysisWith();
  analysis.issues[0].questions = [
    "Why is it not always true?",
    "When the lanes are built, which people and which streets are meant by this?", // too long
    "What makes a lane safe?",
    "Who pays for it?",
    "Which cities did this?",
  ];
  const notes = [];
  tidyAnalysisQuestions(analysis, TEXT, null, notes);
  assert.deepStrictEqual(analysis.issues[0].questions, ["Why is it not always true?", "What makes a lane safe?", "Who pays for it?"]);
  assert.deepStrictEqual(analysis.issues[1].questions, []);
  assert.strictEqual(notes.length, 3, notes.join(" | "));
  assert.ok(notes.some((n) => n.startsWith("issues[1].questions: removed")));
  assert.ok(notes.every((n) => n.startsWith("issues[")));
});

test("tidy: target_questions are kept only with a target feedback, tidied like the others", () => {
  const withFeedback = analysisWith({ issues: [] });
  withFeedback.target_questions = ["Is it true?", "Why is it not always true?", "At which moment?"];
  const notes = [];
  tidyAnalysisQuestions(withFeedback, TEXT, null, notes);
  assert.deepStrictEqual(withFeedback.target_questions, ["Why is it not always true?", "At which moment?"]);
  assert.strictEqual(notes.length, 1);
  assert.ok(notes[0].startsWith("target_questions: dropped"));

  const without = analysisWith({ target_feedback: "", issues: [] });
  const notes2 = [];
  tidyAnalysisQuestions(without, TEXT, null, notes2);
  assert.deepStrictEqual(without.target_questions, []);
  assert.ok(notes2[0].startsWith("target_questions: removed"));
});

test("tidy: a missing or broken field is an empty list and adds no note; a grammar word is swapped", () => {
  const analysis = analysisWith();
  analysis.issues = [analysis.issues[0]];
  delete analysis.target_questions;
  analysis.issues[0].questions = "Why?";
  const notes = [];
  tidyAnalysisQuestions(analysis, TEXT, null, notes);
  assert.deepStrictEqual(analysis.target_questions, []);
  assert.deepStrictEqual(analysis.issues[0].questions, []);
  assert.deepStrictEqual(notes, []);

  const clause = analysisWith({ target_questions: [] });
  clause.issues = [clause.issues[0]];
  clause.issues[0].questions = ["Which clause says why?"];
  const swapNotes = [];
  tidyAnalysisQuestions(clause, TEXT, null, swapNotes);
  assert.deepStrictEqual(clause.issues[0].questions, ["Which part of the sentence says why?"]);
  assert.ok(swapNotes.some((n) => n.includes("grammar words swapped")));
});

test("analyzeEssay keeps tidied questions on the analysis and writes what it dropped to the problem log", async () => {
  db.exec("DELETE FROM usage_log");
  const essay = TEXT + " " + Array.from({ length: 100 }, (_, i) => "word" + i).join(" ");
  const answer = analysisWith();
  answer.issues[0].questions = ["Why is it not always true?", "Is that so?"];
  getClient().beta.messages.create = async () => ({
    model: "claude-opus-5-5",
    usage: { input_tokens: 1, output_tokens: 1 },
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify(answer) }],
  });
  const { analysis } = await analyzeEssay(essay);
  assert.deepStrictEqual(analysis.issues[0].questions, ["Why is it not always true?"]);
  assert.deepStrictEqual(analysis.issues[1].questions, []);
  assert.deepStrictEqual(analysis.target_questions, ["Why is it not always true?", "Which lanes are safe?"]);
  const row = listUsage(1, "2000-01-01T00:00:00.000Z").find((r) => r.name === "tidied");
  assert.ok(row.details.notes.some((n) => n.startsWith("issues[0].questions: dropped, not an open question")));
  assert.ok(row.details.notes.some((n) => n.startsWith("issues[1].questions: removed")));
});
