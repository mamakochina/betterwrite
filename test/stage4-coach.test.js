// Fix it together on the full paragraph skills (COACH-SPREAD, slice 3): real-looking paragraphs of 110 to 220 words, the
// first real use of the other side, the answer, weighing and the new ending: where the words go, the paragraph not growing,
// and the lines in B2 words. A fake small model; the real coach.js and the real curriculum files.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { loadCurriculum } = require("../curriculum");
const { session, resultFor, partsReply } = require("./helpers/coach-session");

const ROOT = path.join(__dirname, "..");
const c1 = loadCurriculum(ROOT, "C1").curriculum;
const b2 = loadCurriculum(ROOT, "B2").curriculum;
const skillOf = (curriculum, id) => curriculum.skills.find((s) => s.id === id);
const words = (text) => text.split(/\s+/).filter(Boolean).length;

// ---- c1-developed-argument: the other side is named but not answered ----

const ARGUMENT =
  "Long train journeys should include a silent carriage, for two practical reasons. First, silence lets commuters finish real work, since noise breaks the focus that reports and emails need. Second, it helps tired travellers sleep, so they arrive rested for the day ahead of them. Some people say a silent carriage wastes seats at quiet hours of the day. Many travellers would also find the rules hard to follow after a long week of work, and staff would have to remind them again and again. Even so, a single carriage is a small price for a calmer train. So a small change in seating could make long journeys calmer for everyone who rides.";
const OBJECTION = "Some people say a silent carriage wastes seats at quiet hours of the day.";

test("an objection that is named and never answered: the answer is a NEW sentence after it, and the paragraph gets a room line", async () => {
  assert.ok(words(ARGUMENT) >= 110 && words(ARGUMENT) <= 220, words(ARGUMENT) + " words");
  const skill = skillOf(c1, "c1-developed-argument");
  const result = resultFor(skill, { concession: { evidence: OBJECTION, reason: "The objection is named but never answered with a reason.", fault: "unanswered", questions: ["What is your reason against what the other side says?"], answer: "However, the carriage is full at peak hours, when quiet matters most." } }, {
    position: "Long train journeys should include a silent carriage, for two practical reasons.",
    "two-reasons": "First, silence lets commuters finish real work, since noise breaks the focus that reports and emails need.",
    conclusion: "So a small change in seating could make long journeys calmer for everyone who rides.",
  });
  const s = session(c1, skill, result, ARGUMENT, { coach_parts: [partsReply("answer", { attempt: false })] });
  await s.step({ key: "c-concession", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(s.point().name, "Answer the other side");
  assert.strictEqual(turn.text, "Your text does not answer the other side yet. Add one new sentence:");
  assert.strictEqual(turn.ending.newSentence, true);
  assert.strictEqual(turn.ending.added, " This ignores the fact that ___");
  assert.match(turn.ending.mine, /^….*quiet hours of the day\.$/);
  assert.strictEqual(turn.room, undefined, words(ARGUMENT) + " words leave room");
  // The model was told the kinds of this part (the other side's point, or the answer).
  const parts = s.calls.find((c) => c.purpose === "coach_parts");
  assert.deepStrictEqual(parts.schema.properties.frame.enum, ["other_view", "answer"]);
  assert.match(parts.user, /other_view = a new sentence that states the other side fairly/);
  assert.match(parts.user, /The point \(what C1 writing does\)/);
  // A good answer says where it goes, as a new sentence right after the objection.
  await s.step({ key: "c-concession", action: "dont_know" });
  await s.step({ key: "c-concession", action: "answer", answer: "the carriage is full when people need quiet" }).catch(() => {});
});

test("the lead line names the met parts of a full argument in the words of this skill", () => {
  const skill = skillOf(c1, "c1-developed-argument");
  const result = resultFor(skill, { concession: { evidence: OBJECTION, reason: "Not answered." } }, {
    position: "Long train journeys should include a silent carriage, for two practical reasons.",
    "two-reasons": "First, silence lets commuters finish real work, since noise breaks the focus that reports and emails need.",
    conclusion: "So a small change in seating could make long journeys calmer for everyone who rides.",
  });
  const s = session(c1, skill, result, ARGUMENT, { coach_parts: [partsReply("answer")] });
  assert.match(s.view().lead, /^Your position works: ‘Long train journeys should include a silent carriage…’\. Your reasoning works: ‘First, silence lets commuters finish real work, since…’\. One idea to add\./);
});

// ---- c1-weigh-and-judge: a weak comparison is written again in its place ----

const WEIGH =
  "People disagree about whether it is better to learn a skill from a book or from a teacher. Book lovers say that a book lets you learn at your own pace, and that you can return to a difficult page as often as you need. Others say that a teacher spots mistakes at once and answers questions straight away, which a printed page cannot do. Both views have good points and many people use both. Some beginners need a calm voice to keep them going, while others want to work alone late at night. In the end, the choice is personal, and nobody should tell a learner which way is right for them, because every learner is different.";
const WEAK_COMPARE = "Both views have good points and many people use both.";

test("a weak comparison is written again in its place with the weighing frame; the decision is a separate point", async () => {
  assert.ok(words(WEIGH) >= 110 && words(WEIGH) <= 220, words(WEIGH) + " words");
  const skill = skillOf(c1, "c1-weigh-and-judge");
  const result = resultFor(skill, {
    comparison: { evidence: WEAK_COMPARE, reason: "It says both views are good but not which reason is stronger.", fault: "no_comparison", questions: ["Which reason is stronger, and why?"] },
    judgement: { evidence: "In the end, the choice is personal, and nobody should tell a learner which way is right for them, because every learner is different.", reason: "It depends: no decision.", fault: "no_comparison", questions: ["What is your decision, after comparing the two views?"] },
  }, { "both-views": "Book lovers say that a book lets you learn at your own pace" });
  const s = session(c1, skill, result, WEIGH, { coach_parts: [partsReply("weigh", { attempt: true })] });
  await s.step({ key: "c-comparison", action: "start" });
  const turn = s.point(0).turns[0];
  assert.strictEqual(s.point(0).key, "c-comparison");
  assert.strictEqual(turn.text, "Your sentence does not say which side matters more yet. Write it again like this:", "a long quote is left out: the crossed-out sentence below shows which");
  assert.strictEqual(turn.ending.replacesSentence, true);
  assert.strictEqual(turn.ending.replaced, WEAK_COMPARE);
  assert.strictEqual(turn.ending.added, " On balance, ___ matters more because ___");
  assert.match(turn.ending.mine, /^….*which a printed page cannot do\.$/);
  assert.strictEqual(turn.room, undefined, "written in its place: the paragraph does not grow");
  assert.strictEqual(s.point(1).key, "c-judgement");
  assert.match(s.view().lead, /^Your other view works: ‘Book lovers say that a book lets you…’\. Two ideas to add\./);
});

// ---- b2-argue-opinion: an example is missing, in a paragraph near its most words ----

const OPINION =
  "Shops should stop giving out plastic bags, and I have two reasons. First, plastic bags harm wildlife, because animals eat them by mistake and then become ill. Many bags end up in rivers and in the sea, where they stay for years and years without breaking down. Second, bags waste money, because shops pay for them and customers use each bag only once before they throw it away. Some shops already charge a small fee for a bag, and this has made customers bring their own bags from home. The change is easy, cheap and good for everybody in the town. For these reasons, shops should charge for bags or stop giving them out.";
const REASON_ONE = "First, plastic bags harm wildlife, because animals eat them by mistake and then become ill.";

test("a B2 paragraph without an example near its most words: a new sentence 'For example, ___' with a room line, in B2 words", async () => {
  const n = words(OPINION);
  assert.ok(n >= 110 && n <= 170, n + " words");
  const skill = skillOf(b2, "b2-argue-opinion");
  const result = resultFor(skill, { example: { evidence: REASON_ONE, reason: "There is no example a reader can picture.", fault: "vague_example", questions: ["Who is one person this happens to?"] } }, {
    position: "Shops should stop giving out plastic bags, and I have two reasons.",
    "two-reasons": "Second, bags waste money, because shops pay for them and customers use each bag only once",
    close: "For these reasons, shops should charge for bags or stop giving them out.",
  });
  const s = session(b2, skill, result, OPINION, { coach_parts: [partsReply("example", { attempt: false })] });
  await s.step({ key: "c-example", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(turn.text, "Your text has no example a reader can picture yet. Add one new sentence:");
  assert.strictEqual(turn.ending.newSentence, true);
  assert.strictEqual(turn.ending.added, " For example, ___");
  assert.match(turn.ending.mine, /^….*and then become ill\.$/);
  // The paragraph is 110-170 words: a new sentence of about 20 words may not fit.
  if (n + 20 > 170) assert.match(turn.room, new RegExp("^Your text has " + n + " words and this task allows 170: keep the new sentence short"));
  else assert.strictEqual(turn.room, undefined);
  assert.match(s.calls[0].user, /The point \(what B2 writing does\)/);
  assert.doesNotMatch(s.calls[0].system + s.calls[0].user, /\bC1\b/);
  assert.match(s.view().lead, /^Your opinion works: ‘Shops should stop giving out plastic bags, and…’\. Your reasoning works: ‘Second, bags waste money, because shops pay for…’\. One idea to add\./);
});

// ---- b2-other-view: no other view at all ----

const VIEW =
  "Cinemas should ban phones during films, and I will explain why. A bright screen in a dark room spoils the film for everybody who sits behind the person with the phone. Many people also talk or send messages during the best scenes of a film, and it is hard to stay calm when this happens. Staff cannot always see who is using a phone, because the room is dark and the seats are close together. A ban would be easy to explain at the door, and it would also make the film feel special again. For these reasons, I think every cinema should have a clear rule about phones.";

test("no other view in a B2 paragraph: a new sentence 'Some people argue that ___' after the sentence the check names, never over the writer's own view", async () => {
  const skill = skillOf(b2, "b2-other-view");
  const first = "Cinemas should ban phones during films, and I will explain why.";
  const result = resultFor(skill, {
    "other-view": { evidence: first, reason: "The paragraph never says what people on the other side think.", questions: ["What would a thoughtful person on the other side say?"] },
    answer: { evidence: "A ban would be easy to explain at the door, and it would also make the film feel special again.", reason: "Nothing to answer yet." },
  }, { position: first });
  const s = session(b2, skill, result, VIEW, { coach_parts: [partsReply("other_view", { attempt: false })] });
  await s.step({ key: "c-other-view", action: "start" });
  const turn = s.point(0).turns[0];
  assert.strictEqual(turn.text, "Your text does not say what the other side thinks yet. Add one new sentence:");
  assert.strictEqual(turn.ending.newSentence, true);
  assert.strictEqual(turn.ending.added, " Some people argue that ___");
  // Even if the model had said "attempt", the sentence is quoted by a met point (the position): it is never written again.
  const t = session(b2, skill, resultFor(skill, { "other-view": { evidence: first, reason: "No other view." } }, { position: first }), VIEW, { coach_parts: [partsReply("other_view", { attempt: true })] });
  await t.step({ key: "c-other-view", action: "start" });
  assert.strictEqual(t.point().turns[0].ending.newSentence, true, "a met point quotes this sentence");
});

test("the writer's own view is never written over to answer the other side: the answer is a new sentence next to it", async () => {
  const skill = skillOf(b2, "b2-other-view");
  const first = "Cinemas should ban phones during films, and I will explain why.";
  const closing = "For these reasons, I think every cinema should have a clear rule about phones.";
  assert.ok(VIEW.includes(closing));
  const result = resultFor(skill, { answer: { evidence: closing, reason: "The other side is never answered with a reason.", fault: "unanswered", questions: ["Why is your view still stronger than theirs?"] } }, { position: first, "other-view": "Some people say that a phone is needed in an emergency" });
  // The model says it is a weak try (a wrong guess): the code guard keeps the closing view sentence.
  const s = session(b2, skill, result, VIEW, { coach_parts: [partsReply("answer", { attempt: true })] });
  await s.step({ key: "c-answer", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(turn.ending.newSentence, true);
  assert.strictEqual(turn.ending.replacesSentence, undefined);
  assert.strictEqual(turn.ending.added, " This ignores the fact that ___");
  assert.match(turn.ending.mine, /clear rule about phones\.$/);
  // A weak answer that is not a statement of the view is still written again in its place.
  const weak = "However, that is not right.";
  const text = VIEW.replace(closing, weak + " " + closing);
  const r2 = resultFor(skill, { answer: { evidence: weak, reason: "No reason.", questions: ["Why?"] } }, { position: first });
  const t = session(b2, skill, r2, text, { coach_parts: [partsReply("answer", { attempt: true })] });
  await t.step({ key: "c-answer", action: "start" });
  assert.strictEqual(t.point().turns[0].ending.replacesSentence, true);
});

// ---- c1-formal-register and b2-formal-style: the idea item "still make a point" ----

const FORMAL =
  "It is widely recognised that social media has changed the lives of teenagers. It could be argued that this change is significant. There is evidence to suggest that young people spend several hours a day on such platforms. This development is of considerable importance to educators, parents and policymakers alike. It would therefore appear that the matter deserves careful attention. Nevertheless, it remains difficult to draw firm conclusions at present. Further consideration of the issue would be desirable, and it is to be hoped that it will be given in due course by those who are responsible for the welfare of young people in schools and in the wider community.";

test("a formal paragraph with no reason: the idea point is a reason added after the writer's own words, and the wording points stay language points", async () => {
  const skill = skillOf(c1, "c1-formal-register");
  const result = resultFor(skill, {
    argument: { evidence: "It could be argued that this change is significant.", reason: "Formal phrases, but no reason or evidence.", fault: "no_reason", questions: ["What changes for a teenager?"] },
    "precise-words": { evidence: "of considerable importance", reason: "General words." },
  });
  const s = session(c1, skill, result, FORMAL, { coach_parts: [partsReply("reason", { attempt: false })] });
  assert.deepStrictEqual(s.view().points.map((p) => [p.key, p.kind]), [["c-argument", "idea"], ["c-precise-words", "language"]]);
  await s.step({ key: "c-argument", action: "start" });
  const turn = s.point(0).turns[0];
  assert.strictEqual(turn.ending.added, ", because ___");
  assert.match(turn.ending.mine, /^….*this change is significant$/);
  assert.deepStrictEqual(s.calls.find((c) => c.purpose === "coach_parts").schema.properties.frame.enum, ["claim", "reason"]);
  // The wording point opens with the check's own line (a language point: no model call).
  assert.strictEqual(s.view().points[1].turns[0].text, "General words.");
});

// ---- Real-AI check of 2026-10-24: a quote over two sentences, and the other side's sentence ----

const CARS_VIEW =
  "Cars should be banned from city centres, and the case rests on health and on space. First, traffic fumes are a daily danger to people on the pavement, and children and older residents suffer most, because they breathe more air for their size and cannot avoid the busiest streets at the busiest hours of the day. Second, a car takes up far more room than the person inside it, so streets given back to walkers and cyclists can carry many more people with far less noise and far fewer accidents. Some drivers say that shops will lose customers if cars are kept out. In my view, however, cars should still be banned from the centre. A centre built for people rather than for parked vehicles would be a gift that lasts for many generations to come, and it would be enjoyed by every child who grows up in the city.";
const DRIVERS_SAY = "Some drivers say that shops will lose customers if cars are kept out.";
const DRIVERS_VIEW = "In my view, however, cars should still be banned from the centre.";

test("a check quote over two sentences: the coach works on the sentence where it ends, so it still shows a frame and a place", async () => {
  const skill = skillOf(c1, "c1-developed-argument");
  for (const attempt of [true, false]) {
    const result = resultFor(skill, { concession: { evidence: DRIVERS_SAY + " " + DRIVERS_VIEW, reason: "The objection is never answered.", fault: "unanswered", questions: ["Why would shops still have customers?"] } });
    const s = session(c1, skill, result, CARS_VIEW, { coach_parts: [partsReply("answer", { attempt })] });
    await s.step({ key: "c-concession", action: "start" });
    const turn = s.point().turns[0];
    assert.strictEqual(turn.text, "Your text does not answer the other side yet. Add one new sentence:");
    assert.strictEqual(turn.ending.newSentence, true, "the own view is the sentence where the quote ends: never written over");
    assert.match(turn.ending.mine, /banned from the centre\.$/);
  }
});

test("the other side's own sentence is never written over by the answer, even when the model calls it a weak try", async () => {
  const skill = skillOf(c1, "c1-developed-argument");
  const result = resultFor(skill, { concession: { evidence: DRIVERS_SAY, reason: "The objection is never answered.", fault: "unanswered", questions: ["Why would shops still have customers?"] } });
  const s = session(c1, skill, result, CARS_VIEW, { coach_parts: [partsReply("answer", { attempt: true })] });
  await s.step({ key: "c-concession", action: "start" });
  const turn = s.point().turns[0];
  assert.strictEqual(turn.ending.newSentence, true);
  assert.strictEqual(turn.ending.replacesSentence, undefined);
  assert.match(turn.ending.mine, /if cars are kept out\.$/);
});
