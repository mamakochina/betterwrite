// Runs every essay in the "test-essays" folder through the AI and saves the results.
// Run it with: npm run test-essays
// Each run makes a new dated folder in "test-results", so you can compare runs.
// This costs real money (a few cents per essay), so it only runs when you ask.
const fs = require("node:fs");
const path = require("node:path");
const { analyzeEssay } = require("./analyze");
const { openRealApiGate } = require("./real-api-gate");
const { loadCurriculum } = require("./curriculum");
const { skillsToJudge } = require("./skill-uses");

// The samples are checked as if I had passed the first 10 skills of the ladder, so the check is
// asked which of them each essay shows (skill_uses). Used to see that the model is strict.
const { curriculum } = loadCurriculum();
const PASSED = curriculum.skills.slice(0, 10).map((s) => ({ taskId: "t-" + s.id, skillId: s.id, topic: "x", passed: true, date: "2026-01-01T10:00:00Z" }));
const SKILLS = skillsToJudge(curriculum.skills, PASSED);

const ESSAY_FOLDER = path.join(__dirname, "test-essays");
const RESULTS_FOLDER = path.join(__dirname, "test-results");

async function main() {
  const files = fs.readdirSync(ESSAY_FOLDER).filter((name) => name.endsWith(".txt")).sort();
  if (files.length === 0) {
    console.log("No .txt essays found in test-essays/.");
    return;
  }

  // Real money: one AI call per file. It only runs with CONFIRM_REAL_API=yes, and never when it
  // could pass this month's budget (real-api-gate.js). The most one call may cost: a full essay analysis has cost up to about $0.06 at list prices.
  if (!openRealApiGate({ script: "test-essays", calls: files.length, listUsdPerCall: 0.06 })) return;

  // Folder name like 2026-10-10_14-30-05 (colons are not allowed in Windows file names).
  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
  const runFolder = path.join(RESULTS_FOLDER, stamp);
  fs.mkdirSync(runFolder, { recursive: true });

  const summary = [];
  let totalCost = 0;

  // One essay at a time (not in parallel), to stay gentle on rate limits.
  for (const file of files) {
    const name = path.basename(file, ".txt");
    const text = fs.readFileSync(path.join(ESSAY_FOLDER, file), "utf8");
    process.stdout.write("Analyzing " + name + " ... ");

    try {
      const { analysis, costUsd } = await analyzeEssay(text, 1, "test_run", [], SKILLS);
      fs.writeFileSync(path.join(runFolder, name + ".json"), JSON.stringify(analysis, null, 2));

      const tags = analysis.issues.map((issue) => issue.pattern).join(", ") || "none";
      const cost = costUsd === null ? "unknown cost" : "$" + costUsd.toFixed(3);
      totalCost += costUsd || 0;
      // The thinking tags (move/fault) of the idea notes and of the target feedback.
      const thinking = analysis.issues.filter((issue) => issue.move).map((issue) => issue.move + "/" + (issue.fault || "-") + " on '" + issue.quote + "'");
      if (analysis.target_move) thinking.push("target: " + analysis.target_move + "/" + (analysis.target_fault || "-") + " on '" + analysis.target_quote + "'");
      summary.push(name + " | " + analysis.band + " | issues: " + tags + " | thinking: " + (thinking.join("; ") || "none") + " | mistakes tagged: " + analysis.mistakes.length + " | correct uses: " + (analysis.correct_uses || []).length + " | skills shown: " + (analysis.skill_uses || []).map((u) => u.id).join(", ") + " | " + cost);
      console.log("done");
    } catch (error) {
      // Save the error too, so a failed essay is visible in the results.
      fs.writeFileSync(path.join(runFolder, name + ".json"), JSON.stringify({ error: error.message }, null, 2));
      summary.push(name + " | FAILED: " + error.message);
      console.log("FAILED: " + error.message);
    }
  }

  summary.push("");
  summary.push("Total cost (estimate): $" + totalCost.toFixed(3));
  fs.writeFileSync(path.join(runFolder, "summary.txt"), summary.join("\n") + "\n");

  console.log("\n" + summary.join("\n"));
  console.log("\nSaved to " + runFolder);
}

main();
