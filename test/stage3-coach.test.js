// Fix it together on the short paragraph skills (COACH-SPREAD, slice 2): real-looking paragraphs of 80 to 130 words, the
// coach's lines for the new moves (the other side, a cause, a solution, a limit, which side matters more), where the words
// go, and the text not growing. A fake small model; the real coach.js and the real curriculum files.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { loadCurriculum } = require("../curriculum");
const { splitSentences } = require("../guided-fix");
const { roomLine, shapeOf, paragraphOf, placeFor, frameAnchor, endingFor, openingLine, ITEM_PARTS, CUT } = require("../coach");
const { session, resultFor, partsReply } = require("./helpers/coach-session");

const ROOT = path.join(__dirname, "..");
const c1 = loadCurriculum(ROOT, "C1").curriculum;
const b2 = loadCurriculum(ROOT, "B2").curriculum;
const skillOf = (curriculum, id) => curriculum.skills.find((s) => s.id === id);
const words = (text) => text.split(/\s+/).filter(Boolean).length;

// ---- c1-counterargument: a weak answer is written again in its place ----

const COUNTER =
  "Some argue that everyone should go to university, because a degree leads to better jobs and a more secure future. There is some truth in this, since graduates often earn more on average than people who leave school at eighteen. However, this is not true for everybody. Many skilled trades pay well without a degree, and the training is usually paid by the employer. Universities are also very expensive for families with several children, and many students finish with large debts. In my opinion, young people should choose the path that suits them best, not the one that sounds most impressive.";

test("a weak answer to the other side is written again in its place, the paragraph does not grow", async () => {
  const skill = skillOf(c1, "c1-counterargument");
  const result = resultFor(skill, { rebuttal: { evidence: "However, this is not true for everybody.", reason: "The answer gives no reason.", questions: ["What is your reason for disagreeing?"], answer: "However, this ignores young people who learn faster by working." } }, {
    opposing: "Some argue that everyone should go to university, because a degree leads to better jobs and a more secure future.",
    fair: "There is some truth in this, since graduates often earn more on average than people who leave school at eighteen.",
  });
  assert.ok(words(COUNTER) >= 80 && words(COUNTER) <= 130, "a real paragraph: " + words(COUNTER) + " words");
  const s = session(c1, skill, result, COUNTER, { coach_parts: [partsReply("answer", { attempt: true })], coach_answer: [{ answered: "yes", says: "", question: "", after: "" }] });
  await s.step({ key: "c-rebuttal", action: "start" });
  let point = s.point();
  assert.strictEqual(point.name, "Answer it clearly");
  assert.strictEqual(point.turns[0].text, "‘However, this is not true for everybody’ does not answer the other side yet. Write it again like this:");
  const ending = point.turns[0].ending;
  assert.strictEqual(ending.replacesSentence, true);
  assert.strictEqual(ending.replaced, "However, this is not true for everybody.");
  assert.strictEqual(ending.added, " This ignores the fact that ___");
  assert.match(ending.mine, /^….*leave school at eighteen\.$/, "the end of the sentence before it");
  assert.strictEqual(ending.paragraph, undefined, "one paragraph: no paragraph name");
  assert.strictEqual(point.turns[0].room, undefined, "written in its place: no room line");
  // The model was told what the kind means, and was asked whether the sentence is a weak try.
  const parts = s.calls.find((c) => c.purpose === "coach_parts");
  assert.match(parts.user, /answer = a new sentence that answers the other side with a reason/);
  assert.match(parts.system, /- attempt: true when the sentence sits where the job/);
  assert.deepStrictEqual(parts.schema.properties.frame.enum, ["answer"]);
  assert.ok(parts.schema.required.includes("attempt"));
  // A good answer says where it goes: in place of the crossed-out sentence.
  await s.step({ key: "c-rebuttal", action: "dont_know" });
  assert.strictEqual(s.point().state.question, "What is your reason for disagreeing?");
  await s.step({ key: "c-rebuttal", action: "answer", answer: "some people learn faster by working" });
  point = s.point();
  assert.strictEqual(point.turns.at(-1).text, "Good idea. Write it in place of the crossed-out sentence, in the gap.");
  // The same text again: which sentence to write again.
  const same = await s.step({ key: "c-rebuttal", action: "check_sentence", text: COUNTER });
  assert.deepStrictEqual([same.outcome, same.feedback], ["same", "Write ‘However, this is not true for…’ again in your text, then check."]);
  // Stuck (two "I don't know"s): the check's own hidden answer takes the weak sentence's place whole.
  const t = session(c1, skill, resultFor(skill, { rebuttal: { evidence: "However, this is not true for everybody.", reason: "The answer gives no reason.", questions: ["What is your reason for disagreeing?", "Who does not need a degree?"], answer: "However, this ignores young people who learn faster by working." } }, {
    opposing: "Some argue that everyone should go to university, because a degree leads to better jobs and a more secure future.",
    fair: "There is some truth in this, since graduates often earn more on average than people who leave school at eighteen.",
  }), COUNTER, { coach_parts: [partsReply("answer", { attempt: true })] });
  for (const action of ["start", "dont_know", "dont_know"]) await t.step({ key: "c-rebuttal", action });
  assert.strictEqual(t.point().stuck, true);
  await t.step({ key: "c-rebuttal", action: "show_answer" });
  const shown = t.point().turns.at(-1);
  assert.strictEqual(shown.answer.sentence, "However, this ignores young people who learn faster by working.");
  assert.strictEqual(shown.answer.where, "Put it in place of your sentence ‘However, this is not true for…’.");
  assert.strictEqual(shown.answer.replaces, "However, this is not true for everybody.");
  assert.strictEqual(shown.answer.whole, true);
  assert.strictEqual(shown.room, undefined, "it takes a sentence's place: nothing to take out");
});

test("a sentence that does another job is never written again: the other side is added as a new sentence after it", async () => {
  // No other side at all: the check quotes the writer's own view. The model says it is not a try at this job.
  const text = "Homework helps children build good habits at home. Reading aloud for fifteen minutes each evening improves their confidence and their vocabulary. Short tasks also give parents a way to see what their child is learning at school. Teachers can use the results to plan the next lesson and to help children who are falling behind. Children who practise a little every day remember much more than children who only study before a test. For these reasons, homework should stay in primary schools.";
  const skill = skillOf(c1, "c1-counterargument");
  const result = resultFor(skill, { opposing: { evidence: "Homework helps children build good habits at home.", reason: "No opposing view is stated." }, fair: { evidence: "Homework helps children build good habits at home.", reason: "No reason is given for the other side." }, rebuttal: { evidence: "For these reasons, homework should stay in primary schools.", reason: "Nothing is answered." } });
  const s = session(c1, skill, result, text, { coach_parts: [partsReply("other_view", { attempt: false })] });
  await s.step({ key: "c-opposing", action: "start" });
  const first = s.point(0).turns[0];
  assert.strictEqual(first.text, "Your text does not say what the other side thinks yet. Add one new sentence:");
  assert.strictEqual(first.ending.newSentence, true);
  assert.strictEqual(first.ending.added, " Some people argue that ___");
  // Room: this paragraph is short enough for a new sentence of about 15 words.
  assert.ok(words(text) < 110, words(text) + " words");
  assert.strictEqual(first.room, undefined);
});

test("a paragraph that is nearly at its most words says to keep the new sentence short", () => {
  const skill = skillOf(c1, "c1-counterargument");
  const long = "Some argue that homework should end, because it steals family time. " + "There is some truth in this, since evenings are short and tired children learn little. ".repeat(6) + "However, short tasks build habits that school alone cannot build, and those habits last into adult life.";
  const ctx = { curriculum: c1, skill, writing: long, topic: "t", result: {}, newest: {} };
  const n = words(long);
  assert.ok(n > 111 && n < 130, "between 111 and 130 words: " + n);
  assert.match(roomLine(ctx, long), new RegExp("^Your text has " + n + " words and this task allows 130: keep the new sentence short, or put the new words in place of weaker ones\\.$"));
  assert.strictEqual(roomLine(ctx, "Short text here. Another one."), "");
  const full = long + " More words to go over the line, so this text is now long enough to count as the most for the task and a little more.";
  assert.match(roomLine({ ...ctx, writing: full }, full), /the most for this task: put the new words in place of weaker ones\.$/);
});

// ---- c1-problem-solution: a cause, a limit ----

const PROBLEM =
  "Many night-shift nurses cannot get home safely after work. Buses stop running at midnight and a taxi costs a day's pay. One way to deal with this is for hospitals to run a cheap shared minibus after midnight. The service would be easy to start because the hospital already owns the vehicles. Staff could book a seat through a simple phone message each afternoon. Nurses would then arrive home rested and ready for the next shift.";

test("a missing evaluation is added after the solution sentence; a missing cause is a new sentence after the problem", async () => {
  const skill = skillOf(c1, "c1-problem-solution");
  const solution = "One way to deal with this is for hospitals to run a cheap shared minibus after midnight.";
  const result = resultFor(skill, { evaluation: { evidence: solution, reason: "It says nothing about limits or cost." } }, { problem: "Many night-shift nurses cannot get home safely after work.", cause: "Buses stop running at midnight and a taxi costs a day's pay.", solution });
  const s = session(c1, skill, result, PROBLEM, { coach_parts: [partsReply("limit", { replace: "", lead: "" , attempt: false })] });
  await s.step({ key: "c-evaluation", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(turn.text, "Your sentence does not say how well it would work yet.", "a long quote is left out of the line");
  assert.deepStrictEqual(turn.ending, { mine: "…a cheap shared minibus after midnight", added: ", but only when ___" });
  // The cause is missing: the check quotes the problem sentence, which a met item also quotes, so it is a new sentence after it.
  const noCause = "Many night-shift nurses cannot get home safely after work. One way to deal with this is for hospitals to run a cheap shared minibus after midnight. The service would be easy to start because the hospital already owns the vehicles. Staff could book a seat through a simple phone message each afternoon. Nurses would then arrive home rested and ready for the next shift. The idea is cheap, and it protects people who already work very hard for their patients.";
  const r2 = resultFor(skill, { cause: { evidence: "Many night-shift nurses cannot get home safely after work.", reason: "No cause is given." } }, { problem: "Many night-shift nurses cannot get home safely after work." });
  const t = session(c1, skill, r2, noCause, { coach_parts: [partsReply("cause", { attempt: true })] });
  await t.step({ key: "c-cause", action: "start" });
  const first = t.point().turns[0];
  assert.strictEqual(first.text, "Your text does not say why it happens yet. Add one new sentence:");
  assert.strictEqual(first.ending.newSentence, true, "a sentence that another point quotes stays");
  assert.strictEqual(first.ending.added, " This happens because ___");
});

// ---- b2-pros-cons: a last sentence that only repeats is written again ----

const PROS =
  "Studying online has clear advantages and disadvantages. One advantage is that students can learn from home, so they save time and money on travel. On the other hand, it is harder to stay focused without a teacher in the room, because it is easy to open another tab. Many students also miss talking to friends after class. So there are good and bad points about studying online.";

test("a last sentence that only says there are good and bad points is written again with the weighing frame, and the shown answer takes its place", async () => {
  const skill = skillOf(b2, "b2-pros-cons");
  const last = "So there are good and bad points about studying online.";
  const result = resultFor(skill, { judgement: { evidence: last, reason: "It does not say which side matters more.", questions: ["Which side matters more to you, and why?"], answer: "Overall, the problem of focus matters more, because students who cannot concentrate learn little." } }, {
    advantage: "One advantage is that students can learn from home, so they save time and money on travel.",
    disadvantage: "it is harder to stay focused without a teacher in the room, because it is easy to open another tab",
  });
  const s = session(b2, skill, result, PROS, { coach_parts: [partsReply("weigh", { attempt: true })], coach_ask_yourself: [{ hint: "Which side would you give up first?" }] });
  await s.step({ key: "c-judgement", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(turn.text, "Your sentence does not say which side matters more yet. Write it again like this:", "a long quote is left out: the crossed-out sentence below it shows which");
  assert.strictEqual(turn.ending.replacesSentence, true);
  assert.strictEqual(turn.ending.added, " On balance, ___ matters more because ___");
  assert.strictEqual(turn.ending.replaced, last);
  // B2 words: the coach names the learner's level.
  assert.match(s.calls[0].user, /The point \(what B2 writing does\)/);
  for (const action of ["dont_know", "dont_know", "show_answer"]) await s.step({ key: "c-judgement", action });
  const shown = s.point().turns.at(-1).answer;
  assert.strictEqual(shown.where, "Put it in place of your sentence ‘So there are good and bad…’.");
  assert.strictEqual(shown.whole, true);
});

// ---- c1-controlling-idea: a sentence that drifts is taken out or changed ----

const PETS =
  "For many people who live alone, a pet gives their days a structure they would otherwise lack. A dog needs to be walked at the same times every morning and evening, which takes its owner outside and into contact with neighbours. My uncle lives in Berlin and works for a car company. Even a cat has to be fed and cared for, which gives its owner a small sense of responsibility. In this way, pets offer more than company.";

test("a sentence that does not back up the point is taken out or changed: no frame, and the lines say so", async () => {
  const skill = skillOf(c1, "c1-controlling-idea");
  const drift = "My uncle lives in Berlin and works for a car company.";
  const result = resultFor(skill, { unity: { evidence: drift, reason: "This sentence is about something else.", questions: ["How does that sentence help your point?"] } }, {
    "topic-sentence": "For many people who live alone, a pet gives their days a structure they would otherwise lack.",
    development: "Even a cat has to be fed and cared for",
  });
  const s = session(c1, skill, result, PETS, { coach_parts: [partsReply("cut", { attempt: true })], coach_answer: [{ answered: "yes", says: "", question: "", after: "" }] });
  await s.step({ key: "c-unity", action: "start" });
  let turn = s.point().turns[0];
  assert.strictEqual(turn.text, "This sentence does not back up your point. Take it out, or change it so it does.");
  assert.strictEqual(turn.quote, drift, "the bubble quotes the sentence");
  assert.strictEqual(turn.ending, null, "no new words to show");
  assert.deepStrictEqual(s.calls.find((c) => c.purpose === "coach_parts").schema.properties.frame.enum, [CUT]);
  await s.step({ key: "c-unity", action: "dont_know" });
  assert.strictEqual(s.point().state.question, "How does that sentence help your point?");
  await s.step({ key: "c-unity", action: "answer", answer: "he lives alone and has a pet" });
  turn = s.point().turns.at(-1);
  assert.strictEqual(turn.text, "Good idea. Use it to change ‘My uncle lives in Berlin and…’ so it does its job, or take that sentence out.");
  // The lead line names the met parts in the words of this skill.
  assert.match(s.view().lead, /Your opening point works: ‘For many people who live alone, a pet…’/);
});

// ---- the parts of every stage 3 item ----

test("every stage 3 idea item has parts with plain words, a question that follows the rule, and a kind the coach knows", () => {
  const { ALL_FRAMES } = require("../coach");
  const { questionProblem, asksForFact } = require("../think-questions");
  const ids = { C1: ["c1-controlling-idea", "c1-counterargument", "c1-problem-solution", "c1-abstract-idea"], B2: ["b2-main-idea", "b2-pros-cons", "b2-problem-solution"] };
  for (const [level, curriculum] of [["C1", c1], ["B2", b2]]) {
    for (const id of ids[level]) {
      const skill = skillOf(curriculum, id);
      for (const item of skill.checklist.filter((i) => i.kind === "idea")) {
        const parts = ITEM_PARTS[id][item.id];
        assert.ok(parts && parts.length >= 1, id + "/" + item.id + ": parts");
        for (const part of parts) {
          assert.ok(part.name && part.called && part.kinds.length > 0, id + "/" + item.id);
          for (const kind of part.kinds) assert.ok(kind in ALL_FRAMES || kind === CUT, id + "/" + item.id + ": " + kind);
          assert.strictEqual(questionProblem(part.ask), "", id + "/" + item.id + ": " + part.ask);
          assert.ok(!asksForFact(part.ask), part.ask);
          assert.ok(part.ask.split(/\s+/).length <= 12, part.ask);
          if (part.kinds.includes(CUT)) assert.ok(/^does not .*Take it out, or change it so it does\.$/.test(part.cut), part.cut);
        }
      }
    }
  }
});

test("paragraphOf: the paragraph of a sentence in an essay, by its place; a text of one paragraph has none", () => {
  const essay = "First idea here. Second idea here.\n\nThird idea here. Fourth idea here.\n\nFifth idea here.";
  assert.deepStrictEqual(paragraphOf(essay, "Third idea here."), { index: 1, total: 3, name: "second paragraph" });
  assert.strictEqual(paragraphOf(essay, "Fifth idea here.").name, "last paragraph");
  assert.strictEqual(paragraphOf(essay, "First idea here.").name, "first paragraph");
  assert.strictEqual(paragraphOf("One paragraph. With two sentences.", "One paragraph."), null);
  assert.strictEqual(paragraphOf(essay, "Not in the text."), null);
  // Two paragraphs: the first and the last.
  assert.strictEqual(paragraphOf("A here.\nB here.", "B here.").name, "last paragraph");
});
