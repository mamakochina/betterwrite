// Tests for the task check: the prompt (task-prompt.js), the validator (task-validate.js)
// and the check itself (task-check.js). The AI is always a fake here, so they cost nothing.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { TASK_MODEL } = require("../config");
const { workOutCost } = require("../analyze");
const { PROVIDER_PRICE_FACTOR } = require("../config");
const { loadCurriculum } = require("../curriculum");
const prompts = require("../task-prompt");
const { buildTaskSystemPrompt, buildTaskUserMessage, buildTaskSchema } = prompts;
const { validateTaskCheck, validateC1Version, tidyTaskCheck, tidyRecords, tidyC1, tidyExample, tidyCorrect, sharedContentWords, skillWords } = require("../task-validate");
const { checkTask, writeTaskC1, checkTaskRecords, buildRequest, MAX_TASK_WORDS } = require("../task-check");
const { RECORDS_MODEL } = require("../config");
const { listUsage } = require("../usage-log");

const { curriculum } = loadCurriculum();
const skill = curriculum.skills.find((s) => s.id === "c1-hedging"); // checklist: claim, hedged, not-overhedged
const stage = curriculum.stages[0];
const topic = "city life and stress";
const text = "Living in a large city may, to some extent, make people more anxious than they realise.";

// A fully valid fast check where everything is met. Each test copies it and changes one thing.
function goodAnswer() {
  return {
    verdicts: [
      { id: "claim", verdict: "met", evidence: "make people more anxious", reason: "It makes one clear general claim.", fault: "", questions: [] },
      { id: "hedged", verdict: "met", evidence: "may, to some extent,", reason: "The claim is softened.", fault: "", questions: [] },
      { id: "not-overhedged", verdict: "met", evidence: "may, to some extent,", reason: "Two hedges, and the claim still says something.", fault: "", questions: [] },
      { id: "accuracy", verdict: "met", evidence: "Living in a large city", reason: "The grammar is controlled.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "You write about city life and stress." },
    other_issues: [],
    summary: "A clear claim, carefully softened, as a C1 writer would make it.",
  };
}

// A valid C1 version of the text (its own call, task-check.js writeTaskC1()).
function goodC1() {
  return {
    text: "Living in a large city may, to some extent, make people more anxious than they tend to realise.",
    changes: [{ from: "than they realise", to: "than they tend to realise", why: "This softens the end of the claim a little." }],
  };
}

// A "not yet" verdict as the fast check writes it: what is wrong, no advice yet (task-fix.js writes it).
function notYet(verdict) {
  return { ...verdict, verdict: "not_yet", reason: "Your claim is stated as a fact." };
}

// What checkTask() returns as result: the AI's answer plus the small things found by code.
const withSmallThings = (answer, smallThings = []) => ({ ...answer, small_things: smallThings });

// A fake API response, shaped like the real one.
function fakeResponse(answer, extra = {}) {
  return {
    model: TASK_MODEL,
    stop_reason: "end_turn",
    usage: { input_tokens: 100, output_tokens: 200, cache_creation_input_tokens: 1000, cache_read_input_tokens: 0 },
    content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }],
    ...extra,
  };
}

// A fake createMessage that returns the given response and remembers each request.
function fakeApi(response) {
  const calls = [];
  const createMessage = async (params) => {
    calls.push(params);
    return response;
  };
  createMessage.calls = calls;
  return createMessage;
}

const input = (changes = {}) => ({ curriculum, skill, topic, text, ...changes });

function aiCalls() {
  return db.prepare("SELECT * FROM ai_calls").all();
}
function clearCalls() {
  db.exec("DELETE FROM ai_calls");
}

// Passes when at least one problem contains the given text.
function assertProblem(problems, wanted) {
  assert.ok(problems.some((p) => p.includes(wanted)), `expected a problem with "${wanted}", got:\n${problems.join("\n")}`);
}

// ---- The prompt ----

test("the system prompt holds the skill's checklist and the accuracy line", () => {
  const system = buildTaskSystemPrompt(curriculum, skill, stage);
  for (const item of skill.checklist) assert.ok(system.includes(item.id + ": " + item.text));
  assert.ok(system.includes(curriculum.accuracy));
  assert.ok(system.includes(skill.title));
  assert.ok(system.includes(stage.shape));
});

test("the system prompt is the same for every try of a skill, so it can be cached", () => {
  const a = buildRequest(curriculum, skill, "Task about online shopping", "First try.");
  const b = buildRequest(curriculum, skill, "Task about reading on screens", "A different second try.");
  assert.deepStrictEqual(a.system, b.system);
  assert.deepStrictEqual(a.system[0].cache_control, { type: "ephemeral" });
  assert.ok(!a.system[0].text.includes("online shopping"));
  assert.ok(!a.system[0].text.includes("First try."));
});

test("the user message holds the task with its topic and my writing, in tags", () => {
  const message = buildTaskUserMessage("Write ONE sentence about city life.", text);
  assert.ok(message.includes("<task>\nWrite ONE sentence about city life.\n</task>"));
  assert.ok(message.includes("<writing>\n" + text + "\n</writing>"));
});

test("the records' user message lists the word bank phrases found in my writing, only when there are some", () => {
  const message = prompts.buildRecordsUserMessage("Write ONE sentence.", text, ["to some extent", "tend to"]);
  assert.ok(message.endsWith("</writing>\n\n<bank_phrases>\n- to some extent\n- tend to\n</bank_phrases>"));
  assert.ok(!prompts.buildRecordsUserMessage("Write ONE sentence.", text, []).includes("bank_phrases"));
  // The fast check never gets them: it does not judge phrase uses.
  assert.ok(!buildTaskUserMessage("Write ONE sentence.", text).includes("bank_phrases"));
});

test("the word upgrade comes with the records (background), not with the fast check; the fast check keeps met reasons and the summary short", () => {
  const schema = buildTaskSchema(skill);
  assert.ok(!("word_upgrade" in schema.properties));
  const system = buildTaskSystemPrompt(curriculum, skill, stage);
  assert.ok(!system.includes("word_upgrade"));
  assert.ok(system.includes("NEVER write the corrected version"));
  assert.ok(system.includes('for "met", ONE short clause of at most 12 words'));
  assert.ok(system.includes("summary: ONE short sentence of at most 15 words"));
  const records = prompts.buildRecordsSchema();
  assert.deepStrictEqual(records.required, ["mistakes", "correct_uses", "phrase_uses", "word_upgrade"]);
  assert.deepStrictEqual(records.properties.word_upgrade.items.required, ["from", "to", "meaning"]);
  assert.ok(prompts.buildRecordsSystemPrompt().includes("word_upgrade: at most ONE"));
  assert.deepStrictEqual(records.properties.phrase_uses.items.properties.use.enum, ["correct", "wrong", "not_used"]);
  assert.deepStrictEqual(records.properties.mistakes.items.required, ["pattern", "sentence", "words", "fix"]);
  assert.ok(prompts.buildRecordsSystemPrompt().includes("Nothing you write is shown as feedback"));
});

test("the schema only allows this skill's checklist ids and accuracy", () => {
  const schema = buildTaskSchema(skill);
  assert.deepStrictEqual(schema.properties.verdicts.items.properties.id.enum, ["claim", "hedged", "not-overhedged", "accuracy"]);
});

test("the fast schema asks only for what the page shows at once: no advice, no C1 version, no records", () => {
  const schema = buildTaskSchema(skill);
  assert.deepStrictEqual(schema.required, ["verdicts", "on_topic", "other_issues", "summary"]);
  // answer: the hidden sentence of the first not-yet idea item, the one its questions are made from.
  assert.deepStrictEqual(schema.properties.verdicts.items.required, ["id", "verdict", "evidence", "reason", "fault", "answer", "questions"]);
  assert.deepStrictEqual(schema.properties.other_issues.items.required, ["pattern", "title", "quote", "explanation"]);
  // The C1 version has its own call and schema.
  assert.deepStrictEqual(prompts.buildC1Schema().required, ["text", "changes"]);
  // adds_idea (COACHING-CHECK S12): true when a change adds an idea the learner never wrote.
  assert.deepStrictEqual(prompts.buildC1Schema().properties.changes.items.required, ["from", "to", "why", "adds_idea"]);
  assert.deepStrictEqual(prompts.buildC1Schema().properties.changes.items.properties.adds_idea, { type: "boolean" });
});

test("the fast answer is small: a full not-yet answer is about 500 tokens or less", () => {
  // A realistic worst case for a stage 2 skill: every item not yet, with a quote, a 20-word reason
  // and a fault, 3 questions on the first idea item, 2 other issues and a summary (the word upgrade is
  // written by the records call, not by the fast check).
  const chain = curriculum.skills.find((s) => s.id === "c1-example-comment");
  const reason = "Your words 'improved his life' do not say what changed for him, so a reader cannot picture it.";
  const answer = {
    verdicts: [...chain.checklist.map((i) => i.id), "accuracy"].map((id, i) => ({
      id, verdict: "not_yet", evidence: "the video calls improved his life", reason, fault: i < 3 ? "vague_example" : "",
      questions: i === 0 ? ["What did he do after the first call?", "Who did he talk to?", "How did he feel then?"] : [],
    })),
    on_topic: { verdict: "met", reason: "You write about technology helping older people, with your grandfather as the case." },
    other_issues: [1, 2].map(() => ({ pattern: "missing_article", title: "Missing 'the'", quote: "in USA", explanation: "'USA' is a country name that takes 'the' before it in English." })),
    summary: "Name exactly what changed for your grandfather after the video calls, in place of 'improved his life'.",
  };
  const tokens = JSON.stringify(answer).length / 4; // about 4 characters per token in English JSON
  assert.ok(tokens < 500, "about " + Math.round(tokens) + " tokens");
});

test("the prompt asks for plain words and leaves capitals, spacing and the full stop to code", () => {
  const system = buildTaskSystemPrompt(curriculum, skill, stage);
  assert.ok(system.includes("at most 20 words"));
  assert.ok(system.includes('"you"'));
  assert.ok(system.includes("Do NOT report a missing capital letter at the start, spacing, or a missing full stop"));
  // The example on another topic is written when the point is opened (task-fix.js).
  assert.ok(prompts.FIX_RULES.includes("completely different topic"));
});

test("the prompt asks for precise feedback, with vague and precise examples", () => {
  const system = buildTaskSystemPrompt(curriculum, skill, stage);
  assert.ok(system.includes("# Be precise"));
  assert.ok(system.includes("could they find the words and know what is wrong, without guessing?"));
  assert.ok(system.includes("No advice that fits any text"));
  assert.ok(system.includes('Vague: "The verb does not agree."'));
  assert.ok(prompts.FIX_RULES.includes('Vague: "Check who is doing the action and make the verb agree with it."'));
});

test("the prompt adds the language rules for my level, at the end of the cached part", () => {
  const byDefault = buildTaskSystemPrompt(curriculum, skill, stage);
  assert.ok(byDefault.endsWith("</language>"));
  assert.ok(byDefault.includes("reads your words at about B2"), "no profile: written for a B2 reader (target C1)");
  assert.strictEqual(buildTaskSystemPrompt(curriculum, skill, stage, "C1"), byDefault);
  assert.ok(buildTaskSystemPrompt(curriculum, skill, stage, { targetLevel: "B2", goal: "General" }).includes("at about B1"));
  assert.ok(buildTaskSystemPrompt(curriculum, skill, stage, "C2").includes("at about C1"));
});

test("checkTask writes the feedback for the target level in my profile", async () => {
  db.prepare("INSERT INTO profile (user_id, target_level, goal) VALUES (1, 'C2', 'General')").run();
  try {
    const api = fakeApi(fakeResponse(goodAnswer()));
    await checkTask(input(), api);
    assert.ok(api.calls[0].system[0].text.includes("reads your words at about C1"));
    const forced = fakeApi(fakeResponse(goodAnswer()));
    await checkTask(input({ level: "B1" }), forced);
    assert.ok(forced.calls[0].system[0].text.includes("reads your words at about A2"), "input.level wins");
  } finally {
    db.exec("DELETE FROM profile");
    clearCalls();
  }
});

test("the request uses the task model, structured output and the filled-in task", async () => {
  const api = fakeApi(fakeResponse(goodAnswer()));
  await checkTask(input(), api);
  const request = api.calls[0];
  assert.strictEqual(request.model, TASK_MODEL);
  assert.strictEqual(request.output_config.format.type, "json_schema");
  assert.ok(request.messages[0].content.includes("careful general claim about city life and stress"));
  assert.ok(!request.messages[0].content.includes("{topic}"));
});

// ---- The validator ----

test("a valid answer has no problems", () => {
  assert.deepStrictEqual(validateTaskCheck(goodAnswer(), skill, text), []);
});

test("a missing checklist item or a missing accuracy verdict is rejected", () => {
  const noItem = goodAnswer();
  noItem.verdicts = noItem.verdicts.filter((v) => v.id !== "hedged");
  assertProblem(validateTaskCheck(noItem, skill, text), "no verdict for hedged");

  const noAccuracy = goodAnswer();
  noAccuracy.verdicts = noAccuracy.verdicts.filter((v) => v.id !== "accuracy");
  assertProblem(validateTaskCheck(noAccuracy, skill, text), "no verdict for accuracy");
});

test("an item judged twice or an unknown id is rejected", () => {
  const twice = goodAnswer();
  twice.verdicts.push({ ...twice.verdicts[0], verdict: "not_yet" });
  assertProblem(validateTaskCheck(twice, skill, text), "judged twice");

  const unknown = goodAnswer();
  unknown.verdicts[0].id = "noun-phrase"; // an item of another skill
  assertProblem(validateTaskCheck(unknown, skill, text), "unknown id");
});

test("a verdict other than met or not_yet is rejected (no scores)", () => {
  for (const verdict of ["pass", "Met", 0.8, undefined]) {
    const answer = goodAnswer();
    answer.verdicts[1].verdict = verdict;
    assertProblem(validateTaskCheck(answer, skill, text), "verdict must be");
  }
});

test("evidence that is not in my writing is rejected", () => {
  const answer = goodAnswer();
  answer.verdicts[1].evidence = "might, to some extent,"; // changed wording
  assertProblem(validateTaskCheck(answer, skill, text), "evidence is not in the writing");

  const empty = goodAnswer();
  empty.verdicts[1].evidence = " ";
  assertProblem(validateTaskCheck(empty, skill, text), "evidence is missing");
});

test("evidence that crosses a line break still matches", () => {
  const twoLines = "Living in a large city may, to some extent,\nmake people more anxious than they realise.";
  const answer = goodAnswer();
  answer.verdicts[0].evidence = "to some extent, make people";
  assert.deepStrictEqual(validateTaskCheck(answer, skill, twoLines), []);
});

test("a missing reason or summary is rejected", () => {
  const noReason = goodAnswer();
  noReason.verdicts[2].reason = "";
  assertProblem(validateTaskCheck(noReason, skill, text), "reason is missing");

  const noSummary = goodAnswer();
  delete noSummary.summary;
  assertProblem(validateTaskCheck(noSummary, skill, text), "summary is missing");
});

test("other issues: at most 2, real quotes, known tags", () => {
  const issue = { pattern: "missing_article", title: "Missing small word", quote: "in a large city", explanation: "Test.", how_to_fix: "Add a word.", example: "" };
  const two = goodAnswer();
  two.other_issues = [issue, issue];
  assert.deepStrictEqual(validateTaskCheck(two, skill, text), []);

  const three = goodAnswer();
  three.other_issues = [issue, issue, issue];
  assertProblem(validateTaskCheck(three, skill, text), "at most 2");

  const notInText = goodAnswer();
  notInText.other_issues = [{ ...issue, quote: "in large city" }];
  assertProblem(validateTaskCheck(notInText, skill, text), "quote is not in the writing");

  const badTag = goodAnswer();
  badTag.other_issues = [{ ...issue, pattern: "bad_grammar" }];
  assertProblem(validateTaskCheck(badTag, skill, text), "unknown pattern tag");
});

test("records: only real sentences with allowed tags are kept; the rest of the records stay", () => {
  const records = {
    mistakes: [
      { pattern: "missing_article", sentence: "Living in large city may make people anxious.", words: "large city", fix: "a large city" }, // not in my writing
      { pattern: "spelling", sentence: text, words: "realise", fix: "realize" },
    ],
    correct_uses: [
      { pattern: "subject_verb_agreement", sentence: text },
      { pattern: "overused_i_think", sentence: text }, // has no "correct use"
    ],
  };
  const notes = tidyRecords(records, text);
  assert.deepStrictEqual(records.mistakes.map((m) => m.pattern), ["spelling"]);
  assert.deepStrictEqual(records.correct_uses.map((m) => m.pattern), ["subject_verb_agreement"]);
  assert.deepStrictEqual(records.phrase_uses, []);
  assert.strictEqual(notes.length, 2);
  assert.ok(notes[0].startsWith("mistakes[0] removed"));
  // Missing lists become empty lists.
  const empty = {};
  assert.deepStrictEqual(tidyRecords(empty, text), []);
  assert.deepStrictEqual(empty, { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] });
});

test("an answer that is not an object is rejected", () => {
  for (const answer of [null, [], "met"]) {
    assert.deepStrictEqual(validateTaskCheck(answer, skill, text), ["The answer is not a JSON object."]);
  }
});

test("a not-yet verdict needs no advice in the fast check (it is written when the point is opened)", () => {
  const ok = goodAnswer();
  ok.verdicts[1] = notYet(ok.verdicts[1]);
  assert.deepStrictEqual(validateTaskCheck(ok, skill, text), []);
});

test("on topic must be judged, with a reason", () => {
  const none = goodAnswer();
  delete none.on_topic;
  assertProblem(validateTaskCheck(none, skill, text), "on_topic: verdict must be");

  const noReason = goodAnswer();
  noReason.on_topic.reason = "";
  assertProblem(validateTaskCheck(noReason, skill, text), "on_topic: reason is missing");
});

test("other issues need a plain title and an explanation", () => {
  const issue = { pattern: "missing_article", title: "Missing small word", quote: "in a large city", explanation: "Test." };
  const noTitle = goodAnswer();
  noTitle.other_issues = [{ ...issue, title: " " }];
  assertProblem(validateTaskCheck(noTitle, skill, text), "title is missing");

  const noExplanation = goodAnswer();
  noExplanation.other_issues = [{ ...issue, explanation: "" }];
  assertProblem(validateTaskCheck(noExplanation, skill, text), "explanation is missing");
});

test("the C1 version: from in my writing, to in the C1 text, at most 4 changes, text not empty", () => {
  const good = goodC1();
  assert.deepStrictEqual(validateC1Version(good, text), []);

  const from = { ...good, changes: [{ ...good.changes[0], from: "than you realise" }] };
  assert.ok(validateC1Version(from, text).some((p) => p.includes("from is not in the writing")));

  const to = { ...good, changes: [{ ...good.changes[0], to: "than they ever imagine" }] };
  assert.ok(validateC1Version(to, text).some((p) => p.includes("to is not in the C1 text")));

  const five = { ...good, changes: Array(5).fill(good.changes[0]) };
  assert.ok(validateC1Version(five, text).some((p) => p.includes("more than 4 changes")));

  assert.ok(validateC1Version({ text: " ", changes: [] }, text).some((p) => p.includes("text is empty")));
  assert.ok(validateC1Version({ ...good, changes: [{ ...good.changes[0], why: "" }] }, text).some((p) => p.includes("why is missing")));
  assert.deepStrictEqual(validateC1Version(null, text), ["c1_version is not an object."]);
});

test("tidy: a broken C1 version is dropped with a note; a good one gets plain words in its why", () => {
  const broken = { ...goodC1(), text: "" };
  const dropped = tidyC1(broken, text);
  assert.strictEqual(dropped.c1, null);
  assert.ok(dropped.notes[0].startsWith("c1_version dropped"));

  const hard = goodC1();
  hard.changes[0].why = "A participle clause would be smoother.";
  const kept = tidyC1(hard, text);
  assert.strictEqual(kept.c1.changes[0].why, "An -ing or -ed phrase would be smoother.");
  assert.strictEqual(kept.c1.text, goodC1().text);
  assert.strictEqual(kept.notes.length, 1);
});

test("tidy: an example on my topic is removed, one on another topic is kept", () => {
  const notes = [];
  assert.strictEqual(tidyExample("Some people feel anxious at parties.", text, "may", "x", notes), "", "shares 'people' and 'anxious' with my writing");
  assert.strictEqual(tidyExample(" Gardening might lower blood pressure. ", text, "may", "x", notes), "Gardening might lower blood pressure.");
  assert.strictEqual(tidyExample("", text, "may", "x", notes), "");
  assert.strictEqual(notes.length, 1);
});

test("tidy: an example may keep the one key word of a short slip, nothing more", () => {
  const withExample = (evidence, example) => tidyExample(example, text, evidence, "x", []);
  // "anxious" is the key word of the slip: the example shows it on another topic.
  assert.strictEqual(withExample("more anxious", "She felt anxious before the exam."), "She felt anxious before the exam.");
  // A second shared word ("people") brings my topic back.
  assert.strictEqual(withExample("more anxious", "People felt anxious before the exam."), "");
  // A word from the rest of my writing is not the slip's key word.
  assert.strictEqual(withExample("more anxious", "The city was quiet at night."), "");
  // A long quote (the whole sentence) points at no slip in particular: no key word allowed.
  assert.strictEqual(withExample(text, "She felt anxious before the exam."), "");
});

test("tidy: linking words and the words the skill teaches never count as my topic", () => {
  const writing = "Many shops in my town have closed. This trend has hurt older residents; therefore, the council is worried.";
  // "therefore" only links ideas: an example may share it.
  const linked = "Rain fell all day; therefore, the match was stopped.";
  assert.strictEqual(tidyExample(linked, writing, writing, "x", []), linked);
  // "trend" is what the skill teaches ("This trend ..."): shared only when the skill says so.
  const example = "Cinemas keep losing viewers. This trend puts film jobs at risk.";
  assert.strictEqual(tidyExample(example, writing, writing, "x", []), "");
  assert.strictEqual(tidyExample(example, writing, writing, "x", [], ["trend", "shift"]), example);
  // A word of my topic still removes it, even next to a word the skill teaches.
  assert.strictEqual(tidyExample("Cinemas keep losing viewers. This trend hurts small shops.", writing, writing, "x", [], ["trend"]), "");
});

test("skillWords: the content words of a skill's useful language, without brackets and grammar notes", () => {
  const words = skillWords({ usefulLanguage: ["As a result, ...", "owing / due to + noun", "address (a problem)", "This trend / shift ..."] });
  assert.deepStrictEqual(words.sort(), ["address", "due", "owing", "result", "shift", "trend"]);
  assert.deepStrictEqual(skillWords(null), []);
  // The real skills: the words their examples need.
  const { curriculum } = loadCurriculum();
  const of = (id) => skillWords(curriculum.skills.find((s) => s.id === id));
  assert.ok(of("c1-summary-nouns").includes("trend"));
  assert.ok(of("c1-cause-chain").includes("result") && of("c1-cause-chain").includes("lead"));
  assert.ok(of("c1-example-comment").includes("cas") && of("c1-example-comment").includes("point"));
  assert.ok(of("c1-concession").includes("admittedly"));
});

test("tidy: which grammar words are swapped depends on my level", () => {
  const tidyReason = (reason, level) => {
    const answer = goodAnswer();
    answer.verdicts[1] = { ...notYet(answer.verdicts[1]), reason };
    tidyTaskCheck(answer, text, level);
    return answer.verdicts[1].reason;
  };
  // Target C2 (a C1 reader): the real terms stay.
  assert.strictEqual(tidyReason("There is no modal verb.", "C2"), "There is no modal verb.");
  // Target C1 (a B2 reader): "preposition" stays, harder terms go.
  assert.strictEqual(tidyReason("Use a different preposition.", "C1"), "Use a different preposition.");
  assert.strictEqual(tidyReason("There is no modal verb.", "C1"), "There is no word like 'may' or 'could'.");
  // Target B2 (a B1 reader): "preposition" goes too.
  assert.strictEqual(tidyReason("Use a different preposition.", { targetLevel: "B2" }), "Use a different small word.");
});

test("tidy: grammar words in the texts I read are swapped for plain words", () => {
  const answer = goodAnswer();
  answer.verdicts[1] = { ...notYet(answer.verdicts[1]), reason: "There is no modal verb." };
  answer.other_issues = [{ pattern: "collocation_error", title: "Wrong collocation", quote: "make people", explanation: "This collocation is odd." }];
  answer.summary = "The inversion works.";
  const notes = tidyTaskCheck(answer, text);
  assert.strictEqual(answer.verdicts[1].reason, "There is no word like 'may' or 'could'.");
  assert.strictEqual(answer.other_issues[0].title, "Wrong word pair");
  assert.strictEqual(answer.other_issues[0].explanation, "This word pair is odd.");
  assert.strictEqual(answer.summary, "The swapped word order works.");
  assert.strictEqual(notes.length, 4);
});

test("records: phrase uses are kept only for phrases code sent, once each, with a known use", () => {
  const records = { mistakes: [], correct_uses: [] };
  records.phrase_uses = [
    { phrase: "To Some Extent", use: "correct" }, // capitals differ: kept, spelled as sent
    { phrase: "to some extent", use: "wrong" }, // the same phrase again: dropped
    { phrase: "make people", use: "correct" }, // not sent by code: dropped
    { phrase: "tend to", use: "maybe" }, // unknown use: dropped
  ];
  const notes = tidyRecords(records, text, ["to some extent", "tend to"]);
  assert.deepStrictEqual(records.phrase_uses, [{ phrase: "to some extent", use: "correct" }]);
  assert.strictEqual(notes.length, 3);
});

test("records: the word upgrade is kept when its word is in my writing, one at most", () => {
  const upgrade = { from: "large", to: "sprawling", meaning: "spread out over a wide area" };
  const records = { word_upgrade: [upgrade, { from: "make", to: "render", meaning: "cause to become" }] };
  tidyRecords(records, text);
  assert.deepStrictEqual(records.word_upgrade, [upgrade]);
});

test("records: a broken word upgrade is dropped, the rest of the records are kept", () => {
  const broken = [
    { from: "huge", to: "vast", meaning: "very big" }, // not in my writing
    { from: "large", to: "a city of a really very great size", meaning: "big" }, // a whole phrase, not a word
    { from: "large", to: "sprawling", meaning: "" }, // no meaning
    { from: "large", to: "Large", meaning: "big" }, // no change
  ];
  for (const upgrade of broken) {
    const records = { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [upgrade] };
    const notes = tidyRecords(records, text);
    assert.deepStrictEqual(records.word_upgrade, [], JSON.stringify(upgrade));
    assert.strictEqual(notes.length, 1);
  }
});

test("tidy: the right words of an other issue are kept when short, and lost when long, unchanged or missing", () => {
  const quote = "in a large city";
  const notes = [];
  const kept = [
    "  in one  large city ", // kept, spaces tidied
    "in a large city that is full of people who live there", // too long
    "In a large city", // the same as the quote
    undefined, // missing
  ].map((correct) => tidyCorrect({ correct, quote }, notes, "fix"));
  assert.deepStrictEqual(kept, ["in one large city", "", "", ""]);
  assert.strictEqual(notes.length, 2);
});

test("tidy: the fast check has no word upgrade any more (the records call writes it)", () => {
  const answer = goodAnswer();
  delete answer.word_upgrade;
  assert.deepStrictEqual(tidyTaskCheck(answer, text), []);
  assert.ok(!("word_upgrade" in answer));
});

// ---- Thinking questions ("Ask yourself") on idea items ----

// goodAnswer() with a "not yet" on the item `id` that carries `questions`, then tidied for the
// hedging skill (claim is an idea item; hedged and not-overhedged are language items).
function tidyQuestions(id, questions, change = (answer) => answer) {
  const answer = change(goodAnswer());
  const index = answer.verdicts.findIndex((v) => v.id === id);
  answer.verdicts[index] = { ...notYet(answer.verdicts[index]), evidence: "make people more anxious", questions };
  const notes = tidyTaskCheck(answer, text, undefined, skill);
  return { questions: answer.verdicts[index].questions, notes, answer };
}

test("questions: the schema asks for them and the prompt names the idea items and states the question rule", () => {
  const schema = buildTaskSchema(skill);
  assert.ok(schema.properties.verdicts.items.required.includes("questions"));
  assert.deepStrictEqual(schema.properties.verdicts.items.properties.questions, { type: "array", items: { type: "string" } });
  const system = buildTaskSystemPrompt(curriculum, skill, stage);
  assert.ok(system.includes("Idea items (the others are language): claim\n"));
  assert.ok(system.includes("At most 12 words (aim for 6 to 10"));
  assert.ok(system.includes("'Which player did they see?', 'At what moment?'"));
  // The answers together must give what the item needs, in writing order, nothing it does not need.
  assert.ok(system.includes('if the learner writes their answers into the text, the item becomes "met"'));
  assert.ok(system.includes("in the order they would be written in the text, and never ask about something the item does not need"));
  assert.ok(system.includes("each question asks for exactly one of those pieces and no other"));
  // A sentence that adds meaning is not a repeat; only one that says the same idea again with no new meaning is not yet (23 Oct).
  assert.ok(system.includes("Only a sentence that says the same idea again, with no new meaning, is \"not_yet\""));
  // A skill with no idea item says so, so the AI writes no questions at all.
  const languageOnly = { ...skill, checklist: skill.checklist.map((item) => ({ ...item, kind: "language" })) };
  assert.ok(buildTaskSystemPrompt(curriculum, languageOnly, stage).includes("Idea items (the others are language): none"));
});

test("questions: simple ones on a not-yet idea item are kept, tidied, at most 3", () => {
  const { questions, notes } = tidyQuestions("claim", [
    "Which friend do you mean?",
    "  At what   moment? ",
    "Why does that matter?",
    "Who feels it most?",
  ]);
  assert.deepStrictEqual(questions, ["Which friend do you mean?", "At what moment?", "Why does that matter?"]);
  assert.strictEqual(notes.length, 1, "the fourth is dropped with a note");
  assert.ok(notes[0].includes("more than 3"));
});

test("questions: too long, two in one, yes/no and not-a-question are dropped", () => {
  const { questions, notes } = tidyQuestions("claim", [
    "When the players rewatched the game, which specific player and moment did they notice?", // 14 words
    "Which city? At what moment?", // two questions
    "Is the example specific enough?", // yes/no
    "Tell me which city you mean.", // no question mark
    "Which friend do you mean?", // fine
  ]);
  assert.deepStrictEqual(questions, ["Which friend do you mean?"]);
  assert.strictEqual(notes.length, 4);
  assert.ok(notes.every((n) => n.startsWith("verdicts[")));
});

test("questions: the fast check is written before any C1 version, so only the form is checked", () => {
  const { questions, notes } = tidyQuestions("claim", ["Why do they tend to realise it?", "What does more anxious mean here?"]);
  assert.deepStrictEqual(questions, ["Why do they tend to realise it?", "What does more anxious mean here?"]);
  assert.strictEqual(notes.length, 0);
});

test("questions: a met item, a language item and the accuracy line keep none", () => {
  const met = goodAnswer();
  met.verdicts[0].questions = ["Which city do you mean?"];
  const metNotes = tidyTaskCheck(met, text, undefined, skill);
  assert.deepStrictEqual(met.verdicts[0].questions, []);
  assert.strictEqual(metNotes.length, 1);

  assert.deepStrictEqual(tidyQuestions("hedged", ["Which word could soften it?"]).questions, [], "a language item");
  assert.deepStrictEqual(tidyQuestions("accuracy", ["Which word is wrong?"]).questions, [], "the accuracy line");
  // Without a skill nothing is known to be an idea, so nothing is kept.
  const unknown = goodAnswer();
  unknown.verdicts[0] = { ...notYet(unknown.verdicts[0]), questions: ["Which city do you mean?"] };
  tidyTaskCheck(unknown, text);
  assert.deepStrictEqual(unknown.verdicts[0].questions, []);
});

test("questions: a missing or broken list is an empty list and never a problem", () => {
  const answer = goodAnswer();
  answer.verdicts[0] = notYet(answer.verdicts[0]); // no questions field at all
  answer.verdicts[1] = { ...notYet(answer.verdicts[1]), questions: "Which city?" }; // not a list
  assert.deepStrictEqual(validateTaskCheck(answer, skill, text), []);
  assert.deepStrictEqual(tidyTaskCheck(answer, text, undefined, skill), []);
  assert.ok(answer.verdicts.every((v) => Array.isArray(v.questions) && v.questions.length === 0));
});

test("questions: a grammar word in a question is swapped for plain words", () => {
  const { questions, notes } = tidyQuestions("claim", ["Which clause says who feels it?"]);
  assert.deepStrictEqual(questions, ["Which part of the sentence says who feels it?"]);
  assert.ok(notes.some((n) => n.includes("grammar words swapped")));
});

test("questions: checkTask keeps them on the result, and the older saved results simply have none", async () => {
  const answer = goodAnswer();
  answer.verdicts[0] = { ...notYet(answer.verdicts[0]), evidence: "make people more anxious", questions: ["Which people feel it?", "Why do they feel it?"] };
  const { result } = await checkTask(input(), fakeApi(fakeResponse(answer)));
  assert.deepStrictEqual(result.verdicts[0].questions, ["Which people feel it?", "Why do they feel it?"]);
  assert.deepStrictEqual(result.verdicts[1].questions, []);
});

test("shared content words ignore small words and simple endings", () => {
  assert.deepStrictEqual(sharedContentWords("The garden is in the city.", "Cities may cause stress."), ["city"]);
  assert.deepStrictEqual(sharedContentWords("Nobody worked on Sunday.", "Working from home may help."), ["work"]);
  // The shared words come back as stems ("true" -> "tru").
  assert.deepStrictEqual(sharedContentWords("It may be true for them.", "This may be true for you."), ["tru"]);
  assert.deepStrictEqual(sharedContentWords("Gardening might lower blood pressure.", text), []);
});

// ---- The check ----

test("every item met: code says passed, and the call is logged with its cost", async () => {
  clearCalls();
  const outcome = await checkTask(input(), fakeApi(fakeResponse(goodAnswer())));
  assert.strictEqual(outcome.passed, true);
  assert.deepStrictEqual(outcome.result, withSmallThings(goodAnswer()));

  const [call] = aiCalls();
  assert.strictEqual(call.user_id, 1);
  assert.strictEqual(call.purpose, "task_check");
  assert.strictEqual(call.success, 1);
  assert.strictEqual(call.input_tokens, 1100); // 100 normal + 1000 written to the cache
  assert.strictEqual(call.cost_usd, outcome.costUsd);
});

test("records: the word bank phrases go to the small model, and the records come back tidied and logged", async () => {
  clearCalls();
  const records = {
    mistakes: [{ pattern: "spelling", sentence: text, words: "realise", fix: "realize" }, { pattern: "spelling", sentence: "Made up.", words: "x", fix: "y" }],
    correct_uses: [],
    phrase_uses: [{ phrase: "to some extent", use: "correct" }, { phrase: "invented", use: "correct" }],
  };
  const api = fakeApi({ ...fakeResponse(records), model: RECORDS_MODEL });
  const outcome = await checkTaskRecords(input({ phrases: ["to some extent"] }), api);
  assert.strictEqual(api.calls[0].model, RECORDS_MODEL);
  assert.ok(api.calls[0].messages[0].content.includes("<bank_phrases>\n- to some extent\n</bank_phrases>"));
  assert.deepStrictEqual(outcome.records.phrase_uses, [{ phrase: "to some extent", use: "correct" }]);
  assert.deepStrictEqual(outcome.records.mistakes.map((m) => m.sentence), [text]);
  const [call] = aiCalls();
  assert.strictEqual(call.purpose, "task_records");
  assert.strictEqual(call.success, 1);
});

// 23 Oct: the word upgrade moved from the fast check to the records call, but checkTaskRecords() returned only
// the other three lists, so the upgrade was written, tidied and thrown away: it never reached a saved try or the page.
test("records: the word upgrade the records call wrote comes back with the records (tidied, one at most)", async () => {
  const upgrade = { from: "large", to: "sprawling", meaning: "spread out over a wide area" };
  const answer = (word_upgrade) => ({ mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade });
  const records = async (word_upgrade) => (await checkTaskRecords(input(), fakeApi({ ...fakeResponse(answer(word_upgrade)), model: RECORDS_MODEL }))).records;

  // Kept: its word is in my writing. Two upgrades: only the first one stays.
  assert.deepStrictEqual((await records([upgrade, { from: "make", to: "render", meaning: "cause to become" }])).word_upgrade, [upgrade]);
  // Dropped by the tidy rules (the word is not in my writing), and the other lists are still there.
  const dropped = await records([{ from: "huge", to: "vast", meaning: "very big" }]);
  assert.deepStrictEqual(dropped.word_upgrade, []);
  assert.deepStrictEqual(Object.keys(dropped).sort(), ["correct_uses", "mistakes", "phrase_uses", "word_upgrade"]);
  // An answer without the list: the records still have it, empty.
  const none = (await checkTaskRecords(input(), fakeApi({ ...fakeResponse({ mistakes: [], correct_uses: [], phrase_uses: [] }), model: RECORDS_MODEL }))).records;
  assert.deepStrictEqual(none.word_upgrade, []);
});

test("the C1 version: its own call, with what the fast check said, logged as task_c1", async () => {
  clearCalls();
  const fast = goodAnswer();
  fast.verdicts[1] = { ...notYet(fast.verdicts[1]), evidence: "may, to some extent,", questions: [] };
  fast.verdicts[0] = { ...notYet(fast.verdicts[0]), questions: ["Which people do you mean?"] };
  const api = fakeApi(fakeResponse(goodC1()));
  const { c1Version } = await writeTaskC1(input({ result: fast }), api);
  assert.deepStrictEqual(c1Version, goodC1());
  const request = api.calls[0];
  assert.strictEqual(request.model, TASK_MODEL);
  assert.deepStrictEqual(request.output_config.format.schema, prompts.buildC1Schema());
  assert.ok(request.messages[0].content.includes("<check>\n- claim: not_yet"));
  assert.ok(request.messages[0].content.includes("question asked: Which people do you mean?"));
  assert.strictEqual(aiCalls()[0].purpose, "task_c1");
});

// 23 Oct: when every point is met, a change that adds an idea is only an optional polish. The model is
// asked to start its "why" with "Optional:"; a real C1 version of a pass came back without it, so code adds it.
test("after a pass, a change that adds an idea always says 'Optional:'; after a not yet it is left as written", async () => {
  const polish = () => ({
    text: "Living in a large city may, to some extent, make people more anxious than they realise, because the noise never stops.",
    changes: [
      { from: "than they realise.", to: "than they realise, because the noise never stops.", why: "This adds a reason. The idea is new, so write your own.", adds_idea: true },
      { from: "make people", to: "make people", why: "Kept.", adds_idea: false },
    ],
  });
  clearCalls();
  const passed = await writeTaskC1(input({ result: goodAnswer() }), fakeApi(fakeResponse(polish())));
  assert.strictEqual(passed.c1Version.changes[0].why, "Optional: This adds a reason. The idea is new, so write your own.");
  assert.strictEqual(passed.c1Version.changes[0].adds_idea, true);
  assert.strictEqual(passed.c1Version.changes[1].why, "Kept.", "a change that adds no idea is never prefixed");
  // Already written by the model: not doubled.
  const written = polish();
  written.changes[0].why = "Optional: this adds a reason. The idea is new, so write your own.";
  const again = await writeTaskC1(input({ result: goodAnswer() }), fakeApi(fakeResponse(written)));
  assert.strictEqual(again.c1Version.changes[0].why, "Optional: this adds a reason. The idea is new, so write your own.");
  // A try that is not a pass (one point not yet, or off topic): the new idea fixes a point, it is not optional.
  const fast = goodAnswer();
  fast.verdicts[1] = notYet(fast.verdicts[1]);
  const fixing = await writeTaskC1(input({ result: fast }), fakeApi(fakeResponse(polish())));
  assert.strictEqual(fixing.c1Version.changes[0].why, "This adds a reason. The idea is new, so write your own.");
  const off = goodAnswer();
  off.on_topic = { verdict: "not_yet", reason: "It is about something else." };
  const offTopic = await writeTaskC1(input({ result: off }), fakeApi(fakeResponse(polish())));
  assert.strictEqual(offTopic.c1Version.changes[0].why, "This adds a reason. The idea is new, so write your own.");
});

test("a broken C1 version is an error (I can ask again), logged as failed", async () => {
  clearCalls();
  const broken = goodC1();
  broken.changes[0].from = "than they think"; // not in my writing
  await assert.rejects(writeTaskC1(input({ result: goodAnswer() }), fakeApi(fakeResponse(broken))), (error) => error.status === 502);
  assert.strictEqual(aiCalls()[0].success, 0);
});

test("one checklist item not yet: not a pass, even if the AI's summary sounds positive", async () => {
  const answer = goodAnswer();
  answer.verdicts[1] = notYet(answer.verdicts[1]);
  const outcome = await checkTask(input(), fakeApi(fakeResponse(answer)));
  assert.strictEqual(outcome.passed, false);
});

test("accuracy not yet on a stage 1 skill: still a pass, and the verdict is marked blocks: false (slips alone never block on stages 1-2)", async () => {
  const answer = goodAnswer();
  answer.verdicts[3] = notYet(answer.verdicts[3]);
  const outcome = await checkTask(input(), fakeApi(fakeResponse(answer)));
  assert.strictEqual(skill.stage, 1);
  assert.strictEqual(outcome.passed, true);
  assert.strictEqual(outcome.result.verdicts[3].blocks, false, "the page and the coach read the flag");
  assert.strictEqual("blocks" in outcome.result.verdicts[0], false, "only the accuracy line carries it");
});

test("accuracy not yet on a stage 3 skill: not a pass, and no blocks flag", async () => {
  const paragraph = curriculum.skills.find((s) => s.stage === 3);
  const ids = [...paragraph.checklist.map((i) => i.id), "accuracy"];
  const answer = goodAnswer();
  answer.verdicts = ids.map((id) => ({ id, verdict: id === "accuracy" ? "not_yet" : "met", evidence: "Living in a large city", reason: "A plain reason.", fault: "", questions: [] }));
  const outcome = await checkTask(input({ skill: paragraph }), fakeApi(fakeResponse(answer)));
  assert.strictEqual(outcome.passed, false);
  assert.strictEqual("blocks" in outcome.result.verdicts[ids.length - 1], false);
});

test("off topic: not a pass, even when every checklist item and accuracy are met", async () => {
  const answer = goodAnswer();
  answer.on_topic = { verdict: "not_yet", reason: "You write about the internet, not about city life." };
  const outcome = await checkTask(input(), fakeApi(fakeResponse(answer)));
  assert.strictEqual(outcome.passed, false);
});

test("a lowercase start or a missing full stop blocks the pass; a double space does not", async () => {
  const lower = "living in a large city may, to some extent, make people more anxious than they realise.";
  const noStop = "Living in a large city may, to some extent, make people more anxious than they realise";
  const doubleSpace = "Living in a large city may, to some extent, make people  more anxious than they realise.";
  const quote = (t) => t.slice(0, 20); // a quote that is in every version
  for (const [writing, passed, ids] of [
    [lower, false, ["capital"]],
    [noStop, false, ["final_punctuation"]],
    [doubleSpace, true, ["double_space"]],
  ]) {
    const answer = goodAnswer();
    answer.verdicts.forEach((v) => (v.evidence = quote(writing)));
    const outcome = await checkTask(input({ text: writing }), fakeApi(fakeResponse(answer)));
    assert.strictEqual(outcome.passed, passed, writing);
    assert.deepStrictEqual(outcome.result.small_things.map((t) => t.id), ids);
  }
});

test("the sentence from real use (off topic, lowercase, double space) is not a pass", async () => {
  const writing = "the rise of  the internet has caused a major shift in how companies treat employees";
  const answer = goodAnswer(); // even if the AI wrongly said every item is met
  answer.verdicts.forEach((v) => (v.evidence = "the rise of the internet"));
  const outcome = await checkTask(input({ text: writing }), fakeApi(fakeResponse(answer)));
  assert.strictEqual(outcome.passed, false);
  assert.deepStrictEqual(outcome.result.small_things.map((t) => t.id), ["capital", "final_punctuation", "double_space"]);
});

test("empty text never calls the AI", async () => {
  clearCalls();
  for (const empty of ["", "   \n  ", undefined]) {
    const api = fakeApi(fakeResponse(goodAnswer()));
    await assert.rejects(checkTask(input({ text: empty }), api), (error) => error.status === 400);
    assert.strictEqual(api.calls.length, 0);
  }
  assert.strictEqual(aiCalls().length, 0);
});

test("text over the safety cap never calls the AI", async () => {
  const api = fakeApi(fakeResponse(goodAnswer()));
  const long = "word ".repeat(MAX_TASK_WORDS + 1);
  await assert.rejects(checkTask(input({ text: long }), api), (error) => error.status === 400);
  assert.strictEqual(api.calls.length, 0);
});

test("an answer that fails our checks is rejected and logged as failed", async () => {
  clearCalls();
  const answer = goodAnswer();
  answer.verdicts[0].evidence = "a quote the AI made up";
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse(answer))), (error) => error.status === 502);
  assert.strictEqual(aiCalls()[0].success, 0);
});

test("an answer that is not JSON is rejected and logged as failed", async () => {
  clearCalls();
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse("not json"))), (error) => error.status === 502);
  assert.strictEqual(aiCalls()[0].success, 0);
});

test("a refusal or a cut-off answer is reported and logged as failed", async () => {
  clearCalls();
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse(goodAnswer(), { stop_reason: "refusal" }))), (error) => error.status === 422);
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse(goodAnswer(), { stop_reason: "max_tokens" }))), (error) => error.status === 502);
  assert.deepStrictEqual(aiCalls().map((c) => c.success), [0, 0]);
});

test("the word count note: null inside the stage limits, a quiet note outside (never a block)", async () => {
  const inside = await checkTask(input(), fakeApi(fakeResponse(goodAnswer())));
  assert.strictEqual(inside.wordNote, null);

  const short = "Cities may cause stress."; // 4 words, stage 1 needs 8-50
  const answer = goodAnswer();
  answer.verdicts.forEach((v) => (v.evidence = "may cause stress"));
  const outside = await checkTask(input({ text: short }), fakeApi(fakeResponse(answer)));
  assert.strictEqual(outside.passed, true);
  assert.strictEqual(outside.wordNote.count, 4);
});

test("purpose and user id are saved in the log", async () => {
  clearCalls();
  await checkTask(input({ purpose: "test_run", userId: 1 }), fakeApi(fakeResponse(goodAnswer())));
  assert.strictEqual(aiCalls()[0].purpose, "test_run");
});

test("cost counts cache writes at 1.25x and cache reads at 0.1x of the input price", () => {
  // claude-sonnet-5-5 costs $2 input and $10 output per million tokens (factor 1 = list price).
  assert.strictEqual(workOutCost("claude-sonnet-5-5", 1000000, 0, 0, 0, 1), 2);
  assert.strictEqual(workOutCost("claude-sonnet-5-5", 0, 0, 1000000, 0, 1), 2.5);
  assert.ok(Math.abs(workOutCost("claude-sonnet-5-5", 0, 0, 0, 1000000, 1) - 0.2) < 1e-9);
  assert.strictEqual(workOutCost("no-such-model", 1, 1), null);
});

test("every cost is the list price times the provider price factor (1.55)", () => {
  assert.strictEqual(PROVIDER_PRICE_FACTOR, 1.55);
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " should be " + b);
  close(workOutCost("claude-sonnet-5-5", 1000000, 0), 3.1); // $2 list
  close(workOutCost("claude-sonnet-5-5", 0, 1000000), 15.5); // $10 list
  close(workOutCost("claude-sonnet-5-5", 0, 0, 1000000, 1000000), (2.5 + 0.2) * 1.55); // cache write + read
  close(workOutCost("claude-haiku-4-5", 1000, 1000), (1000 * 1 + 1000 * 5) / 1000000 * 1.55);
});

test("tidy: an other issue on the same words as a short not-yet quote is dropped (one slip, one item)", () => {
  const issue = { pattern: "missing_article", title: "Missing small word", quote: "in a large city", explanation: "Test.", how_to_fix: "Add a word.", example: "" };
  const answer = goodAnswer();
  answer.verdicts[3] = notYet({ ...answer.verdicts[3], evidence: "Living in a large" }); // accuracy, 4 words
  answer.other_issues = [issue, { ...issue, quote: "than they realise" }];
  const notes = tidyTaskCheck(answer, text);
  assert.deepStrictEqual(answer.other_issues.map((i) => i.quote), ["than they realise"]);
  assert.ok(notes.some((n) => n.includes("the same slip as accuracy")));

  // A long "not yet" quote (a whole sentence) points at no slip in particular: nothing is dropped.
  const long = goodAnswer();
  long.verdicts[0] = notYet({ ...long.verdicts[0], evidence: text });
  long.other_issues = [issue];
  tidyTaskCheck(long, text);
  assert.strictEqual(long.other_issues.length, 1);
});

test("tidy: a grammar slip inside an IDEA item's quote is a second, real problem and is kept (22 Oct: two slips were hidden)", () => {
  const example = curriculum.skills.find((s) => s.id === "c1-example-comment");
  const trees = "Planting trees in the city enhances the urban environment. As result, the city will have a better air quality, leading to less respiratory ilnesses.";
  const answer = {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Planting trees in the city enhances the urban environment.", reason: "A clear claim.", fault: "", questions: [] },
      { id: "specific-example", verdict: "not_yet", evidence: "the city will have a better air quality", reason: "A general result, nothing to picture.", fault: "vague_example", questions: [] },
      { id: "comment", verdict: "not_yet", evidence: "leading to less respiratory ilnesses", reason: "Nothing says what an example proves.", fault: "", questions: [] },
      { id: "accuracy", verdict: "not_yet", evidence: "As result", reason: "'As result' needs a small word.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [
      { pattern: "uncountable_noun", title: "'a' before 'air quality'", quote: "a better air quality", explanation: "'air quality' takes no 'a'." },
      { pattern: "other", title: "'less' with a plural", quote: "less respiratory ilnesses", explanation: "'illnesses' can be counted, so 'less' is the wrong word." },
      { pattern: "missing_article", title: "Missing small word", quote: "As result", explanation: "Same slip as accuracy." },
    ],
    summary: "Not yet.",
  };
  const notes = tidyTaskCheck(answer, trees, { targetLevel: "C1" }, example);
  assert.deepStrictEqual(answer.other_issues.map((i) => i.quote), ["a better air quality", "less respiratory ilnesses"]);
  assert.ok(notes.some((n) => n.includes("the same slip as accuracy")), "the accuracy slip is still one item, never two");
});

test("the prompt asks for a fault only when the writing tries the move (no 'repeats your point' for a missing comment)", () => {
  const system = buildTaskSystemPrompt(curriculum, curriculum.skills.find((s) => s.id === "c1-example-comment"), curriculum.stages[1]);
  assert.ok(system.includes("when the writing does not try the move at all"));
  assert.ok(system.includes("a comment item on a text with no comment is never \"restates_point\""));
});

test("the prompt asks for each slip to be reported once", () => {
  const system = buildTaskSystemPrompt(curriculum, skill, stage);
  assert.ok(system.includes("Report each slip ONCE"));
});

// ---- The problem log (usage-log.js): AI slips are written to the database ----

const SINCE = "2000-01-01T00:00:00.000Z";
const qualityRows = () => listUsage(1, SINCE).filter((row) => row.kind === "quality");

test("a tidied answer writes a quality row with the notes and the skill", async () => {
  db.exec("DELETE FROM usage_log");
  const answer = goodAnswer();
  answer.summary = "The inversion works."; // a grammar word: swapped for plain words
  await checkTask(input(), fakeApi(fakeResponse(answer)));
  const rows = qualityRows();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].name, "tidied");
  assert.strictEqual(rows[0].skillId, skill.id);
  assert.strictEqual(rows[0].details.purpose, "task_check");
  assert.ok(rows[0].details.notes.some((note) => note.includes("grammar words swapped")));
});

test("a clean answer writes no quality row", async () => {
  db.exec("DELETE FROM usage_log");
  await checkTask(input(), fakeApi(fakeResponse(goodAnswer())));
  assert.strictEqual(qualityRows().length, 0);
});

test("a rejected answer writes a quality row with the problems and the raw answer", async () => {
  db.exec("DELETE FROM usage_log");
  const answer = goodAnswer();
  answer.verdicts[0].evidence = "a quote the AI made up";
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse(answer))), (error) => error.status === 502);
  const [row] = qualityRows();
  assert.strictEqual(row.name, "rejected");
  assert.strictEqual(row.skillId, skill.id);
  assert.ok(row.details.problems.length > 0);
  assert.ok(row.details.raw.includes("a quote the AI made up"));
});

test("bad JSON, a refusal and a cut-off answer each write a quality row", async () => {
  db.exec("DELETE FROM usage_log");
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse("not json"))), (error) => error.status === 502);
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse(goodAnswer(), { stop_reason: "refusal" }))), (error) => error.status === 422);
  await assert.rejects(checkTask(input(), fakeApi(fakeResponse(goodAnswer(), { stop_reason: "max_tokens" }))), (error) => error.status === 502);
  const rows = qualityRows();
  assert.deepStrictEqual(rows.map((row) => row.name), ["bad_json", "refusal", "max_tokens"]);
  assert.strictEqual(rows[0].details.raw, "not json");
});

test("a failing problem log never breaks a check", async () => {
  db.exec("ALTER TABLE usage_log RENAME TO usage_log_away");
  try {
    const answer = goodAnswer();
    answer.summary = "The inversion works."; // would write a "tidied" row
    const outcome = await checkTask(input(), fakeApi(fakeResponse(answer)));
    assert.strictEqual(outcome.passed, true);
    const bad = goodAnswer();
    bad.verdicts[0].evidence = "a quote the AI made up";
    await assert.rejects(checkTask(input(), fakeApi(fakeResponse(bad))), (error) => error.status === 502); // still the normal error
  } finally {
    db.exec("ALTER TABLE usage_log_away RENAME TO usage_log");
  }
});

test("Think first notes go in the user message (not the cached system part), with one line about lost steps", () => {
  const notes = ["people sleep less", "more mistakes at work"];
  const message = buildTaskUserMessage("Write ONE sentence.", text, notes);
  assert.ok(message.includes("<thinking_notes>\n1. people sleep less\n2. more mistakes at work\n</thinking_notes>"));
  // A note never makes an item not yet on its own, and a lost step is said as the learner's plan.
  assert.ok(message.includes("a note never makes an item not_yet"));
  assert.ok(message.includes("Your plan had '<the note's words>', but your text does not say it yet."));
  assert.ok(!buildTaskUserMessage("Write ONE sentence.", text, []).includes("thinking_notes"));
  const request = buildRequest(curriculum, skill, "Task", text, undefined, notes);
  assert.ok(request.messages[0].content.includes("people sleep less"));
  assert.ok(!request.system[0].text.includes("people sleep less"), "the cached system part never holds the notes");
});

test("checkTask passes the notes on and ignores empty or non-text notes", async () => {
  let sent = null;
  const fake = async (request) => {
    sent = request;
    return fakeResponse ? fakeResponse(goodAnswer()) : null;
  };
  await checkTask({ curriculum, skill, topic, text, notes: ["a step", "", 5, "  another  "] }, fake);
  assert.ok(sent.messages[0].content.includes("1. a step\n2. another\n"));
  await checkTask({ curriculum, skill, topic, text }, fake);
  assert.ok(!sent.messages[0].content.includes("thinking_notes"));
});

test("the hidden answer: kept only on a not-yet idea item, one sentence; a question that copies it is dropped; the page never gets it", () => {
  const { tidyTaskCheck } = require("../task-validate");
  const { publicResult } = require("../today");
  const idea = skill.checklist.find((i) => i.kind === "idea");
  const language = skill.checklist.find((i) => i.kind === "language") || { id: "accuracy" };
  const text = "Cycling to school is safer now.";
  const result = {
    verdicts: [
      { id: idea.id, verdict: "not_yet", evidence: "safer now", reason: "x", fault: "", answer: "  Cycle lanes make a difference because drivers can no longer park on the pavement, so children ride safely. ", questions: ["What difference do the cycle lanes make?", "Why can drivers no longer park on the pavement?"] },
      { id: language.id, verdict: "not_yet", evidence: "now", reason: "y", fault: "", answer: "Not here.", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "ok" }, other_issues: [], summary: "s",
  };
  const notes = tidyTaskCheck(result, text, { targetLevel: "C1" }, skill);
  assert.strictEqual(result.verdicts[0].answer, "Cycle lanes make a difference because drivers can no longer park on the pavement, so children ride safely.");
  assert.ok(!("answer" in result.verdicts[1]));
  // The second question copies 'drivers can no longer park' (4 words of the answer, not mine).
  assert.deepStrictEqual(result.verdicts[0].questions, ["What difference do the cycle lanes make?"]);
  assert.ok(notes.some((n) => n.includes("answer: removed")));
  // Held back from the page like the C1 version, until I may see it.
  const open = publicResult(result, { passed: false, revealed: false, usedUp: false });
  assert.ok(!("answer" in open.verdicts[0]));
  assert.strictEqual(result.verdicts[0].answer.length > 0, true, "the saved result keeps it");
  assert.strictEqual(publicResult(result, { passed: true }).verdicts[0].answer, result.verdicts[0].answer);
});
