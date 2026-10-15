// Writes the problem log report. Run it with: npm run usage-report
//   npm run usage-report                 the last 30 days
//   npm run usage-report -- --days 7     the last 7 days
//   npm run usage-report -- --days all   everything
// It reads the usage_log table (usage-log.js) and writes:
//   reports/usage_<date>.md              the 6 sections (usage-report.js), to give to Claude
//   reports/test-task-drafts/<id>.json   one draft test-task for every "Not helpful" vote on Today
// A draft has expect "DECIDE": only I decide the right verdict. When it is confirmed, move the
// file into test-tasks/ and set expect (see test-tasks/README.md).
// It makes no AI call, so it costs nothing and needs no .env file. The reports/ folder is
// ignored by Git, because it holds my writing.
const fs = require("node:fs");
const path = require("node:path");
const { buildReport, reportToMarkdown, draftOf, namesFromCurriculum } = require("./usage-report");

const DEFAULT_DAYS = 30;
const USER_ID = 1; // the only user until we add login
const REPORTS_FOLDER = path.join(__dirname, "reports");

// "--days 7" -> 7, "--days all" -> "all", nothing -> 30. Throws a plain sentence for a bad value.
function parseDays(args) {
  const at = args.indexOf("--days");
  if (at === -1) return DEFAULT_DAYS;
  const value = args[at + 1];
  if (value === "all") return "all";
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1) throw new Error('--days needs a whole number of days, or "all". For example: --days 7');
  return days;
}

// The ISO date the report starts at, or null for everything.
function sinceFor(days, now = new Date()) {
  if (days === "all") return null;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

// This computer's calendar date, as 2026-10-15.
function localDate(now) {
  const pad = (n) => String(n).padStart(2, "0");
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
}

// Writes the report file and the drafts into `folder`. Returns { file, drafts: [paths] }.
function writeReport(rows, { days, folder, now = new Date(), names }) {
  const report = buildReport(rows, { since: sinceFor(days, now), now, names });
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "usage_" + localDate(now) + ".md");
  fs.writeFileSync(file, reportToMarkdown(report));

  const drafts = [];
  for (const entry of report.feedback.notHelpful) {
    const draft = draftOf(entry);
    if (!draft) continue;
    const draftFolder = path.join(folder, "test-task-drafts");
    fs.mkdirSync(draftFolder, { recursive: true });
    const draftFile = path.join(draftFolder, entry.id + ".json");
    fs.writeFileSync(draftFile, JSON.stringify(draft, null, 2) + "\n");
    drafts.push(draftFile);
  }
  return { file, drafts, report };
}

function main() {
  const days = parseDays(process.argv.slice(2));
  // Loaded here, so the tests can use the functions above without opening the real database.
  const { listUsage } = require("./usage-log");
  const { loadCurriculum } = require("./curriculum");
  const rows = listUsage(USER_ID, sinceFor(days) || "0000-01-01T00:00:00.000Z");
  const { file, drafts, report } = writeReport(rows, {
    days,
    folder: REPORTS_FOLDER,
    names: namesFromCurriculum(loadCurriculum().curriculum),
  });
  console.log("Report: " + path.relative(__dirname, file) + " (" + report.rowCount + " log rows, " + (days === "all" ? "all time" : "last " + days + " days") + ")");
  console.log(drafts.length + (drafts.length === 1 ? " draft test-task" : " draft test-tasks") + " in reports/test-task-drafts/");
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { parseDays, sinceFor, writeReport, localDate, DEFAULT_DAYS };
