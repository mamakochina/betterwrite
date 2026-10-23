// A small valid B2 content set for the tests of the level switch. The real B2 files are written
// by other sessions, so the tests build their own in a temp folder: the real C1 files copied, plus
// a tiny B2 set (5 stages with one skill each, topic words for every task topic, a few core
// phrases, 30 Learn words). Not a test file (node --test only runs test/*.test.js).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO = path.join(__dirname, "..", "..");

const STAGES = [
  { stage: 1, name: "Sentence", words: [8, 40], shape: "one sentence" },
  { stage: 2, name: "Linked sentences", words: [20, 70], shape: "2-3 sentences" },
  { stage: 3, name: "Short paragraph", words: [60, 110], shape: "one short paragraph" },
  { stage: 4, name: "Full paragraph", words: [110, 170], shape: "one full paragraph" },
  { stage: 5, name: "Short essay", words: [160, 230], shape: "a short essay (4 paragraphs)" },
];
// Model text lengths: inside each stage's limits and under the B2 caps (25, 40, 80, 130, 200).
const MODEL_WORDS = { 1: 12, 2: 30, 3: 70, 4: 120, 5: 180 };

// A text of exactly `count` words that starts with a capital letter and ends with a full stop.
function filler(count) {
  const base = "Many people think about this idea every day because it matters to them".split(" ");
  const words = Array.from({ length: count }, (_, i) => base[i % base.length]);
  return words.join(" ") + ".";
}

// "b" for 1, "ba" for 10 ...: a number written in letters, so a made-up word has no digits.
const letters = (n) => String(n).replace(/\d/g, (d) => "abcdefghij"[d]);

// The B2 curriculum: one skill per stage (ids b2-t1 ... b2-t5), each with an idea item and a language item.
function curriculum() {
  return {
    level: "B2",
    accuracy: "B2 accuracy line: a reader never has to guess what is meant.",
    placement: { task: "Write one paragraph (110-170 words) that answers this question: {topic}", words: [110, 170], topics: ["B2 placement question one?", "B2 placement question two?", "B2 placement question three?"] },
    levelCheck: {
      task: "Write a short essay (160-230 words) that answers this question: {topic}",
      words: [160, 230],
      questions: [1, 2, 3, 4, 5, 6].map((n) => "B2 level check question " + letters(n) + "?"),
    },
    stages: STAGES,
    skills: STAGES.map((stage) => ({
      id: "b2-t" + stage.stage,
      stage: stage.stage,
      title: "B2 test skill " + stage.stage,
      canDo: "I can do the B2 thing number " + stage.stage + ".",
      tip: "A tip for the B2 skill.",
      whenToUse: "When you write about anything at B2.",
      usefulLanguage: ["for example", "in my view"],
      checklist: [
        { id: "idea", name: "A real idea", kind: "idea", text: "The writing says something clear and specific." },
        { id: "words", name: "Correct words", kind: "language", text: "The words are right." },
      ],
      model: { topic: "B2 model topic " + letters(stage.stage), text: filler(MODEL_WORDS[stage.stage]), highlight: ["Many people think"] },
      task: "Write " + stage.shape + " about {topic}.",
      topics: [1, 2, 3, 4, 5].map((n) => "b2 topic " + letters(stage.stage) + letters(n)),
      patterns: ["missing_article"],
    })),
  };
}

// The core B2 phrases: 2 groups linked to real skills, 4 phrases.
function coreWords() {
  return {
    level: "B2",
    groups: [
      { id: "b2-opinion", name: "Opinion", skills: ["b2-t1", "b2-t2"] },
      { id: "b2-cause", name: "Cause", skills: ["b2-t3", "b2-t4"] },
    ],
    items: [
      { id: "b2-v-in-my-view", phrase: "In my view", meaning: "I think", example: "In my view, the plan works.", group: "b2-opinion" },
      { id: "b2-v-i-am-convinced", phrase: "I am convinced that", meaning: "I am sure that", example: "I am convinced that it helps.", group: "b2-opinion" },
      { id: "b2-v-as-a-result", phrase: "As a result", meaning: "because of this", example: "As a result, prices fell.", group: "b2-cause" },
      { id: "b2-v-this-means-that", phrase: "This means that", meaning: "so", example: "This means that people save time.", group: "b2-cause" },
    ],
  };
}

// 6 words for every task topic.
function topicWords(c) {
  const topics = {};
  for (const topic of c.skills.flatMap((s) => s.topics)) {
    topics[topic] = [1, 2, 3, 4, 5, 6].map((n) => ({ phrase: "save time " + letters(n), meaning: "use less time " + letters(n) }));
  }
  return { level: "B2", topics };
}

// 30 Learn words, each with 2 wrong options and 2 partner phrases (one is in the example).
function upgradeWords() {
  return {
    level: "B2",
    items: Array.from({ length: 30 }, (_, i) => {
      const n = letters(i + 1);
      return {
        id: "b2-up-" + n,
        weak: ["weakword" + n],
        c1: "strongword" + n,
        meaning: "a strong word " + n,
        example: "This is a strongword" + n + " example.",
        weakSentence: "This is a weakword" + n + " example.",
        partners: ["a strongword" + n + " example", "strongword" + n + " choices"],
        distractors: ["wrongone" + n, "wrongtwo" + n],
      };
    }),
  };
}

// The four B2 files, as objects: { curriculum, coreWords, topicWords, upgradeWords }.
function b2Files() {
  const c = curriculum();
  return { curriculum: c, coreWords: coreWords(), topicWords: topicWords(c), upgradeWords: upgradeWords() };
}

function writeJson(root, file, data) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), JSON.stringify(data, null, 1));
}

// A temp project folder with the real C1 files copied and (unless withB2 is false) the B2 fixture.
// Returns the folder; the caller removes it (fs.rmSync(root, { recursive: true })) when done.
function makeRoot({ withB2 = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bw-levels-"));
  for (const file of ["curriculum/C1.json", "vocab/C1.json", "vocab/topics-C1.json", "vocab/upgrades-C1.json"]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.copyFileSync(path.join(REPO, file), path.join(root, file));
  }
  if (withB2) {
    const files = b2Files();
    writeJson(root, "curriculum/B2.json", files.curriculum);
    writeJson(root, "vocab/B2.json", files.coreWords);
    writeJson(root, "vocab/topics-B2.json", files.topicWords);
    writeJson(root, "vocab/upgrades-B2.json", files.upgradeWords);
  }
  return root;
}

module.exports = { makeRoot, b2Files, writeJson, filler, MODEL_WORDS };
