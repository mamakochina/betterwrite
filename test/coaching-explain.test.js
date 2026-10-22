// Tests for "I don't understand" on every point of "What to fix" (COACHING-CHECK M3 and F4, S6 and S16):
// the explain function (task-explain.js) with a fake small model, the route POST /api/today/explain, and
// the route that logs which help I opened. The AI is always a fake here, so they cost nothing.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { server, ai } = require("../server");
const { checkTask } = require("../task-check");
const { TASK_MODEL } = require("../config");
const { loadCurriculum } = require("../curriculum");
const { listUsage } = require("../usage-log");
const { getAttempts } = require("../task-store");
const { explainPoint, fallbackText, MAX_EXPLAINS_PER_ITEM, EXPLAIN_RULES } = require("../task-explain");
const { quotesLearnerWords, COACH_HOLD_BACK } = require("../guided-fix");

const { curriculum } = loadCurriculum();
const SKILL = curriculum.skills[0]; // noun-phrase (language), says-something (idea), readable (language)
const [NP, SAYS] = SKILL.checklist.map((i) => i.id);
const WRITING = "People who shop online can compare prices. The council plans a ban of cars in the centre next year.";

const point = (changes = {}) => ({
  point: "The subject packs an idea into a group of words.",
  quote: "People who shop online",
  reason: "'People who shop online' is a plain subject that packs no idea.",
  writing: WRITING,
  level: { targetLevel: "C1" },
  userId: 1,
  skillId: SKILL.id,
  ...changes,
});

// A fake small model that gives the replies in order and remembers each request.
function fakeModel(...replies) {
  const calls = [];
  const ask = async (request) => {
    calls.push(request);
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    if (reply instanceof Error) throw reply;
    return reply;
  };
  ask.calls = calls;
  return ask;
}

const GOOD = { answer: "A reader sees only a group of people in 'People who shop online'. Build one idea out of it, like 'the rise of home delivery' in 'The rise of home delivery hurts small streets.'" };

// ---- The explain function ----

test("F4: the coach is asked with the explain question, the point and the extra rules; a reply that quotes the learner's words is shown", async () => {
  const ask = fakeModel(GOOD);
  const out = await explainPoint(ask, point());
  assert.deepStrictEqual(out, { answer: GOOD.answer, fallback: false });
  assert.strictEqual(ask.calls.length, 1);
  const { system, user } = ask.calls[0];
  assert.ok(system.includes(EXPLAIN_RULES));
  assert.match(system, /CORRECT pattern for the same rule as the point/);
  assert.match(system, /never contain the learner's mistake/);
  assert.match(user, /Explain this point another way, with an example on another topic\./);
  assert.match(user, /The point the learner is working on: The subject packs an idea/);
  assert.match(user, /Mistaken part: People who shop online/);
  assert.doesNotMatch(user, /Mistake type/);
});

test("F4: a reply that quotes none of the learner's words is asked again once; the second one is used", async () => {
  const ask = fakeModel({ answer: "Try to use a stronger subject. For example 'The rise of delivery hurts shops.'" }, GOOD);
  const out = await explainPoint(ask, point());
  assert.strictEqual(out.fallback, false);
  assert.strictEqual(out.answer, GOOD.answer);
  assert.strictEqual(ask.calls.length, 2);
});

test("F4: two replies that quote nothing of the learner's give the code text, and it is logged", async () => {
  const ask = fakeModel({ answer: "Use a stronger subject, like 'The rise of delivery'." });
  const out = await explainPoint(ask, point());
  assert.strictEqual(out.fallback, true);
  assert.strictEqual(out.answer, fallbackText(point()));
  assert.ok(out.answer.includes("‘People who shop online’"), "the code text quotes the learner's words");
  assert.ok(out.answer.includes("See an example"));
  assert.ok(listUsage(1, "2000-01-01").some((r) => r.kind === "quality" && r.name === "explain_fallback"));
});

test("F4: a reply that gives a whole sentence of the writing away is never shown: the code text comes instead", async () => {
  const ask = fakeModel({ answer: "Write it like this: 'The council plans a ban on cars in the centre next year.' Your 'ban of cars' needs 'on'." });
  const out = await explainPoint(ask, point({ quote: "a ban of cars", reason: "'ban' takes another small word.", point: "" }));
  assert.strictEqual(out.fallback, true);
  assert.doesNotMatch(out.answer, /The council plans a ban on cars/);
  assert.notStrictEqual(out.answer, COACH_HOLD_BACK, "Today has no 'Show me the right sentence' button");
});

test("F4: a model that fails with a server error gives the code text; a wrong request is still an error", async () => {
  const { GuidedFixError } = require("../guided-fix");
  const down = fakeModel(new GuidedFixError("The AI service had a problem.", 502));
  assert.strictEqual((await explainPoint(down, point())).fallback, true);
  const broken = fakeModel(new GuidedFixError("Write your question first.", 400));
  await assert.rejects(() => explainPoint(broken, point()), /Write your question first/);
});

test("F4: grammar words that are too hard for the learner's level are swapped for plain words", async () => {
  const ask = fakeModel({ answer: "Your 'People who shop online' is a plain subject. Turn it into a cleft: 'What hurts shops is home delivery.'" });
  const out = await explainPoint(ask, point());
  assert.doesNotMatch(out.answer, /\bcleft\b/i);
  assert.match(out.answer, /What \.\.\. is/);
});

// ---- 22 Oct smoke test: no replacement words, and no "Yes" at the start ----

const { replacementPhrases, replacementProblem, tidyExplain } = require("../task-explain");
const PREP = point({ point: "A word that goes with 'ban' is the right small word.", quote: "a ban of cars", reason: "'ban' takes another small word." });

test("golden rule 3: a quoted phrase that is not the learner's and not inside the one example sentence is found", () => {
  const found = (reply) => replacementPhrases(reply, WRITING);
  // The learner's own words, and a phrase that is part of the quoted example sentence, are fine.
  assert.deepStrictEqual(found("Look at 'a ban of cars'. Compare 'ban on' in 'The ban on smoking helps.'"), []);
  assert.deepStrictEqual(found("Look at 'People who shop online'. Example: 'Rain hurts crops in spring.'"), []);
  assert.deepStrictEqual(found("Your 'ban of cars' is odd. Example: 'Don't leave early.' shows the habit."), [], "an apostrophe stays inside a quote");
  // The words that would replace the learner's words are found, in single or double quotes, one to four words.
  assert.deepStrictEqual(found("Use 'ban on' or 'ban against' here."), ["ban on", "ban against"]);
  assert.deepStrictEqual(found('Say "a ban on cars" instead.'), ["a ban on cars"]);
  assert.deepStrictEqual(found("The small word you want is 'on'."), ["on"]);
  assert.deepStrictEqual(found("The pair 'ban on' fits, as in 'Rain hurts crops in spring.'"), ["ban on"]);
  assert.deepStrictEqual(found("No quotes here, only the rule."), []);
  assert.strictEqual(replacementProblem("Use 'ban on'.", WRITING).length, 1);
  assert.match(replacementProblem("Use 'ban on'.", WRITING)[0], /'ban on'/);
  assert.deepStrictEqual(replacementProblem("Look at 'a ban of cars'.", WRITING), []);
});

test("golden rule 3: a reply that quotes replacement words is asked again, told why; the second reply is shown", async () => {
  const leaking = { answer: "Your 'a ban of cars' uses the wrong small word. Say 'a ban on' instead." };
  const clean = { answer: "Your 'a ban of cars' pairs 'ban' with the wrong small word. Some nouns need one fixed small word; look the pair up in a learner's dictionary. Example: 'The rule against hunting starts in May.'" };
  const ask = fakeModel(leaking, clean);
  const out = await explainPoint(ask, PREP);
  assert.deepStrictEqual(out, { answer: clean.answer, fallback: false });
  assert.strictEqual(ask.calls.length, 2);
  assert.match(ask.calls[1].user, /Your last answer was rejected: .*'a ban on'.*Write it again./);
  assert.ok(!ask.calls[0].user.includes("Your last answer was rejected"));
});

test("golden rule 3: two replies that quote replacement words give the code text, never the leak", async () => {
  const ask = fakeModel({ answer: "Your 'a ban of cars' needs 'a ban on cars'." }, { answer: "Change 'of' to 'on' in 'a ban of cars'." });
  const out = await explainPoint(ask, PREP);
  assert.strictEqual(out.fallback, true);
  assert.strictEqual(out.answer, fallbackText(PREP));
  assert.doesNotMatch(out.answer, /ban on/);
  assert.ok(listUsage(1, "2000-01-01").some((r) => r.kind === "quality" && r.name === "explain_fallback"));
});

test("golden rule 3: the prompt tells the coach not to give replacement words and to use one example sentence", async () => {
  const ask = fakeModel(GOOD);
  await explainPoint(ask, point());
  const { system } = ask.calls[0];
  assert.match(system, /Never give the words that would replace the learner's words/);
  assert.match(system, /pairing is the problem/);
  assert.match(system, /ONE example: a full sentence/);
  assert.match(system, /Single quotes are only for the learner's own words/);
});

// ---- 22 Oct smoke test: the example shows the right pattern, never the learner's mistake ----

const { exampleRepeatsMistake, repeatedMistakeWords } = require("../task-explain");
const DECISION_WRITING = "Remote work has changed family life. My neighbour did a decision to leave her office, and now she eats lunch with her children.";
const DECISION = point({
  point: "",
  quote: "did a decision",
  reason: "'did a decision' is the wrong verb for this noun.",
  writing: DECISION_WRITING,
});
const EXPLAIN_BAD = { answer: "Your 'did a decision' pairs 'decision' with the wrong verb. Some nouns need one fixed verb; look the pair up in a learner's dictionary. Example: 'She did a choice to study medicine instead of law.'" };
const EXPLAIN_CLEAN = { answer: "Your 'did a decision' pairs 'decision' with the wrong verb. Some nouns need one fixed verb; look the pair up in a learner's dictionary. Example: 'The committee will soon announce its ruling on the budget.'" };

test("example repeats the mistake: 'did a choice' (two words of 'did a decision' in a row) is asked again, told why; the clean second reply is used", async () => {
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  const ask = fakeModel(EXPLAIN_BAD, EXPLAIN_CLEAN);
  const out = await explainPoint(ask, DECISION);
  assert.deepStrictEqual(out, { answer: EXPLAIN_CLEAN.answer, fallback: false });
  assert.strictEqual(ask.calls.length, 2);
  assert.ok(!ask.calls[0].user.includes("Your last answer was rejected"));
  assert.match(ask.calls[1].user, /Your last answer was rejected: The example repeats the mistake: it uses 'did a'/);
  const rows = db.prepare("SELECT * FROM usage_log WHERE kind = 'quality' AND name = 'coach_rejected'").all();
  assert.ok(rows.some((r) => /The example repeats the mistake/.test(r.details)), "the reason is in the quality row");
});

test("example repeats the mistake: two such replies give the code text, and it is logged", async () => {
  const db = require("../db");
  db.exec("DELETE FROM usage_log");
  const ask = fakeModel(EXPLAIN_BAD);
  const out = await explainPoint(ask, DECISION);
  assert.strictEqual(ask.calls.length, 2);
  assert.strictEqual(out.fallback, true);
  assert.strictEqual(out.answer, fallbackText(DECISION));
  assert.doesNotMatch(out.answer, /did a choice/);
  assert.ok(db.prepare("SELECT * FROM usage_log WHERE kind = 'quality' AND name = 'explain_fallback'").all().length >= 1);
});

test("example repeats the mistake: one shared key word is allowed ('depends' in 'It depends on ...')", async () => {
  const w = "Her family life depends of where she works, not of how long she works.";
  const slip = point({ point: "", quote: "depends of where", reason: "'depends of' uses the wrong small word.", writing: w });
  const ok = { answer: "Your 'depends of where' uses a small word that does not go with 'depends'. Learn the pair as one block. Example: 'The price depends on how many people book.'" };
  const ask = fakeModel(ok);
  const out = await explainPoint(ask, slip);
  assert.deepStrictEqual(out, { answer: ok.answer, fallback: false });
  assert.strictEqual(ask.calls.length, 1, "no retry for one shared word");
  assert.deepStrictEqual(repeatedMistakeWords("Example: 'The price depends on how many people book.'", w, "depends of where"), []);
  // The same wrong pair in the example is caught, in any case and with extra spaces.
  assert.deepStrictEqual(repeatedMistakeWords("Example: 'It  Depends  OF the weather.'", w, "depends of where"), ["depends of"]);
});

test("example repeats the mistake: a pair of small words ('of the') does not count, a quoted stretch of the learner's own writing is not an example, and no example means nothing to check", () => {
  assert.deepStrictEqual(repeatedMistakeWords("Example: 'The end of the road came soon.'", "x", "in the of the"), []);
  assert.deepStrictEqual(repeatedMistakeWords("Look at 'did a decision to leave her office'.", DECISION_WRITING, "did a decision"), [], "the learner's own words are not the example");
  assert.deepStrictEqual(repeatedMistakeWords("Your 'did a decision' is the wrong pair.", DECISION_WRITING, "did a decision"), [], "a short quote of the learner's words is not an example sentence");
  assert.deepStrictEqual(exampleRepeatsMistake("No quote at all.", DECISION_WRITING, "did a decision"), []);
  assert.deepStrictEqual(exampleRepeatsMistake("Example: 'She did a choice to study medicine.'", DECISION_WRITING, ""), [], "no wrong words, nothing to compare");
  assert.deepStrictEqual(repeatedMistakeWords("Example: 'She did a choice to study.'", DECISION_WRITING, ["a ban of cars", "did a decision"]), ["did a"], "a list of quotes is read quote by quote");
  // An article plus a word is the one key word, not a copy: the right example for 'did a decision' has it.
  assert.deepStrictEqual(repeatedMistakeWords("Example: 'She made a decision about the budget.'", DECISION_WRITING, "did a decision"), [], "'made a decision' is the right pattern");
  assert.deepStrictEqual(repeatedMistakeWords("Example: 'She did a decision about the budget.'", DECISION_WRITING, "did a decision"), ["did a"], "the wrong verb is still caught");
  assert.deepStrictEqual(repeatedMistakeWords("Example: 'The council plans a ban on cars.'", "x", "a ban of cars"), [], "'a ban on cars' keeps 'a ban' only");
  assert.deepStrictEqual(repeatedMistakeWords("Example: 'The council plans a ban of cars.'", "x", "a ban of cars"), ["ban of", "of cars"], "the wrong small word is caught");
});

test("example repeats the mistake: an idea point is not affected (its example shows the same move, so it may share words)", async () => {
  const w = "People who shop online can compare prices.";
  const share = { answer: "Your 'People who shop online' stays general. Add one change a reader can see. Example: 'People who shop online often buy more.'" };
  const ask = fakeModel(share);
  const idea = await explainPoint(ask, point({ writing: w, idea: true }));
  assert.deepStrictEqual(idea, { answer: share.answer, fallback: false });
  assert.strictEqual(ask.calls.length, 1);
  // The same reply for a language point is asked again.
  const ask2 = fakeModel(share);
  const language = await explainPoint(ask2, point({ writing: w }));
  assert.strictEqual(language.fallback, true);
  assert.strictEqual(ask2.calls.length, 2);
});

test("no 'Yes' at the start: the word is taken away, the next letter gets a capital, and nothing else is touched", async () => {
  assert.strictEqual(tidyExplain("Yes, 'People who shop online' is a plain subject."), "'People who shop online' is a plain subject.");
  assert.strictEqual(tidyExplain("Yes. look at 'People who shop online'."), "Look at 'People who shop online'.");
  assert.strictEqual(tidyExplain("  yes - the subject is plain."), "The subject is plain.");
  assert.strictEqual(tidyExplain("Yes-no questions are easy."), "Yes-no questions are easy.");
  assert.strictEqual(tidyExplain("Yesterday the subject was plain."), "Yesterday the subject was plain.");
  assert.strictEqual(tidyExplain("A reader says yes, then wonders."), "A reader says yes, then wonders.");
  const ask = fakeModel({ answer: "Yes, a reader sees only a group of people in 'People who shop online'. Build one idea out of it. Example: 'The rise of home delivery hurts small streets.'" });
  const out = await explainPoint(ask, point());
  assert.strictEqual(out.fallback, false);
  assert.match(out.answer, /^A reader sees only a group of people/);
  assert.doesNotMatch(out.answer, /^yes/i);
  assert.strictEqual(ask.calls.length, 1, "a reply that only had a leading Yes is fine once it is taken away");
  assert.match(EXPLAIN_RULES, /Never start with "Yes" or "No"/);
});

test("no 'Yes' at the start: a reply that is only 'Yes.' is empty after the tidy, so it is asked again", async () => {
  const ask = fakeModel({ answer: "Yes." }, GOOD);
  const out = await explainPoint(ask, point());
  assert.strictEqual(out.answer, GOOD.answer);
  assert.strictEqual(ask.calls.length, 2);
});

test("fallbackText: the reason in code, the learner's words, where the example is; no words when there is no quote", () => {
  assert.match(fallbackText(point()), /^Here it is another way\. Look at ‘People who shop online’ in your text\. The check found this: /);
  const noQuote = fallbackText(point({ quote: "" }));
  assert.doesNotMatch(noQuote, /Look at/);
  assert.ok(quotesLearnerWords(fallbackText(point()), WRITING), "it quotes a stretch of the learner's words");
});

// ---- The route ----

let baseUrl;
let taskId;

function fakeCheck(request) {
  const writing = request.messages[0].content.split("<writing>\n")[1].split("\n</writing>")[0];
  const schema = request.output_config.format.schema;
  const answer = schema.properties.verdicts
    ? {
        verdicts: schema.properties.verdicts.items.properties.id.enum.map((id) => ({
          id,
          verdict: id === NP ? "not_yet" : "met",
          evidence: id === NP ? "People who shop online" : writing.split(" ")[0],
          reason: "'People who shop online' is a plain subject that packs no idea.",
          fault: "",
          questions: [],
        })),
        on_topic: { verdict: "met", reason: "On topic." },
        other_issues: [{ pattern: "wrong_preposition", title: "Wrong preposition", quote: "a ban of cars", explanation: "'ban' takes another small word." }],
        summary: "s",
      }
    : { mistakes: [], correct_uses: [], phrase_uses: [], word_upgrade: [] };
  return { model: TASK_MODEL, stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 200 }, content: [{ type: "text", text: JSON.stringify(answer) }] };
}

let modelPurposes = [];
let modelReply = GOOD;

test.before(async () => {
  ai.checkTask = (input) => checkTask(input, async (request) => fakeCheck(request));
  ai.checkTaskRecords = async () => ({ records: { mistakes: [], correct_uses: [], phrase_uses: [] } });
  ai.askModel = async (request) => {
    modelPurposes.push(request.purpose);
    return modelReply;
  };
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => server.close());

async function post(path, body) {
  const response = await fetch(baseUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

test("M3: after a check, 'I don't understand' on a point explains it; the reply is saved in the try, logged, and uses purpose explain_item", async () => {
  const first = await post("/api/today/check", { skillId: SKILL.id, topic: SKILL.topics[0], text: WRITING });
  assert.strictEqual(first.status, 200);
  taskId = first.data.taskId;
  const { status, data } = await post("/api/today/explain", { taskId, key: "c-" + NP });
  assert.strictEqual(status, 200);
  assert.deepStrictEqual({ key: data.key, answer: data.answer, fallback: data.fallback, index: data.index, left: data.left }, { key: "c-" + NP, answer: GOOD.answer, fallback: false, index: 0, left: MAX_EXPLAINS_PER_ITEM - 1 });
  assert.deepStrictEqual(modelPurposes, ["explain_item"]);
  const saved = getAttempts(1).find((a) => a.taskId === taskId).result;
  assert.deepStrictEqual(saved.explained["c-" + NP].map((e) => e.answer), [GOOD.answer]);
  const rows = listUsage(1, "2000-01-01");
  assert.ok(rows.some((r) => r.kind === "action" && r.name === "explain_item" && r.details.itemId === "c-" + NP));
  const help = rows.filter((r) => r.kind === "action" && r.name === "help_opened");
  assert.deepStrictEqual(help.map((r) => [r.details.what, r.details.itemId, r.skillId]), [["explain", "c-" + NP, SKILL.id]]);
});

test("M3: an other issue can be explained too; a met point, an unknown key and an unknown task cannot", async () => {
  const issue = await post("/api/today/explain", { taskId, key: "o-0" });
  assert.strictEqual(issue.status, 200);
  assert.strictEqual(issue.data.index, 0);
  assert.strictEqual((await post("/api/today/explain", { taskId, key: "c-" + SAYS })).status, 400, "a met point has nothing to explain");
  assert.strictEqual((await post("/api/today/explain", { taskId, key: "o-9" })).status, 400);
  assert.strictEqual((await post("/api/today/explain", { taskId, key: "topic" })).status, 400);
  assert.strictEqual((await post("/api/today/explain", { taskId: "nope", key: "c-" + NP })).status, 400);
});

test("M3: at most 3 explanations per point; the third is the last", async () => {
  const second = await post("/api/today/explain", { taskId, key: "c-" + NP });
  assert.strictEqual(second.data.index, 1);
  const third = await post("/api/today/explain", { taskId, key: "c-" + NP });
  assert.strictEqual(third.data.index, 2);
  assert.strictEqual(third.data.left, 0);
  const fourth = await post("/api/today/explain", { taskId, key: "c-" + NP });
  assert.strictEqual(fourth.status, 429);
  assert.match(fourth.data.error, /3 explanations of this point/);
  // The earlier replies go to the model, so it does not repeat itself.
  assert.ok(modelPurposes.length >= 4);
});

test("M3: a small model that cannot follow the rules still gives the learner a text", async () => {
  modelReply = { answer: "No quote here." };
  const other = await post("/api/today/check", { skillId: SKILL.id, topic: SKILL.topics[0], taskId, text: WRITING + " It is a new try." });
  assert.strictEqual(other.status, 200);
  const { status, data } = await post("/api/today/explain", { taskId, key: "c-" + NP });
  assert.strictEqual(status, 200);
  assert.strictEqual(data.fallback, true);
  assert.match(data.answer, /Look at ‘People who shop online’/);
});

// ---- Which help I opened (S6 and S16) ----

test("S16: the page tells the server which help was opened; the skill comes from the task, and bad requests are refused", async () => {
  for (const what of ["example", "right_words", "ask_yourself"]) {
    const { status, data } = await post("/api/log/help", { taskId, itemId: "c-" + NP, what });
    assert.strictEqual(status, 200);
    assert.strictEqual(data.saved, true);
  }
  const rows = listUsage(1, "2000-01-01").filter((r) => r.name === "help_opened" && ["example", "right_words", "ask_yourself"].includes(r.details.what));
  assert.deepStrictEqual(rows.map((r) => r.details.what), ["example", "right_words", "ask_yourself"]);
  assert.ok(rows.every((r) => r.kind === "action" && r.skillId === SKILL.id && r.taskId === taskId));
  assert.strictEqual((await post("/api/log/help", { taskId, itemId: "c-" + NP, what: "the_answer" })).status, 400);
  assert.strictEqual((await post("/api/log/help", { taskId: "nope", itemId: "c-" + NP, what: "example" })).status, 400);
  assert.strictEqual((await post("/api/log/help", { taskId, what: "example" })).status, 400);
});

test("S16: a Today hint also logs a help_opened row", async () => {
  modelReply = { hint: "Look at 'People who shop online' at the start of your first sentence." };
  const hint = await post("/api/today/hint", { taskId, rung: 1 });
  assert.strictEqual(hint.status, 200);
  const rows = listUsage(1, "2000-01-01").filter((r) => r.name === "help_opened" && r.details.what === "hint");
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].details.itemId, "c-" + NP);
});

// ---- S4: words for a vocabulary point (no AI) ----

test("S4: the skill card marks the vocabulary points (vocab: true) and no other", () => {
  const { skillCard, VOCAB_ITEM_IDS } = require("../today");
  const card = (id) => skillCard(curriculum.skills.find((s) => s.id === id));
  assert.deepStrictEqual(card("c1-formal-register").checklist.filter((i) => i.vocab).map((i) => i.id), ["precise-words"]);
  assert.deepStrictEqual(card("c1-collocation").checklist.filter((i) => i.vocab).map((i) => i.id), ["no-vague", "collocation", "natural"]);
  assert.ok(card("c1-hedging").checklist.every((i) => i.vocab === undefined), "no vocab key on a point that is not about words");
  assert.ok(VOCAB_ITEM_IDS.includes("less-common-words") && VOCAB_ITEM_IDS.includes("exact-words"));
});

test("S4: /api/words/topic with free:true gives a curriculum topic's words and never calls the model for my own topic", async () => {
  modelPurposes.length = 0;
  const builtIn = await post("/api/words/topic", { topic: SKILL.topics[0], free: true });
  assert.strictEqual(builtIn.status, 200);
  assert.strictEqual(builtIn.data.words.length, 6);
  const own = await post("/api/words/topic", { topic: "my very own topic", free: true });
  assert.strictEqual(own.status, 200);
  assert.deepStrictEqual(own.data.words, []);
  assert.deepStrictEqual(modelPurposes, [], "no AI call");
  // Without free, an own topic asks the model (the Words for this topic fold), as before.
  modelReply = { words: [1, 2, 3, 4, 5, 6].map((n) => ({ phrase: "make progress " + n, meaning: "move forward " + n })) };
  await post("/api/words/topic", { topic: "my very own topic" });
  assert.deepStrictEqual(modelPurposes, ["topic_words"]);
});
