// Tests for the coaching check changes of 2026-10-22 (COACHING-CHECK.md): the task check prompt and
// validator (S2, S3, S5, N1, S12), the hint prompts (S8, N2), the Free write prompt (S13), tidy
// spacing and glued words (F5), and verdicts that stay the same on the same words (M2, S1).
// The AI is always a fake here, so they cost nothing.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { loadCurriculum } = require("../curriculum");
const prompts = require("../task-prompt");
const { tidyTaskCheck, tidyC1, sameWords, markSameWords } = require("../task-validate");
const { normaliseSpacing, findSmallThings, hasBlockingSmallThing } = require("../small-things");
const { verdictFlips, keepEarlierVerdicts, sentenceAround } = require("../verdict-keep");
const { getTaskHint } = require("../task-hint");
const { RUNGS, getHint } = require("../guided-fix");
const { buildSystemPrompt } = require("../prompt");

const { curriculum } = loadCurriculum();
const skillOf = (id) => curriculum.skills.find((s) => s.id === id);
const chain = skillOf("c1-cause-chain"); // idea items: chain, logical; language items: strength, accuracy...
const hedging = skillOf("c1-hedging");
const stage = curriculum.stages.find((s) => s.stage === chain.stage);

// ---- The task check prompt ----

test("S2: the prompt says that one weakness is one entry", () => {
  const system = prompts.buildTaskSystemPrompt(curriculum, chain, stage);
  assert.match(system, /One weakness, one entry/);
  assert.match(system, /'Same problem as <the name of the first item>\.'/);
});

test("S3: a slip the accuracy line allows still goes to other_issues", () => {
  const system = prompts.buildTaskSystemPrompt(curriculum, chain, stage);
  assert.match(system, /A slip that the accuracy line allows \(so accuracy is "met"\) is reported by no verdict, so it still goes here/);
  assert.match(system, /"Good to fix"/);
});

test("S5: a not-yet accuracy reason starts with how many slips were found and how many the line allows", () => {
  const system = prompts.buildTaskSystemPrompt(curriculum, chain, stage);
  assert.match(system, /how many slips you found and how many the accuracy line allows/);
  assert.match(system, /Two slips in one sentence, one is allowed/);
});

test("N1: an accuracy 'met' reason names the hardest structure, not basic verb forms", () => {
  const system = prompts.buildTaskSystemPrompt(curriculum, chain, stage);
  assert.match(system, /names the hardest structure the writer handled right/);
  assert.match(system, /never lists basic verb forms/);
  // The old example that listed verb forms is gone.
  assert.doesNotMatch(system, /Every verb form is right, for example/);
});

// ---- S2: one weakness, one entry (the code part) ----

test("sameWords: the same words, one inside the other, or a long shared run", () => {
  assert.strictEqual(sameWords("it has an impact on people and on society", "an impact on people"), true);
  assert.strictEqual(sameWords("So shops want to get good reviews", "So shops want to get good reviews"), true);
  assert.strictEqual(sameWords("it would be better", "It would be better"), true);
  assert.strictEqual(sameWords("the air is fresher", "trees suck pollution"), false);
  assert.strictEqual(sameWords("city", "city"), false, "a one-word quote never counts");
  assert.strictEqual(sameWords("", "a quote"), false);
});

function chainAnswer(changes = {}) {
  const verdict = (id, evidence, extra = {}) => ({ id, verdict: "not_yet", evidence, reason: "r", fault: "", questions: [], ...extra });
  const ids = chain.checklist.map((i) => i.id);
  return {
    verdicts: [
      ...ids.map((id) => verdict(id, "shops want good reviews", id === "chain" || id === "logical" ? {} : { verdict: "met" })),
      { id: "accuracy", verdict: "met", evidence: "Shops want", reason: "r", fault: "", questions: [] },
    ].map((v) => ({ ...v, ...(changes[v.id] || {}) })),
    on_topic: { verdict: "met", reason: "r" },
    other_issues: [],
    summary: "s",
  };
}

const chainText = "Shops want good reviews, so owners ask buyers for them. Buyers write reviews.";

test("S2: two not-yet idea items on the same words: the later one points at the first (same_as); both verdicts stay", () => {
  const answer = chainAnswer();
  assert.deepStrictEqual(chain.checklist.filter((i) => i.kind === "idea").map((i) => i.id).slice(0, 2), ["chain", "logical"]);
  tidyTaskCheck(answer, chainText, undefined, chain);
  const byId = (id) => answer.verdicts.find((v) => v.id === id);
  assert.strictEqual(byId("chain").same_as, undefined);
  assert.strictEqual(byId("logical").same_as, "chain");
  assert.strictEqual(byId("chain").verdict, "not_yet");
  assert.strictEqual(byId("logical").verdict, "not_yet");
});

test("S2: different words, a met item, the accuracy line and items of another kind are never merged", () => {
  const different = chainAnswer({ logical: { evidence: "Buyers write reviews" } });
  tidyTaskCheck(different, chainText, undefined, chain);
  assert.ok(different.verdicts.every((v) => v.same_as === undefined), "different quotes");

  const accuracy = chainAnswer({ accuracy: { verdict: "not_yet", evidence: "shops want good reviews" } });
  tidyTaskCheck(accuracy, chainText, undefined, chain);
  assert.strictEqual(accuracy.verdicts.find((v) => v.id === "accuracy").same_as, undefined, "the accuracy line counts slips, it is never merged");

  const language = chainAnswer({ strength: { verdict: "not_yet", evidence: "shops want good reviews" } });
  tidyTaskCheck(language, chainText, undefined, chain);
  const strength = language.verdicts.find((v) => v.id === "strength");
  assert.strictEqual(strength.same_as, undefined, "a language item on an idea item's words is a second, real problem");
});

test("S2: markSameWords starts fresh each time and puts a third item on the first one too", () => {
  const answer = chainAnswer();
  answer.verdicts.forEach((v) => (v.same_as = "stale"));
  markSameWords(answer, chain);
  assert.strictEqual(answer.verdicts.find((v) => v.id === "chain").same_as, undefined);
  assert.strictEqual(answer.verdicts.find((v) => v.id === "logical").same_as, "chain");
});

// ---- S12: the C1 version marks an idea the learner never wrote ----

test("S12: the C1 schema has adds_idea and the prompt explains it; tidyC1 keeps it only when true", () => {
  const schema = prompts.buildC1Schema();
  assert.deepStrictEqual(schema.properties.changes.items.properties.adds_idea, { type: "boolean" });
  assert.ok(schema.properties.changes.items.required.includes("adds_idea"));
  const system = prompts.buildC1SystemPrompt(curriculum, chain, stage);
  assert.match(system, /adds_idea: for every change, true when it adds an idea the learner never wrote/);
  assert.match(system, /the learner should write their own/);

  const text = "Shops want good reviews. Buyers write them.";
  const c1 = {
    text: "Shops want good reviews because they win trust. Buyers write them.",
    changes: [
      { from: "Shops want good reviews.", to: "Shops want good reviews because they win trust.", why: "This idea is new: write your own.", adds_idea: true },
      { from: "Buyers write them.", to: "Buyers write them.", why: "Kept.", adds_idea: false },
    ],
  };
  const { c1: tidy } = tidyC1(c1, text, undefined);
  assert.strictEqual(tidy.changes[0].adds_idea, true);
  assert.ok(!("adds_idea" in tidy.changes[1]), "false is left out, so older results look the same");
  // A C1 version saved before this has no adds_idea at all: it is read as false.
  const old = tidyC1({ text: c1.text, changes: [{ from: c1.changes[0].from, to: c1.changes[0].to, why: "x" }] }, text, undefined).c1;
  assert.ok(!("adds_idea" in old.changes[0]));
});

// ---- S8 and N2: the first hint only locates; idea hint 2 names ONE gap ----

function capture() {
  const seen = [];
  const ask = async (request) => {
    seen.push(request);
    return { hint: "Look at 'a ban of cars' in the middle of your sentence: the pairing of those words." };
  };
  ask.seen = seen;
  return ask;
}

test("S8: hint 1 only locates: it never asks for the right word or form (Today and Free write)", async () => {
  const ask = capture();
  const item = { skillTitle: "Skill", point: "The right preposition.", evidence: "a ban of cars", reason: "'of' is wrong.", writing: "The council plans a ban of cars in the centre next year.", topic: "cars", level: { targetLevel: "C1" } };
  await getTaskHint(ask, item, 1);
  assert.match(ask.seen[0].user, /This hint only locates: never ask for the right word or form/);
  assert.match(ask.seen[0].user, /If the problem is a word choice or a preposition, say that the pairing of those words is the problem, and stop/);
  // The other rungs are not told to only locate.
  const later = capture();
  await getTaskHint(later, item, 2);
  assert.doesNotMatch(later.seen[0].user, /only locates/);

  const free = capture();
  await getHint(free, { pattern: "wrong_preposition", quote: "a ban of cars", sentence: "The council plans a ban of cars in the centre next year.", explanation: "x", level: { targetLevel: "C1" } }, 1);
  assert.match(free.seen[0].user, /This hint only locates: never ask for the right word or form/);
  assert.strictEqual(RUNGS.length, 4);
});

test("N2: idea hint 2 names ONE gap only", async () => {
  const ask = async (request) => {
    ask.user = request.user;
    return { hint: "A reader still wants to know why, right after 'it helps'." };
  };
  const item = { skillTitle: "Skill", point: "A reason.", evidence: "it helps", reason: "No reason.", writing: "Cycling is good for cities because it helps people in every way they live.", topic: "cycling", idea: true, level: { targetLevel: "C1" } };
  await getTaskHint(ask, item, 2);
  assert.match(ask.user, /name ONE gap only/);
  assert.match(ask.user, /never two/);
});

// ---- S13: Free write notes give the pattern for a rote form ----

test("S13: the Free write prompt asks for the pattern once, on another topic, for a wrong preposition, pairing or form", () => {
  const system = buildSystemPrompt({ targetLevel: "C1", goal: "academic" });
  assert.match(system, /For a wrong preposition, word pairing or word form/);
  assert.match(system, /give the pattern once, on another topic, in single quotes, like 'a ban on cars'/);
  assert.match(system, /never write the corrected words of the writer's own sentence/);
});

// ---- F5: tidy spacing, and two words stuck together ----

test("normaliseSpacing: runs of spaces, spaces before punctuation, spaces at the ends of lines", () => {
  assert.strictEqual(normaliseSpacing("  Hello ,  world .\t Next   line  \n  second ; ok  "), "Hello, world. Next line\nsecond; ok");
  assert.strictEqual(normaliseSpacing("The air is fresher , because trees help ."), "The air is fresher, because trees help.");
  assert.strictEqual(normaliseSpacing("One.\n\nTwo ."), "One.\n\nTwo.", "a new paragraph stays");
  assert.strictEqual(normaliseSpacing("fresher because"), "fresher because");
  assert.strictEqual(normaliseSpacing(undefined), undefined);
});

test("two texts that differ only in spacing are one text after normaliseSpacing", () => {
  const a = "The air is fresher , because trees help .";
  const b = "The air is  fresher, because trees help.";
  assert.strictEqual(normaliseSpacing(a), normaliseSpacing(b));
});

test("glued words: 'fresherbecause' is a quiet note, never a block; real words are left alone", () => {
  const things = findSmallThings("The air is fresherbecause trees suck pollution.");
  assert.deepStrictEqual(things.map((t) => t.id), ["glued_words"]);
  assert.strictEqual(things[0].blocking, false);
  assert.strictEqual(things[0].title, "Missing space");
  assert.match(things[0].howToFix, /“fresher” and “because”/);
  assert.strictEqual(hasBlockingSmallThing(things), false);
  for (const fine of ["However, the meanwhile plan helps.", "I understand which would be a breakthrough.", "Although it is late, we should go.", "The weather is cold."]) {
    assert.deepStrictEqual(findSmallThings(fine), [], fine);
  }
  assert.deepStrictEqual(findSmallThings("This is thereforeodd and goodalthough fine.").map((t) => t.id), ["glued_words"]);
});

// ---- M2 and S1: a verdict that stays the same when the words stay the same ----

const OLD_TEXT = "Cities are growing fast. Shops want good reviews, so owners ask buyers for them. Buyers write reviews.";
const NEW_SAME = "Cities are growing fast. Shops want good reviews, so owners ask buyers for them. Buyers write many honest reviews.";
// The three sentences of OLD_TEXT word for word, with a NEW sentence added at the end.
const NEW_ADDED = OLD_TEXT + " Many honest reviews help later buyers decide.";

function result(verdicts) {
  return { verdicts: verdicts.map(([id, verdict, evidence]) => ({ id, verdict, evidence, reason: id + " " + verdict, fault: "", questions: verdict === "not_yet" ? ["Why?"] : [] })) };
}

test("sentenceAround: the sentence of a quote and the sentences before and after it, spaces ignored", () => {
  assert.deepStrictEqual(sentenceAround(OLD_TEXT, "owners ask buyers"), {
    sentence: "Shopswantgoodreviews,soownersaskbuyersforthem.",
    before: "Citiesaregrowingfast.",
    after: "Buyerswritereviews.",
  });
  assert.strictEqual(sentenceAround(OLD_TEXT, "Cities are growing").before, "");
  assert.strictEqual(sentenceAround(OLD_TEXT, "Buyers write reviews").after, "", "the last sentence has none after it");
  assert.strictEqual(sentenceAround(OLD_TEXT, "not in the text"), null);
  assert.strictEqual(sentenceAround(OLD_TEXT, ""), null);
});

test("M2: a verdict that changes on an unchanged sentence is a flip; a changed sentence is not", () => {
  const before = result([["chain", "met", "owners ask buyers"], ["logical", "not_yet", "Buyers write reviews"]]);
  const now = result([["chain", "not_yet", "owners ask buyers"], ["logical", "met", "Buyers write many honest reviews"]]);
  const flips = verdictFlips(chain, before, OLD_TEXT, now, NEW_SAME);
  // chain: same sentence, so it is a flip (but the sentence AFTER it was rewritten, so it is not kept);
  // logical: its own sentence changed, so it is a real change, not a flip.
  assert.deepStrictEqual(flips.map((f) => [f.id, f.from, f.to, f.kept]), [["chain", "met", "not_yet", false]]);
  // With every neighbour the same it is a flip that may be kept.
  const kept = verdictFlips(chain, before, OLD_TEXT, result([["chain", "not_yet", "owners ask buyers"]]), NEW_ADDED);
  assert.deepStrictEqual(kept.map((f) => [f.id, f.kept]), [["chain", true]]);
});

test("S1: a flip with the same sentence AND the same sentences before and after it keeps the earlier verdict; the pass is worked out again by code", () => {
  const before = result([["chain", "met", "owners ask buyers"], ["logical", "met", "Cities are growing"]]);
  const now = result([["chain", "not_yet", "owners ask buyers"], ["logical", "met", "Cities are growing"]]);
  now.verdicts[0].reason = "A new reason.";
  const flips = keepEarlierVerdicts(chain, before, OLD_TEXT, now, NEW_ADDED);
  assert.strictEqual(flips.length, 1);
  assert.strictEqual(now.verdicts[0].verdict, "met");
  assert.strictEqual(now.verdicts[0].reason, "chain met", "the earlier reason comes back with the earlier verdict");
  assert.strictEqual(now.verdicts[0].kept, true);
  // The earlier verdict was copied, not shared: changing one leaves the other alone.
  now.verdicts[0].reason = "changed";
  assert.strictEqual(before.verdicts[0].reason, "chain met");
});

test("S1: a NEW sentence added after the quoted one is not kept: the check may quote the old sentence again, but the new one can fix the item", () => {
  // Try 1 quoted the last sentence "Buyers write reviews." as not yet; try 2 adds a sentence after it
  // that gives the missing step, and the check quotes the old sentence again but now says "met".
  const before = result([["chain", "not_yet", "Buyers write reviews"]]);
  const now = result([["chain", "met", "Buyers write reviews"]]);
  const flips = keepEarlierVerdicts(chain, before, OLD_TEXT, now, NEW_ADDED);
  assert.deepStrictEqual(flips.map((f) => [f.id, f.from, f.to, f.kept]), [["chain", "not_yet", "met", false]]);
  assert.strictEqual(now.verdicts[0].verdict, "met", "the AI's new verdict stands");
  assert.strictEqual(now.verdicts[0].kept, undefined);
  // The same when a new sentence is put right after a quoted first sentence.
  const first = result([["chain", "not_yet", "Cities are growing"]]);
  const second = result([["chain", "met", "Cities are growing"]]);
  const withNewSecond = "Cities are growing fast. A new step comes here. Shops want good reviews, so owners ask buyers for them. Buyers write reviews.";
  const flipsFirst = keepEarlierVerdicts(chain, first, OLD_TEXT, second, withNewSecond);
  assert.strictEqual(flipsFirst.length, 1);
  assert.strictEqual(flipsFirst[0].kept, false, "the sentence after the quote is now the new one");
});

test("S1: an idea item in stages 3-5 is only logged, never kept, even with every neighbour the same", () => {
  const controlling = skillOf("c1-controlling-idea"); // stage 3
  assert.strictEqual(controlling.stage, 3);
  assert.strictEqual(controlling.checklist.find((i) => i.id === "topic-sentence").kind, "idea");
  const before = result([["topic-sentence", "met", "owners ask buyers"]]);
  const now = result([["topic-sentence", "not_yet", "owners ask buyers"]]);
  const flips = keepEarlierVerdicts(controlling, before, OLD_TEXT, now, NEW_ADDED);
  assert.deepStrictEqual(flips.map((f) => [f.id, f.from, f.to, f.kept]), [["topic-sentence", "met", "not_yet", false]]);
  assert.strictEqual(now.verdicts[0].verdict, "not_yet", "the AI's new verdict stands");
  // Stage 5 is the same.
  const essay = skillOf("c1-essay-introduction");
  assert.strictEqual(essay.stage, 5);
  const flips5 = keepEarlierVerdicts(essay, result([["thesis", "met", "owners ask buyers"]]), OLD_TEXT, result([["thesis", "not_yet", "owners ask buyers"]]), NEW_ADDED);
  assert.deepStrictEqual(flips5.map((f) => f.kept), [false]);
});

test("S1: a stage 1 flip with both neighbours the same is kept, also an idea item (a short text)", () => {
  const noun = skillOf("c1-noun-phrase"); // stage 1; says-something is an idea item
  assert.strictEqual(noun.stage, 1);
  assert.strictEqual(noun.checklist.find((i) => i.id === "says-something").kind, "idea");
  const before = result([["says-something", "met", "owners ask buyers"]]);
  const now = result([["says-something", "not_yet", "owners ask buyers"]]);
  const flips = keepEarlierVerdicts(noun, before, OLD_TEXT, now, NEW_ADDED);
  assert.deepStrictEqual(flips.map((f) => [f.id, f.kept]), [["says-something", true]]);
  assert.strictEqual(now.verdicts[0].verdict, "met");
  assert.strictEqual(now.verdicts[0].kept, true);
});

test("S1: a language item in stage 4 with both neighbours the same is kept; an idea item of the same skill is not", () => {
  const argument = skillOf("c1-developed-argument"); // stage 4; flow is a language item, position an idea item
  assert.strictEqual(argument.stage, 4);
  assert.strictEqual(argument.checklist.find((i) => i.id === "flow").kind, "language");
  assert.strictEqual(argument.checklist.find((i) => i.id === "position").kind, "idea");
  const before = result([["flow", "not_yet", "owners ask buyers"], ["position", "not_yet", "owners ask buyers"]]);
  const now = result([["flow", "met", "owners ask buyers"], ["position", "met", "owners ask buyers"]]);
  const flips = keepEarlierVerdicts(argument, before, OLD_TEXT, now, NEW_ADDED);
  const keptBy = Object.fromEntries(flips.map((f) => [f.id, f.kept]));
  assert.deepStrictEqual(keptBy, { position: false, flow: true });
  assert.strictEqual(now.verdicts.find((v) => v.id === "flow").verdict, "not_yet", "the language item keeps its earlier verdict");
  assert.strictEqual(now.verdicts.find((v) => v.id === "position").verdict, "met", "the idea item takes the AI's new verdict");
});

test("S1: a flip whose sentence before it changed is logged but not undone", () => {
  const edited = "Cities are growing very fast. Shops want good reviews, so owners ask buyers for them. Buyers write reviews.";
  const before = result([["chain", "met", "owners ask buyers"]]);
  const now = result([["chain", "not_yet", "owners ask buyers"]]);
  const flips = keepEarlierVerdicts(chain, before, OLD_TEXT, now, edited);
  assert.deepStrictEqual(flips.map((f) => [f.id, f.kept]), [["chain", false]]);
  assert.strictEqual(now.verdicts[0].verdict, "not_yet", "the AI's new verdict stands");
});

test("S1: the accuracy line and a quote that crosses a full stop are never kept", () => {
  const before = result([["chain", "not_yet", "growing fast. Shops want"], ["logical", "met", "owners ask buyers"]]);
  before.verdicts.push({ id: "accuracy", verdict: "met", evidence: "owners ask buyers", reason: "r" });
  const now = result([["chain", "met", "growing fast. Shops want"], ["logical", "met", "owners ask buyers"]]);
  now.verdicts.push({ id: "accuracy", verdict: "not_yet", evidence: "owners ask buyers", reason: "r" });
  const flips = keepEarlierVerdicts(chain, before, OLD_TEXT, now, NEW_ADDED);
  assert.deepStrictEqual(flips, []);
  assert.strictEqual(now.verdicts.find((v) => v.id === "accuracy").verdict, "not_yet");
  assert.strictEqual(now.verdicts[0].verdict, "met");
});

test("hedging is a skill with a thinking move on its idea item since S11", () => {
  assert.strictEqual(hedging.checklist.find((i) => i.id === "claim").move, "point");
});
