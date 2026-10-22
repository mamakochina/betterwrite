// Runs every sample answer in the "test-levels" folder through the placement check or the C1 level
// check, and saves the results. Run it with: npm run test-levels
// Each run makes a new dated folder in "test-results" (levels_<date-time>), so you can compare runs.
// This costs real money (the strong model, a few cents per answer), so it only runs when you ask.
// To run only some answers (and pay for only those), name them (part of a file name is enough):
//   CONFIRM_REAL_API=yes npm run test-levels -- b2
//
// Each .json file in test-levels is one answer (see test-levels/README.md):
// - placement: { kind: "placement", topic, text, expect: { shown, notShown, bands } }
// - level:     { kind: "level", question, text, expect: { bands } }
// - level (optional, both kinds): "C1" (the default) or "B2": which level's check the sample is for.
const fs = require("node:fs");
const path = require("node:path");
const { loadLevels } = require("./curriculum");
const { checkPlacement, checkLevel } = require("./level-ai");
const { shownSkills } = require("./placement");
const { openRealApiGate } = require("./real-api-gate");

const LEVEL_FOLDER = path.join(__dirname, "test-levels");
const RESULTS_FOLDER = path.join(__dirname, "test-results");

// Compares the answer with what it should get. Returns "OK" or "MISMATCH: why".
function compare(answer, band, shown) {
  const { expect } = answer;
  const problems = [];
  if (!expect.bands.includes(band)) problems.push("band should be " + expect.bands.join(" or ") + ", got " + band);
  if (shown) {
    const missing = (expect.shown || []).filter((id) => !shown.includes(id));
    const extra = (expect.notShown || []).filter((id) => shown.includes(id));
    if (missing.length > 0) problems.push("should also show: " + missing.join(", "));
    if (extra.length > 0) problems.push("should not show: " + extra.join(", "));
  }
  return problems.length === 0 ? "OK" : "MISMATCH: " + problems.join("; ");
}

async function main() {
  const levels = loadLevels();
  const only = process.argv.slice(2); // part of a file name each, or nothing for every answer
  const files = fs
    .readdirSync(LEVEL_FOLDER)
    .filter((name) => name.endsWith(".json") && (only.length === 0 || only.some((part) => name.includes(part))))
    .sort();
  if (files.length === 0) {
    console.log("No .json answers found in test-levels/.");
    return;
  }

  // Real money: one AI call per file. It only runs with CONFIRM_REAL_API=yes, and never when it
  // could pass this month's budget (real-api-gate.js). The most one call may cost: a placement check has cost up to about $0.07 at list prices, a level check less.
  if (!openRealApiGate({ script: "test-levels", calls: files.length, listUsdPerCall: 0.07 })) return;

  // Folder name like levels_2026-10-12_14-30-05 (colons are not allowed in Windows file names).
  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
  const runFolder = path.join(RESULTS_FOLDER, "levels_" + stamp);
  fs.mkdirSync(runFolder, { recursive: true });

  const summary = [];
  let totalCost = 0;
  let mismatches = 0;

  // One answer at a time (not in parallel), to stay gentle on rate limits.
  for (const file of files) {
    const name = path.basename(file, ".json");
    process.stdout.write("Checking " + name + " ... ");

    try {
      const answer = JSON.parse(fs.readFileSync(path.join(LEVEL_FOLDER, file), "utf8"));
      const content = levels[answer.level || "C1"];
      if (!content) throw new Error("No curriculum for the level " + answer.level);
      const { curriculum } = content;
      const level = { targetLevel: curriculum.level };
      let outcome;
      let shown = null;
      if (answer.kind === "placement") {
        outcome = await checkPlacement({ curriculum, topic: answer.topic, text: answer.text, purpose: "test_run", level });
        shown = shownSkills(curriculum, outcome.result);
      } else if (answer.kind === "level") {
        outcome = await checkLevel({ curriculum, question: answer.question, text: answer.text, purpose: "test_run", level });
      } else {
        throw new Error('kind should be "placement" or "level"');
      }
      fs.writeFileSync(path.join(runFolder, name + ".json"), JSON.stringify(outcome, null, 2));

      const verdict = compare(answer, outcome.result.band, shown);
      if (verdict !== "OK") mismatches++;
      const cost = outcome.costUsd === null ? "unknown cost" : "$" + outcome.costUsd.toFixed(4);
      totalCost += outcome.costUsd || 0;
      const got = "band " + outcome.result.band + (shown ? " | shown (" + shown.length + "): " + shown.join(", ") : "");
      summary.push(name + " | " + got + " | " + verdict + " | " + cost);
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
