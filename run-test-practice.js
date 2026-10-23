// Runs the fixtures in the "test-practice" folder through the REAL AI and saves what comes back:
// one tailored practice set for each fixture (move-practice-set.js) and the practice judge on a few fixed
// answers, good and bad (move-practice-judge.js).
// Run it with: npm run test-practice (it must be started with CONFIRM_REAL_API=yes, see real-api-gate.js).
// Each run makes a new dated folder in "test-results" (practice_<date-time>), so you can compare runs.
// This costs real money (about 6 to 9 cents a fixture), so it only runs when you ask.
//
// Each .json file in test-practice is one fixture:
//   { name, level?, move, item: { skillId, itemId }, fault, tries: [{ taskId, topic, closed, text, evidence, questions?, hidden? }],
//     expect: { source, minKept, pair }, judge: [{ name, step, given, answer, expect }] }
// level = the ladder the learner is on, "C1" (the default) or "B2": the set and the judge then run at that level (the
// learner's profile target is the same level).
// tries = my earlier tries on the item (a closed task, or the one still open: `hidden` = the hidden answer of the
// open task, which no practice text may copy). expect.pair: true = the set must have a "You wrote / One small
// change" pair, null = no opinion. judge: "right" or "not_yet" for each answer.
// To run only some fixtures, name them (part of a file name is enough):
//   npm run test-practice -- so-what chain
const fs = require("node:fs");
const path = require("node:path");
const db = require("./db");
const { loadLevels } = require("./curriculum");
const { loadMovePractice } = require("./move-practice");
const { buildSet, openTaskIds, openLeak, leakOf } = require("./move-practice-set");
const { judgeAnswer } = require("./move-practice-judge");
const { askSmallModel } = require("./hint-ai");
const { openRealApiGate } = require("./real-api-gate");

const FOLDER = path.join(__dirname, "test-practice");
const RESULTS_FOLDER = path.join(__dirname, "test-results");

// My tries as the app saves them: a closed task (yesterday, C1 version seen) or the open one (today).
function attemptsOf(fixture, now) {
  const at = (days) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 9).toISOString();
  return fixture.tries.map((t, i) => ({
    id: i + 1,
    taskId: t.taskId,
    skillId: fixture.item.skillId,
    topic: t.topic,
    text: t.text,
    passed: false,
    revealed: t.closed === true,
    practice: false,
    date: t.closed ? at(1) : at(0),
    result: {
      verdicts: [{ id: fixture.item.itemId, verdict: "not_yet", evidence: t.evidence, reason: "Not yet.", fault: fixture.fault, questions: t.questions || [], ...(t.hidden ? { answer: t.hidden } : {}) }],
    },
  }));
}

// Every text of a set a learner reads (for the leak report).
function textsOf(set) {
  const out = [...set.see.examples];
  if (set.see.pair) out.push(set.see.pair.change, set.see.pair.note);
  for (const kind of ["spot", "finish", "write"]) {
    for (const item of set[kind]) out.push(item.point, item.example, ...(item.options || []).map((o) => o.text));
  }
  return out.filter(Boolean);
}

async function main() {
  const only = process.argv.slice(2);
  const files = fs.readdirSync(FOLDER).filter((name) => name.endsWith(".json") && (only.length === 0 || only.some((part) => name.includes(part)))).sort();
  if (files.length === 0) {
    console.log("No .json fixtures found in test-practice/.");
    return;
  }
  // Per fixture: 1 set call (the task model), up to 2 checks of tailored Spot it items and the judge answers.
  const fixtures = files.map((file) => JSON.parse(fs.readFileSync(path.join(FOLDER, file), "utf8")));
  const calls = fixtures.reduce((n, f) => n + 1 + 2 + f.judge.length, 0);
  // The most one of these calls has cost at list prices: about 1.5 cents on average (the set call is the big one).
  if (!openRealApiGate({ script: "test-practice", calls, listUsdPerCall: 0.015 })) return;

  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
  const runFolder = path.join(RESULTS_FOLDER, "practice_" + stamp);
  fs.mkdirSync(runFolder, { recursive: true });

  // The calls of this run are logged in ai_calls with the purpose "test_run" (not "practice_set"), so the run's
  // cost can be added up and the app's own practice costs stay apart.
  const firstCallId = (db.prepare("SELECT MAX(id) AS id FROM ai_calls").get().id || 0) + 1;
  const ask = (request, userId) => askSmallModel({ ...request, purpose: "test_run" }, userId);
  const levels = loadLevels();
  const now = new Date();

  const summary = [];
  let mismatches = 0;
  const miss = (line) => {
    mismatches++;
    summary.push("  MISMATCH: " + line);
  };

  for (const fixture of fixtures) {
    const level = fixture.level || "C1";
    const { curriculum } = levels[level];
    const content = loadMovePractice(curriculum);
    const profile = { targetLevel: level, goal: "General" };
    process.stdout.write("Building " + fixture.name + " ... ");
    summary.push("== " + fixture.name + " (" + level + ", " + fixture.move + ") ==");
    try {
      const attempts = attemptsOf(fixture, now);
      const open = attempts.find((a) => !a.revealed);
      const built = await buildSet(ask, { move: fixture.move, curriculum, content, attempts, item: fixture.item, fault: fixture.fault, openTaskId: open ? open.taskId : null, level: profile, userId: 1, now });
      fs.writeFileSync(path.join(runFolder, fixture.name + ".set.json"), JSON.stringify(built, null, 2));
      const kept = built.tailoredKept;
      const keptCount = kept.see + kept.spot + kept.finish + kept.write;
      summary.push("  source " + built.source + "; tailored items kept " + keptCount + " of 8 (see " + kept.see + ", spot " + kept.spot + ", finish " + kept.finish + ", write " + kept.write + "), pair " + (kept.pair ? "yes" : "no") + "; dropped " + built.dropped.length);
      for (const d of built.dropped) summary.push("    dropped " + d.part + "[" + d.index + "]: " + d.problem);
      if (fixture.expect.source && built.source !== fixture.expect.source) miss("source is " + built.source + ", expected " + fixture.expect.source);
      if (keptCount < fixture.expect.minKept) miss("only " + keptCount + " tailored items kept, expected at least " + fixture.expect.minKept);
      if (fixture.expect.pair === true && !kept.pair) miss("no pair");
      // Nothing in the set may copy four words of the open task's hidden answer (code checks it; this proves it on real output).
      const leak = openLeak(attempts, openTaskIds(attempts, now));
      const copied = textsOf(built.set).map((text) => leakOf(text, leak)).filter(Boolean);
      summary.push("  words of the hidden answer in the set: " + (copied.length === 0 ? "none" : copied.join(" | ")));
      if (copied.length > 0) miss("the set copies words of the open task's hidden answer");
      const { set } = built;
      summary.push("  see: " + set.see.examples.join("  //  "));
      if (set.see.pair) summary.push("  pair: you: " + set.see.pair.you + "  ->  " + set.see.pair.change + (set.see.pair.note ? "  [" + set.see.pair.note + "]" : ""));
      for (const [i, s] of set.spot.entries()) summary.push("  spot " + i + ": " + s.point + (s.example ? " / " + s.example : "") + "  ->  " + s.options.map((o) => o.kind + ": " + o.text).join("  |  "));
      for (const [i, f] of set.finish.entries()) summary.push("  finish " + i + ": " + f.point + (f.example ? " / " + f.example : ""));
      for (const [i, w] of set.write.entries()) summary.push("  write " + i + ": " + w.point + (w.example ? " / " + w.example : ""));
      for (const [i, f] of set.fix.entries()) summary.push("  fix " + i + ": " + f.sentence + "  hints: " + f.hints.join(" / "));
      console.log(built.source + ", " + keptCount + " tailored kept");
    } catch (error) {
      mismatches++;
      summary.push("  FAILED: " + error.message);
      console.log("FAILED: " + error.message);
    }

    const skill = curriculum.skills.find((s) => s.id === fixture.item.skillId);
    const itemText = skill.checklist.find((i) => i.id === fixture.item.itemId).text;
    for (const test of fixture.judge) {
      process.stdout.write("Judging " + fixture.name + " / " + test.name + " ... ");
      try {
        const judged = await judgeAnswer(ask, { move: fixture.move, itemText, step: test.step, given: test.given, answer: test.answer, level: profile, curriculum, askedBefore: 0, userId: 1, skillId: fixture.item.skillId });
        const ok = judged.verdict === test.expect;
        if (!ok) mismatches++;
        summary.push("  judge " + test.name + " | expected " + test.expect + " | got " + judged.verdict + " | " + (ok ? "OK" : "MISMATCH") + (judged.called ? "" : " (free check, no model call)"));
        summary.push("    answer: " + test.answer);
        summary.push("    line: " + judged.line + (judged.question ? "  question: " + judged.question : ""));
        console.log(ok ? "OK" : "MISMATCH");
      } catch (error) {
        mismatches++;
        summary.push("  judge " + test.name + " | FAILED: " + error.message);
        console.log("FAILED: " + error.message);
      }
    }
    summary.push("");
  }

  const cost = db.prepare("SELECT SUM(cost_usd) AS usd FROM ai_calls WHERE id >= ? AND purpose = 'test_run'").get(firstCallId).usd || 0;
  const total = fixtures.length + fixtures.reduce((n, f) => n + f.judge.length, 0);
  summary.push(total - mismatches + " of " + total + " checks as expected" + (mismatches > 0 ? " (" + mismatches + " mismatches)." : "."));
  summary.push("Total cost (estimate): $" + cost.toFixed(3));
  fs.writeFileSync(path.join(runFolder, "summary.txt"), summary.join("\n") + "\n");
  console.log("\n" + summary.join("\n"));
  console.log("\nSaved to " + runFolder);
}

main();
