// Tests for lessons.json, the quiz checking (practice.js), the routes, and the rule
// that practice alone can never retire a pattern. The AI is always a fake one here.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const db = require("../db");
const { LESSONS, STEPS, publicLessons, gradeAnswer, normalize, fillIn } = require("../practice");
const { handlePracticeRoute } = require("../practice-routes");
const { getLedger } = require("../ledger-store");
const { PATTERN_IDS } = require("../patterns");
const { computeStatus } = require("../ledger");

// Every pattern has a lesson (the grammar fixes), except "other", which is not one thing to learn.
const ALL = PATTERN_IDS.filter((id) => id !== "other");
const noAi = async () => {
  throw new Error("the AI should not be called");
};

function words(text) {
  return text.trim().split(/\s+/).length;
}

test("lessons.json has a lesson for every pattern except other, and nothing else", () => {
  assert.deepStrictEqual(Object.keys(LESSONS).sort(), [...ALL].sort());
  assert.strictEqual(ALL.length, 19);
});

test("each lesson is under 150 words with 2-3 examples and 1-2 traps", () => {
  for (const id of ALL) {
    const { when, pattern, examples, traps } = LESSONS[id].lesson;
    assert.ok(when && pattern, id + " needs when and pattern");
    assert.ok(examples.length >= 2 && examples.length <= 3, id + " examples");
    assert.ok(traps.length >= 1 && traps.length <= 2, id + " traps");
    const total = [when, pattern, ...examples, ...traps].reduce((sum, text) => sum + words(text), 0);
    assert.ok(total < 150, id + " has " + total + " words");
  }
});

test("each pattern has questions for every step, and the answers are consistent", () => {
  for (const id of ALL) {
    const quiz = LESSONS[id].quiz;
    assert.ok(quiz.pick.length >= 1 && quiz.fill.length >= 1 && quiz.rewrite.length >= 1);
    assert.ok(typeof quiz.own === "string" && quiz.own !== "");
    quiz.pick.forEach((q) => assert.ok(q.options[q.answer], id + " pick answer"));
    quiz.fill.forEach((q) => assert.ok(q.prompt.includes("___") && q.answers.length > 0));
    quiz.rewrite.forEach((q) => assert.ok(q.answers.length > 0));
  }
});

test("every quiz question is well made: 2 per step, 3 different options, one gap, real rewrites", () => {
  for (const id of ALL) {
    const entry = LESSONS[id];
    const quiz = entry.quiz;
    assert.ok(entry.title, id + " title");
    for (const step of ["pick", "fill", "rewrite"]) assert.strictEqual(quiz[step].length, 2, id + " " + step);
    for (const q of quiz.pick) {
      assert.strictEqual(q.options.length, 3, id + " pick options");
      assert.strictEqual(new Set(q.options).size, 3, id + " pick options differ");
      assert.ok(Number.isInteger(q.answer) && q.options[q.answer], id + " pick answer");
    }
    for (const q of quiz.fill) {
      assert.strictEqual(q.prompt.split("___").length, 2, id + " fill has one gap: " + q.prompt);
      assert.strictEqual(new Set(q.answers.map(normalize)).size, q.answers.length, id + " fill answers differ");
    }
    for (const q of quiz.rewrite) {
      // A rewrite may start with an instruction ("Make it formal: ..."); the sentence comes after it.
      const sentence = q.prompt.includes(": ") ? q.prompt.slice(q.prompt.indexOf(": ") + 2) : q.prompt;
      for (const answer of q.answers) {
        assert.notStrictEqual(normalize(answer), normalize(sentence), id + " a rewrite answer must change something: " + answer);
      }
    }
  }
});

test("fillIn puts the answer in the gap and leaves out a hint word in brackets", () => {
  assert.strictEqual(fillIn("The rapid ___ (develop) of technology.", "development"), "The rapid development of technology.");
  assert.strictEqual(fillIn("We will ___ the budget.", "discuss"), "We will discuss the budget.");
});

test("fill with a hint word: the saved sentence and the correct version have no brackets", async () => {
  const wrong = await gradeAnswer({ pattern: "word_form", step: "fill", item: 0, answer: "develop" }, noAi);
  assert.strictEqual(wrong.outcome, "error");
  assert.strictEqual(wrong.sentence, "The rapid develop of technology changes how we work.");
  assert.strictEqual(wrong.expected, "The rapid development of technology changes how we work.");
});

test("the browser copy of the lessons has no answers", () => {
  const text = JSON.stringify(publicLessons());
  assert.ok(!text.includes('"answer'));
});

test("pick: right and wrong choices", async () => {
  const right = await gradeAnswer({ pattern: "discuss_about", step: "pick", item: 0, answer: 1 }, noAi);
  assert.strictEqual(right.outcome, "correct");
  const wrong = await gradeAnswer({ pattern: "discuss_about", step: "pick", item: 0, answer: 0 }, noAi);
  assert.strictEqual(wrong.outcome, "error");
  assert.strictEqual(wrong.expected, "We discussed the plan.");
});

test("fill: ignores capitals and spaces, accepts listed alternatives", async () => {
  const grade = (answer) => gradeAnswer({ pattern: "discuss_about", step: "fill", item: 0, answer }, noAi);
  assert.strictEqual((await grade("  Discuss ")).outcome, "correct");
  assert.strictEqual((await grade("talk about")).outcome, "correct");
  const wrong = await grade("discuss about");
  assert.strictEqual(wrong.outcome, "error");
  assert.strictEqual(wrong.sentence, "We will discuss about the budget tomorrow.");
});

test("rewrite: accepts the fixed sentence, ignores capitals and the final full stop", async () => {
  const grade = (answer) => gradeAnswer({ pattern: "tense_error", step: "rewrite", item: 0, answer }, noAi);
  assert.strictEqual((await grade("yesterday i went to the market")).outcome, "correct");
  assert.strictEqual((await grade("Yesterday I go to the market.")).outcome, "error");
});

test("own sentence: the AI label becomes the outcome; code does the rest", async () => {
  const fake = (verdict) => async () => ({ verdict, comment: "ok." });
  const grade = (verdict) =>
    gradeAnswer({ pattern: "wrong_preposition", step: "own", answer: "I depend on my sister." }, fake(verdict));
  assert.strictEqual((await grade("correct")).outcome, "correct");
  assert.strictEqual((await grade("error")).outcome, "error");
  assert.strictEqual((await grade("not_used")).outcome, "avoided");
  await assert.rejects(() => grade("banana"), /not usable/);
});

test("bad requests are rejected before the AI is called", async () => {
  const bad = (request) => gradeAnswer(request, noAi);
  await assert.rejects(() => bad({ pattern: "other", step: "pick", item: 0, answer: 0 }), /no lesson/);
  await assert.rejects(() => bad({ pattern: "tense_error", step: "dance", item: 0, answer: 0 }), /Unknown quiz step/);
  await assert.rejects(() => bad({ pattern: "tense_error", step: "pick", item: 9, answer: 0 }), /Unknown question/);
  await assert.rejects(() => bad({ pattern: "tense_error", step: "pick", item: 0, answer: 7 }), /Pick one/);
  await assert.rejects(() => bad({ pattern: "tense_error", step: "own", answer: "Hi" }), /full sentence/);
  assert.deepStrictEqual(STEPS, ["pick", "fill", "rewrite", "own"]);
});

// ---- routes ----
function startServer() {
  const ai = { askModel: async () => ({ verdict: "correct", comment: "Good." }) };
  const readBody = (request) =>
    new Promise((resolve) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => resolve(body));
    });
  const server = http.createServer((request, response) => {
    if (!handlePracticeRoute(request, response, request.url, readBody, ai)) {
      response.writeHead(404);
      response.end();
    }
  });
  return new Promise((resolve) => server.listen(0, () => resolve(server)));
}

test("routes: answers are saved as practice events, one quiz run = one session", async () => {
  db.exec("DELETE FROM events");
  const server = await startServer();
  const base = "http://localhost:" + server.address().port;
  const post = (body) => fetch(base + "/api/practice", { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
  try {
    const lessons = await (await fetch(base + "/api/lessons")).json();
    assert.deepStrictEqual(Object.keys(lessons).sort(), [...ALL].sort());

    const a = await post({ pattern: "discuss_about", step: "pick", item: 0, answer: 1, quizId: "run1" });
    assert.strictEqual(a.outcome, "correct");
    await post({ pattern: "discuss_about", step: "fill", item: 0, answer: "wrong", quizId: "run1" });
    await post({ pattern: "discuss_about", step: "own", answer: "We should discuss this soon.", quizId: "run2" });

    const rows = db.prepare("SELECT * FROM events ORDER BY id").all();
    assert.strictEqual(rows.length, 3);
    assert.ok(rows.every((row) => row.source === "practice" && row.user_id === 1));
    assert.deepStrictEqual(rows.map((row) => row.outcome), ["correct", "error", "correct"]);
    assert.strictEqual(rows[0].session_id, rows[1].session_id);
    assert.notStrictEqual(rows[0].session_id, rows[2].session_id);

    const missing = await fetch(base + "/api/practice", {
      method: "POST",
      body: JSON.stringify({ pattern: "discuss_about", step: "pick", item: 0, answer: 1 }),
    });
    assert.strictEqual(missing.status, 400);
    assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM events").get().n, 3);
  } finally {
    server.close();
  }
});

// ---- practice alone can never retire a pattern ----
function practiceEvent(day, outcome = "correct") {
  return {
    pattern: "tense_error",
    sentence: "x",
    outcome,
    sessionId: "quiz-" + day,
    source: "practice",
    date: "2026-01-0" + day + "T10:00:00Z",
  };
}

test("lots of correct practice answers in many sessions never reach Retired", () => {
  const events = [1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => [practiceEvent(n), practiceEvent(n)]);
  assert.strictEqual(computeStatus(events, new Date("2026-06-01")), "Improving");
});

test("practice plus real free-writing correct uses can retire a pattern", () => {
  const events = [1, 2, 3, 4].map((n) => practiceEvent(n));
  events.push({ ...practiceEvent(5), source: "free_writing" });
  assert.strictEqual(computeStatus(events, new Date("2026-06-01")), "Retired");
});

test("a wrong practice answer is not a relapse and does not block progress", () => {
  const events = [1, 2, 3].map((n) => practiceEvent(n));
  events.push(practiceEvent(4, "error"));
  assert.strictEqual(computeStatus(events, new Date("2026-01-05")), "Improving");
});

test("the ledger page numbers describe real writing; practice is counted separately", () => {
  db.exec("DELETE FROM events");
  const insert = db.prepare(
    "INSERT INTO events (user_id, pattern, sentence, outcome, session_id, source, date) VALUES (1, ?, ?, ?, ?, ?, ?)"
  );
  insert.run("tense_error", "I go yesterday.", "error", "essay1", "free_writing", "2026-02-01T10:00:00Z");
  insert.run("tense_error", "I went there.", "correct", "quiz-a", "practice", "2026-02-02T10:00:00Z");
  insert.run("tense_error", "I goed there.", "error", "quiz-a", "practice", "2026-02-02T10:01:00Z");
  const [row] = getLedger(1);
  assert.strictEqual(row.errors, 1);
  assert.strictEqual(row.opportunities, 1);
  assert.strictEqual(row.practiceCorrect, 1);
  assert.deepStrictEqual(row.examples, ["I go yesterday."]);
  assert.strictEqual(row.status, "Learning");
});
