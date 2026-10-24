// Tests for the practice rules (move-practice.js): the text limits, the fixed content file, the offer,
// "Made for you", and the run (the five steps, when I am Ready). Pure code: no database, no AI.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { loadCurriculum, loadLevels } = require("../curriculum");
const mp = require("../move-practice");

const { curriculum } = loadCurriculum();
const B2 = loadLevels().B2.curriculum;
const CONTENT = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "move-practice", "C1.json"), "utf8"));
const B2_CONTENT = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "move-practice", "B2.json"), "utf8"));
const copy = (value) => JSON.parse(JSON.stringify(value));

// ---- The text rules ----

test("words and sentences are counted the same way everywhere (the stars of a marked part are not words)", () => {
  assert.strictEqual(mp.wordsIn("My cousin cycles to work. **This shows bikes beat traffic.**"), 10);
  assert.strictEqual(mp.sentencesIn("My cousin cycles to work. **This shows bikes beat traffic.**"), 2);
  assert.strictEqual(mp.sentencesIn("One sentence only."), 1);
  assert.strictEqual(mp.boldOf("A b. **C d e.**"), "C d e.");
  assert.strictEqual(mp.boldOf("No marked part."), null);
  assert.strictEqual(mp.boldOf("**One.** and **two.**"), null, "exactly one marked part");
});

test("a See it example: at most 2 short sentences and 20 words, one marked part of at most 8 words", () => {
  assert.strictEqual(mp.seeProblem("My cousin cycles to work and is never late. **This shows bikes beat traffic.**"), "");
  assert.match(mp.seeProblem("My cousin cycles to work and is never late."), /marked/);
  assert.match(mp.seeProblem("A b. **This shows that bikes beat the traffic in every town we know.**"), /marked part has 12 words/);
  assert.match(mp.seeProblem("One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen. Seventeen eighteen nineteen twenty twenty-one. **Yes it is.**"), /words \(at most 20\)/);
  assert.match(mp.seeProblem("One. Two. **Three.**"), /more than 2 sentences/);
  assert.match(mp.seeProblem(""), /empty/);
});

test("a Spot it, Finish it or Write it item: point and example at most 20 words together; Spot it has 3 options of 3 kinds, each at most 10 words", () => {
  const spot = { point: "Libraries do more than lend books.", example: "A teenager helped an old man send an email.", options: [{ text: "One.", kind: "move" }, { text: "Two.", kind: "repeat" }, { text: "Three.", kind: "general" }] };
  assert.strictEqual(mp.itemProblem("spot", spot), "");
  assert.strictEqual(mp.itemProblem("finish", { point: "A point.", example: "" }), "");
  assert.match(mp.itemProblem("finish", { point: "", example: "x" }), /no point/);
  const long = { point: "One two three four five six seven eight nine ten.", example: "Eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twenty-one." };
  assert.match(mp.itemProblem("write", long), /21 words together|2\d words together/);
  assert.match(mp.itemProblem("spot", { ...spot, options: spot.options.slice(0, 2) }), /exactly 3 options/);
  assert.match(mp.itemProblem("spot", { ...spot, options: [spot.options[0], spot.options[0], spot.options[2]] }), /exactly one option of the kind/);
  assert.match(mp.itemProblem("spot", { ...spot, options: [{ text: "One two three four five six seven eight nine ten eleven.", kind: "move" }, spot.options[1], spot.options[2]] }), /11 words/);
  assert.match(mp.itemProblem("spot", { ...spot, options: [{ text: "One. Two.", kind: "move" }, spot.options[1], spot.options[2]] }), /not one sentence/);
  assert.match(mp.itemProblem("spot", { ...spot, point: "A **bold** point." }), /stars/);
});

test("a coach line is one short sentence", () => {
  assert.strictEqual(mp.lineProblem("That works: it says something new about the example."), "");
  assert.match(mp.lineProblem("That works. It says something new."), /not one sentence/);
  assert.match(mp.lineProblem("One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen."), /16 words/);
  assert.match(mp.lineProblem(""), /empty/);
});

test("a practice text never uses a task topic of the skills that use the move", () => {
  const topics = mp.taskTopicsOf(curriculum, "so_what");
  assert.ok(topics.includes("sport at school") && topics.includes("what travel teaches us") && topics.includes("online shopping"));
  assert.strictEqual(mp.topicClash("Last year I went to sport at school every day.", topics), "sport at school");
  assert.match(mp.topicClash("Shopping is fun.", topics), /shopping/);
  assert.match(mp.topicClash("What a failure it was.", topics), /failure/);
  assert.match(mp.topicClash("Schools close early.", topics), /school/, "a plural is the same word");
  assert.strictEqual(mp.topicClash("Libraries do more than lend books.", topics), "");
  assert.strictEqual(mp.topicClash("Many people help small teams.", topics), "", "everyday words of a topic are fine");
  // The skills of each move: the items with that move decide which topics count.
  assert.deepStrictEqual(mp.skillsForMove(curriculum, "chain").map((s) => s.id).sort(), ["c1-cause-chain", "c1-essay-paragraphing", "c1-summary-nouns"]);
});

// ---- The fixed content ----

// The same checks for each level that has a file (C1 and B2), counted here again by hand.
for (const [level, content, ladder] of [["C1", CONTENT, curriculum], ["B2", B2_CONTENT, B2]]) {
  test("the " + level + " fixed content file has no problems, and follows every limit (counted here again)", () => {
    assert.strictEqual(content.level, level);
    assert.deepStrictEqual(mp.movePracticeProblems(content, ladder), []);
    assert.deepStrictEqual(Object.keys(content.moves).sort(), mp.movesFor(ladder).slice().sort(), "a file has exactly the moves its ladder trains");
    for (const move of mp.movesFor(ladder)) {
      const part = content.moves[move];
      assert.ok(part.see.length >= 2, move + " see");
      for (const kind of ["spot", "finish", "write"]) assert.ok(part[kind].length >= 4, move + " " + kind);
      assert.ok(part.hints.length >= 2, move + " hints");
      for (const example of part.see) {
        const words = mp.wordsIn(example.text);
        assert.ok(words <= 20 && mp.sentencesIn(example.text) <= 2, example.text);
        assert.ok(mp.wordsIn(mp.boldOf(example.text)) <= 8, example.text);
      }
      for (const kind of ["spot", "finish", "write"]) {
        for (const item of part[kind]) assert.ok(mp.wordsIn(item.point + " " + (item.example || "")) <= 20, item.point);
      }
      for (const item of part.spot) {
        assert.deepStrictEqual(item.options.map((o) => o.kind).sort(), ["general", "move", "repeat"], item.point);
        for (const option of item.options) assert.ok(mp.wordsIn(option.text) <= 10 && mp.sentencesIn(option.text) === 1, option.text);
      }
    }
  });
}

test("the B2 practice is written for a B2 learner: plain words, B2 task topics kept out, and every move has its B2 skills", () => {
  // Plain words: no word longer than 12 letters in anything a learner reads (A2 to B1 words).
  const texts = [];
  for (const part of Object.values(B2_CONTENT.moves)) {
    texts.push(...part.see.map((e) => e.text), ...part.hints);
    for (const kind of ["spot", "finish", "write"]) for (const item of part[kind]) texts.push(item.point, item.example || "", ...(item.options || []).map((o) => o.text));
  }
  const long = texts.join(" ").replace(/\*\*/g, "").match(/[A-Za-z'’-]+/g).filter((w) => w.length > 12);
  assert.deepStrictEqual(long, [], "a long word is probably not a plain one");
  // The B2 skills that use each move decide the task topics to keep away from.
  assert.deepStrictEqual(mp.skillsForMove(B2, "so_what").map((s) => s.id), ["b2-relative-clause", "b2-example", "b2-essay-intro"]);
  assert.deepStrictEqual(mp.skillsForMove(B2, "picture").map((s) => s.id), ["b2-example", "b2-argue-opinion"]);
  assert.deepStrictEqual(mp.skillsForMove(B2, "chain").map((s) => s.id), ["b2-if-result", "b2-cause-result", "b2-refer-back", "b2-problem-solution"]);
  const topics = mp.taskTopicsOf(B2, "so_what");
  assert.ok(topics.includes("the importance of sleep") && topics.includes("online banking"));
  assert.strictEqual(mp.topicClash("A good night of sleep helps me think.", topics), "the importance of sleep");
  assert.strictEqual(mp.topicClash("Cats can be lovely company.", topics), "");
  // A B2 text that uses a B2 task topic is a problem in the file.
  const broken = copy(B2_CONTENT);
  broken.moves.chain.finish[0].point = "The shop sold bottled drinks near the beach.";
  broken.moves.picture.write[1].point = "A smoking ban helps the park.";
  const problems = mp.movePracticeProblems(broken, B2).join("\n");
  assert.match(problems, /chain\.finish\[0\]: uses the task topic/);
  assert.match(problems, /picture\.write\[1\]: uses the task topic/);
  // The file of one level is not the other level's: C1 content is wrong for the B2 ladder and the other way round.
  assert.deepStrictEqual(mp.movePracticeProblems(B2_CONTENT, curriculum).slice(0, 1), ['level is "B2", expected "C1"']);
  assert.deepStrictEqual(mp.movePracticeProblems(CONTENT, B2).slice(0, 1), ['level is "C1", expected "B2"']);
});

// ---- The six moves added after the first three (23 Oct) ----

const NEW_MOVES = ["point", "because", "other_side", "limit", "weigh", "what_follows"];

test("a ladder has practice for the moves its skills train: C1 nine, B2 eight (no 'limit' item in B2)", () => {
  assert.deepStrictEqual(mp.PRACTICE_MOVES, ["so_what", "picture", "chain", ...NEW_MOVES], "the first three keep their place, so ties and the page order stay as they were");
  assert.deepStrictEqual(mp.movesFor(curriculum), mp.PRACTICE_MOVES);
  assert.deepStrictEqual(mp.movesFor(B2), mp.PRACTICE_MOVES.filter((move) => move !== "limit"));
  // Which skills train each new move on each ladder (the items with that `move`): this is what the offer and the
  // task topics to keep away from follow.
  const ids = (ladder, move) => mp.skillsForMove(ladder, move).map((skill) => skill.id);
  assert.deepStrictEqual(ids(curriculum, "limit"), ["c1-problem-solution", "c1-abstract-idea"]);
  assert.deepStrictEqual(ids(curriculum, "weigh"), ["c1-weigh-and-judge"]);
  assert.deepStrictEqual(ids(curriculum, "what_follows"), ["c1-developed-argument", "c1-essay-conclusion"]);
  assert.deepStrictEqual(ids(B2, "limit"), []);
  assert.deepStrictEqual(ids(B2, "weigh"), ["b2-pros-cons"]);
  assert.deepStrictEqual(ids(B2, "other_side"), ["b2-add-contrast", "b2-other-view"]);
  assert.deepStrictEqual(ids(B2, "what_follows"), ["b2-argue-opinion", "b2-essay-conclusion"]);
});

test("a file with practice for a move its ladder does not train, or without one it does train, is a problem", () => {
  const withLimit = copy(B2_CONTENT);
  withLimit.moves.limit = copy(CONTENT.moves.limit);
  assert.match(mp.movePracticeProblems(withLimit, B2).join("; "), /move limit is not trained by any skill of this ladder/);
  const noWeigh = copy(CONTENT);
  delete noWeigh.moves.weigh;
  assert.match(mp.movePracticeProblems(noWeigh, curriculum).join("; "), /move weigh is missing/);
  const noLimit = copy(B2_CONTENT);
  assert.deepStrictEqual(mp.movePracticeProblems(noLimit, B2), [], "B2 is fine without a limit move");
});

test("the new moves' fixed content fits each move's shape on both ladders (what is given, and what the learner writes)", () => {
  // A move whose item has the learner's own point and what the other side says, or a point and a reason, gives an
  // example in every item; the others give only a point (a topic, a claim, an idea or two sides).
  const NEEDS_EXAMPLE = { other_side: true, what_follows: true };
  for (const [level, content, ladder] of [["C1", CONTENT, curriculum], ["B2", B2_CONTENT, B2]]) {
    for (const move of mp.movesFor(ladder).filter((m) => NEW_MOVES.includes(m))) {
      const part = content.moves[move];
      for (const kind of ["spot", "finish", "write"]) {
        for (const item of part[kind]) assert.strictEqual(Boolean(item.example), Boolean(NEEDS_EXAMPLE[move]), level + " " + move + "." + kind + ": " + item.point);
      }
      // See it shows the whole move: the text before the marked part is what is given, the marked part does the job.
      for (const example of part.see) assert.ok(mp.boldOf(example.text), level + " " + move + ": " + example.text);
    }
  }
  // The frame of each Finish it item reads as one sentence with the learner's words after it (they finish it).
  for (const move of NEW_MOVES) assert.ok(/[a-z]$/.test(mp.MOVE_INFO[move].frame) || mp.MOVE_INFO[move].frame.endsWith(","), move);
});

test("a Spot it item gives no clue: the right option never starts differently from two options that start the same", () => {
  const opener = (text) => text.toLowerCase().split(/\s+/).slice(0, 2).join(" ");
  for (const [level, content] of [["C1", CONTENT], ["B2", B2_CONTENT]]) {
    for (const [move, part] of Object.entries(content.moves)) {
      for (const item of part.spot) {
        const right = item.options.find((o) => o.kind === "move");
        const wrong = item.options.filter((o) => o.kind !== "move");
        const odd = opener(right.text) !== opener(wrong[0].text) && opener(right.text) !== opener(wrong[1].text) && opener(wrong[0].text) === opener(wrong[1].text);
        assert.strictEqual(odd, false, level + " " + move + ": " + item.point + " - the right option is the odd one out by its opening words");
      }
    }
  }
});

test("every new move has plain page names and sets the words above the given point and example", () => {
  assert.strictEqual(mp.runView(makeSet({ move: "so_what" }), mp.emptyRun()).itemLabels.point, "Point", "a comment keeps Point and Example");
  assert.deepStrictEqual(mp.runView(makeSet({ move: "picture" }), mp.emptyRun()).itemLabels, mp.DEFAULT_ITEM_LABELS);
  assert.deepStrictEqual(mp.runView(makeSet({ move: "chain" }), mp.emptyRun()).itemLabels, { point: "First step", example: "Example" }, "a chain's given sentence is its first step, not a point");
  const names = {};
  for (const move of NEW_MOVES) {
    const view = mp.runView(makeSet({ move }), mp.emptyRun());
    assert.strictEqual(view.title, mp.MOVE_INFO[move].title);
    assert.ok(view.itemLabels.point && view.itemLabels.example, move);
    assert.ok(mp.wordsIn(mp.MOVE_INFO[move].title) <= 6, move + " title");
    names[move] = view.title;
  }
  assert.deepStrictEqual(names, { point: "Make a clear point", because: "Give a real reason", other_side: "Answer the other side", limit: "Say when it is not true", weigh: "Say which matters more", what_follows: "End with what follows" });
  assert.strictEqual(mp.MOVE_INFO.other_side.itemLabels.example, "Their view");
  assert.strictEqual(mp.MOVE_INFO.point.itemLabels.point, "Topic");
  assert.strictEqual(mp.MOVE_INFO.point.topicOnly, true);
});

test("every move's lines for the pages are short: an instruction line is at most 10 words, a coach line one short sentence", () => {
  for (const move of mp.PRACTICE_MOVES) {
    const info = mp.MOVE_INFO[move];
    for (const [name, line] of Object.entries(info.lines)) {
      assert.ok(mp.wordsIn(line) <= mp.MAX_LINE_WORDS, move + "." + name + ": " + line);
      assert.strictEqual(mp.sentencesIn(line), 1, move + "." + name);
    }
    for (const line of Object.values(info.optionLines)) assert.strictEqual(mp.lineProblem(line, mp.MAX_LINE_WORDS), "", line);
    for (const question of info.questions) assert.strictEqual(require("../think-questions").questionProblem(question), "", question);
    assert.ok(info.title && info.frame && info.shape);
    // The words on the page for my own text: short labels, and what the empty Finish it gap says.
    assert.deepStrictEqual(Object.keys(info.labels).sort(), ["box", "before", "check", "fill", "weak", "write"].sort(), move);
    for (const [name, label] of Object.entries(info.labels)) assert.ok(mp.wordsIn(label) <= (name === "fill" ? 5 : 4), move + ".labels." + name + ": " + label);
  }
  assert.ok(mp.wordsIn(mp.EASIER_LINE) <= mp.MAX_LINE_WORDS);
  assert.strictEqual(mp.lineProblem(mp.OFFER_LINE, mp.MAX_COACH_LINE_WORDS), "");
  assert.strictEqual(mp.AFTER_LINE, "You practised this move. Now fix your sentence on the left.", "the manager's words, two short sentences");
  assert.ok(mp.wordsIn(mp.AFTER_LINE) <= mp.MAX_COACH_LINE_WORDS);
  assert.strictEqual(mp.END_MESSAGE, "Good practice. One more round tomorrow.");
});

// 24 Oct, the owner: "Finish the chain: what happens next?" did not say how far to go, and the judge then asked what my
// right next step meant "for the town or the business". Each writing step asks for ONE new step, and says so.
test("the chain's words ask for one new step, never 'what happens next', and never why an everyday link happens", () => {
  const info = mp.MOVE_INFO.chain;
  assert.strictEqual(info.lines.finish, "Finish it: say one thing that happens because of this.");
  assert.strictEqual(info.lines.write, "Write one thing that happens because of this.");
  assert.strictEqual(info.lines.fix, "Rewrite your step: one exact result of the step before.");
  assert.strictEqual(info.labels.fill, "what happens because of it");
  assert.strictEqual(info.shape, "First step. So … (one new result)", "the examples show one step, so the shape does too");
  assert.doesNotMatch(JSON.stringify(info), /what happens next|A, so B, so C/i);
  for (const content of [CONTENT, B2_CONTENT]) {
    for (const question of [...info.questions, ...content.moves.chain.hints]) assert.doesNotMatch(question, /^Why\b|after that|next one/, question);
  }
});

test("a move whose judge needs a reason asks for it in every writing line, and See it says so too", () => {
  for (const move of ["weigh", "other_side"]) {
    for (const step of mp.WRITING_STEPS) assert.match(mp.MOVE_INFO[move].lines[step], /why|reason/, move + "." + step);
  }
  assert.strictEqual(mp.MOVE_INFO.weigh.lines.see, "A good decision chooses one side and says why.", "the reason is not only 'Stronger'");
  assert.doesNotMatch(mp.MOVE_INFO.weigh.lines.stronger, /reason/);
  // A "Write it" line says what to write, not only "yourself".
  for (const move of mp.PRACTICE_MOVES) assert.doesNotMatch(mp.MOVE_INFO[move].lines.write, /^Write (the|your) \w+ yourself\.$/, move);
});

test("the view carries the labels, what to pick in a Spot it item, and how many tries the item had", () => {
  const set = makeSet();
  const view = mp.runView(set, mp.seen(mp.emptyRun()));
  assert.strictEqual(view.labels, mp.MOVE_INFO.so_what.labels);
  assert.strictEqual(view.choose, "Which comment says what the example shows?");
  assert.strictEqual(view.tries, 0);
  const finish = mp.runView(set, play(set, [true]).run);
  assert.strictEqual(finish.choose, "", "a writing item has nothing to pick");
  const easier = mp.runView(set, play(set, [true, false, false]).run);
  assert.strictEqual(easier.choose, "Which comment says what the example shows?", "the easier item says what to pick");
  assert.strictEqual(easier.prompt, mp.EASIER_LINE);
  assert.strictEqual(mp.runView(set, mp.emptyRun()).choose, "");
});

test("a broken content file is described in full: every problem is listed", () => {
  const broken = copy(CONTENT);
  broken.moves.so_what.see = [broken.moves.so_what.see[0]]; // only one example
  broken.moves.so_what.spot[0].options.pop(); // 2 options
  broken.moves.picture.write[0].point = "I told them about my sport at school every day.";
  broken.moves.chain.hints[0] = "Tell me what happens next.";
  broken.moves.chain.finish = broken.moves.chain.finish.slice(0, 3);
  broken.moves.picture.finish[1].topic = broken.moves.picture.finish[0].topic;
  delete broken.moves.chain.write;
  const problems = mp.movePracticeProblems(broken, curriculum).join("\n");
  assert.match(problems, /so_what\.see needs at least 2/);
  assert.match(problems, /so_what\.spot\[0\]: it needs exactly 3 options/);
  assert.match(problems, /picture\.write\[0\]: uses the task topic "sport at school"/);
  assert.match(problems, /chain\.hints\[0\]: not an open question|chain\.hints\[0\]: not exactly one question/);
  assert.match(problems, /chain\.finish needs at least 4/);
  assert.match(problems, /picture\.finish\[1\]: the topic .* is used twice/);
  assert.match(problems, /chain\.write needs at least 4/);
  assert.deepStrictEqual(mp.movePracticeProblems({ level: "B2", moves: {} }, curriculum).slice(0, 1), ['level is "B2", expected "C1"']);
  assert.deepStrictEqual(mp.movePracticeProblems(null, curriculum), ["the file has no moves"]);
  const error = new mp.MovePracticeError(["one", "two"]);
  assert.match(error.message, /The practice files have problems:\n- one\n- two/);
});

test("C1 and B2 have practice content; a level without a file has none", () => {
  const levels = loadLevels();
  for (const level of ["C1", "B2"]) {
    const content = mp.loadMovePractice(levels[level].curriculum);
    assert.ok(content && content.level === level, level);
    const all = ["because", "chain", "other_side", "picture", "point", "so_what", "weigh", "what_follows"];
    assert.deepStrictEqual(Object.keys(content.moves).sort(), level === "C1" ? [...all, "limit"].sort() : all, level);
  }
  assert.strictEqual(mp.loadMovePractice({ level: "A2", skills: [] }), null, "no file, no practice (the page says so calmly)");
});

// ---- The offer ----

test("practice is offered on a stuck point of one of the nine moves, once", () => {
  assert.strictEqual(mp.shouldOffer({ move: "so_what", stuck: true }), true);
  assert.strictEqual(mp.shouldOffer({ move: "picture", stuck: true, practice: {} }), true);
  assert.strictEqual(mp.shouldOffer({ move: "chain", stuck: true, practice: { kept: false } }), true);
  for (const move of ["point", "because", "other_side", "limit", "weigh", "what_follows"]) assert.strictEqual(mp.shouldOffer({ move, stuck: true }), true, move);
  assert.strictEqual(mp.shouldOffer({ move: "so_what", stuck: false }), false, "not stuck yet");
  assert.strictEqual(mp.shouldOffer({ move: "no_such_move", stuck: true }), false, "a move without practice");
  assert.strictEqual(mp.shouldOffer({ move: "", stuck: true }), false);
  assert.strictEqual(mp.shouldOffer({ move: "so_what", stuck: true, practice: { kept: true } }), false, "I said Keep trying the task");
  assert.strictEqual(mp.shouldOffer({ move: "so_what", stuck: true, practice: { setId: 7 } }), false, "a practice was started for it");
});

// ---- "Made for you" ----

// A try of a skill with these item verdicts: { id: "not_yet" } (every other item is met).
function tryOf(skillId, taskId, notYet = [], extra = {}) {
  const skill = curriculum.skills.find((s) => s.id === skillId);
  const verdicts = [...skill.checklist.map((i) => i.id), "accuracy"].map((id) => ({ id, verdict: notYet.includes(id) ? "not_yet" : "met", evidence: "x", reason: "x" }));
  return { taskId, skillId, topic: "t", text: "x", passed: false, result: { verdicts }, date: "2026-10-20T10:00:00.000Z", ...extra };
}

test("Made for you: the move whose item stopped the most tries on its skill, counted from the saved checks", () => {
  const attempts = [
    tryOf("c1-example-comment", "a", ["comment"]),
    tryOf("c1-example-comment", "b", ["comment", "specific-example"]),
    tryOf("c1-example-comment", "c", ["comment"]),
    tryOf("c1-example-comment", "d", ["specific-example"]),
    tryOf("c1-cause-chain", "e", ["logical"]),
    tryOf("c1-cause-chain", "f", []),
  ];
  const rows = mp.stoppedRows(curriculum, attempts);
  const comment = rows.find((r) => r.itemId === "comment");
  assert.deepStrictEqual({ move: comment.move, stopped: comment.stopped, of: comment.of }, { move: "so_what", stopped: 3, of: 4 });
  const example = rows.find((r) => r.itemId === "specific-example");
  assert.deepStrictEqual({ move: example.move, stopped: example.stopped, of: example.of }, { move: "picture", stopped: 2, of: 4 });
  const made = mp.madeForYou(curriculum, attempts);
  assert.deepStrictEqual(made, { move: "so_what", skillId: "c1-example-comment", itemId: "comment", itemName: "Say what it proves, and why", stopped: 3, of: 4, line: "This point stopped 3 of your 4 tries on this skill." });
});

test("Made for you needs at least 2 stopped tries, and ignores a placement pass and a try with no check", () => {
  assert.strictEqual(mp.madeForYou(curriculum, []), null);
  const one = [tryOf("c1-example-comment", "a", ["comment"]), tryOf("c1-example-comment", "b", [])];
  assert.strictEqual(mp.madeForYou(curriculum, one), null, "1 stopped try is not enough");
  const placement = { ...tryOf("c1-example-comment", "p", ["comment"]), passed: true, result: { placement: true, verdicts: [{ id: "comment", verdict: "not_yet" }] } };
  const none = { taskId: "n", skillId: "c1-example-comment", topic: "t", text: "x", passed: false, result: null, date: "2026-10-20T10:00:00.000Z" };
  assert.strictEqual(mp.madeForYou(curriculum, [...one, placement, none]), null);
  const two = [...one, tryOf("c1-example-comment", "c", ["comment"])];
  assert.strictEqual(mp.madeForYou(curriculum, two).stopped, 2);
  assert.strictEqual(mp.madeForYou(curriculum, two).of, 3);
});

test("Made for you: a tie goes to the higher share of tries, then the order of the moves", () => {
  const tie = [
    tryOf("c1-example-comment", "a", ["comment", "specific-example"]),
    tryOf("c1-example-comment", "b", ["comment", "specific-example"]),
    tryOf("c1-example-comment", "c", []),
  ];
  assert.strictEqual(mp.madeForYou(curriculum, tie).move, "so_what", "so_what comes first in the order of the moves");
  // The chain move wins when its item stopped more tries.
  const chain = [...tie, tryOf("c1-cause-chain", "d", ["chain"]), tryOf("c1-cause-chain", "e", ["chain"]), tryOf("c1-cause-chain", "f", ["chain"])];
  assert.strictEqual(mp.madeForYou(curriculum, chain).move, "chain");
});

test("the item a practice is about when it does not start from a point: the best row, else the move's default item", () => {
  const attempts = [tryOf("c1-example-comment", "a", ["specific-example"]), tryOf("c1-example-comment", "b", [])];
  assert.deepStrictEqual(mp.itemForMove(curriculum, attempts, "picture"), { skillId: "c1-example-comment", itemId: "specific-example" });
  assert.deepStrictEqual(mp.itemForMove(curriculum, [], "chain"), { skillId: "c1-cause-chain", itemId: "logical" });
  assert.deepStrictEqual(mp.itemForMove(curriculum, [], "so_what"), { skillId: "c1-example-comment", itemId: "comment" });
});

test("a move is Practising once a set was started, and Ready once a run reached 3 right", () => {
  const none = Object.fromEntries(mp.PRACTICE_MOVES.map((move) => [move, null]));
  assert.deepStrictEqual(mp.moveStatuses([]), none);
  assert.deepStrictEqual(mp.moveStatuses([{ move: "picture", status: "started" }, { move: "chain", status: "ended" }]), { ...none, picture: "practising", chain: "practising" });
  assert.deepStrictEqual(mp.moveStatuses([{ move: "chain", status: "ended" }, { move: "chain", status: "ready" }, { move: "so_what", status: "started" }]), { ...none, so_what: "practising", chain: "ready" });
  assert.deepStrictEqual(mp.moveStatuses([{ move: "weigh", status: "ready" }, { move: "other_side", status: "started" }]), { ...none, weigh: "ready", other_side: "practising" });
});

// ---- The run ----

// A set with n items in each pool (the Spot it options are in a fixed order: the right one is first).
function makeSet({ spot = 4, finish = 4, fix = 2, write = 4, move = "so_what" } = {}) {
  const options = () => [{ text: "right", kind: "move" }, { text: "again", kind: "repeat" }, { text: "vague", kind: "general" }];
  const list = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  return {
    move,
    source: "fixed",
    see: { examples: ["One. **Two.**", "Three. **Four.**", "Five. **Six.**"], pair: null },
    spot: list(spot, (i) => ({ point: "spot " + i, example: "", options: options() })),
    finish: list(finish, (i) => ({ point: "finish " + i, example: "" })),
    fix: list(fix, (i) => ({ example: "ex " + i, sentence: "my sentence " + i })),
    write: list(write, (i) => ({ point: "write " + i, example: "" })),
  };
}
// Plays answers (true = right) on a set; returns the run and the list of what was shown.
function play(set, answers) {
  let run = mp.seen(mp.emptyRun());
  const shown = [];
  for (const correct of answers) {
    const cur = mp.currentOf(set, run);
    assert.ok(cur, "an item to answer");
    shown.push((cur.easier ? "easier " : "") + cur.kind + cur.index);
    run = mp.answerItem(set, run, correct);
  }
  return { run, shown };
}

test("a run: See it, Spot it, then 3 right in the writing steps makes me Ready", () => {
  const set = makeSet();
  let run = mp.emptyRun();
  assert.strictEqual(run.step, "see");
  assert.strictEqual(mp.currentOf(set, run), null, "See it only shows");
  const { run: end, shown } = play(set, [true, true, true, true]); // spot (any answer), finish, fix, write
  assert.deepStrictEqual(shown, ["spot0", "finish0", "fix0", "write0"]);
  assert.deepStrictEqual({ step: end.step, items: end.items, rights: end.rights, ended: end.ended, ready: end.ready }, { step: "done", items: 4, rights: 3, ended: true, ready: true });
  assert.strictEqual(mp.setStatus(end), "ready");
  assert.strictEqual(mp.runView(set, end).message, mp.READY_MESSAGE);
});

test("Spot it never counts: a wrong choice goes on to Finish it", () => {
  const set = makeSet();
  const { run } = play(set, [false]);
  assert.strictEqual(run.step, "finish");
  assert.strictEqual(run.rights, 0);
  assert.strictEqual(run.items, 1);
});

test("a wrong answer keeps the same item for another try; a right one ends the step", () => {
  const set = makeSet();
  const { run, shown } = play(set, [true, false, true]);
  assert.deepStrictEqual(shown, ["spot0", "finish0", "finish0"], "the same item stays, with the judge's line and question to use");
  assert.deepStrictEqual({ step: run.step, rights: run.rights, wrong: run.wrong, items: run.items }, { step: "fix", rights: 1, wrong: 0, items: 3 });
  const retry = play(set, [true, false]).run;
  assert.strictEqual(mp.runView(set, retry).tries, 1, "the page can tell it is a second try at the same item");
  assert.strictEqual(mp.runView(set, run).tries, 0);
});

test("2 wrong answers in a row on an item: it is given up, one easier Spot it item, then the step again with its next item", () => {
  const set = makeSet();
  const { run, shown } = play(set, [true, false, false, true, true]);
  assert.deepStrictEqual(shown, ["spot0", "finish0", "finish0", "easier spot1", "finish1"]);
  assert.deepStrictEqual({ step: run.step, rights: run.rights, round: run.round }, { step: "fix", rights: 1, round: 1 }, "the next step starts a new round");
  // After 2 more wrong answers the step ends, not right; no second easier item.
  const again = play(set, [true, false, false, true, false, false]);
  assert.deepStrictEqual(again.shown, ["spot0", "finish0", "finish0", "easier spot1", "finish1", "finish1"]);
  assert.deepStrictEqual({ step: again.run.step, rights: again.run.rights, round: again.run.round }, { step: "fix", rights: 0, round: 1 });
  // A right answer after one wrong answer in the second round still counts.
  const late = play(set, [true, false, false, true, false, true]);
  assert.deepStrictEqual({ step: late.run.step, rights: late.run.rights }, { step: "fix", rights: 1 });
});

test("the easier item is a Spot it item and the page says so; its answer never counts", () => {
  const set = makeSet();
  const { run } = play(set, [true, false, false]);
  assert.strictEqual(run.easier, true);
  const view = mp.runView(set, run);
  assert.strictEqual(view.easier, true);
  assert.strictEqual(view.prompt, mp.EASIER_LINE);
  assert.strictEqual(view.step, "finish", "the bar stays on the step");
  assert.deepStrictEqual(Object.keys(view.item), ["point", "example", "options"]);
  const after = mp.answerItem(set, run, true); // even a right easier answer is not a right step
  assert.strictEqual(after.rights, 0);
  assert.strictEqual(after.easier, false);
  assert.strictEqual(after.round, 2);
  const next = mp.currentOf(set, after);
  assert.deepStrictEqual([next.kind, next.index, next.easier], ["finish", 1, false], "then the step again, with its next item");
  const view2 = mp.runView(set, after);
  assert.strictEqual(view2.easier, false);
  assert.strictEqual(view2.prompt, "Finish the comment: say what it shows.");
});

test("a step with no second item ends after the easier item; so does a step with no easier item left", () => {
  const one = makeSet({ finish: 1 });
  const { run } = play(one, [true, false, false, true]);
  assert.strictEqual(run.step, "fix", "finish had only one item: after the easier item the step is over");
  const none = makeSet({ spot: 1 });
  const { run: noEasier } = play(none, [true, false, false]);
  assert.deepStrictEqual([noEasier.step, noEasier.easier, noEasier.rights], ["fix", false, 0], "no easier item to give: the step ends");
});

test("a run that ends without 3 right says 'Good practice. One more round tomorrow.'", () => {
  const set = makeSet();
  // finish right, fix wrong x2 -> easier -> wrong x2, write right: 2 right.
  const { run } = play(set, [true, true, false, false, true, false, false, true]);
  assert.strictEqual(run.ended, true);
  assert.strictEqual(run.rights, 2);
  assert.strictEqual(run.ready, false);
  assert.strictEqual(mp.setStatus(run), "ended");
  assert.strictEqual(mp.runView(set, run).message, "Good practice. One more round tomorrow.");
});

test("a run has at most 12 items: it ends when the 12th is answered", () => {
  const set = makeSet();
  const answers = Array(11).fill(false);
  const { run: eleven } = play(set, answers);
  assert.strictEqual(eleven.items, 11);
  assert.strictEqual(eleven.ended, false);
  const { run } = play(set, [...answers, false]);
  assert.deepStrictEqual({ items: run.items, ended: run.ended, ready: run.ready, step: run.step }, { items: 12, ended: true, ready: false, step: "done" });
  assert.throws(() => mp.answerItem(set, run, true), /no item to answer/);
});

test("every possible run ends, never goes over 12 items, and is Ready only with enough right answers", () => {
  for (const sizes of [{}, { fix: 1 }, { fix: 0 }, { finish: 1, write: 1 }, { spot: 1 }, { fix: 0, write: 0 }]) {
    const set = makeSet(sizes);
    const seen = new Set();
    const walk = (run, depth) => {
      assert.ok(run.items <= mp.MAX_ITEMS_PER_RUN, "items " + run.items);
      if (run.ended) {
        assert.strictEqual(run.step, "done");
        assert.strictEqual(run.ready, mp.neededRights(set) > 0 && run.rights >= mp.neededRights(set), JSON.stringify(sizes));
        return;
      }
      assert.ok(depth < 40, "a run that never ends: " + JSON.stringify(sizes));
      const key = JSON.stringify(run);
      if (seen.has(key)) return;
      seen.add(key);
      for (const correct of [true, false]) walk(mp.answerItem(set, run, correct), depth + 1);
    };
    walk(mp.seen(mp.emptyRun()), 0);
  }
});

test("Fix yours uses my own sentences and comes round again; with none, the step is skipped and 2 right is Ready", () => {
  const set = makeSet({ fix: 1 });
  const { shown } = play(set, [true, true, false, true]);
  assert.deepStrictEqual(shown, ["spot0", "finish0", "fix0", "fix0"], "the same sentence once more");
  const round = play(set, [true, true, false, false, true, true]);
  assert.deepStrictEqual(round.shown, ["spot0", "finish0", "fix0", "fix0", "easier spot1", "fix0"], "with one sentence, the step again is the same sentence");
  const without = makeSet({ fix: 0 });
  assert.strictEqual(mp.neededRights(without), 2);
  const { run, shown: skipped } = play(without, [true, true, true]);
  assert.deepStrictEqual(skipped, ["spot0", "finish0", "write0"]);
  assert.deepStrictEqual({ rights: run.rights, ready: run.ready }, { rights: 2, ready: true });
});

test("the run is rebuilt from the answers: replay() gives the same run as playing them", () => {
  const set = makeSet();
  const answers = [true, false, false, true, true, false, true, true];
  const { run } = play(set, answers);
  assert.deepStrictEqual(mp.replay(set, answers.map((correct) => ({ correct }))), run);
  assert.deepStrictEqual(mp.replay(set, []), mp.seen(mp.emptyRun()));
});

test("the view has no answers in it, one instruction line of at most 10 words, and the five steps for the bar", () => {
  const set = makeSet();
  let run = mp.emptyRun();
  const see = mp.runView(set, run);
  assert.strictEqual(see.step, "see");
  assert.strictEqual(see.count, "Step 1 of 5");
  assert.strictEqual(see.see.examples.length, 2, "two examples are shown");
  assert.strictEqual(see.see.shape, "This shows that …");
  assert.strictEqual(see.see.stronger, "Stronger: add why, with ‘because’.");
  assert.strictEqual(see.item, null);
  assert.deepStrictEqual(see.bar.map((s) => s.state), ["now", "later", "later", "later", "later"]);
  run = mp.seen(run);
  const spot = mp.runView(set, run);
  assert.strictEqual(spot.stepName, "Spot it");
  assert.deepStrictEqual(spot.item.options, ["right", "again", "vague"]);
  assert.ok(!JSON.stringify(spot).includes('"kind"'), "nothing says which option is right");
  assert.ok(!JSON.stringify(spot.item).includes("repeat") && !JSON.stringify(spot.item).includes("general"), "the item has no answer in it");
  assert.deepStrictEqual(spot.bar.map((s) => s.state), ["done", "now", "later", "later", "later"]);
  for (const step of ["spot", "finish", "fix", "write"]) {
    const view = mp.runView(set, { ...run, step });
    assert.ok(mp.wordsIn(view.prompt) <= 10, step + ": " + view.prompt);
  }
  const finish = mp.runView(set, play(set, [true]).run);
  assert.deepStrictEqual(finish.item, { point: "finish 0", example: "", frame: "This shows that" });
  const fix = mp.runView(set, play(set, [true, true]).run);
  assert.deepStrictEqual(fix.item, { example: "ex 0", sentence: "my sentence 0", hints: [] });
  const picture = mp.runView(makeSet({ move: "picture" }), play(makeSet({ move: "picture" }), [true]).run);
  assert.strictEqual(picture.item.frame, "For example,");
  assert.strictEqual(mp.runView(set, play(set, [true, true, true, true]).run).bar.every((s) => s.state === "done"), true);
});

test("a Spot it choice is checked by code: the right option, the wrong ones with one plain line why", () => {
  const item = makeSet().spot[0];
  assert.deepStrictEqual(mp.spotResult(item, 0, "so_what"), { correct: true, rightIndex: 0, kind: "move", line: "It says what this moment shows." });
  assert.deepStrictEqual(mp.spotResult(item, 1, "so_what"), { correct: false, rightIndex: 0, kind: "repeat", line: "That says the point again." });
  assert.strictEqual(mp.spotResult(item, 2, "so_what").line, "That is too general: it fits any example.");
  assert.strictEqual(mp.spotResult(item, 5, "so_what"), null);
  assert.strictEqual(mp.spotResult(item, 1, "chain").line, "That says the same thing again.");
  assert.strictEqual(mp.spotResult(item, 0, "picture").line, "You can picture it.");
});
