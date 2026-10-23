// Runs every plan in the "test-think" folder through the Think first check and saves the results.
// Run it with: npm run test-think (it must be started with CONFIRM_REAL_API=yes, see real-api-gate.js).
// Each run makes a new dated folder in "test-results" (think_<date-time>), so you can compare runs.
// This costs real money (about 2 cents per plan, the mid model), so it only runs when you ask.
//
// Each .json file in test-think is one plan: { skill, topic, notes, expect, flag?, why, level? }.
// level (optional): "B2" for a plan of a B2 skill (its id starts with b2-); the plan is checked with the B2 curriculum
// and the prompt for a learner who aims at B2. Nothing = C1.
// notes: one string per row of the skill's `think` field ("" for an empty row).
// expect: "ready" or "not_ready". "Ready" must mean that the plan would pass the skill's idea
// points at C1, so a plan the task check failed must be "not_ready", and a plan whose writing
// passed must be "ready".
// flag (optional): row numbers (1 = the first row) that must each be marked: a fault under the
// note, or the note marked unclear.
// To run only some plans, name them (part of a file name is enough):
//   npm run test-think -- cause-chain-1 example-comment
const fs = require("node:fs");
const path = require("node:path");
const db = require("./db");
const { loadCurriculum } = require("./curriculum");
const { checkThinking } = require("./think-check");
const { askSmallModel } = require("./hint-ai");
const { faultById } = require("./reasoning");
const { openRealApiGate } = require("./real-api-gate");

const PLAN_FOLDER = path.join(__dirname, "test-think");
const RESULTS_FOLDER = path.join(__dirname, "test-results");
const READER = (level) => ({ targetLevel: level, goal: "General" });

// Where the page shows each problem: row number (1-based) -> lines like "jump: Q1 / Q2".
function marksOf(result) {
  const marks = new Map();
  const add = (row, line) => {
    if (!marks.has(row)) marks.set(row, []);
    marks.get(row).push(line);
  };
  for (const row of result.rows) if (!row.ok) add(row.index + 1, "unclear: " + row.reason);
  for (const arrow of result.arrows) {
    if (arrow.status === "clear") continue;
    const fault = faultById(arrow.status);
    const row = fault && fault.on === "first" ? arrow.fromIndex : arrow.toIndex;
    add(row + 1, arrow.status + (arrow.questions.length > 0 ? ": " + arrow.questions.join(" / ") : ""));
  }
  return marks;
}

// "OK" or "MISMATCH: why".
function compare(plan, result, marks) {
  if (plan.expect === "ready" && !result.ready) return "MISMATCH: should be ready";
  if (plan.expect === "not_ready" && result.ready) return "MISMATCH: should not be ready";
  const missing = (plan.flag || []).filter((row) => !marks.has(row));
  if (missing.length > 0) return "MISMATCH: should also mark note " + missing.join(", ");
  return "OK";
}

async function main() {
  const curricula = { C1: loadCurriculum().curriculum, B2: loadCurriculum(__dirname, "B2").curriculum };
  const only = process.argv.slice(2);
  const files = fs
    .readdirSync(PLAN_FOLDER)
    .filter((name) => name.endsWith(".json") && (only.length === 0 || only.some((part) => name.includes(part))))
    .sort();
  if (files.length === 0) {
    console.log("No .json plans found in test-think/.");
    return;
  }

  // The most one think check has cost at list prices: about $0.02 (mid model, no caching).
  if (!openRealApiGate({ script: "test-think", calls: files.length, listUsdPerCall: 0.02 })) return;

  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
  const runFolder = path.join(RESULTS_FOLDER, "think_" + stamp);
  fs.mkdirSync(runFolder, { recursive: true });

  // The calls of this run are logged in ai_calls with the purpose "test_run" (not "think_check"),
  // so the run's cost can be added up and the app's own think-check costs stay apart.
  const firstCallId = (db.prepare("SELECT MAX(id) AS id FROM ai_calls").get().id || 0) + 1;
  const ask = (request, userId) => askSmallModel({ ...request, purpose: "test_run" }, userId);

  const summary = [];
  let mismatches = 0;
  for (const file of files) {
    const name = path.basename(file, ".json");
    process.stdout.write("Checking " + name + " ... ");
    try {
      const plan = JSON.parse(fs.readFileSync(path.join(PLAN_FOLDER, file), "utf8"));
      const level = plan.level || "C1";
      const skill = (curricula[level] || { skills: [] }).skills.find((s) => s.id === plan.skill);
      if (!skill) throw new Error("No skill with the id " + plan.skill + " on level " + level);
      const result = await checkThinking({ skill, topic: plan.topic, notes: plan.notes, level: READER(level), goal: level }, ask);
      fs.writeFileSync(path.join(runFolder, name + ".json"), JSON.stringify(result, null, 2));
      const marks = marksOf(result);
      const verdict = compare(plan, result, marks);
      if (verdict !== "OK") mismatches++;
      summary.push(name + " | expected " + plan.expect + " | got " + (result.ready ? "ready" : "not_ready") + " | " + verdict);
      for (const [row, lines] of [...marks].sort((a, b) => a[0] - b[0])) {
        for (const line of lines) summary.push("  note " + row + " (" + plan.notes[row - 1] + ") " + line);
      }
      console.log(verdict);
    } catch (error) {
      mismatches++;
      fs.writeFileSync(path.join(runFolder, name + ".json"), JSON.stringify({ error: error.message }, null, 2));
      summary.push(name + " | FAILED: " + error.message);
      console.log("FAILED: " + error.message);
    }
  }

  const cost = db.prepare("SELECT SUM(cost_usd) AS usd FROM ai_calls WHERE id >= ? AND purpose = 'test_run'").get(firstCallId).usd || 0;
  summary.push("");
  summary.push(files.length - mismatches + " of " + files.length + " as expected.");
  summary.push("Total cost (estimate): $" + cost.toFixed(3));
  fs.writeFileSync(path.join(runFolder, "summary.txt"), summary.join("\n") + "\n");
  console.log("\n" + summary.join("\n"));
  console.log("\nSaved to " + runFolder);
}

main();
