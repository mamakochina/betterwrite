// A small web server using only Node's built-in tools.
// It sends the files from the "public" folder to the browser,
// and has a few API routes (today, words, freewrite, placement, level check, log, analyze, ledger, blueprint, progress, costs, export, import).
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");

require("./db"); // opens the database and creates the tables
const clerkAuth = require("./clerk-auth");
const analytics = require("./analytics");
const { analyzeEssay, AnalysisError } = require("./analyze");
const { askSmallModel } = require("./hint-ai");
const { handleGuidedFixRoute } = require("./guided-fix-routes");
const { handlePracticeRoute } = require("./practice-routes");

const { handleWarmup } = require("./warmup-routes");
const warmupAi = require("./warmup-ai");
const { saveAnalysisEvents, textProgressOf, freeWriteTrend, analysisIdOf, findAnalysisByText, getLedger, getAnalyses, countAnalyses, exportLedger, importLedger } = require("./ledger-store");
const { makeBlueprint } = require("./blueprint");
const { writeTopic } = require("./blueprint-ai");
const { makeProgress } = require("./progress");
const { getProfile, saveProfile } = require("./profile");
const { loadLevels, contentFor } = require("./curriculum");
const { checkTask, writeTaskC1, checkTaskRecords } = require("./task-check");
const { writeTaskStepUp } = require("./task-stepup");
const { handleTodayRoute } = require("./today-routes");
const { handleDailyWarmupRoute } = require("./daily-warmup-routes");
const { handleTodoRoute } = require("./todo-routes");
const { handleWordBankRoute } = require("./word-bank-routes");
const { handleLearnRoute } = require("./learn-routes");
const { handleMovesRoute } = require("./move-practice-routes");
const { handleFreeWriteRoute } = require("./free-write-routes");
const { checkDailyLimit, costSummary } = require("./cost-guard");
const { squash } = require("./validate");
const { resetUserData } = require("./reset");
const { checkPlacement, checkLevel } = require("./level-ai");
const { handleLevelRoute } = require("./level-routes");
const { handleLogRoute } = require("./log-routes");
const { handleReportRoute } = require("./report-routes");
const { handleUsageReportRoute } = require("./usage-report-routes");
const { handleAdminUsersRoute } = require("./admin-users-routes");
const { handleContactRoute } = require("./contact-routes");
const { handleAdminLimitsRoute } = require("./admin-limits-routes");
const { getPlacement, getLevelChecks } = require("./level-store");
const { levelHistory } = require("./level-check");
const { logUsage, logRouteError } = require("./usage-log");
const { summariseFreeWrite } = require("./check-summary");
const { getBank, savePhraseUses } = require("./word-bank-store");
const { findPhraseUses } = require("./word-bank");
const { checkMission, missionReport, TREND_TEXTS } = require("./mission");
const { getAttempts } = require("./task-store");
const { skillsToJudge } = require("./skill-uses");
const { saveSkillUses } = require("./skill-use-store");
const { saveFreeWriteThinking } = require("./reasoning-store");
const { offersAfterCheck } = require("./free-write-practice");
const { currentUserId, userIdFromCookie, runAs, isAdmin } = require("./people");
const { handleProfilesRoute } = require("./profiles-routes");

// The AI functions. Tests replace them with fake ones, so they never call the real API.
const ai = {
  analyze: analyzeEssay,
  writeTaskC1: (input) => writeTaskC1(input),
  writeTaskStepUp: (input) => writeTaskStepUp(input),
  checkTaskRecords: (input) => checkTaskRecords(input),
  askModel: askSmallModel,
  writeTopic,
  checkTask: (input) => checkTask(input),
  checkPlacement: (input) => checkPlacement(input),
  checkLevel: (input) => checkLevel(input),
};

// The curriculum of every level (C1, and B2 when its files exist) is read and checked once, at
// start. A broken file stops the server with the full list of problems, instead of failing halfway
// through a session. { C1: { curriculum, coreWords, topicWords, upgradeWords }, B2: ... }
const allLevels = loadLevels();

// The curriculum and word lists of the level the profile in this request is learning: the target
// level from Setup (B1 gets B2, C2 gets C1, no setup yet gets C1; see contentFor in curriculum.js).
function contentOfProfile() {
  const profile = getProfile(currentUserId());
  return contentFor(allLevels, profile ? profile.targetLevel : undefined);
}

const PORT = process.env.PORT || 3000; // the browser tests use a different port
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const PUBLIC_FOLDER = path.join(__dirname, "public");
const MAX_BODY_BYTES = 20 * 1024; // 1000 words is about 7 KB, so this is generous

if (!process.env.ANTHROPIC_API_KEY) {
  console.log("Note: ANTHROPIC_API_KEY is not set. Add it to the .env file to enable analysis.");
}

// Tells the browser what kind of file it is getting.
const FILE_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

// The text kinds of file worth gzipping.
const COMPRESSED_TYPES = new Set([".html", ".css", ".js", ".svg", ".txt", ".xml"]);

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

// Reads the whole request body as text. Rejects if it is too big.
function readBody(request, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    // The body can arrive in pieces, and a letter like "ë" or "’" (2 or 3 bytes) can be cut in two.
    // Reading the pieces as UTF-8 keeps such a letter whole (it became "��" before, 2026-10-23).
    request.setEncoding("utf8");
    let body = "";
    let tooBig = false;
    request.on("data", (chunk) => {
      if (tooBig) return; // ignore the rest, but let it finish arriving
      body += chunk;
      if (body.length > maxBytes) {
        tooBig = true;
        body = "";
      }
    });
    request.on("end", () => {
      if (tooBig) reject(new AnalysisError("That text is too long.", 413));
      else resolve(body);
    });
    request.on("error", reject);
  });
}

// Saves the word bank phrases I used in a Free write text, as the check judged them, so they
// count toward Tried and Owned (word-bank.js). A phrase the check called "not_used" (the words
// are there by chance) is not saved. The text is one session.
function saveFreeWritePhrases(sessionId, found, analysis) {
  const uses = [];
  for (const f of found) {
    const use = (analysis.phrase_uses || []).find((u) => u.phrase === f.phrase);
    if (use && use.use !== "not_used") uses.push({ phraseId: f.id, sentence: f.sentence, correct: use.use === "correct" });
  }
  savePhraseUses(currentUserId(), sessionId, "free_writing", uses);
}

async function handleAnalyze(request, response) {
  try {
    const body = JSON.parse(await readBody(request));
    if (!body || typeof body.text !== "string") {
      throw new AnalysisError("Send the essay as { \"text\": \"...\" }.", 400);
    }
    // The same text as a saved check (spaces and line breaks aside) gets that result back:
    // no AI call, no check used, and nothing saved again. So the same text always gets the same band.
    const last = findAnalysisByText(currentUserId(), body.text, squash);
    if (last) {
      logUsage(currentUserId(), "action", "reused", { where: "free_write" });
      sendJson(response, 200, { ...last.result, reused: true });
      return;
    }
    checkDailyLimit(currentUserId()); // an essay analysis counts as a check
    // My saved word bank phrases in the text: code finds them, the check says how each is used.
    const bank = getBank(currentUserId());
    const found = findPhraseUses(bank, body.text);
    // The ladder skills I have passed: the check says which of them this text clearly shows.
    const content = contentOfProfile();
    const skills = skillsToJudge(content.curriculum.skills, getAttempts(currentUserId()));
    const started = Date.now();
    const { analysis } = await ai.analyze(body.text, currentUserId(), "essay_analysis", found.map((f) => f.phrase), skills, content.curriculum);
    logUsage(currentUserId(), "check", "free_write", summariseFreeWrite({ analysis, text: body.text, ms: Date.now() - started }));
    // "progress" = what this text changed in my ledger ("What moved", and "New" / "Again" on
    // each note); "mission" = how the text did on the mission the page showed. Only for a
    // fresh check: a reused or past result saved nothing new.
    const extra = {};
    try {
      const sessionId = crypto.randomUUID();
      saveAnalysisEvents(currentUserId(), analysis, body.text, sessionId);
      saveFreeWritePhrases(sessionId, found, analysis);
      saveSkillUses(currentUserId(), sessionId, analysis.skill_uses || []);
      extra.progress = textProgressOf(currentUserId(), sessionId);
      // The thinking tags of the idea notes are evidence for "Your focus" (they never change the ledger), and the
      // Practice offers need the id of this check. A slip here never costs the rest of the result.
      try {
        saveFreeWriteThinking(currentUserId(), sessionId, analysis);
        extra.checkId = analysisIdOf(currentUserId(), sessionId);
        const offers = offersAfterCheck(currentUserId(), extra.checkId, content.curriculum);
        if (offers.length > 0) extra.practice = offers;
      } catch (error) {
        console.error("Could not save the thinking tags:", error);
      }
      const mission = checkMission(body.mission, { skills: content.curriculum.skills, bank });
      const trend = mission.pattern ? freeWriteTrend(currentUserId(), mission.pattern, TREND_TEXTS) : [];
      const report = missionReport(mission, analysis, found, trend, bank);
      if (report.goals > 0) extra.mission = report;
    } catch (error) {
      // The analysis worked, so still show it even if saving to the ledger failed.
      console.error("Could not save ledger events:", error);
    }
    sendJson(response, 200, { ...analysis, ...extra });
  } catch (error) {
    logRouteError(currentUserId(), "/api/analyze", error);
    if (error instanceof AnalysisError) {
      sendJson(response, error.status, { error: error.message });
    } else if (error instanceof SyntaxError) {
      sendJson(response, 400, { error: "That request was not valid JSON." });
    } else {
      console.error("Unexpected error:", error);
      sendJson(response, 500, { error: "Something went wrong while analyzing. Nothing was lost, so please try again. If it keeps happening, check the server window." });
    }
  }
}

// POST /api/import: adds events from an export file.
async function handleImport(request, response) {
  try {
    const data = JSON.parse(await readBody(request, MAX_IMPORT_BYTES));
    sendJson(response, 200, importLedger(currentUserId(), data));
  } catch (error) {
    logRouteError(currentUserId(), "/api/import", error);
    if (error instanceof SyntaxError) {
      sendJson(response, 400, { error: "That file is not valid JSON." });
    } else if (error instanceof AnalysisError) {
      sendJson(response, error.status, { error: "That file is too big." });
    } else {
      sendJson(response, 400, { error: error.message });
    }
  }
}

// GET /api/blueprint: the pre-writing blueprint. Code picks the focus pattern;
// the AI only words the topic. The topic is remembered until a new essay is analyzed,
// so reloading the page does not cost money.
const topicCache = new Map();
async function handleBlueprint(response) {
  try {
    const sessions = countAnalyses(currentUserId());
    const profile = getProfile(currentUserId());
    const cachedWriter = async (pattern) => {
      // The target and goal are in the key, so changing them gives a new topic.
      const key = currentUserId() + "|" + pattern + "|" + sessions + "|" + (profile ? profile.targetLevel + "|" + profile.goal : "");
      if (!topicCache.has(key)) topicCache.set(key, await ai.writeTopic(pattern, profile));
      return topicCache.get(key);
    };
    sendJson(response, 200, await makeBlueprint(getLedger(currentUserId()), cachedWriter, profile));
  } catch (error) {
    logRouteError(currentUserId(), "/api/blueprint", error);
    console.error("Blueprint error:", error);
    sendJson(response, 500, { error: "Could not build the blueprint." });
  }
}

// GET /api/profile: the saved target and goal (null before the first setup).
// PUT /api/profile: saves them.
async function handleProfile(request, response) {
  if (request.method === "GET") {
    sendJson(response, 200, { profile: getProfile(currentUserId()) });
    return;
  }
  try {
    const body = JSON.parse(await readBody(request));
    sendJson(response, 200, { profile: saveProfile(currentUserId(), body.targetLevel, body.goal) });
  } catch (error) {
    logRouteError(currentUserId(), "/api/profile", error);
    const message = error instanceof SyntaxError ? "That request was not valid JSON." : error.message;
    sendJson(response, 400, { error: message });
  }
}

// Every request runs as one profile, so the routes and everything they call can ask currentUserId()
// instead of passing the user along. With Clerk sign-in on (clerk-auth.js), the profile is the signed-in
// account's; a visitor who is not signed in only gets the landing page and the files it needs. Without
// the Clerk keys (my laptop, the tests) it is the profile named in the cookie (AYB when there is none).
// A mistake inside one request never stops the whole server: it answers that request with an
// error and goes on serving everyone else.
const server = http.createServer((request, response) => {
  // What the pages may know about sign-in (public/clerk-load.js): open to everyone, never the secret key.
  if (request.method === "GET" && request.url.split("?")[0] === "/api/auth/config") return sendJson(response, 200, clerkAuth.publicConfig());

  // The Google Analytics ID for the landing page (public/analytics.js): public, and empty unless GA_MEASUREMENT_ID is set.
  if (request.method === "GET" && request.url.split("?")[0] === "/api/analytics/config") return sendJson(response, 200, analytics.publicConfig());

  // The public Contact us form (public/contact.html): open to a visitor who is not signed in, so it is answered before the gate.
  if (handleContactRoute(request, response, readBody, sendJson)) return;

  if (!clerkAuth.inUse()) return serveAs(userIdFromCookie(request.headers.cookie), request, response);

  clerkAuth
    .gate(request, response)
    .then((result) => {
      if (!result) return; // already answered: a redirect, "please sign in", or a refusal
      if (result.file) return serveFile(result.file, response, request); // open to everyone: the landing page, styles, scripts
      serveAs(result.userId, request, response);
    })
    .catch((error) => failRequest(response, error));
});

function serveAs(userId, request, response) {
  try {
    runAs(userId, () => handleRequest(request, response));
  } catch (error) {
    failRequest(response, error);
  }
}

function failRequest(response, error) {
  console.error("Unexpected error:", error);
  if (!response.headersSent) response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
  response.end("Something went wrong on the server.");
}

function handleRequest(request, response) {
  const urlPath = request.url.split("?")[0];

  // The curriculum and word lists of this profile's level, for the routes that teach.
  const content = contentOfProfile();

  if (handleProfilesRoute(request, response, urlPath, readBody)) return;

  if (handleWarmup(request, response, urlPath, warmupAi)) return;

  if (handleTodayRoute(request, response, urlPath, readBody, content, ai)) return;

  // The daily warm-up on Today: its answers and "Skip today". (The warm-up itself comes with GET /api/today.)
  // The two AI functions are looked up when they are used, so a test can replace them.
  if (handleDailyWarmupRoute(request, response, urlPath, readBody, { judgeAnswers: (...args) => warmupAi.judgeAnswers(...args), askModel: (...args) => ai.askModel(...args) })) return;

  // The daily to-do on Today: the list, "Not today" and which line I opened. (Today also gets it with GET /api/today.)
  if (handleTodoRoute(request, response, urlPath, readBody, content)) return;

  if (handleWordBankRoute(request, response, urlPath, readBody, content, ai)) return;

  if (handleLearnRoute(request, response, urlPath, readBody, content, ai)) return;

  if (handleMovesRoute(request, response, urlPath, readBody, content, ai)) return;

  if (handleFreeWriteRoute(request, response, urlPath, readBody, content, ai)) return;

  if (handleLevelRoute(request, response, urlPath, readBody, content, ai)) return;

  if (handleLogRoute(request, response, urlPath, readBody)) return;

  if (handleReportRoute(request, response, urlPath, readBody, content)) return;

  if (handleUsageReportRoute(request, response, urlPath, allLevels)) return;

  if (handleAdminUsersRoute(request, response, urlPath)) return;

  if (handleAdminLimitsRoute(request, response, urlPath, readBody)) return;

  if (request.method === "POST" && urlPath === "/api/analyze") {
    handleAnalyze(request, response);
    return;
  }

  if (handleGuidedFixRoute(request, response, urlPath, readBody, ai)) return;

  if (handlePracticeRoute(request, response, urlPath, readBody, ai)) return;

  if (urlPath === "/api/profile" && (request.method === "GET" || request.method === "PUT")) {
    handleProfile(request, response);
    return;
  }

  if (request.method === "POST" && urlPath === "/api/import") {
    handleImport(request, response);
    return;
  }

  if (request.method === "GET" && urlPath === "/api/ledger") {
    try {
      sendJson(response, 200, getLedger(currentUserId()));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      console.error("Could not load the ledger:", error);
      sendJson(response, 500, { error: "Could not load the ledger. Check the server window." });
    }
    return;
  }

  if (request.method === "GET" && urlPath === "/api/blueprint") {
    handleBlueprint(response);
    return;
  }

  // GET /api/costs: today's and this month's AI cost, and today's checks (Settings page).
  if (request.method === "GET" && urlPath === "/api/costs") {
    try {
      const costs = costSummary(currentUserId());
      // Dollars (mine, and the month for everyone) are for the admin only; another learner only gets what the
      // pages need to say that checks are used up or paused.
      sendJson(response, 200, isAdmin() ? costs : { checksToday: costs.checksToday, dailyLimit: costs.dailyLimit, budgetOn: costs.budgetOn, budgetReached: costs.budgetReached, budgetResumes: costs.budgetResumes });
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      console.error("Could not load the costs:", error);
      sendJson(response, 500, { error: "Could not load the costs. Check the server window." });
    }
    return;
  }

  // POST /api/reset: deletes all my learning data ("Start fresh" on the Settings page).
  if (request.method === "POST" && urlPath === "/api/reset") {
    try {
      resetUserData(currentUserId());
      topicCache.clear(); // blueprint topics belong to the old data
      sendJson(response, 200, { ok: true });
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      console.error("Could not reset the data:", error);
      sendJson(response, 500, { error: "Could not reset your data. Nothing was deleted. Check the server window." });
    }
    return;
  }

  if (request.method === "GET" && urlPath === "/api/progress") {
    try {
      const bands = levelHistory(getPlacement(currentUserId()), getLevelChecks(currentUserId()));
      sendJson(response, 200, makeProgress(getAnalyses(currentUserId()), getLedger(currentUserId()), bands));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      console.error("Could not load the progress:", error);
      sendJson(response, 500, { error: "Could not load your progress. Check the server window." });
    }
    return;
  }

  if (request.method === "GET" && urlPath === "/api/export") {
    try {
      const backup = JSON.stringify(exportLedger(currentUserId()), null, 2);
      response.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="betterwrite-ledger.json"',
      });
      response.end(backup);
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      console.error("Could not make the backup:", error);
      sendJson(response, 500, { error: "Could not make the backup. Check the server window." });
    }
    return;
  }

  if (request.method !== "GET") {
    response.writeHead(405);
    response.end("Method not allowed");
    return;
  }

  serveFile(urlPath, response, request);
}

// Sends one file from the public folder. "/" means the home page (Today).
function serveFile(urlPath, response, request) {
  // A broken address (like "/%E0%A4%A") is "Not found".
  let requested;
  try {
    requested = urlPath === "/" ? "/index.html" : decodeURIComponent(urlPath);
  } catch {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  // Build the full path, then make sure it is still INSIDE the public folder.
  // This blocks tricks like "/../server.js" or "/../.env".
  const filePath = path.join(PUBLIC_FOLDER, requested);
  if (!filePath.startsWith(PUBLIC_FOLDER + path.sep)) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    const type = FILE_TYPES[path.extname(filePath)] || "application/octet-stream";
    // "no-cache": the browser always asks for the newest copy, so a new version of a page or
    // script shows at once after a deploy (the files are small).
    const headers = { "Content-Type": type, "Cache-Control": "no-cache" };
    // Text files are sent gzipped when the browser accepts it (style.css is 300 KB; this makes the first page load
    // much faster, which search engines count). Pictures and fonts are already compressed.
    if (COMPRESSED_TYPES.has(path.extname(filePath)) && content.length > 1024) {
      headers["Vary"] = "Accept-Encoding";
      if (/gzip/.test(String(request.headers["accept-encoding"] || ""))) {
        zlib.gzip(content, (zipError, zipped) => {
          if (zipError) {
            response.writeHead(200, headers);
            response.end(content);
            return;
          }
          response.writeHead(200, { ...headers, "Content-Encoding": "gzip" });
          response.end(zipped);
        });
        return;
      }
    }
    response.writeHead(200, headers);
    response.end(content);
  });
}

module.exports = { server, ai, allLevels };

// Only start listening when run as "node server.js". Tests import the server instead.
if (require.main === module) {
  server.listen(PORT, () => {
    console.log("BetterWrite is running at http://localhost:" + PORT);
    console.log(clerkAuth.describe());
  });
}
