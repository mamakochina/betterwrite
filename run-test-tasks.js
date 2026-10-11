// Runs every task answer in the "test-tasks" folder through the task check and saves the results.
// Run it with: npm run test-tasks
// Each run makes a new dated folder in "test-results" (tasks_<date-time>), so you can compare runs.
// This costs real money (about a cent per answer), so it only runs when you ask.
//
// Each .json file in test-tasks is one answer: { skill, topic, expect, why, text }.
// expect is "pass", or the list of checklist ids (or "accuracy") that should be "not yet".
const fs = require("node:fs");
const path = require("node:path");
const { loadCurriculum } = require("./curriculum");
const { checkTask } = require("./task-check");

const TASK_FOLDER = path.join(__dirname, "test-tasks");
const RESULTS_FOLDER = path.join(__dirname, "test-results");

// Compares the check with what the answer should get. Returns "OK" or "MISMATCH: why".
function compare(expect, passed, notYet) {
  if (expect === "pass") return passed ? "OK" : "MISMATCH: should pass";
  if (passed) return "MISMATCH: should be not yet";
  const missing = expect.filter((id) => !notYet.includes(id));
  return missing.length === 0 ? "OK" : "MISMATCH: should also be not yet: " + missing.join(", ");
}

async function main() {
  const { curriculum } = loadCurriculum();
  const files = fs.readdirSync(TASK_FOLDER).filter((name) => name.endsWith(".json")).sort();
  if (files.length === 0) {
    console.log("No .json answers found in test-tasks/.");
    return;
  }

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
      const skill = curriculum.skills.find((s) => s.id === answer.skill);
      if (!skill) throw new Error("No skill with the id " + answer.skill);

      const outcome = await checkTask({ curriculum, skill, topic: answer.topic, text: answer.text, purpose: "test_run" });
      fs.writeFileSync(path.join(runFolder, name + ".json"), JSON.stringify(outcome, null, 2));

      const notYet = outcome.result.verdicts.filter((v) => v.verdict === "not_yet").map((v) => v.id);
      const verdict = compare(answer.expect, outcome.passed, notYet);
      if (verdict !== "OK") mismatches++;
      const got = outcome.passed ? "pass" : "not yet (" + notYet.join(", ") + ")";
      const expected = answer.expect === "pass" ? "pass" : "not yet (" + answer.expect.join(", ") + ")";
      const cost = outcome.costUsd === null ? "unknown cost" : "$" + outcome.costUsd.toFixed(4);
      totalCost += outcome.costUsd || 0;
      summary.push(name + " | expected " + expected + " | got " + got + " | " + verdict + " | " + cost + " | cached tokens read: " + outcome.cacheReadTokens);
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
