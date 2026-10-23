// Fix it together knows all nine thinking moves (COACH-SPREAD, slice 0): every code table of the coach has an
// entry for each move, every line follows the question rule and plain words, a sentence that goes the other way is
// written again IN ITS PLACE, "See the move" finds the right note of any skill, and the room line counts against
// the length the task asks for.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { loadCurriculum } = require("../curriculum");
const { MOVES } = require("../reasoning");
const { questionProblem, asksForFact } = require("../think-questions");
const { TERMS } = require("../reader-level");
const { shouldOffer } = require("../move-practice");
const {
  runCoach, coachView, coachPoints, frameAnchor, endingFor, openingLine, usedFrame, seeTheMove, modelNote, partsFor, shapeOf, roomLine, placeOf,
  FRAME_KINDS_BY_MOVE, DIRECTIONS, FALLBACK_QUESTIONS, ALT_QUESTIONS, MOVE_WORDS, WHERE_AS, DEFAULT_PARTS, ITEM_PARTS, MODEL_LINE,
  CUT, FRAMES, MORE_FRAMES, MORE_FRAME_LEADS, MORE_FRAME_MEANINGS, FRAME_MEANINGS, FRAME_LEADS, ALL_FRAMES, NEW_SENTENCE_KINDS, NEW_SENTENCE_FRAMES, APPEND_FRAMES, KIND_HELP,
} = require("../coach");
const { findSmallThings } = require("../small-things");

const ROOT = path.join(__dirname, "..");
const { curriculum: c1 } = loadCurriculum();
const { curriculum: b2 } = loadCurriculum(ROOT, "B2");
const skillOf = (curriculum, id) => curriculum.skills.find((s) => s.id === id);
const MOVE_IDS = MOVES.map((m) => m.id);
const QUESTION_START = /^(What|Which|Why|Who|Where|When|How)\b/;

test("all nine moves have an entry in every table of the coach", () => {
  assert.deepStrictEqual([...MOVE_IDS].sort(), ["because", "chain", "limit", "other_side", "picture", "point", "so_what", "weigh", "what_follows"]);
  for (const move of MOVE_IDS) {
    assert.ok(FRAME_KINDS_BY_MOVE[move] && FRAME_KINDS_BY_MOVE[move].length > 0, "FRAME_KINDS_BY_MOVE " + move);
    assert.ok(DIRECTIONS[move] && DIRECTIONS[move].length >= 2, "DIRECTIONS " + move);
    assert.ok(typeof FALLBACK_QUESTIONS[move] === "string", "FALLBACK_QUESTIONS " + move);
    assert.ok(ALT_QUESTIONS[move] && ALT_QUESTIONS[move].length >= 3, "ALT_QUESTIONS " + move);
    assert.ok(typeof MOVE_WORDS[move] === "string", "MOVE_WORDS " + move);
    assert.ok(typeof WHERE_AS[move] === "string", "WHERE_AS " + move);
    assert.ok(DEFAULT_PARTS[move] && DEFAULT_PARTS[move].name && DEFAULT_PARTS[move].called, "DEFAULT_PARTS " + move);
  }
  assert.deepStrictEqual(Object.keys(MODEL_LINE), ["point", "picture", "so_what", "chain"], "the fixed places are the two pilots' only");
});

test("every frame kind has frames with a gap, a lead, a meaning, and a way to be written", () => {
  const kinds = Object.keys(ALL_FRAMES);
  assert.deepStrictEqual(Object.keys(MORE_FRAMES).filter((k) => k in FRAMES), [], "the new kinds are not in FRAMES (the pilots' table stays as it was)");
  for (const kind of kinds) {
    assert.ok(ALL_FRAMES[kind].length > 0 && ALL_FRAMES[kind].every((f) => f.includes("___")), "frames of " + kind);
    assert.ok(FRAME_MEANINGS[kind] || MORE_FRAME_MEANINGS[kind], "meaning of " + kind);
    assert.ok(FRAME_LEADS[kind] || MORE_FRAME_LEADS[kind], "lead of " + kind);
    const newSentence = NEW_SENTENCE_KINDS.includes(kind);
    assert.ok(newSentence ? NEW_SENTENCE_FRAMES[kind] && NEW_SENTENCE_FRAMES[kind].includes("___") : APPEND_FRAMES[kind] || kind === "example", "a way to write " + kind);
  }
  for (const [move, list] of Object.entries(FRAME_KINDS_BY_MOVE)) for (const kind of list) assert.ok(kinds.includes(kind), move + " uses the unknown kind " + kind);
  for (const kind of Object.keys(MORE_FRAMES)) assert.ok(KIND_HELP[kind], "the model is told what " + kind + " means");
});

test("every question and label the coach can say follows the question rule and uses plain words", () => {
  const questions = [
    ...Object.values(FALLBACK_QUESTIONS),
    ...Object.values(ALT_QUESTIONS).flat(),
    ...Object.values(DIRECTIONS).flat().map((d) => d.ask),
  ];
  assert.ok(questions.length > 40);
  // The questions of the new moves follow the rule exactly; the pilots' older plain questions are longer in one place.
  const newMoves = ["because", "other_side", "limit", "weigh", "what_follows"];
  const fresh = newMoves.flatMap((move) => [FALLBACK_QUESTIONS[move], ...ALT_QUESTIONS[move], ...DIRECTIONS[move].map((d) => d.ask)]);
  assert.ok(fresh.length >= 25);
  for (const q of fresh) {
    assert.strictEqual(questionProblem(q), "", "the question rule: " + q);
    assert.ok(QUESTION_START.test(q), "an open question: " + q);
    assert.ok(q.split(/\s+/).length <= 12, "at most 12 words: " + q);
  }
  for (const q of questions) assert.ok(!asksForFact(q), "no fact to look up: " + q);
  const harder = TERMS.C1.map((term) => new RegExp("\\b" + term + "\\b", "i"));
  const texts = [
    ...questions,
    ...Object.values(DIRECTIONS).flat().map((d) => d.label),
    ...Object.values(DEFAULT_PARTS).flatMap((p) => [p.name, p.called]),
    ...Object.values(MOVE_WORDS),
    ...Object.values(NEW_SENTENCE_FRAMES),
    ...Object.values(MORE_FRAME_MEANINGS),
  ];
  for (const text of texts) for (const re of harder) assert.doesNotMatch(text, re, "a grammar word a B1 reader does not know: " + text);
});

test("every idea item of both ladders has parts, a model note or an example, and a move the coach knows", () => {
  for (const curriculum of [c1, b2]) {
    for (const skill of curriculum.skills) {
      for (const item of skill.checklist.filter((i) => i.kind === "idea")) {
        assert.ok(MOVE_IDS.includes(item.move), skill.id + " / " + item.id + ": a known move");
        const point = { key: "c-" + item.id, name: item.name, move: item.move };
        const parts = partsFor(skill.id, point);
        assert.ok(parts.length >= 1 && parts.every((p) => p.name && (p.called || p.name) && p.kinds.length > 0), skill.id + " / " + item.id + ": parts");
        for (const part of parts) for (const kind of part.kinds) assert.ok(kind in ALL_FRAMES || kind === CUT, skill.id + " / " + item.id + ": the kind " + kind);
      }
    }
  }
  // The B2 skills with the shape of a C1 pilot have the same parts under their own item ids.
  assert.deepStrictEqual(ITEM_PARTS["b2-example"].shows, ITEM_PARTS["c1-example-comment"].comment);
  assert.deepStrictEqual(ITEM_PARTS["b2-example"].point, ITEM_PARTS["c1-example-comment"].point);
  assert.deepStrictEqual(ITEM_PARTS["b2-example"]["specific-example"], ITEM_PARTS["c1-example-comment"]["specific-example"]);
  assert.deepStrictEqual(ITEM_PARTS["b2-cause-result"]["cause-result"], ITEM_PARTS["c1-cause-chain"].chain);
  assert.deepStrictEqual(ITEM_PARTS["b2-cause-result"]["exact-result"], ITEM_PARTS["c1-cause-chain"].logical);
  const comment = partsFor("b2-example", { key: "c-shows", name: "Say what it shows", move: "so_what" });
  assert.strictEqual(comment.length, 1);
  assert.strictEqual(comment[0].name, "What changed");
  // An item with no entry gets ONE part named by its move: it reads after "does not say".
  const opposing = partsFor("a-skill-with-no-parts", { key: "c-opposing", name: "Present the other view", move: "other_side" });
  assert.deepStrictEqual(opposing, [{ name: "What goes the other way", called: "what goes the other way", kinds: ["turn", "other_view", "answer"] }]);
  // The stage 2 skills with an idea item have their own parts: the contrast skills name the one frame that fits.
  assert.deepStrictEqual(partsFor("c1-contrast-linkers", { key: "c-contrast", move: "other_side" })[0].kinds, ["turn"]);
  assert.deepStrictEqual(partsFor("b2-add-contrast", { key: "c-relationship", move: "other_side" })[0].kinds, ["add", "turn"]);
  assert.strictEqual(partsFor("c1-summary-nouns", { key: "c-moves-forward", move: "chain" })[0].called, "a new point, reason or result");
  assert.strictEqual(partsFor("b2-refer-back", { key: "c-moves-on", move: "chain" })[0].called, "a new point, reason or result");
});

test("the frames of the new moves: a sentence that goes the other way is written again in its place, the others are new sentences or added after my words", () => {
  const two = "Open-plan offices help colleagues talk. However, many offices have desks.";
  const second = "However, many offices have desks.";
  const point = { key: "c-contrast", move: "other_side" };
  const place = placeOf(two, second);
  assert.deepStrictEqual(place, { index: 1, total: 2, last: true, before: "Open-plan offices help colleagues talk." });
  // turn on the second sentence of a short text: in its place.
  const anchor = frameAnchor(second, point, "turn", {}, [], false, place);
  assert.strictEqual(anchor.replacesSentence, true);
  const ending = endingFor(second, { frameKind: "turn", anchor });
  assert.deepStrictEqual(ending, { mine: "…Open-plan offices help colleagues talk.", replaced: second, added: " However, ___", replacesSentence: true });
  assert.strictEqual(openingLine({ parts: [{ ok: false, called: "what goes the other way" }], missing: 0, anchor, frameKind: "turn" }, second), "‘However, many offices have desks’ does not go the other way yet. Write it again like this:");
  // turn on the FIRST sentence: a new sentence after it (the first idea is never taken out).
  const first = frameAnchor("Open-plan offices help colleagues talk.", point, "turn", {}, [], false, placeOf(two, "Open-plan offices help colleagues talk."));
  assert.strictEqual(first.newSentence, true);
  assert.deepStrictEqual(endingFor("Open-plan offices help colleagues talk.", { frameKind: "turn", anchor: first }), { mine: "…Open-plan offices help colleagues talk.", added: " However, ___", newSentence: true });
  assert.match(openingLine({ parts: [{ ok: false, called: "x" }], missing: 0, anchor: first, frameKind: "turn" }), /no sentence that goes the other way yet\. Add one new sentence:$/);
  // a longer text (4 sentences): never in its place, always a new sentence.
  const four = "One idea here. Another idea here. A third idea here. However, a fourth one here.";
  assert.strictEqual(frameAnchor("However, a fourth one here.", point, "turn", {}, [], false, placeOf(four, "However, a fourth one here.")).newSentence, true);
  // follows: the last sentence of a short text is written again in its place; in the middle it is added.
  const three = "Cycle lanes keep children safe. Children also enjoy riding. Cycle lanes keep children safe, as I said.";
  const lastOne = "Cycle lanes keep children safe, as I said.";
  const follows = frameAnchor(lastOne, { key: "c-final", move: "what_follows" }, "follows", {}, [], false, placeOf(three, lastOne));
  assert.strictEqual(follows.replacesSentence, true);
  assert.strictEqual(frameAnchor("Children also enjoy riding.", { key: "c-final", move: "what_follows" }, "follows", {}, [], false, placeOf(three, "Children also enjoy riding.")).newSentence, true);
  // weigh, other_view and answer: always a new sentence after the quoted one.
  for (const kind of ["weigh", "other_view", "answer"]) {
    const a = frameAnchor(second, point, kind, {}, [], false, place);
    assert.strictEqual(a.newSentence, true, kind);
    assert.strictEqual(endingFor(second, { frameKind: kind, anchor: a }).added, " " + NEW_SENTENCE_FRAMES[kind], kind);
  }
  // limit and because: added after my own words.
  const limit = frameAnchor("Cars are useful.", { key: "c-limit", move: "limit" }, "limit", {}, [], false, {});
  assert.strictEqual(limit.add, true);
  assert.deepStrictEqual(endingFor("Cars are useful.", { frameKind: "limit", anchor: limit }), { mine: "…Cars are useful", added: ", but only when ___" });
  assert.strictEqual(endingFor("Cars are useful, but only when roads are free.", { frameKind: "limit", anchor: limit }), null, "the frame's own words are there already");
  assert.deepStrictEqual(endingFor("Cycle lanes help.", { frameKind: "reason", anchor: frameAnchor("Cycle lanes help.", { key: "c-reason", move: "because" }, "reason", {}, [], false, {}) }), { mine: "…Cycle lanes help", added: ", because ___" });
  // A kind that is a new sentence with no anchor saying so shows nothing, never a crash.
  assert.strictEqual(endingFor("Some sentence here.", { frameKind: "weigh", anchor: { add: true } }), null);
});

test("a frame I used right is saved with its meaning for every kind", () => {
  assert.deepStrictEqual(usedFrame("turn", "Offices are open.", "Offices are open. However, they are noisy."), { phrase: "However, ...", meaning: "Turns the idea the other way." });
  assert.deepStrictEqual(usedFrame("limit", "Cars are useful.", "Cars are useful, but only when roads are free."), { phrase: "only when ...", meaning: "Says when an idea stops being true." });
  assert.strictEqual(usedFrame("limit", "Cars are useful, but only when roads are free.", "Cars are useful, but only when roads are free."), null, "a frame already in the old sentence is not new");
});

test("See the move: a skill whose think rows carry a move is read through them; the pilots keep their places; no think notes means the item's example", () => {
  const point = (skill, itemId) => {
    const item = skill.checklist.find((i) => i.id === itemId);
    return { key: "c-" + item.id, move: item.move };
  };
  // The pilots: unchanged places.
  const comment = skillOf(c1, "c1-example-comment");
  assert.strictEqual(modelNote(comment, point(comment, "comment")), comment.model.thinking[2]);
  assert.strictEqual(modelNote(comment, point(comment, "specific-example")), comment.model.thinking[1]);
  assert.strictEqual(modelNote(comment, point(comment, "point")), comment.model.thinking[0]);
  const chain = skillOf(c1, "c1-cause-chain");
  assert.strictEqual(modelNote(chain, point(chain, "logical")), chain.model.thinking[2]);
  assert.match(seeTheMove(comment, point(comment, "comment")), /^Look at the same step in the example on another topic \(“Public libraries”\): it fills gaps other services miss/);
  // A made-up skill whose rows have moves, in an order the fixed places do not fit.
  const made = {
    model: { topic: "Cinemas", thinking: ["Start: a", "Limit: films are shorter on phones", "Other side: streaming is cheaper"] },
    think: { rows: [{ id: "a", move: "point" }, { id: "b", move: "limit" }, { id: "c", move: "other_side" }] },
    checklist: [],
  };
  assert.strictEqual(modelNote(made, { move: "other_side" }), "Other side: streaming is cheaper");
  assert.strictEqual(modelNote(made, { move: "limit" }), "Limit: films are shorter on phones");
  assert.strictEqual(modelNote(made, { move: "chain" }), "", "no row for this move");
  assert.strictEqual(seeTheMove(made, { move: "limit", key: "c-x" }), "Look at the same step in the example on another topic (“Cinemas”): films are shorter on phones.");
  // No think rows: the item's first example, on another topic, with the marks taken away.
  const plain = skillOf(c1, "c1-formal-register");
  const item = { ...plain.checklist[0], examples: ["Night trains **are a better way to cross Europe than short flights.**", "Homework **does more harm than good.**"], exampleShape: "x" };
  const withExamples = { ...plain, checklist: [item, ...plain.checklist.slice(1)] };
  assert.strictEqual(seeTheMove(withExamples, { move: "other_side", key: "c-" + plain.checklist[0].id }), "Look at the same step in an example on another topic: “Night trains are a better way to cross Europe than short flights.”");
  assert.strictEqual(seeTheMove(plain, { move: "other_side", key: "c-" + plain.checklist[0].id }), "", "nothing to show: the coach says the skill card has the example");
  // c1-contrast-linkers has think rows with a move: its note is the second one.
  const contrast = skillOf(c1, "c1-contrast-linkers");
  assert.strictEqual(modelNote(contrast, { move: "other_side" }), contrast.model.thinking[1]);
  assert.match(seeTheMove(contrast, { move: "other_side", key: "c-contrast" }), /^Look at the same step in the example on another topic \(“Open-plan offices”\): the constant noise makes deep focus hard/);
});

test("the room line counts against the length the task asks for", () => {
  const ctxOf = (curriculum, id, writing) => ({ curriculum, skill: skillOf(curriculum, id), writing, topic: "t", result: {}, newest: {} });
  // Every skill asks for the length of its stage.
  for (const curriculum of [c1, b2]) {
    for (const skill of curriculum.skills) {
      const stage = curriculum.stages.find((s) => s.stage === skill.stage);
      const shape = shapeOf({ curriculum, skill });
      assert.strictEqual(shape.label, stage.shape, skill.id + ": the task asks for the length of its stage");
    }
  }
  // c1-punctuation: 2-3 sentences, one of them long.
  const long = "In many homes, the day begins with a phone, not a conversation; the habit seems harmless, but it takes the quiet time that once belonged to breakfast.";
  const shape = shapeOf(ctxOf(c1, "c1-punctuation", ""));
  assert.deepStrictEqual([shape.label, shape.sentences, shape.words], ["2-3 sentences", [2, 3], [25, 90]]);
  const two = long + " The cost is easy to see.";
  assert.strictEqual(roomLine(ctxOf(c1, "c1-punctuation", two), two), "", "two sentences, one long: there is room for another");
  const three = two + " Families drift apart.";
  assert.match(roomLine(ctxOf(c1, "c1-punctuation", three), three), /^This task is 2-3 sentences and you have three\./);
  assert.strictEqual(roomLine(ctxOf(c1, "c1-punctuation", long), long), "", "one long sentence is fine");
  // A task that asks for another length than its stage: the task wins.
  const odd = { curriculum: c1, skill: { ...skillOf(c1, "c1-punctuation"), task: "Write ONE sentence about {topic}." }, writing: "One idea. Another idea.", topic: "t", result: {}, newest: {} };
  assert.deepStrictEqual([shapeOf(odd).label, shapeOf(odd).sentences], ["one sentence", [1, 1]]);
  assert.match(roomLine(odd, "One idea."), /^This task is one sentence and you have one\./);
  assert.strictEqual(shapeOf({ curriculum: c1, skill: { ...odd.skill, task: "Write 4-5 sentences." } }).label, "4-5 sentences");
});

// ---- A tour of the new moves through the coach, with a fake small model ----

const CONTRAST_TEXT = "Open-plan offices help colleagues talk. However, many offices have desks.";
function contrastResult() {
  return {
    verdicts: [
      { id: "contrast", verdict: "not_yet", evidence: "However, many offices have desks.", reason: "'However, many offices have desks' does not go against the first sentence.", fault: "", questions: ["What goes against the idea that talking is easy?", "What do workers lose in an open room?"], answer: "However, the noise makes deep work hard." },
      { id: "linker", verdict: "met", evidence: "However,", reason: "ok", fault: "", questions: [] },
      { id: "punctuation", verdict: "met", evidence: "However,", reason: "ok", fault: "", questions: [] },
      { id: "accuracy", verdict: "met", evidence: "x", reason: "ok", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "ok" },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
}

function session(curriculum, skill, result, writing, answers, checks) {
  const calls = [];
  const askModel = async (request) => {
    calls.push(request);
    const list = answers[request.purpose];
    if (!list) throw new Error("No fake answer for " + request.purpose);
    return list.length > 1 ? list.shift() : list[0];
  };
  const queue = checks && checks.length > 0 ? [...checks] : null;
  const fullCheck = async (text) => {
    const answer = JSON.parse(JSON.stringify(queue ? (queue.length > 1 ? queue.shift() : queue[0]) : result));
    if (!queue) for (const v of answer.verdicts) Object.assign(v, { verdict: "met", fault: "", questions: [] });
    answer.small_things = findSmallThings(text);
    return { result: answer, passed: answer.verdicts.every((v) => v.verdict === "met") };
  };
  const ctx = { skill, curriculum, result, writing, topic: "open-plan offices", level: { targetLevel: curriculum.level }, userId: 1, taskId: "t-1", c1Text: "", notes: [], fullCheck, answersBefore: 0, freeAnswers: 2 };
  return {
    ctx,
    calls,
    askModel,
    async step(body) {
      const { store, reply } = await runCoach(askModel, ctx, body);
      ctx.result.coach = store;
      return reply;
    },
    view() {
      return coachView({ skill, curriculum, result: ctx.result, writing });
    },
  };
}

const EXAMPLES = { examples: ["Night trains are cheap and green. **Even so, they take far longer than a flight.**", "Rents fell last year. **That said, flats are still too small for families.**"], shape: "one good thing, then the limit" };
const PARTS_TURN = { parts: [{ ok: false, has: "" }], question: "What goes against your first idea?", frame: "turn", replace: "", lead: "" };

test("the contrast item of c1-contrast-linkers: the coach writes the weak second sentence again in its place, and says where the words go", async () => {
  const skill = skillOf(c1, "c1-contrast-linkers");
  const s = session(c1, skill, contrastResult(), CONTRAST_TEXT, { coach_parts: [PARTS_TURN], coach_examples: [EXAMPLES], coach_answer: [{ answered: "yes", says: "", question: "", after: "" }] });
  await s.step({ key: "c-contrast", action: "start" });
  let point = s.view().points[0];
  assert.strictEqual(point.move, "other_side");
  assert.strictEqual(point.turns[0].text, "‘However, many offices have desks’ does not go the other way yet. Write it again like this:");
  assert.deepStrictEqual(point.turns[0].ending, { mine: "…Open-plan offices help colleagues talk.", replaced: "However, many offices have desks.", added: " However, ___", replacesSentence: true });
  assert.strictEqual(point.turns[0].keepNote, true);
  assert.strictEqual(point.turns[0].room, undefined, "nothing is added: the text does not grow");
  // The model was told what the new frame kinds mean.
  const parts = s.calls.find((c) => c.purpose === "coach_parts");
  assert.match(parts.user, /What the frame kinds mean: turn = a new sentence that goes the other way/);
  assert.match(parts.user, /The point \(what C1 writing does\)/);
  assert.deepStrictEqual(parts.schema.properties.frame.enum, ["turn"]);
  // "I don't know" gives the question; a good answer says where it goes.
  await s.step({ key: "c-contrast", action: "dont_know" });
  assert.strictEqual(s.view().points[0].state.question, "What goes against the idea that talking is easy?");
  await s.step({ key: "c-contrast", action: "answer", answer: "noise stops people working" });
  point = s.view().points[0];
  const last = point.turns[point.turns.length - 1];
  assert.strictEqual(last.text, "Good idea. Write it in place of the crossed-out sentence, in the gap.");
  assert.strictEqual(last.ending.replacesSentence, true);
  // The same text again: the coach says which sentence to write again.
  const same = await s.step({ key: "c-contrast", action: "check_sentence", text: CONTRAST_TEXT });
  assert.deepStrictEqual([same.outcome, same.feedback], ["same", "Write ‘However, many offices have desks’ again in your text, then check."]);
  // The full check judges the new text (the one judge).
  const fixed = CONTRAST_TEXT.replace("However, many offices have desks.", "That said, the constant noise makes deep work hard.");
  const done = await s.step({ key: "c-contrast", action: "check_sentence", text: fixed });
  assert.strictEqual(done.outcome, "correct");
  assert.deepStrictEqual(done.frame, { phrase: "That said, ...", meaning: "Turns the idea the other way." }, "the frame I used (a new one: not the 'However,' of the sentence I wrote again) is saved to the word bank");
});

test("the practice offer is made for every move: a stuck other_side point gets it as its newest bubble, and the same state still works for a comment", async () => {
  // A stuck other_side point (two "I don't know"s): the offer (the practice for answering the other side).
  const skill = skillOf(c1, "c1-contrast-linkers");
  const s = session(c1, skill, contrastResult(), CONTRAST_TEXT, { coach_parts: [PARTS_TURN], coach_examples: [EXAMPLES], coach_ask_yourself: [{ hint: "What do workers lose in an open room?" }] });
  for (const action of ["start", "dont_know", "dont_know", "dont_know"]) await s.step({ key: "c-contrast", action });
  let point = s.view().points[0];
  assert.strictEqual(point.stuck, true);
  assert.deepStrictEqual(point.practice, { offer: true, move: "other_side", title: "Answer the other side" });
  assert.ok(point.turns.some((t) => t.offer));
  for (const move of ["other_side", "point", "because", "limit", "weigh", "what_follows"]) assert.strictEqual(shouldOffer({ move, stuck: true, practice: undefined }), true, move);
  assert.strictEqual(shouldOffer({ move: "no_such_move", stuck: true, practice: undefined }), false);
  // "Keep trying the task" turns it down.
  await s.step({ key: "c-contrast", action: "practice_keep" });
  assert.strictEqual(s.view().points[0].practice, undefined);
  // A move with practice still gets its offer in the same state.
  const comment = skillOf(c1, "c1-example-comment");
  const text = "Technology has improved the quality of life for older people. For instance, my grandfather now can call his son in USA using a mobile phone. This suggests that technology has not only improved his life but also gave him reminiscence.";
  const result = {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Technology has improved the quality of life for older people.", reason: "ok", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "call his son in USA", reason: "ok", fault: "", questions: [] },
      { id: "comment", verdict: "not_yet", evidence: "gave him reminiscence", reason: "A reason.", fault: "restates_point", questions: ["What changed for him?", "How does he feel?"] },
      { id: "accuracy", verdict: "met", evidence: "x", reason: "ok", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "ok" },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
  };
  const t = session(c1, comment, result, text, { coach_parts: [{ parts: [{ ok: false, has: "" }], question: "What changed for him?", frame: "feeling", replace: "gave him reminiscence", lead: "gave him" }], coach_ask_yourself: [{ hint: "What were the years without calls like?" }] });
  for (const action of ["start", "dont_know", "dont_know", "dont_know"]) await t.step({ key: "c-comment", action });
  point = t.view().points[0];
  assert.deepStrictEqual(point.practice, { offer: true, move: "so_what", title: point.practice.title });
});

test("the Think first and coach tables of both ladders: every coach skill of B2 has the B2 parts", () => {
  const view = coachView({ skill: skillOf(b2, "b2-example"), curriculum: b2, result: { verdicts: [{ id: "shows", verdict: "not_yet", evidence: "x", reason: "y", questions: [] }], on_topic: { verdict: "met", reason: "ok" } } });
  assert.strictEqual(view.rungNames[4], "The B2 version");
  assert.strictEqual(view.points[0].name, "Say what it shows");
  assert.deepStrictEqual(coachPoints(skillOf(b2, "b2-example"), b2, { verdicts: [{ id: "shows", verdict: "not_yet", evidence: "x", reason: "y" }] }).map((p) => p.key), ["c-shows"]);
});

test("a shown answer that is a NEW sentence says what to take out when the text is already as long as the task allows", async () => {
  const skill = skillOf(c1, "c1-contrast-linkers");
  const text = "Open-plan offices help colleagues talk. In addition, they are cheap to build. Many firms like them.";
  const result = contrastResult();
  result.verdicts[0].evidence = "In addition, they are cheap to build.";
  const s = session(c1, skill, result, text, { coach_parts: [PARTS_TURN], coach_ask_yourself: [{ hint: "What do workers lose in an open room?" }] });
  for (const action of ["start", "dont_know", "dont_know"]) await s.step({ key: "c-contrast", action });
  await s.step({ key: "c-contrast", action: "show_answer" });
  const turn = s.view().points[0].turns.at(-1);
  assert.strictEqual(turn.text, "Here is one way to say it:");
  assert.strictEqual(turn.answer.sentence, "However, the noise makes deep work hard.");
  // The weak sentence is written again in its place (the ending showed it crossed out), so the answer takes its place
  // whole and the text does not grow: no room line.
  assert.strictEqual(turn.answer.where, "Put it in place of your sentence ‘In addition, they are cheap to…’.");
  assert.strictEqual(turn.answer.replaces, "In addition, they are cheap to build.");
  assert.strictEqual(turn.answer.whole, true);
  assert.strictEqual(turn.room, undefined);
  // The point's sentence is the FIRST one (never written again): the answer is a new sentence after it, and the room line
  // says what to take out.
  const firstResult = contrastResult();
  firstResult.verdicts[0].evidence = "Open-plan offices help colleagues talk.";
  const afterFirst = session(c1, skill, firstResult, text, { coach_parts: [PARTS_TURN], coach_ask_yourself: [{ hint: "What do workers lose in an open room?" }] });
  for (const action of ["start", "dont_know", "dont_know"]) await afterFirst.step({ key: "c-contrast", action });
  await afterFirst.step({ key: "c-contrast", action: "show_answer" });
  const later = afterFirst.view().points[0].turns.at(-1);
  assert.strictEqual(later.answer.where, "Add it as a new sentence right after ‘…offices help colleagues talk’.");
  assert.match(later.room, /^This task is 2-3 sentences and you have three\./);
  // Two sentences: there is room, so no room line.
  const two = session(c1, skill, contrastResult(), CONTRAST_TEXT, { coach_parts: [PARTS_TURN], coach_ask_yourself: [{ hint: "What do workers lose in an open room?" }] });
  for (const action of ["start", "dont_know", "dont_know", "show_answer"]) await two.step({ key: "c-contrast", action });
  assert.strictEqual(two.view().points[0].turns.at(-1).room, undefined);
});
