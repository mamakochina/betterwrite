// Runs every essay in the "test-essays" folder through the AI and saves the results.
// Run it with: npm run test-essays
// Each run makes a new dated folder in "test-results", so you can compare runs.
// This costs real money (a few cents per essay), so it only runs when you ask.
const fs = require("node:fs");
const path = require("node:path");
const { analyzeEssay } = require("./analyze");
const { openRealApiGate } = require("./real-api-gate");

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
      const { analysis, costUsd } = await analyzeEssay(text, 1, "test_run");
      fs.writeFileSync(path.join(runFolder, name + ".json"), JSON.stringify(analysis, null, 2));

      const tags = analysis.issues.map((issue) => issue.pattern).join(", ") || "none";
      const cost = costUsd === null ? "unknown cost" : "$" + costUsd.toFixed(3);
      totalCost += costUsd || 0;
      summary.push(name + " | " + analysis.band + " | issues: " + tags + " | mistakes tagged: " + analysis.mistakes.length + " | correct uses: " + (analysis.correct_uses || []).length + " | " + cost);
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
