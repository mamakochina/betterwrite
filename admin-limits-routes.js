// GET and POST /api/admin/limits: the admin's AI limits for other people (ai-limits.js), what they have spent, and
// each person's own cap. Everyone else gets a 403 and no data. Makes no AI call.
//   POST { paused, dailyUsd, monthlyUsd }  saves the general limits (each can come alone)
//   POST { userId, dailyUsd }              gives one person their own daily cap (dailyUsd null = follow the general cap)
const db = require("./db");
const { isAdmin } = require("./people");
const { getLimits, setLimits, setUserCap, userCap, dailyCapFor } = require("./ai-limits");
const { publicSpend, resumesText, toSqliteTime } = require("./cost-guard");

// One row per person except me: what they spent today and this month, and the daily cap that applies to them.
function peopleView(now = new Date()) {
  const startOfDay = toSqliteTime(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  const startOfMonth = toSqliteTime(new Date(now.getFullYear(), now.getMonth(), 1));
  const rows = db.prepare(`
    SELECT u.user_id AS id, u.name, c.email,
      COALESCE((SELECT SUM(cost_usd) FROM ai_calls a WHERE a.user_id = u.user_id AND a.created_at >= ?), 0) AS today,
      COALESCE((SELECT SUM(cost_usd) FROM ai_calls a WHERE a.user_id = u.user_id AND a.created_at >= ?), 0) AS month
    FROM users u LEFT JOIN clerk_accounts c ON c.user_id = u.user_id
    WHERE u.user_id != 1
  `).all(startOfDay, startOfMonth);
  return rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email || null,
      spentTodayUsd: row.today,
      spentMonthUsd: row.month,
      capUsd: dailyCapFor(row.id),
      customCap: userCap(row.id) !== null,
    }))
    .sort((a, b) => b.spentTodayUsd - a.spentTodayUsd || b.spentMonthUsd - a.spentMonthUsd || String(a.name).localeCompare(String(b.name)));
}

function view() {
  const spend = publicSpend();
  return {
    ...getLimits(),
    serverPaused: process.env.AI_PAUSED === "1", // the Fly setting: it pauses the AI even when the switch here is off
    spentTodayUsd: spend.todayUsd,
    spentMonthUsd: spend.monthUsd,
    peopleToday: spend.peopleToday,
    resumes: resumesText(),
    people: peopleView(),
  };
}

// Returns true when the request is for this route (the answer then comes later), like the other route files.
function handleAdminLimitsRoute(request, response, urlPath, readBody) {
  if (urlPath !== "/api/admin/limits" || (request.method !== "GET" && request.method !== "POST")) return false;
  answer(request, response, readBody);
  return true;
}

async function answer(request, response, readBody) {
  const send = (status, body) => {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify(body));
  };
  if (!isAdmin()) {
    send(403, { error: "The AI limits are for the owner only." });
    return;
  }
  try {
    if (request.method === "POST") {
      let body;
      try {
        body = JSON.parse(await readBody(request));
      } catch (error) {
        if (error.status) throw error;
        send(400, { error: "That request was not understood." });
        return;
      }
      if (body && typeof body === "object" && body.userId !== undefined) setUserCap(body.userId, body.dailyUsd === undefined ? NaN : body.dailyUsd);
      else setLimits(body);
    }
    send(200, view());
  } catch (error) {
    if (error.status && error.status < 500) {
      send(error.status, { error: error.message });
    } else {
      console.error("AI limits failed:", error);
      send(500, { error: "Could not load the AI limits. Check the server window." });
    }
  }
}

module.exports = { handleAdminLimitsRoute };
