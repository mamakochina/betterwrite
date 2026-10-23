// Runs every task answer in the "test-tasks" folder through the task check and saves the results.
// Run it with: npm run test-tasks
// Each run makes a new dated folder in "test-results" (tasks_<date-time>), so you can compare runs.
// This costs real money (a few cents per answer), so it only runs when you ask.
// Each answer runs the check the way the app does (task-check.js): the fast check (its time and
// output tokens are printed, because the page waits for it), the records for the ledger (tags and
// phrase uses), and the C1 version (the B2 version for a B2 answer) when the answer passes or has c1MaxChanges.
//
// Each .json file in test-tasks is one answer: { skill, topic, expect, why, text, c1MaxChanges? }.
// The skill can be on any level (C1 or B2, by its id); the answer is checked with that level's curriculum.
// expect is "pass", or the list of what should be "not yet": checklist ids, "accuracy",
// "on_topic", or a small thing that blocks the pass as "small:<id>" (for example "small:capital").
// followsFrom (optional): the file of the weak answer this one rewrites by answering the questions
// the check asked about it (a follow-through: it should pass). Only shown in the result line.
// To run only some answers, name them (part of a file name is enough):
//   npm run test-tasks -- example-comment-3 noun-phrase-5
// c1MaxChanges (optional): the most changes the C1 version should make (for strong answers).
// phrases (optional): word bank phrases to send with the text, and how each should be judged:
// { "in many cases": "correct" } ("correct", "wrong" or "not_used").
// faults (optional): the thinking fault the check should give a not-yet idea item, as { "item id": "fault" }
// or { "item id": ["fault", "other fault"] } when several fit (see FAULTS in reasoning.js).
// tags (optional): how mistakes should be tagged, see tag-check.js, for example
// [{ "words": "bussiness", "oneOf": ["spelling"] }, { "words": "apply a ban", "not": ["other"] }].
const fs = require("node:fs");
const path = require("node:path");
const { loadLevels } = require("./curriculum");
const { checkTask, writeTaskC1, checkTaskRecords } = require("./task-check");
const { openRealApiGate } = require("./real-api-gate");
const { checkTags } = require("./tag-check");
const { isIdeaItem } = require("./ladder");
const { placeAnswer, answerProblem } = require("./coach");
const { findSentence } = require("./guided-fix");

const TASK_FOLDER = path.join(__dirname, "test-tasks");
const RESULTS_FOLDER = path.join(__dirname, "test-results");

// Everything that came back "not yet": checklist ids and accuracy, "on_topic", and the small
// things that block the pass ("small:capital", "small:final_punctuation").
function notYetIds(result) {
  const ids = result.verdicts.filter((v) => v.verdict === "not_yet").map((v) => v.id);
  if (result.on_topic && result.on_topic.verdict === "not_yet") ids.push("on_topic");
  for (const thing of result.small_things || []) if (thing.blocking) ids.push("small:" + thing.id);
  return ids;
}

// Compares the check with what the answer should get. Returns "OK" or "MISMATCH: why".
function compare(answer, passed, notYet, c1, phraseUses, mistakes, verdicts = [], level = "C1") {
  const { expect } = answer;
  if (expect === "pass" && !passed) return "MISMATCH: should pass";
  if (expect !== "pass" && passed) return "MISMATCH: should be not yet";
  if (expect !== "pass") {
    const missing = expect.filter((id) => !notYet.includes(id));
    if (missing.length > 0) return "MISMATCH: should also be not yet: " + missing.join(", ");
  }
  if (answer.c1MaxChanges !== undefined) {
    if (!c1) return "MISMATCH: no " + level + " version";
    if (c1.changes.length > answer.c1MaxChanges) {
      return "MISMATCH: the " + level + " version should change at most " + answer.c1MaxChanges + ", it made " + c1.changes.length;
    }
  }
  for (const [phrase, expected] of Object.entries(answer.phrases || {})) {
    const judged = phraseUses.find((u) => u.phrase === phrase);
    if (!judged || judged.use !== expected) return "MISMATCH: \"" + phrase + "\" should be " + expected + ", got " + (judged ? judged.use : "nothing");
  }
  for (const [itemId, expected] of Object.entries(answer.faults || {})) {
    const judged = verdicts.find((v) => v.id === itemId);
    const allowed = [].concat(expected);
    if (!judged || !allowed.includes(judged.fault)) return "MISMATCH: fault of \"" + itemId + "\" should be " + allowed.join(" or ") + ", got " + (judged && judged.fault ? judged.fault : "none");
  }
  const tagProblem = checkTags(answer.tags, mistakes);
  if (tagProblem) return "MISMATCH: tag: " + tagProblem;
  return "OK";
}

// "upgrade: many -> numerous", or "no upgrade".
function upgradeLine(result) {
  const [upgrade] = result.word_upgrade || [];
  return upgrade ? "upgrade: " + upgrade.from + " -> " + upgrade.to : "no upgrade";
}

// The thinking questions of every not-yet idea item, one line each, so they can be read ("none"
// means the item is an idea item that came back with no (kept) question).
function questionLines(skill, result, text) {
  return result.verdicts
    .filter((v) => v.verdict === "not_yet" && isIdeaItem(skill, v.id))
    .map(
      (v) =>
        "  " + v.id + " fault: " + (v.fault || "none") +
        "\n  questions for " + v.id + ": " + (v.questions.length > 0 ? v.questions.map((q) => '"' + q + '"').join(" ") : "none") +
        "\n  hidden answer for " + v.id + ": " + (v.answer ? '"' + v.answer + '" (' + answerNote(text, v) + ")" : "none")
    );
}

// What the coach would do with the hidden answer of a not-yet idea item (coach.js): show it as it is, or
// not show it because it is not my own sentence plus a small piece (answerProblem()).
function answerNote(text, v) {
  const place = placeAnswer(text, findSentence(text, v.evidence), v.answer);
  if (!place) return "would NOT be shown: it repeats words of a sentence that stays";
  const problem = answerProblem(v.answer, place);
  return problem ? "would NOT be shown: " + problem : "would be shown " + (place.replaces ? "in place of one of my sentences" : "as a new sentence");
}

// "C1 version: 2 changes" ("B2 version" for a B2 answer), why there is none (dropped as broken), or that it was not asked for.
function c1Line(c1, level = "C1") {
  if (c1 === undefined) return "no " + level + " version asked (not a pass)";
  return c1 ? level + " version: " + c1.changes.length + (c1.changes.length === 1 ? " change" : " changes") : "no " + level + " version (dropped)";
}

async function main() {
  const levels = Object.values(loadLevels()).map((content) => content.curriculum);
  const only = process.argv.slice(2); // part of a file name each, or nothing for every answer
  const files = fs
    .readdirSync(TASK_FOLDER)
    .filter((name) => name.endsWith(".json") && (only.length === 0 || only.some((part) => name.includes(part))))
    .sort();
  if (files.length === 0) {
    console.log("No .json answers found in test-tasks/.");
    return;
  }

  // Real money: one AI call per file. It only runs with CONFIRM_REAL_API=yes, and never when it
  // could pass this month's budget (real-api-gate.js). The most one call may cost: a task check has cost up to about $0.04 at list prices.
  if (!openRealApiGate({ script: "test-tasks", calls: files.length, listUsdPerCall: 0.05 })) return;

  // Folder name like tasks_2026-10-11_14-30-05 (colons are not allowed in Windows file names).
  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
  const runFolder = path.join(RESULTS_FOLDER, "tasks_" + stamp);
  fs.mkdirSync(runFolder, { recursive: true });

  const summary = [];
  let totalCost = 0;
  let mismatches = 0;

  // One answer at a time (not in parallel), to stay gentle on rate limits. Files are sorted by
  // name, so answers for the same skill run one after another and can reuse the cached prompt.
  for (const file of files) {
    const name = path.basename(file, ".json");
    process.stdout.write("Checking " + name + " ... ");

    try {
      const answer = JSON.parse(fs.readFileSync(path.join(TASK_FOLDER, file), "utf8"));
      const curriculum = levels.find((c) => c.skills.some((s) => s.id === answer.skill));
      if (!curriculum) throw new Error("No skill with the id " + answer.skill);
      const skill = curriculum.skills.find((s) => s.id === answer.skill);

      const phrases = Object.keys(answer.phrases || {});
      const input = { curriculum, skill, topic: answer.topic, text: answer.text, phrases, purpose: "test_run", level: { targetLevel: curriculum.level } };
      const outcome = await checkTask(input);
      const { records, costUsd: recordsCost } = await checkTaskRecords({ ...input, purpose: "test_run_records" });
      Object.assign(outcome.result, records);
      outcome.costUsd = (outcome.costUsd || 0) + (recordsCost || 0);
      if (outcome.passed || answer.c1MaxChanges !== undefined) {
        try {
          const written = await writeTaskC1({ ...input, result: outcome.result, purpose: "test_run_c1" });
          outcome.result.c1_version = written.c1Version;
          outcome.costUsd += written.costUsd || 0;
        } catch (error) {
          outcome.result.c1_version = null; // "no C1 version (dropped)" in the summary
        }
      }
      fs.writeFileSync(path.join(runFolder, name + ".json"), JSON.stringify(outcome, null, 2));

      const notYet = notYetIds(outcome.result);
      const c1 = outcome.result.c1_version;
      const verdict = compare(answer, outcome.passed, notYet, c1, outcome.result.phrase_uses, outcome.result.mistakes, outcome.result.verdicts, curriculum.level);
      if (verdict !== "OK") mismatches++;
      const got = outcome.passed ? "pass" : "not yet (" + notYet.join(", ") + ")";
      const expected = answer.expect === "pass" ? "pass" : "not yet (" + answer.expect.join(", ") + ")";
      const cost = outcome.costUsd === null ? "unknown cost" : "$" + outcome.costUsd.toFixed(4);
      totalCost += outcome.costUsd || 0;
      const fast = "fast check " + (outcome.ms / 1000).toFixed(1) + " s, " + outcome.outputTokens + " output tokens";
      summary.push(name + (answer.followsFrom ? " (follows " + answer.followsFrom + ")" : "") + " | expected " + expected + " | got " + got + " | " + verdict + " | " + fast + " | " + c1Line(c1, curriculum.level) + " | " + upgradeLine(outcome.result) + " | " + cost + " | cached tokens read: " + outcome.cacheReadTokens);
      summary.push(...questionLines(skill, outcome.result, answer.text));
      console.log(verdict);
    } catch (error) {
      // Save the error too, so a failed answer is visible in the results.
      mismatches++;
      fs.writeFileSync(path.join(runFolder, name + ".json"), JSON.stringify({ error: error.message }, null, 2));
      summary.push(name + " | FAILED: " + error.message);
      console.log("FAILED: " + error.message);
    }
  }

  summary.push("");
  summary.push(files.length - mismatches + " of " + files.length + " as expected.");
  summary.push("Total cost (estimate): $" + totalCost.toFixed(3));
  fs.writeFileSync(path.join(runFolder, "summary.txt"), summary.join("\n") + "\n");

  console.log("\n" + summary.join("\n"));
  console.log("\nSaved to " + runFolder);
}

main();
