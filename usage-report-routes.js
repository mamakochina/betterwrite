// The web route for the private Problem log page (problems.html). server.js hands requests to
// handleUsageReportRoute().
//   GET /api/usage-report?days=30            the report as JSON (usage-report.js buildReport)
//   GET /api/usage-report?days=30&format=md  the same report as a Markdown download
// days is 7, 30 or "all" (any whole number from 1 to MAX_DAYS works too). Reads only my log rows;
// no AI call. For the paid version this must become admin-only: today it shows user 1's rows.
const { AnalysisError } = require("./analyze");
const { buildReport, reportToMarkdown, namesFromLevels, sinceFor } = require("./usage-report");
const { listUsage, logRouteError } = require("./usage-log");
const { currentUserId, isAdmin } = require("./people");

const DEFAULT_DAYS = 30;
const MAX_DAYS = 3650;

// "30" -> 30, "all" -> "all", nothing -> 30. Anything else is a 400.
function readDays(value) {
  if (value === null || value === "") return DEFAULT_DAYS;
  if (value === "all") return "all";
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new AnalysisError("days must be 7, 30 or all.", 400);
  return days;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

// Returns true if the request was for this route (and has been answered).
// levels = { C1: { curriculum, ... }, B2: ... } from server.js: only the skill and item names are used,
// from every level, because the log holds rows of every level I have learned.
function handleUsageReportRoute(request, response, urlPath, levels) {
  if (request.method !== "GET" || urlPath !== "/api/usage-report") return false;

  // The Problem log is the owner's tool: only the admin (AYB) may read it.
  if (!isAdmin()) {
    response.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: "The problem log is for the owner only." }));
    return true;
  }

  try {
    const query = new URL(request.url, "http://localhost").searchParams;
    const days = readDays(query.get("days"));
    const now = new Date();
    const since = sinceFor(days, now);
    const rows = listUsage(currentUserId(), since || "0000-01-01T00:00:00.000Z");
    const report = buildReport(rows, { since, now, names: namesFromLevels(levels) });
    report.days = days;

    if (query.get("format") === "md") {
      const name = "usage_" + now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + ".md";
      response.writeHead(200, {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="' + name + '"',
      });
      response.end(reportToMarkdown(report));
      return true;
    }
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(report));
  } catch (error) {
    const status = typeof error.status === "number" ? error.status : 500;
    if (status >= 500) console.error("Could not build the problem log report:", error);
    logRouteError(currentUserId(), urlPath, error);
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: status === 400 ? error.message : "Could not load the problem log. Check the server window." }));
  }
  return true;
}

module.exports = { handleUsageReportRoute, readDays };
