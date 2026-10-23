// Fix it together on the short essay skills (COACH-SPREAD, slice 4): real essays of 140 to 280 words in several paragraphs.
// Every line that says where the words go names the paragraph; a weak sentence is written again in its place, a new argument in
// the conclusion is taken out, a body that does not match the introduction is changed, and the essay does not grow past its
// length. A fake small model; the real coach.js and the real curriculum files.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { loadCurriculum } = require("../curriculum");
const { roomLine, shapeOf, paragraphOf, placeFor } = require("../coach");
const { session, resultFor, partsReply } = require("./helpers/coach-session");

const ROOT = path.join(__dirname, "..");
const c1 = loadCurriculum(ROOT, "C1").curriculum;
const b2 = loadCurriculum(ROOT, "B2").curriculum;
const skillOf = (curriculum, id) => curriculum.skills.find((s) => s.id === id);
const words = (text) => text.split(/\s+/).filter(Boolean).length;
const modelOf = (curriculum, id) => skillOf(curriculum, id).model.text;

// ---- c1-essay-conclusion: a new argument in the conclusion is taken out or moved ----

const COOKING = [
  "As ready meals and food delivery apps become part of everyday life, fewer young people learn to cook at home. Many educators therefore argue that cooking should become a compulsory school subject. I believe that it should, provided it is taught as a practical life skill rather than as an occasional treat.",
  "The strongest argument is health. Children who can prepare simple meals from fresh ingredients are less dependent on processed food, which is often high in salt, sugar and fat. Habits formed early tend to last, so a few hours of cooking each term could bring benefits that continue well into adulthood.",
  "Cooking also connects naturally with other subjects. Measuring ingredients uses maths, following a recipe practises careful reading, and planning a meal on a budget teaches basic money skills. Cooking lessons therefore need not take time from the core curriculum; they can reinforce it.",
  "The main obstacle is practical. Many schools lack suitable kitchens, and teachers would need training. These costs are real, but they could be reduced by sharing facilities between schools or by starting with simple dishes.",
  "In conclusion, cooking deserves a regular place in the timetable because it protects children's health and builds skills they will use every day. Moreover, cooking together would also make school canteens cheaper to run, because pupils could prepare part of the lunch themselves.",
].join("\n\n");
const NEW_ARGUMENT = "Moreover, cooking together would also make school canteens cheaper to run, because pupils could prepare part of the lunch themselves.";

test("a new argument in the conclusion: the sentence is quoted, the paragraph is named, nothing is added", async () => {
  assert.ok(words(COOKING) >= 220 && words(COOKING) <= 280, words(COOKING) + " words");
  const skill = skillOf(c1, "c1-essay-conclusion");
  const result = resultFor(skill, { "no-new": { evidence: NEW_ARGUMENT, reason: "A new argument about canteens appears for the first time in the conclusion.", questions: ["Which body paragraph does this argument belong in?"] } }, {
    answers: "In conclusion, cooking deserves a regular place in the timetable because it protects children's health and builds skills they will use every day.",
  });
  const s = session(c1, skill, result, COOKING, { coach_parts: [partsReply("cut", { attempt: true })], coach_answer: [{ answered: "yes", says: "", question: "", after: "" }] });
  await s.step({ key: "c-no-new", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(s.point().name, "No new arguments");
  assert.strictEqual(turn.text, "This sentence in your last paragraph brings a new argument into the conclusion. Take it out, or move it into a body paragraph.");
  assert.strictEqual(turn.quote, NEW_ARGUMENT);
  assert.strictEqual(turn.ending, null, "no new words to show");
  assert.strictEqual(turn.room, undefined);
  // The answer says where it goes: into that sentence, in the last paragraph, or out.
  await s.step({ key: "c-no-new", action: "dont_know" });
  assert.strictEqual(s.point().state.question, "Which body paragraph does this argument belong in?");
  await s.step({ key: "c-no-new", action: "answer", answer: "the paragraph about money and the other subjects" });
  assert.strictEqual(s.point().turns.at(-1).text, "Good idea. Use it to change ‘Moreover, cooking together would also make…’ so it does its job, or take that sentence out.");
});

// ---- c1-essay-introduction: an opening that is only a general statement is written again in its place ----

test("a general opening is written again in its place, and the label names the first paragraph", async () => {
  const opening = "In recent years, many local councils have cut library budgets, arguing that e-books and online databases can now do the same job for a fraction of the cost.";
  const model = modelOf(c1, "c1-essay-introduction");
  assert.ok(model.includes(opening));
  const essay = model.replace(opening, "Nowadays technology is very important in our lives.");
  const skill = skillOf(c1, "c1-essay-introduction");
  const result = resultFor(skill, { context: { evidence: "Nowadays technology is very important in our lives.", reason: "The opening is a general statement, not a situation a reader can point to.", fault: "vague_example", questions: ["What real development raises this question?"] } }, {
    thesis: "This essay argues that it does, because libraries guarantee equal access to information and remain one of the few free public spaces in most towns.",
  });
  const s = session(c1, skill, result, essay, { coach_parts: [partsReply("context", { attempt: true })] });
  await s.step({ key: "c-context", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(turn.text, "‘Nowadays technology is very important in our lives’ does not open with real context yet. Write it again like this:");
  assert.strictEqual(turn.ending.replacesSentence, true);
  assert.strictEqual(turn.ending.replaced, "Nowadays technology is very important in our lives.");
  assert.strictEqual(turn.ending.mine, "", "the first sentence of its paragraph: nothing before it");
  assert.strictEqual(turn.ending.added, " In recent years, ___");
  assert.strictEqual(turn.ending.paragraph, "first paragraph");
  assert.deepStrictEqual(paragraphOf(essay, "Nowadays technology is very important in our lives."), { index: 0, total: 5, name: "first paragraph" });
});

// ---- c1-essay-paragraphing: a paragraph that does not link back ----

test("a body paragraph that does not link back: its first sentence is written again with 'Beyond ___, ___', in the third paragraph", async () => {
  const link = "This market logic also explains why comparing athletes with nurses or teachers is unfair.";
  const model = modelOf(c1, "c1-essay-paragraphing");
  assert.ok(model.includes(link));
  const essay = model.replace(link, "Comparing athletes with nurses or teachers is unfair.");
  const quoted = "Comparing athletes with nurses or teachers is unfair.";
  const skill = skillOf(c1, "c1-essay-paragraphing");
  const result = resultFor(skill, { transitions: { evidence: quoted, reason: "The paragraph does not link back to the paragraph before it.", questions: ["How does this paragraph follow from the one before?"] } }, {
    "topic-sentences": "The main reason is the enormous income elite sport generates.",
    support: "Broadcasting deals, sponsorship and ticket sales bring billions into the leading leagues",
  });
  const s = session(c1, skill, result, essay, { coach_parts: [partsReply("link_back", { attempt: true })] });
  await s.step({ key: "c-transitions", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(turn.text, "Your sentence does not link back to the paragraph before yet. Write it again like this:", "a long quote is left out: the crossed-out sentence below shows which");
  assert.strictEqual(turn.ending.replaced, quoted);
  assert.strictEqual(turn.ending.replacesSentence, true);
  assert.strictEqual(turn.ending.added, " Beyond ___, ___");
  assert.strictEqual(turn.ending.paragraph, "third paragraph");
  assert.strictEqual(turn.room, undefined, "written in its place: the essay does not grow");
});

// ---- b2-essay-intro: a body paragraph that is not one of the promised reasons ----

test("B2: a body paragraph that is not a promised reason: take it out or change it, in the third paragraph, in B2 words", async () => {
  const model = modelOf(b2, "b2-essay-intro");
  const promised = "The second reason is fairness to local residents.";
  assert.ok(model.includes(promised));
  const essay = model.replace(promised, "I like to travel by train in the summer.");
  const skill = skillOf(b2, "b2-essay-intro");
  const result = resultFor(skill, { delivers: { evidence: "I like to travel by train in the summer.", reason: "This paragraph is not one of the reasons promised in the introduction.", questions: ["Which reason from your introduction does this paragraph develop?"] } }, {
    view: "In my view, tourists should pay, because the money protects the sights and also helps the people who live around them.",
  });
  const s = session(b2, skill, result, essay, { coach_parts: [partsReply("cut", { attempt: true })] });
  await s.step({ key: "c-delivers", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(turn.text, "This sentence in your third paragraph is not one of the reasons you promised in your introduction. Change this paragraph to match, or change the introduction.");
  assert.strictEqual(turn.quote, "I like to travel by train in the summer.");
  assert.match(s.calls[0].user, /The point \(what B2 writing does\)/);
  assert.doesNotMatch(s.calls[0].system + s.calls[0].user, /\bC1\b/);
});

// ---- b2-essay-conclusion: where a shown answer goes in an essay ----

test("B2: a shown answer in the last paragraph says which paragraph and which sentence", async () => {
  const model = modelOf(b2, "b2-essay-conclusion");
  const last = "In conclusion, learning an instrument teaches children patience and cooperation.";
  assert.ok(model.includes(last));
  const skill = skillOf(b2, "b2-essay-conclusion");
  const result = resultFor(skill, { "sums-up": { evidence: last, reason: "It does not bring the two points together in new words.", questions: ["What do your two main points show, taken together?"], answer: "Together, these two habits help children at school and in life." } }, {
    answers: "For these reasons, every child should have the chance to learn one.",
  });
  const s = session(b2, skill, result, model, { coach_parts: [partsReply("sum_up", { attempt: false })], coach_ask_yourself: [{ hint: "What do patience and cooperation give a child?" }] });
  for (const action of ["start", "dont_know", "dont_know", "show_answer"]) await s.step({ key: "c-sums-up", action });
  const turn = s.point().turns.at(-1);
  assert.strictEqual(turn.answer.sentence, "Together, these two habits help children at school and in life.");
  assert.strictEqual(turn.answer.where, "Add it as a new sentence in your last paragraph, right after ‘…children patience and cooperation’.");
  assert.strictEqual(s.point().turns[0].ending.paragraph, "last paragraph");
});

// ---- the room an essay has ----

test("an essay near its most words says to keep a new sentence short; a long essay never names a sentence to cut", () => {
  const skill = skillOf(c1, "c1-essay-conclusion");
  const base = COOKING;
  const ctx = { curriculum: c1, skill, writing: base, topic: "t", result: {}, newest: {} };
  assert.deepStrictEqual(shapeOf(ctx).words, [220, 280]);
  assert.strictEqual(shapeOf(ctx).sentences, null);
  const n = words(base);
  assert.strictEqual(roomLine(ctx, base), "", n + " words leave room for a new sentence");
  const tight = base + "\n\n" + "A closing remark that adds some length to the essay so that it nears the limit set for the task today. ".repeat(2);
  const t = words(tight);
  assert.ok(t > 260 && t < 280, t + " words");
  assert.match(roomLine({ ...ctx, writing: tight }, tight), new RegExp("^Your text has " + t + " words and this task allows 280: keep the new sentence short"));
});

test("placeFor in an essay: the sentence before is empty for the first sentence of a paragraph, and a sentence that a met point quotes is not replaceable", () => {
  const skill = skillOf(c1, "c1-essay-conclusion");
  const ctx = { curriculum: c1, skill, writing: COOKING, topic: "t", result: {}, newest: { verdicts: [{ id: "answers", verdict: "met", evidence: "In conclusion, cooking deserves a regular place in the timetable" }] } };
  const first = "The strongest argument is health.";
  const place = placeFor(ctx, { key: "c-no-new" }, first);
  assert.strictEqual(place.long, true);
  assert.strictEqual(place.before, "", "first sentence of its paragraph");
  assert.strictEqual(place.replaceable, true);
  const quoted = "In conclusion, cooking deserves a regular place in the timetable because it protects children's health and builds skills they will use every day.";
  assert.strictEqual(placeFor(ctx, { key: "c-no-new" }, quoted).replaceable, false);
});
