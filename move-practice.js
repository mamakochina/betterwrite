// Practice for the thinking moves (the Practice page and the coach's step-down, 2026-10-23).
// When I am stuck on a point of my own writing, the coach stops pushing the same task and offers a short
// practice of the move behind that point: five small steps from easy to hard, then back to the task.
// This file is the RULES, pure code (no database, no AI, no web page), so every rule has a test:
//   - which point may get the offer (stuck, one of the nine moves, once per point),
//   - "Made for you": the move that stopped most of my tries on its skill (counted from my tries),
//   - the five steps and when I am Ready (3 right in the three writing steps),
//   - the text limits every practice text must follow (the owner, 23 Oct: simple, little text),
//     checked on the fixed content (move-practice/<level>.json) and on every item the AI writes.
// The AI writes and judges content (move-practice-set.js, move-practice-judge.js); code decides when to
// offer practice, the order of the items and when I am ready. Practice never counts as a pass and never
// changes progress, the ledger or the word bank (golden rule 1).
const fs = require("node:fs");
const path = require("node:path");
const { isIdeaItem } = require("./ladder");
const { questionProblem } = require("./think-questions");

// The moves that have practice (reasoning.js names all nine). The first three were built first (23 Oct); the other
// six came after, in the order of a point: say what you think, give a reason, answer the other side, say when it
// stops being true, weigh two sides, end with what follows. Ties in "Made for you" go in this order.
const PRACTICE_MOVES = ["so_what", "picture", "chain", "point", "because", "other_side", "limit", "weigh", "what_follows"];

// The five steps. See it only shows; Spot it is a choice checked by code; the three writing steps are
// judged by the practice judge.
const STEPS = ["see", "spot", "finish", "fix", "write"];
const STEP_NAMES = { see: "See it", spot: "Spot it", finish: "Finish it", fix: "Fix yours", write: "Write it" };
const WRITING_STEPS = ["finish", "fix", "write"];

// The run (one go through the steps). Numbers are constants, like every rule in the app.
// A writing step has up to 2 items: the first, and (after an easier item) a second one. A not-yet answer
// keeps the same item on screen, so the judge's line and question can be used to try again; a right
// answer ends the step.
const ITEMS_PER_ROUND = 2;
const WRONG_BEFORE_EASIER = 2; // 2 wrong answers in a row on a step: one easier item, then the step again
const READY_RIGHT = 3; // Ready = this many right answers, one in each writing step
const MAX_ITEMS_PER_RUN = 12; // every answer I give counts (spot, easier, and each try at a writing item): the cost guard
const MIN_STOPPED = 2; // "Made for you" only when a point stopped at least this many of my tries
const SPOT_ITEMS = 4; // the Spot it item, and up to 3 easier ones
const END_MESSAGE = "Good practice. One more round tomorrow.";
const READY_MESSAGE = "Ready! You did this move on your own.";

// Text limits (the owner, 23 Oct): an example is at most 2 short sentences and 20 words, the bold part
// of it at most 8 words, one instruction line at most 10 words, a choice at most 10 words, and a coach
// line is one short sentence. A point and an example given together are at most 20 words.
const MAX_EXAMPLE_WORDS = 20;
const MAX_EXAMPLE_SENTENCES = 2;
const MAX_BOLD_WORDS = 8;
const MAX_LINE_WORDS = 10;
const MAX_OPTION_WORDS = 10;
const MAX_COACH_LINE_WORDS = 15; // the judge's line: what the prompt asks for
// What code accepts from the judge. The prompt still asks for 15, but a warm line that quotes the learner's words runs
// longer: in the live log of 24-25 Oct almost every right-answer line had 16 to 22 words, so it cost a second call and,
// when the retry was long too, the warm line was replaced by a plain code line.
const MAX_JUDGE_LINE_WORDS = 22;
const MAX_OWN_SENTENCE_WORDS = 24; // my own sentence in "You wrote" and "Fix yours": a longer one is left out
const MAX_OWN_CONTEXT_WORDS = 50; // the sentence before it (my example, shown above "Fix yours" and given to the judge)

// What each move is called, and the words the pages show for it. The page names are plain B1 words.
// frame = the start of the sentence in Finish it. shape = the line under the See it examples.
// labels = the words on the page for my own text: the sentence before mine, my weak sentence, the box for
// the new one, the Write it box, the Check button and what the empty Finish it gap says.
const MOVE_INFO = {
  so_what: {
    title: "Say what your example proves",
    frame: "This shows that",
    shape: "This shows that …",
    labels: { before: "Your example", weak: "Your comment", box: "Your new comment", write: "Your comment", check: "Check my comment", fill: "what it shows" },
    lines: {
      see: "A good comment says what the example shows.",
      stronger: "Stronger: add why, with ‘because’.",
      spot: "Which comment says what the example shows?",
      finish: "Finish the comment: say what it shows.",
      fix: "Rewrite your comment: say what the example shows.",
      write: "Write the comment: say what the example shows.",
    },
    optionLines: { move: "It says what this moment shows.", repeat: "That says the point again.", general: "That is too general: it fits any example." },
    questions: ["What does your example show that your point does not?", "What changed for the person in your example?"],
  },
  picture: {
    title: "Give a specific example",
    frame: "For example,",
    shape: "For example, … (who, where, what)",
    labels: { before: "Your point", weak: "Your example", box: "Your new example", write: "Your example", check: "Check my example", fill: "who, where, what happened" },
    lines: {
      see: "A good example is one you can picture.",
      stronger: "Stronger: say who, where and what happened.",
      spot: "Which example can you picture?",
      finish: "Finish it with a specific example.",
      fix: "Rewrite your example so we can picture it.",
      write: "Write a specific example yourself.",
    },
    optionLines: { move: "You can picture it.", repeat: "That says the point again.", general: "That is too general: nobody can picture it." },
    questions: ["Who exactly is in your example?", "Where does it happen?"],
  },
  // Every writing step asks for ONE new step, and the words say so (24 Oct, the owner: "What happens next?" did not
  // say how far to go, and the judge then asked for the town's or the business's result too). The given sentence is
  // the first step of a chain, not a point.
  chain: {
    title: "Each step leads to the next",
    frame: "As a result,",
    shape: "First step. So … (one new result)",
    itemLabels: { point: "First step" },
    labels: { before: "The step before", weak: "Your step", box: "Your new step", write: "Your step", check: "Check my step", fill: "what happens because of it" },
    lines: {
      see: "Each step leads to a new result.",
      stronger: "Stronger: name the exact result.",
      spot: "Which step follows from the first?",
      finish: "Finish it: say one thing that happens because of this.",
      fix: "Rewrite your step: one exact result of the step before.",
      write: "Write one thing that happens because of this.",
    },
    optionLines: { move: "It is a new result that follows.", repeat: "That says the same thing again.", general: "That is too general: it names no result." },
    questions: ["What changes because of the step before?", "Who does something different because of it?"],
  },
  // The six moves added after the first three (23 Oct). itemLabels = the words above the given point and example in
  // Spot it, Finish it and Write it (a move that does not set one uses "Point" and "Example").
  point: {
    title: "Make a clear point",
    frame: "I think that",
    shape: "Topic: … Point: what you think about it.",
    itemLabels: { point: "Topic" },
    topicOnly: true, // the given "point" is only a topic, not a sentence: nothing is "the point said again"
    labels: { before: "The sentence before", weak: "Your sentence", box: "Your new sentence", write: "Your sentence", check: "Check my sentence", fill: "what you think" },
    lines: {
      see: "A good point is one someone could disagree with.",
      stronger: "Stronger: say what you think, not only the topic.",
      spot: "Which sentence makes a clear point?",
      finish: "Finish it: say what you think.",
      fix: "Rewrite your sentence so it makes a clear point.",
      write: "Write one sentence that makes a clear point.",
    },
    optionLines: { move: "It makes a point someone could disagree with.", repeat: "That only names the topic: it makes no point.", general: "That is only a fact: nobody could disagree." },
    questions: ["What do you really think about it?", "Who might disagree with you?"],
  },
  because: {
    title: "Give a real reason",
    frame: "The reason is that",
    shape: "Point. The reason is that … (what happens).",
    itemLabels: { point: "Your point" },
    labels: { before: "Your point", weak: "Your reason", box: "Your new reason", write: "Your reason", check: "Check my reason", fill: "why it is true" },
    lines: {
      see: "A good reason says why the point is true.",
      stronger: "Stronger: say what happens, not only that it is good.",
      spot: "Which reason really explains the point?",
      finish: "Finish it: say why the point is true.",
      fix: "Rewrite your reason so it explains why.",
      write: "Write the reason: say why the point is true.",
    },
    optionLines: { move: "It explains why, with something new.", repeat: "That says the point again in other words.", general: "That is empty: it explains nothing." },
    questions: ["Why is your point true?", "What happens that shows it is true?"],
  },
  other_side: {
    title: "Answer the other side",
    frame: "But",
    shape: "Some say …, but … (a reason).",
    itemLabels: { point: "Your view", example: "Their view" },
    labels: { before: "The other side", weak: "Your answer", box: "Your new answer", write: "Your answer", check: "Check my answer", fill: "your answer, with a reason" },
    lines: {
      see: "A good answer gives a reason, not only a no.",
      stronger: "Stronger: say why your view is still better.",
      spot: "Which answer gives a real reason?",
      finish: "Finish it: answer them with a reason.",
      fix: "Rewrite your answer: give a reason.",
      write: "Write your answer to them, with a reason.",
    },
    optionLines: { move: "It answers them with a reason.", repeat: "That says your view again: it does not answer them.", general: "That only says they are wrong: no reason." },
    questions: ["What is their best reason?", "Why is your view still stronger?"],
  },
  limit: {
    title: "Say when it is not true",
    frame: "This is only true when",
    shape: "…, but only when … (a condition).",
    itemLabels: { point: "Your idea" },
    labels: { before: "Your idea", weak: "Your limit", box: "Your new limit", write: "Your limit", check: "Check my limit", fill: "when it is true" },
    lines: {
      see: "A good limit says when the idea stops working.",
      stronger: "Stronger: name the exact condition, not ‘sometimes’.",
      spot: "Which sentence names a real limit?",
      finish: "Finish it: say when it is true.",
      fix: "Rewrite your limit: name the exact condition.",
      write: "Write the limit: say when the idea stops working.",
    },
    optionLines: { move: "It names a real condition.", repeat: "That says why it works: it names no limit.", general: "That is vague: it names no condition." },
    questions: ["When would your idea not be true?", "What would it need to work?"],
  },
  weigh: {
    title: "Say which matters more",
    frame: "Overall,",
    shape: "A is good, but B matters more, because …",
    itemLabels: { point: "The two sides" },
    labels: { before: "The two sides", weak: "Your decision", box: "Your new decision", write: "Your decision", check: "Check my decision", fill: "which matters more, and why" },
    // A short reason is part of the move (the judge and both checklist items need it), so every line asks for it: it
    // is not only "Stronger" (24 Oct).
    lines: {
      see: "A good decision chooses one side and says why.",
      stronger: "Stronger: say why the other side matters less.",
      spot: "Which sentence makes a clear decision?",
      finish: "Finish it: say which matters more, and why.",
      fix: "Rewrite your decision: choose one side, and say why.",
      write: "Write your decision, with a short reason.",
    },
    optionLines: { move: "It chooses a side and says why.", repeat: "That only repeats the two sides: no choice.", general: "That makes no decision: it only says it depends." },
    questions: ["Which side would matter more to you?", "Why is that side stronger?"],
  },
  what_follows: {
    title: "End with what follows",
    frame: "This means that",
    shape: "Point, reason. This means that …",
    itemLabels: { point: "Your point", example: "Your reason" },
    labels: { before: "The sentence before", weak: "Your ending", box: "Your new ending", write: "Your ending", check: "Check my ending", fill: "what follows" },
    lines: {
      see: "A good ending says what follows from your points.",
      stronger: "Stronger: say what should happen next.",
      spot: "Which ending says what follows?",
      finish: "Finish it: say what follows.",
      fix: "Rewrite your ending: say what follows.",
      write: "Write the ending: say what follows.",
    },
    optionLines: { move: "It says what follows from the point.", repeat: "That says the point again: nothing new follows.", general: "That is too general: nothing exact follows." },
    questions: ["What should happen next because of this?", "Who needs to act, and how?"],
  },
};
const DEFAULT_ITEM_LABELS = { point: "Point", example: "Example" };
const EASIER_LINE = "Try an easier one first.";
const OFFER_LINE = "This move is new for you, so let’s practise it for 5 minutes.";
const AFTER_LINE = "You practised this move. Now fix your sentence on the left.";

// The checklist item a practice of each move is about when it does not start from a point and nothing has
// stopped me yet: the item that trains the move the most on each ladder. Every item is checked against the
// curriculum by test/move-practice-offer.test.js (it must exist and train the move).
const DEFAULT_ITEMS = {
  C1: {
    so_what: { skillId: "c1-example-comment", itemId: "comment" },
    picture: { skillId: "c1-example-comment", itemId: "specific-example" },
    chain: { skillId: "c1-cause-chain", itemId: "logical" },
    // The first skill of the ladder with an item that fits the move's shape (the shape of each move is in MOVE_INFO).
    point: { skillId: "c1-hedging", itemId: "claim" },
    because: { skillId: "c1-controlling-idea", itemId: "development" }, // its "unity" item is about staying on topic, not about a reason
    other_side: { skillId: "c1-counterargument", itemId: "rebuttal" }, // "concedes" and "contrast" are about saying their side, not answering it
    limit: { skillId: "c1-problem-solution", itemId: "evaluation" },
    weigh: { skillId: "c1-weigh-and-judge", itemId: "comparison" },
    what_follows: { skillId: "c1-developed-argument", itemId: "conclusion" },
  },
  B2: {
    so_what: { skillId: "b2-example", itemId: "shows" },
    picture: { skillId: "b2-example", itemId: "specific-example" },
    chain: { skillId: "b2-cause-result", itemId: "cause-result" },
    point: { skillId: "b2-opinion-reason", itemId: "opinion" },
    because: { skillId: "b2-opinion-reason", itemId: "reason" },
    other_side: { skillId: "b2-other-view", itemId: "answer" }, // "relationship" is about linking two sentences, not answering a view
    // B2 has no `limit` item, so B2 has no practice for that move (movesFor() leaves it out).
    weigh: { skillId: "b2-pros-cons", itemId: "judgement" },
    what_follows: { skillId: "b2-argue-opinion", itemId: "close" },
  },
};

// The offer outside "Fix it together" (23 Oct): every skill without the coach (all B2 skills, and the C1 skills
// outside the two pilots) shows it in the "What to fix" list. An idea item of one of the nine moves is stuck
// when it is still not yet on the 2nd try of the same task, or after hint 2 on it. The words the page shows.
const OUTSIDE_STUCK_TRIES = 2;
const OUTSIDE_STUCK_HINT = 2;
const OUTSIDE_LINE = "Stuck on this? Practise it for 5 minutes.";
const OUTSIDE_BUTTON = "Practise it now (5 min)";
const AFTER_LINE_TODAY = "You practised this move. Now fix your sentence.";

// The kinds of option in a Spot it item: the move done right, the point said again, and one that is too
// general or off the point.
const OPTION_KINDS = ["move", "repeat", "general"];

// ---- Text rules ----

const stripBold = (text) => String(text).replace(/\*\*/g, "");
const wordsIn = (text) => stripBold(text).trim().split(/\s+/).filter(Boolean).length;
// Short sentences: split after . ! or ? (the practice texts use no abbreviations with a full stop).
const sentencesIn = (text) => stripBold(text).split(/(?<=[.!?])\s+/).filter((s) => s.trim() !== "").length;
const isText = (value) => typeof value === "string" && value.trim() !== "";

// The words marked **like this** in an example (the part that does the job), or null when there is not
// exactly one marked part.
function boldOf(text) {
  const found = [...String(text).matchAll(/\*\*([^*]+)\*\*/g)];
  return found.length === 1 ? found[0][1].trim() : null;
}

// Words of a topic that would give the topic away: 5 letters or more, and not an everyday word. A
// practice item may not use them (never a task topic of the skills that use the move).
const COMMON_TOPIC_WORDS = new Set(["people", "small", "older", "helping", "teaches", "working", "should", "young", "means", "enough", "having", "their", "about", "which", "other", "better", "spend", "limit", "valuable", "public", "places", "much", "real", "banned"]);
const stem = (word) => word.replace(/s$/, "");
function significantWords(topic) {
  return String(topic).toLowerCase().match(/[a-z]+/g)?.filter((w) => w.length >= 5 && !COMMON_TOPIC_WORDS.has(w)).map(stem) || [];
}

// The first topic this text clashes with ("" for none): the whole topic as a phrase, or one of its
// significant words. topics = the task topics to keep away from.
function topicClash(text, topics) {
  const plain = " " + stripBold(text).toLowerCase().replace(/[^a-z\s-]/g, " ").replace(/\s+/g, " ") + " ";
  const own = new Set(plain.match(/[a-z]+/g)?.map(stem) || []);
  const phrases = topics.find((topic) => {
    const phrase = String(topic).toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
    return phrase !== "" && plain.includes(" " + phrase + " ");
  });
  if (phrases) return phrases;
  return topics.find((topic) => significantWords(topic).some((w) => own.has(w))) || "";
}

// Why one See it example cannot be used ("" when it is fine): at most 2 short sentences and 20 words, and
// exactly one **marked** part of at most 8 words.
function seeProblem(text) {
  if (!isText(text)) return "it is empty";
  const bold = boldOf(text);
  if (bold === null) return "it needs exactly one **marked** part";
  if (wordsIn(bold) > MAX_BOLD_WORDS) return "the marked part has " + wordsIn(bold) + " words (at most " + MAX_BOLD_WORDS + ")";
  if (wordsIn(text) > MAX_EXAMPLE_WORDS) return "it has " + wordsIn(text) + " words (at most " + MAX_EXAMPLE_WORDS + ")";
  if (sentencesIn(text) > MAX_EXAMPLE_SENTENCES) return "it has more than " + MAX_EXAMPLE_SENTENCES + " sentences";
  return "";
}

// Why a Spot it, Finish it or Write it item cannot be used ("" when it is fine). kind = "spot", "finish" or
// "write". The point and the example together are at most 20 words and 2 sentences; a Spot it item has
// exactly 3 options (one of each kind), each one sentence of at most 10 words.
function itemProblem(kind, item) {
  if (!item || typeof item !== "object") return "it is empty";
  if (!isText(item.point)) return "it has no point";
  const example = isText(item.example) ? item.example : "";
  if ((item.point + " " + example).includes("*")) return "it has stars in it";
  const words = wordsIn(item.point + " " + example);
  if (words > MAX_EXAMPLE_WORDS) return "the point and the example have " + words + " words together (at most " + MAX_EXAMPLE_WORDS + ")";
  if (sentencesIn(item.point + " " + example) > MAX_EXAMPLE_SENTENCES) return "the point and the example are more than " + MAX_EXAMPLE_SENTENCES + " sentences";
  if (kind !== "spot") return "";
  const options = Array.isArray(item.options) ? item.options : [];
  if (options.length !== OPTION_KINDS.length) return "it needs exactly " + OPTION_KINDS.length + " options";
  for (const kindName of OPTION_KINDS) {
    if (options.filter((o) => o && o.kind === kindName).length !== 1) return "it needs exactly one option of the kind " + kindName;
  }
  for (const option of options) {
    if (!isText(option.text)) return "an option is empty";
    if (option.text.includes("*")) return "an option has stars in it";
    if (wordsIn(option.text) > MAX_OPTION_WORDS) return "an option has " + wordsIn(option.text) + " words (at most " + MAX_OPTION_WORDS + ")";
    if (sentencesIn(option.text) !== 1) return "an option is not one sentence";
  }
  return "";
}

// Why a coach line (the judge's line, a bubble) is not one short sentence ("" when it is fine).
function lineProblem(line, maxWords = MAX_COACH_LINE_WORDS) {
  if (!isText(line)) return "it is empty";
  if (sentencesIn(line) !== 1) return "it is not one sentence";
  if (wordsIn(line) > maxWords) return "it has " + wordsIn(line) + " words (at most " + maxWords + ")";
  return "";
}

// ---- The fixed content (move-practice/<level>.json) ----

class MovePracticeError extends Error {
  constructor(problems) {
    super("The practice files have problems:\n- " + problems.join("\n- "));
    this.problems = problems;
  }
}

const FOLDER = path.join(__dirname, "move-practice");

// The skills whose checklist has an idea item of this move, and all their task topics.
function skillsForMove(curriculum, move) {
  return curriculum.skills.filter((skill) => skill.checklist.some((item) => item.move === move && isIdeaItem(skill, item.id)));
}
function taskTopicsOf(curriculum, move) {
  return skillsForMove(curriculum, move).flatMap((skill) => skill.topics);
}
// The moves a ladder trains: the ones with at least one idea item of that move in its skills. A ladder has practice
// content for exactly these (B2 has no "limit" item, so it has no "limit" practice).
function movesFor(curriculum) {
  return PRACTICE_MOVES.filter((move) => skillsForMove(curriculum, move).length > 0);
}

// Every problem in the content of one level, as a list (empty when it is fine). The curriculum gives
// the task topics the items must keep away from.
function movePracticeProblems(content, curriculum) {
  const problems = [];
  if (!content || typeof content !== "object" || typeof content.moves !== "object" || content.moves === null) return ["the file has no moves"];
  if (content.level !== curriculum.level) problems.push('level is "' + content.level + '", expected "' + curriculum.level + '"');
  const trained = movesFor(curriculum);
  for (const move of Object.keys(content.moves)) {
    if (!PRACTICE_MOVES.includes(move)) problems.push("unknown move " + move);
    else if (!trained.includes(move)) problems.push("move " + move + " is not trained by any skill of this ladder");
  }
  for (const move of trained) {
    const part = content.moves[move];
    if (!part) {
      problems.push("move " + move + " is missing");
      continue;
    }
    const topics = taskTopicsOf(curriculum, move);
    const at = (name, i) => move + "." + name + "[" + i + "]";
    const seen = new Set();
    const check = (label, texts, topic) => {
      const clash = topicClash(texts.join(" ") + " " + (topic || ""), topics);
      if (clash) problems.push(label + ': uses the task topic "' + clash + '"');
    };
    // See it: at least 2 examples (the page shows 2).
    if (!Array.isArray(part.see) || part.see.length < 2) problems.push(move + ".see needs at least 2 examples");
    (part.see || []).forEach((example, i) => {
      const problem = seeProblem(example && example.text);
      if (problem) problems.push(at("see", i) + ": " + problem);
      else check(at("see", i), [example.text], example.topic);
      if (!isText(example && example.topic)) problems.push(at("see", i) + ": it has no topic");
    });
    // Spot it, Finish it, Write it: at least 4 each.
    for (const kind of ["spot", "finish", "write"]) {
      if (!Array.isArray(part[kind]) || part[kind].length < SPOT_ITEMS) problems.push(move + "." + kind + " needs at least " + SPOT_ITEMS + " items");
      (part[kind] || []).forEach((item, i) => {
        const problem = itemProblem(kind, item);
        if (problem) {
          problems.push(at(kind, i) + ": " + problem);
          return;
        }
        if (!isText(item.topic)) problems.push(at(kind, i) + ": it has no topic");
        else if (seen.has(item.topic.toLowerCase())) problems.push(at(kind, i) + ': the topic "' + item.topic + '" is used twice in this move');
        seen.add(String(item.topic).toLowerCase());
        check(at(kind, i), [item.point, item.example || "", ...(item.options || []).map((o) => o.text)], item.topic);
      });
    }
    // The questions behind the hint link of Fix yours follow the question rule.
    if (!Array.isArray(part.hints) || part.hints.length < 2) problems.push(move + ".hints needs at least 2 questions");
    (part.hints || []).forEach((question, i) => {
      const problem = questionProblem(question);
      if (problem) problems.push(at("hints", i) + ": " + problem);
    });
  }
  return problems;
}

// The content of one level (C1 and B2 have a file), or null when a level has no practice file. A broken file
// throws a MovePracticeError with every problem, so the server stops at start instead of failing later.
const cache = new Map();
function loadMovePractice(curriculum) {
  const level = curriculum.level;
  if (cache.has(level)) return cache.get(level);
  const file = path.join(FOLDER, level + ".json");
  let content = null;
  if (fs.existsSync(file)) {
    content = JSON.parse(fs.readFileSync(file, "utf8"));
    const problems = movePracticeProblems(content, curriculum);
    if (problems.length > 0) throw new MovePracticeError(problems);
  }
  cache.set(level, content);
  return content;
}

// ---- The offer: which point gets "Practise it now" ----

// True when the coach offers practice on this point: it is stuck (coach.js isStuck()), its move has
// practice, and I have not said "Keep trying the task" on it or started a practice for it already.
// `practice` = the point's saved practice note ({ kept, setId }) or undefined.
function shouldOffer({ move, stuck, practice }) {
  if (stuck !== true || !PRACTICE_MOVES.includes(move)) return false;
  return !(practice && (practice.kept === true || practice.setId));
}

// ---- "Made for you": which move stopped most of my tries ----

// One row for every idea item of the level that trains a practice move: how many of my tries on its
// skill that item stopped (a "not yet"), and how many tries I made on that skill. Counted from the saved
// check of each try. attempts = my tries of THIS level, oldest first (task-store.js getAttempts()).
function stoppedRows(curriculum, attempts) {
  const rows = [];
  for (const skill of curriculum.skills) {
    const tries = attempts.filter((a) => a.skillId === skill.id && a.result && Array.isArray(a.result.verdicts) && !a.result.placement);
    for (const item of skill.checklist) {
      if (!PRACTICE_MOVES.includes(item.move) || !isIdeaItem(skill, item.id)) continue;
      const stopped = tries.filter((a) => a.result.verdicts.some((v) => v.id === item.id && v.verdict === "not_yet")).length;
      rows.push({ move: item.move, skillId: skill.id, skillTitle: skill.title, itemId: item.id, itemName: item.name, stopped, of: tries.length });
    }
  }
  return rows;
}

// The best row of each move (the item that stopped most of my tries; the higher share, then the
// curriculum's order, break a tie).
function bestRows(rows) {
  const best = {};
  rows.forEach((row, order) => {
    const current = best[row.move];
    const share = row.of === 0 ? 0 : row.stopped / row.of;
    if (!current || row.stopped > current.stopped || (row.stopped === current.stopped && share > current.share)) best[row.move] = { ...row, share, order };
  });
  return best;
}

// "This point stopped 10 of your 14 tries on this skill."
const stoppedLine = (row) => "This point stopped " + row.stopped + " of your " + row.of + " tries on this skill.";

// The move made for me: the one whose best item stopped the most of my tries, but only when that is at
// least MIN_STOPPED tries. null when there is none yet. Ties go in the order of PRACTICE_MOVES.
function madeForYou(curriculum, attempts) {
  const best = bestRows(stoppedRows(curriculum, attempts));
  let top = null;
  for (const move of PRACTICE_MOVES) {
    const row = best[move];
    if (row && row.stopped >= MIN_STOPPED && (!top || row.stopped > top.stopped)) top = row;
  }
  return top ? { move: top.move, skillId: top.skillId, itemId: top.itemId, itemName: top.itemName, stopped: top.stopped, of: top.of, line: stoppedLine(top) } : null;
}

// The item a practice of this move is about when it is not started from a point: the item that stopped
// most of my tries (even below MIN_STOPPED, but at least one), else the move's default item on my own ladder
// (C1 or B2: DEFAULT_ITEMS).
function itemForMove(curriculum, attempts, move) {
  const row = bestRows(stoppedRows(curriculum, attempts))[move];
  if (row && row.stopped > 0) return { skillId: row.skillId, itemId: row.itemId };
  const fallback = (DEFAULT_ITEMS[curriculum.level] || {})[move];
  return fallback && curriculum.skills.some((s) => s.id === fallback.skillId) ? { ...fallback } : null;
}

// ---- The offer outside "Fix it together" (every skill without the coach) ----

// How many of the newest tries of a task, in a row, have this item "not yet" (0 when the newest try has it
// met, or has no check). tries = the tries of ONE task, oldest first ({ result: { verdicts } }).
function notYetRun(tries, itemId) {
  let run = 0;
  for (let i = tries.length - 1; i >= 0; i--) {
    const verdicts = tries[i] && tries[i].result && Array.isArray(tries[i].result.verdicts) ? tries[i].result.verdicts : null;
    const verdict = verdicts ? verdicts.find((v) => v && v.id === itemId) : null;
    if (!verdict || verdict.verdict !== "not_yet") break;
    run += 1;
  }
  return run;
}

// True when an item is stuck: not yet on 2 tries in a row (the 2nd try is still not yet), or hint 2 was
// asked for it in the newest try. run = notYetRun(); hintRung = the highest hint rung asked for the item in
// the newest try (0 for none). An item that is met (run 0) is never stuck.
function stuckOutside({ run, hintRung = 0 }) {
  if (!(run > 0)) return false;
  return run >= OUTSIDE_STUCK_TRIES || Number(hintRung) >= OUTSIDE_STUCK_HINT;
}

// The offers in the "What to fix" list of an open task, one for each idea item of the skill that trains a
// practice move and is not yet in the newest try: [{ key, itemId, move, title, state, setId }].
//   state "offer"     stuck, and no practice started for it: the quiet line and the button
//   state "carry_on"  a practice was started for it and has not reached Ready: the way back to it
//   state "ready"     a practice for it reached Ready: "You practised this move. Now fix your sentence."
// A practice per item per task (move-practice-store.js setForPoint()), so the offer is made once.
// skill = the curriculum's skill; tries = the tries of the task, oldest first; hintRungs = { itemId: rung }
// saved with the newest try; sets = this task's practice sets [{ id, pointKey, status }] (pointKey "c-<item id>").
function outsideOffers({ skill, tries, hintRungs = {}, sets = [] }) {
  const offers = [];
  for (const item of skill.checklist) {
    if (!PRACTICE_MOVES.includes(item.move) || !isIdeaItem(skill, item.id)) continue;
    const run = notYetRun(tries, item.id);
    if (run === 0) continue;
    const key = "c-" + item.id;
    const set = sets.filter((s) => s.pointKey === key).reduce((newest, s) => (!newest || s.id > newest.id ? s : newest), null);
    let state = null;
    if (set) state = set.status === "ready" ? "ready" : "carry_on";
    else if (stuckOutside({ run, hintRung: hintRungs[item.id] })) state = "offer";
    if (state) offers.push({ key, itemId: item.id, move: item.move, title: MOVE_INFO[item.move].title, state, setId: set ? set.id : null });
  }
  return offers;
}

// Where each move stands: "ready" (a run reached 3 right), "practising" (a set was started), or null.
// sets = [{ move, status }] with status "started", "ended" or "ready".
function moveStatuses(sets) {
  const out = {};
  for (const move of PRACTICE_MOVES) {
    const mine = sets.filter((s) => s.move === move);
    out[move] = mine.some((s) => s.status === "ready") ? "ready" : mine.length > 0 ? "practising" : null;
  }
  return out;
}

// ---- The run ----

// A run is rebuilt from the answers I gave (move-practice-store.js keeps them), so the server holds no
// state in memory and nothing can be tampered with. run = {
//   step      the step on screen: "see", "spot", "finish", "fix", "write" or "done"
//   items     answers given so far (at most MAX_ITEMS_PER_RUN)
//   rights    writing steps answered right so far
//   wrong     wrong answers in a row on the item on screen (the same item stays until it is right or given up)
//   round     1, or 2 after the easier item ("the step again")
//   used      items finished or given up so far in each pool
//   easier    true when the next item is an easier Spot it item
//   ended, ready
// }
function emptyRun() {
  return { step: "see", items: 0, rights: 0, wrong: 0, round: 1, used: { spot: 0, finish: 0, fix: 0, write: 0 }, easier: false, ended: false, ready: false };
}

// The writing steps this set has items for: Ready needs one right answer in each (at most READY_RIGHT).
const writingSteps = (set) => WRITING_STEPS.filter((step) => Array.isArray(set[step]) && set[step].length > 0);
const neededRights = (set) => Math.min(READY_RIGHT, writingSteps(set).length);

// The item of a writing step I get next, or null when the step has none left. Fix yours uses my own
// sentences, so when both were tried it comes round again (a second try at the same sentence).
function poolItem(set, step, used) {
  const pool = Array.isArray(set[step]) ? set[step] : [];
  if (pool.length === 0) return null;
  if (step === "fix") return { index: used % pool.length, item: pool[used % pool.length] };
  return used < pool.length ? { index: used, item: pool[used] } : null;
}

// What I must answer now: { step, kind, index, item, easier } or null (See it only shows, and a run that
// ended has nothing more). step = the step on screen, kind = the pool the item comes from (an easier item
// is a Spot it item on a writing step).
function currentOf(set, run) {
  if (run.ended || run.step === "see" || run.step === "done") return null;
  if (run.easier) {
    const easier = poolItem(set, "spot", run.used.spot);
    return easier ? { step: run.step, kind: "spot", index: easier.index, item: easier.item, easier: true } : null;
  }
  const kind = run.step;
  const next = poolItem(set, kind, run.used[kind]);
  return next ? { step: run.step, kind, index: next.index, item: next.item, easier: false } : null;
}

// The step after this one that has items (Fix yours may have none), or "done".
function stepAfter(set, step) {
  let at = STEPS.indexOf(step) + 1;
  while (at < STEPS.length && ["finish", "fix", "write"].includes(STEPS[at]) && !poolItem(set, STEPS[at], 0)) at++;
  return at < STEPS.length ? STEPS[at] : "done";
}

// See it is read: on to Spot it. (No answer to save.)
function seen(run) {
  return run.step === "see" ? { ...run, step: "spot" } : run;
}

// My answer to the current item, right or not: the new run. Pure: the old run is not changed.
function answerItem(set, run, correct) {
  const cur = currentOf(set, run);
  if (!cur) throw new Error("There is no item to answer now.");
  const next = { ...run, used: { ...run.used } };
  next.items += 1;
  const goOn = () => {
    next.step = stepAfter(set, cur.step);
    next.wrong = 0;
    next.round = 1;
    next.easier = false;
  };
  if (cur.easier) {
    // The easier item is only a warm-up (its answer never counts): then the step comes again, with the
    // step's next item, when it has one.
    next.used.spot += 1;
    next.easier = false;
    next.round = 2;
    next.wrong = 0;
    if (poolItem(set, cur.step, next.used[cur.step]) === null) goOn();
  } else if (cur.step === "spot") {
    next.used.spot += 1;
    goOn();
  } else if (correct === true) {
    next.used[cur.kind] += 1;
    next.rights += 1;
    goOn();
  } else {
    // Wrong once: the same item stays, so I can use the line and the question and try again. Wrong twice in
    // a row: this item is given up; one easier item (once), then the step again; after that the step ends.
    next.wrong += 1;
    if (next.wrong >= WRONG_BEFORE_EASIER) {
      next.used[cur.kind] += 1;
      if (next.round === 1 && poolItem(set, "spot", next.used.spot) !== null) next.easier = true;
      else goOn();
    }
  }
  if (next.step === "done" || next.items >= MAX_ITEMS_PER_RUN) {
    next.step = "done";
    next.easier = false;
    next.ended = true;
    next.ready = next.rights >= neededRights(set) && neededRights(set) > 0;
  }
  return next;
}

// The run after these answers, in order: [{ correct }]. Spot it and easier items are answered too.
function replay(set, answers) {
  let run = seen(emptyRun());
  for (const answer of answers) run = answerItem(set, run, answer.correct === true);
  return run;
}

// Where the set stands: "started", "ready" or "ended".
const setStatus = (run) => (run.ended ? (run.ready ? "ready" : "ended") : "started");

// ---- What the page shows ----

// An item without its answers: a Spot it item has no option kinds. The page can draw it, and nothing in
// it tells which option is right.
function publicItem(cur, move) {
  if (!cur) return null;
  const info = MOVE_INFO[move];
  const item = cur.item;
  if (cur.kind === "spot") return { point: item.point, example: item.example || "", options: item.options.map((o) => o.text) };
  if (cur.kind === "finish") return { point: item.point, example: item.example || "", frame: info.frame };
  if (cur.kind === "fix") return { example: item.example || "", sentence: item.sentence, hints: Array.isArray(item.hints) ? item.hints : [] };
  return { point: item.point, example: item.example || "" };
}

// The five steps for the bar: { name, state: "done" | "now" | "later" }.
function stepBar(run) {
  const at = run.step === "done" ? STEPS.length : STEPS.indexOf(run.step);
  return STEPS.map((step, i) => ({ step, name: STEP_NAMES[step], state: run.step === "done" || i < at ? "done" : i === at ? "now" : "later" }));
}

// Everything the page needs to draw the run now (no answers in it).
function runView(set, run) {
  const info = MOVE_INFO[set.move];
  const cur = currentOf(set, run);
  const stepNumber = run.step === "done" ? STEPS.length : STEPS.indexOf(run.step) + 1;
  const view = {
    move: set.move,
    title: info.title,
    step: run.step,
    stepName: run.step === "done" ? "" : STEP_NAMES[run.step],
    stepNumber,
    count: run.ended ? (run.ready ? "All 5 steps done" : "That was the last one") : "Step " + stepNumber + " of " + STEPS.length,
    bar: stepBar(run),
    ended: run.ended,
    ready: run.ready,
    easier: Boolean(cur && cur.easier),
    tries: run.wrong, // not-yet answers on the item on screen: 1 = a second try at the same item
    labels: info.labels,
    itemLabels: { ...DEFAULT_ITEM_LABELS, ...(info.itemLabels || {}) }, // the words above the given point and example
    prompt: run.step === "done" ? "" : cur && cur.easier ? EASIER_LINE : info.lines[run.step],
    choose: cur && cur.kind === "spot" ? info.lines.spot : "", // what to pick in a Spot it item (also in an easier one)
    item: publicItem(cur, set.move),
    source: set.source,
  };
  if (run.step === "see") {
    view.see = { examples: set.see.examples.slice(0, 2), shape: info.shape, stronger: info.lines.stronger, pair: set.see.pair || null };
  }
  if (run.ended) view.message = run.ready ? READY_MESSAGE : END_MESSAGE;
  return view;
}

// The result of a Spot it choice, checked by code: { correct, rightIndex, kind, line }, or null when the
// choice is not one of the options.
function spotResult(item, choice, move) {
  const picked = item.options[choice];
  if (!picked) return null;
  return { correct: picked.kind === "move", rightIndex: item.options.findIndex((o) => o.kind === "move"), kind: picked.kind, line: MOVE_INFO[move].optionLines[picked.kind] };
}

module.exports = {
  PRACTICE_MOVES, STEPS, STEP_NAMES, WRITING_STEPS, MOVE_INFO, OPTION_KINDS,
  ITEMS_PER_ROUND, WRONG_BEFORE_EASIER, READY_RIGHT, MAX_ITEMS_PER_RUN, MIN_STOPPED, SPOT_ITEMS,
  MAX_EXAMPLE_WORDS, MAX_EXAMPLE_SENTENCES, MAX_BOLD_WORDS, MAX_LINE_WORDS, MAX_OPTION_WORDS, MAX_COACH_LINE_WORDS, MAX_JUDGE_LINE_WORDS, MAX_OWN_SENTENCE_WORDS, MAX_OWN_CONTEXT_WORDS,
  END_MESSAGE, READY_MESSAGE, EASIER_LINE, OFFER_LINE, AFTER_LINE,
  DEFAULT_ITEMS, OUTSIDE_STUCK_TRIES, OUTSIDE_STUCK_HINT, OUTSIDE_LINE, OUTSIDE_BUTTON, AFTER_LINE_TODAY,
  MovePracticeError,
  wordsIn, sentencesIn, boldOf, significantWords, topicClash, seeProblem, itemProblem, lineProblem,
  skillsForMove, taskTopicsOf, movesFor, movePracticeProblems, loadMovePractice, DEFAULT_ITEM_LABELS,
  shouldOffer, stoppedRows, bestRows, madeForYou, itemForMove, stoppedLine, moveStatuses, notYetRun, stuckOutside, outsideOffers,
  emptyRun, neededRights, currentOf, seen, answerItem, replay, setStatus, publicItem, stepBar, runView, spotResult,
};
