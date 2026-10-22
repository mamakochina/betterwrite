// The web route for my "Helpful" / "Not helpful" votes. server.js hands requests to
// handleReportRoute().
//   POST /api/report { where, vote, reason?, note?, taskId?, itemId?, changeIndex?, rung?,
//                      hintText?, issue?, text? }
// saves one "report" row in the problem log (usage-log.js). A report is only a note for later:
// it never changes a verdict, a pass, the ledger or my progress, and it never calls the AI.
//
// where says which piece of feedback the vote is about:
//   feedback          a "What to fix" item or a met point on Today (itemId)
//   c1_change         a numbered change in the C1 version on Today (changeIndex)
//   hint              a hint on Today (itemId, rung, hintText)
//   explain           an "I don't understand" reply on Today (itemId, explainIndex)
//   coach             a line of the coach in "Fix it together" on Today (itemId = the point's key, turn)
//   think             the result of a Think first check on Today (skillId, topic, taskId?)
//   free_write_issue  a note on my writing on Free write (issue, text)
//   free_write_hint   a guided-fix hint on Free write (issue, rung, hintText)
//   learn_game        one of the ten Learn games (gameId, words)
//   learn_page        the Learn page itself (words)
// For the Today places the server fills in the context itself, from the newest saved try of
// the task (or, for Think first, from my newest saved thinking check), so nothing has to be trusted
// from the browser. A coach line is read from the saved dialogue: the server builds the same view the
// page drew (coachView()) and takes the line at the turn number. Free write saves nothing, so the
// browser sends what it showed, and each part is cut to size.
//
// A vote can be changed: a new vote on the same point is a new, newer row, and the report reads
// the newest one (every row has a `point` text that is the same for the same piece of feedback).
const crypto = require("node:crypto");
const { AnalysisError } = require("./analyze");
const { getAttempts } = require("./task-store");
const { coachView } = require("./coach");
const { getLastThinkCheck } = require("./think-check");
const { GAME_LIST } = require("./learn-words");
const { logUsage, logRouteError, countUsageKindSince, MAX_REPORTS_PER_DAY, MAX_TEXT } = require("./usage-log");
const { startOfToday } = require("./log-routes");
const { currentUserId } = require("./people");

const WHERE = ["feedback", "c1_change", "hint", "explain", "coach", "think", "free_write_issue", "free_write_hint", "learn_game", "learn_page"];
const LEARN_WHERE = ["learn_game", "learn_page"];
const VOTES = ["helpful", "not_helpful"];
const REASONS = ["got_it_wrong", "dont_understand", "something_else"];
const HINT_REASONS = [...REASONS, "gives_away_answer"]; // hints only: "It gives away the answer"
const LEARN_REASONS = ["unclear_or_wrong", "too_hard", "too_easy", "something_else"]; // Learn games and page
const MAX_LEARN_WORDS = 10;
const MAX_LEARN_WORD = 40;
const MAX_NOTE = 300;
const MAX_HINT_RUNG = 4;
const MAX_ID = 100;
const MAX_FIELD = 600; // a Free write issue's quote, explanation and sentence
const MAX_PATTERN = 60;

function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

const cut = (value, size) => (typeof value === "string" ? value.slice(0, size) : "");
const hash = (text) => crypto.createHash("sha1").update(text).digest("hex").slice(0, 8);

// The vote, the reason and the note, checked and cleaned. Throws AnalysisError (400).
function readVote(body, where) {
  if (!VOTES.includes(body.vote)) throw new AnalysisError("The vote must be helpful or not_helpful.", 400);
  const out = { vote: body.vote };
  if (body.reason !== undefined && body.reason !== null && body.reason !== "") {
    if (body.vote !== "not_helpful") throw new AnalysisError("A reason only goes with \"Not helpful\".", 400);
    const allowed = LEARN_WHERE.includes(where) ? LEARN_REASONS : where === "hint" || where === "free_write_hint" ? HINT_REASONS : REASONS;
    if (!allowed.includes(body.reason)) throw new AnalysisError("That reason is not on the list.", 400);
    out.reason = body.reason;
  }
  const note = typeof body.note === "string" ? body.note.trim().slice(0, MAX_NOTE) : "";
  if (note !== "") {
    if (body.vote !== "not_helpful") throw new AnalysisError("A note only goes with \"Not helpful\".", 400);
    out.note = note;
  }
  return out;
}

// The newest saved try of a task: { last, tryNumber }. Throws 400 for an unknown task.
function newestTry(taskId) {
  const tries = typeof taskId === "string" ? getAttempts(currentUserId()).filter((a) => a.taskId === taskId) : [];
  if (tries.length === 0) throw new AnalysisError("Unknown task. Reload the page.", 400);
  return { last: tries[tries.length - 1], tryNumber: tries.length };
}

// What the check said about one item of the newest try. itemId is the page's key ("c-<id>",
// "topic", "o-<n>") or just the checklist id ("accuracy", ...). Returns null if the try has no
// such item. The coach's own words are called why / howToFix, because `reason` is my reason.
function findItem(curriculum, last, itemId) {
  const result = last.result || {};
  const skill = curriculum.skills.find((s) => s.id === last.skillId);
  if (typeof itemId !== "string" || itemId === "" || itemId.length > MAX_ID) return null;

  if (itemId === "topic") {
    const topic = result.on_topic;
    if (!topic) return null;
    return { itemId: "topic", itemKind: "on_topic", title: "On topic", verdict: topic.verdict, quote: "", why: topic.reason, howToFix: topic.how_to_fix };
  }
  const other = /^o-(\d+)$/.exec(itemId);
  if (other) {
    const issue = Array.isArray(result.other_issues) ? result.other_issues[Number(other[1])] : null;
    if (!issue) return null;
    return {
      itemId, itemKind: "other_issue", title: issue.title, pattern: issue.pattern, verdict: "not_yet", quote: issue.quote,
      why: issue.explanation, howToFix: issue.how_to_fix,
    };
  }
  const id = itemId.startsWith("c-") ? itemId.slice(2) : itemId;
  const verdict = Array.isArray(result.verdicts) ? result.verdicts.find((v) => v.id === id) : null;
  if (!verdict) return null;
  const checklist = skill ? skill.checklist.find((c) => c.id === id) : null;
  return {
    itemId: "c-" + id, itemKind: id === "accuracy" ? "accuracy" : "checklist", title: checklist ? checklist.name : id,
    verdict: verdict.verdict, quote: verdict.evidence, why: verdict.reason, howToFix: verdict.how_to_fix,
  };
}

// The text of a Think first check, for the log: the notes, whether it was ready, and what it said about
// each note and arrow.
function thinkSummary(saved) {
  const lines = [saved.result.ready ? "Ready." : saved.result.toFix + " to fix."];
  for (const row of saved.result.rows || []) if (!row.ok) lines.push("Note '" + row.note + "': " + row.reason);
  for (const arrow of saved.result.arrows || []) {
    if (arrow.status !== "clear") lines.push("'" + arrow.from + "' > '" + arrow.to + "': " + arrow.status + (arrow.questions && arrow.questions.length > 0 ? " (" + arrow.questions.join(" ") + ")" : ""));
  }
  return lines.join(" ");
}

// The details of a Think first vote, from my newest saved check for this skill and topic.
function thinkContext(body, curriculum) {
  const skill = curriculum.skills.find((s) => s.id === body.skillId);
  if (!skill || !skill.think) throw new AnalysisError("Unknown skill.", 400);
  if (typeof body.topic !== "string" || body.topic.trim() === "" || body.topic.length > MAX_FIELD) throw new AnalysisError("Send the topic.", 400);
  const taskId = typeof body.taskId === "string" && body.taskId !== "" ? body.taskId : null;
  const saved = getLastThinkCheck(currentUserId(), skill.id, body.topic, taskId);
  if (!saved) throw new AnalysisError("Check your thinking first.", 400);
  return {
    skillId: skill.id,
    ...(taskId ? { taskId } : {}),
    topic: body.topic,
    title: "Think first",
    itemId: "think",
    verdict: saved.result.ready ? "ready" : "not_ready",
    quote: saved.notes.filter((n) => typeof n === "string" && n.trim() !== "").join(" > "),
    why: thinkSummary(saved),
    point: ["think", skill.id, body.topic, hash(JSON.stringify(saved.notes))].join("|"),
  };
}

// The details of a Today report, from the saved try.
function todayContext(body, where, curriculum) {
  if (where === "think") return thinkContext(body, curriculum);
  const { last, tryNumber } = newestTry(body.taskId);
  const base = { skillId: last.skillId, taskId: body.taskId, topic: last.topic, text: last.text, tryNumber };

  if (where === "c1_change") {
    const changes = last.result && last.result.c1_version && last.result.c1_version.changes;
    const index = body.changeIndex;
    if (!Number.isInteger(index) || !Array.isArray(changes) || !changes[index]) throw new AnalysisError("Unknown change.", 400);
    const change = changes[index];
    return { ...base, changeIndex: index, from: change.from, to: change.to, why: change.why, point: ["c1_change", body.taskId, tryNumber, index].join("|") };
  }

  if (where === "coach") {
    const skill = curriculum.skills.find((s) => s.id === last.skillId);
    const view = skill ? coachView({ skill, curriculum, result: last.result || {}, settings: {}, writing: last.text }) : null;
    const point = view && typeof body.itemId === "string" ? view.points.find((p) => p.key === body.itemId) : null;
    const turn = point && Number.isInteger(body.turn) ? point.turns[body.turn] : null;
    if (!turn || turn.who !== "coach") throw new AnalysisError("Unknown line of the coach. Reload the page.", 400);
    return {
      ...base, itemId: point.key, title: point.name, turn: body.turn, verdict: "not_yet", quote: turn.quote || point.quote || "", why: cut(turn.text, MAX_TEXT),
      point: ["coach", body.taskId, tryNumber, point.key, body.turn].join("|"),
    };
  }

  const item = findItem(curriculum, last, body.itemId);
  if (!item) throw new AnalysisError("Unknown item. Reload the page.", 400);
  if (where === "feedback") return { ...base, ...item, point: ["feedback", body.taskId, tryNumber, item.itemId].join("|") };

  if (where === "explain") {
    const replies = last.result && last.result.explained ? last.result.explained[item.itemId] : null;
    const reply = Array.isArray(replies) && Number.isInteger(body.explainIndex) ? replies[body.explainIndex] : null;
    if (!reply || typeof reply.answer !== "string") throw new AnalysisError("Unknown explanation. Reload the page.", 400);
    return { ...base, ...item, explainIndex: body.explainIndex, checkReason: item.why, why: cut(reply.answer, MAX_TEXT), point: ["explain", body.taskId, tryNumber, item.itemId, body.explainIndex].join("|") };
  }

  // hint
  const rung = body.rung;
  if (!Number.isInteger(rung) || rung < 1 || rung > MAX_HINT_RUNG) throw new AnalysisError("Unknown hint.", 400);
  if (typeof body.hintText !== "string" || body.hintText.trim() === "") throw new AnalysisError("Send the hint text.", 400);
  return { ...base, ...item, rung, hintText: cut(body.hintText, MAX_TEXT), point: ["hint", body.taskId, tryNumber, item.itemId, rung].join("|") };
}

// The details of a Free write report, from what the browser sent.
function freeWriteContext(body, where) {
  const issue = body.issue;
  if (typeof issue !== "object" || issue === null || Array.isArray(issue)) throw new AnalysisError("Send the issue.", 400);
  const fields = {
    pattern: cut(issue.pattern, MAX_PATTERN),
    quote: cut(issue.quote, MAX_FIELD),
    explanation: cut(issue.explanation, MAX_FIELD),
    sentence: cut(issue.sentence, MAX_FIELD),
  };
  if (fields.pattern === "" || fields.quote === "") throw new AnalysisError("Send the issue's pattern and quote.", 400);
  const essay = cut(body.text, MAX_TEXT);
  if (where === "free_write_issue") {
    return { ...fields, text: essay, point: ["free_write_issue", fields.pattern, fields.quote, hash(essay)].join("|") };
  }
  const rung = body.rung;
  if (!Number.isInteger(rung) || rung < 1 || rung > MAX_HINT_RUNG) throw new AnalysisError("Unknown hint.", 400);
  if (typeof body.hintText !== "string" || body.hintText.trim() === "") throw new AnalysisError("Send the hint text.", 400);
  return {
    ...fields, rung, hintText: cut(body.hintText, MAX_TEXT),
    point: ["free_write_hint", fields.pattern, fields.quote, hash(fields.sentence), rung].join("|"),
  };
}

// The details of a Learn report: which game (or the page), and the words of the round, so a
// complaint can be traced to the words. Nothing I wrote is sent.
function learnContext(body, where) {
  const words = Array.isArray(body.words) ? body.words.filter((w) => typeof w === "string" && w !== "").slice(0, MAX_LEARN_WORDS).map((w) => cut(w, MAX_LEARN_WORD)) : [];
  if (where === "learn_page") return { words, point: "learn_page" };
  const game = GAME_LIST.find((g) => g.id === body.gameId);
  if (!game) throw new AnalysisError("Unknown game.", 400);
  return { gameId: game.id, game: game.name, words, point: "learn_game|" + game.id };
}

// Checks the request and saves one row. Returns { saved: true }.
function saveReport(body, curriculum) {
  const where = body.where;
  if (!WHERE.includes(where)) throw new AnalysisError("Unknown place for a vote.", 400);
  const vote = readVote(body, where);
  const context = LEARN_WHERE.includes(where)
    ? learnContext(body, where)
    : where === "free_write_issue" || where === "free_write_hint"
      ? freeWriteContext(body, where)
      : todayContext(body, where, curriculum);

  if (countUsageKindSince(currentUserId(), "report", startOfToday()) >= MAX_REPORTS_PER_DAY) {
    throw new AnalysisError("You have sent a lot of votes today. Please try again tomorrow.", 429);
  }
  const { skillId, taskId, ...details } = context;
  logUsage(currentUserId(), "report", where, { skillId, taskId, ...vote, ...details });
  return { saved: true };
}

// Returns true if the request was for this route (and has been answered).
// readBody is the body reader from server.js; content = { curriculum, coreWords }.
function handleReportRoute(request, response, urlPath, readBody, content) {
  if (request.method !== "POST" || urlPath !== "/api/report") return false;

  (async () => {
    try {
      let body;
      try {
        body = JSON.parse(await readBody(request));
      } catch (error) {
        if (error instanceof SyntaxError) throw new AnalysisError("That request was not valid JSON.", 400);
        throw error;
      }
      if (typeof body !== "object" || body === null || Array.isArray(body)) throw new AnalysisError("Send a JSON object.", 400);
      sendJson(response, 200, saveReport(body, content.curriculum));
    } catch (error) {
      logRouteError(currentUserId(), urlPath, error);
      if (typeof error.status === "number") {
        sendJson(response, error.status, { error: error.message });
      } else {
        console.error("Unexpected error:", error);
        sendJson(response, 500, { error: "Something went wrong on the server. Check the server window." });
      }
    }
  })();
  return true;
}

module.exports = { handleReportRoute, saveReport, WHERE, REASONS, HINT_REASONS, LEARN_REASONS };
