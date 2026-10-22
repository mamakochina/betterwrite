// Tests for the guards that protect my money:
// - the one-time fix that multiplies old costs by the provider price factor (price-factor-fix.js),
// - the monthly budget (cost-guard.js), checked before every AI call,
// - the gate in front of the real-AI test scripts (real-api-gate.js),
// - and the proof that tests can never reach the real AI, even with a key set.
// Uses temporary databases, so your real data is never touched. No real AI calls.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const db = require("../db");
const { MONTHLY_BUDGET_USD, PROVIDER_PRICE_FACTOR } = require("../config");
const { checkMonthlyBudget, checkDailyLimit, monthCostUsd, monthlyBudget, fakeAiOnly, toSqliteTime } = require("../cost-guard");
const { applyPriceFactorFix, NAME } = require("../price-factor-fix");
const { checkRealApiRun } = require("../real-api-gate");
const { loadCurriculum } = require("../curriculum");
const { AnalysisError, analyzeEssay, getClient } = require("../analyze");
const { askSmallModel } = require("../hint-ai");
const { writeTopic } = require("../blueprint-ai");
const { checkTask } = require("../task-check");
const { checkPlacement, checkLevel } = require("../level-ai");
const { makeExercises, judgeAnswers } = require("../warmup-ai");

db.exec("INSERT OR IGNORE INTO users (user_id) VALUES (2)"); // a second user

// Noon on 11 October 2026, in this computer's time zone.
const NOW = new Date(2026, 9, 11, 12, 0, 0);
const makeError = (message, status) => new AnalysisError(message, status);

function logCost(when, costUsd, userId = 1) {
  db.prepare(
    "INSERT INTO ai_calls (user_id, created_at, purpose, model, input_tokens, output_tokens, cost_usd, success) VALUES (?, ?, 'task_check', 'm', 1, 1, ?, 1)"
  ).run(userId, toSqliteTime(when), costUsd);
}
function clear() {
  db.exec("DELETE FROM ai_calls");
}

// A small database file with the two tables the fix needs, like db.js makes them.
function oldDatabase(file = ":memory:") {
  const old = new DatabaseSync(file);
  old.exec("CREATE TABLE ai_calls (id INTEGER PRIMARY KEY, cost_usd REAL)");
  old.exec("CREATE TABLE migrations (name TEXT PRIMARY KEY, done_at TEXT NOT NULL DEFAULT (datetime('now')))");
  for (const cost of [1, 0.02, null]) old.prepare("INSERT INTO ai_calls (cost_usd) VALUES (?)").run(cost);
  return old;
}
const costs = (d) => d.prepare("SELECT cost_usd FROM ai_calls ORDER BY id").all().map((r) => r.cost_usd);

// ---- 1. The provider price factor: the one-time fix ----

test("the fix multiplies every old cost by the factor once; unknown costs stay unknown", () => {
  const old = oldDatabase();
  assert.strictEqual(applyPriceFactorFix(old, 1.55), true);
  const [a, b, c] = costs(old);
  assert.ok(Math.abs(a - 1.55) < 1e-9);
  assert.ok(Math.abs(b - 0.031) < 1e-9);
  assert.strictEqual(c, null);
  assert.ok(old.prepare("SELECT 1 FROM migrations WHERE name = ?").get(NAME));
});

test("the fix never runs twice: the second time changes nothing", () => {
  const old = oldDatabase();
  applyPriceFactorFix(old, 1.55);
  const once = costs(old);
  assert.strictEqual(applyPriceFactorFix(old, 1.55), false);
  assert.deepStrictEqual(costs(old), once);
});

test("the fix copies the database to a backup first, and keeps the first backup", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "betterwrite-fix-"));
  try {
    const file = path.join(folder, "copy.db");
    const backup = path.join(folder, "backup.db");
    const old = oldDatabase(file);
    applyPriceFactorFix(old, 1.55, backup);
    const saved = new DatabaseSync(backup);
    assert.deepStrictEqual(costs(saved), [1, 0.02, null]); // the costs before the fix
    saved.close();
    old.close();
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("db.js runs the fix when it opens the database (so it is marked done)", () => {
  assert.ok(db.prepare("SELECT 1 FROM migrations WHERE name = ?").get(NAME));
  assert.strictEqual(PROVIDER_PRICE_FACTOR, 1.55);
});

// ---- 2. The monthly budget ----

test("budget: just under the budget is allowed", () => {
  clear();
  logCost(new Date(2026, 9, 2, 9, 0), 5.99);
  assert.doesNotThrow(() => checkMonthlyBudget(makeError, NOW, 6, true));
});

test("budget: at the budget, the next AI call is refused with a plain message", () => {
  clear();
  logCost(new Date(2026, 9, 2, 9, 0), 4);
  logCost(new Date(2026, 9, 11, 9, 0), 2, 2); // every user counts: one provider bill
  assert.throws(() => checkMonthlyBudget(makeError, NOW, 6, true), (error) => {
    assert.ok(error instanceof AnalysisError);
    assert.strictEqual(error.status, 429);
    assert.strictEqual(error.message, "This month's AI budget of $6.00 is used. Your writing stays here.");
    assert.ok(!/config\.js/.test(error.message), "no developer wording on the page");
    return true;
  });
});

test("budget: over the budget is refused too", () => {
  clear();
  logCost(new Date(2026, 9, 5, 9, 0), 7.5);
  assert.throws(() => checkMonthlyBudget(makeError, NOW, 6, true), /budget of \$6.00 is used/);
});

test("budget: last month's costs do not count, and a new month starts from zero", () => {
  clear();
  logCost(new Date(2026, 8, 30, 23, 0), 50); // September
  assert.strictEqual(monthCostUsd(NOW), 0);
  assert.doesNotThrow(() => checkMonthlyBudget(makeError, NOW, 6, true));
  logCost(new Date(2026, 9, 1, 0, 0), 6); // the first moment of October
  assert.throws(() => checkMonthlyBudget(makeError, NOW, 6, true));
  assert.doesNotThrow(() => checkMonthlyBudget(makeError, new Date(2026, 10, 1, 8, 0), 6, true)); // November
});

test("budget: the routes' daily-limit check also refuses once the budget is used", () => {
  clear();
  logCost(new Date(2026, 9, 2, 9, 0), MONTHLY_BUDGET_USD);
  // The daily limit itself is off here (false); the budget is on (true).
  assert.throws(() => checkDailyLimit(1, NOW, false, true), /AI budget/);
  // Budget off (the default for now): nothing is refused, however much was spent.
  assert.doesNotThrow(() => checkDailyLimit(1, NOW, false, false));
  clear();
  assert.doesNotThrow(() => checkDailyLimit(1, NOW, false, true));
});

test("budget: the number comes from config.js; only a fake-AI test server may set another one", () => {
  assert.strictEqual(MONTHLY_BUDGET_USD, 45);
  assert.strictEqual(monthlyBudget(), MONTHLY_BUDGET_USD);
  process.env.BETTERWRITE_BUDGET_USD = "0";
  try {
    assert.strictEqual(monthlyBudget(), 0); // allowed: these tests run with fake AI only
  } finally {
    delete process.env.BETTERWRITE_BUDGET_USD;
  }
});

// ---- The budget guard on every place that calls the AI ----
// With the budget used, each one must refuse before any call goes out. A key is set, so the
// refusal can only come from the budget.

const { curriculum } = loadCurriculum();
const skill = curriculum.skills[0];
const AI_CALL_SITES = {
  "Free write analysis (analyze.js)": () => analyzeEssay("This is a short essay about towns."),
  "small model: hints, guided fix, practice, topic words, ideas, rewrite feedback (hint-ai.js)": () =>
    askSmallModel({ system: "s", user: "u", schema: { type: "object" }, purpose: "task_hint_locate" }),
  "blueprint topic (blueprint-ai.js, parked)": () => writeTopic("other"),
  "task check (task-check.js)": () => checkTask({ curriculum, skill, topic: skill.topics[0], text: "Online shopping is changing towns." }),
  "placement check (level-ai.js)": () => checkPlacement({ curriculum, topic: curriculum.placement.topics[0], text: "A short paragraph about towns." }),
  "C1 level check (level-ai.js)": () => checkLevel({ curriculum, question: curriculum.levelCheck.questions[0], text: "A short essay about towns." }),
  "warm-up exercises (warmup-ai.js)": () => makeExercises([{ pattern: "other", sentence: "He go home." }]),
  "warm-up judging (warmup-ai.js)": () => judgeAnswers([{ pattern: "other", sentence: "He go home." }], ["He goes home."]),
};

for (const [name, call] of Object.entries(AI_CALL_SITES)) {
  test("budget guard: " + name + " refuses once the budget is used", async () => {
    clear();
    logCost(new Date(), MONTHLY_BUDGET_USD + 1);
    process.env.ANTHROPIC_API_KEY = "test-key-not-real";
    process.env.BETTERWRITE_BUDGET_USD = String(MONTHLY_BUDGET_USD); // turns the (off by default) budget on, for a fake-AI test
    try {
      await assert.rejects(call(), (error) => {
        assert.strictEqual(error.status, 429);
        assert.ok(error.message.startsWith("This month's AI budget of $" + MONTHLY_BUDGET_USD.toFixed(2) + " is used"), error.message);
        return true;
      });
      // Nothing new was logged: no call went out.
      assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM ai_calls").get().n, 1);
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
      delete process.env.BETTERWRITE_BUDGET_USD;
      clear();
    }
  });
}

// ---- 3. No accidental real-AI calls ----

test("the real-AI scripts refuse to start without CONFIRM_REAL_API=yes", () => {
  for (const confirm of [undefined, "", "no", "YES ", "true"]) {
    const gate = checkRealApiRun({ script: "test-tasks", calls: 16, listUsdPerCall: 0.04, confirm, spentUsd: 0, budgetUsd: 6 });
    assert.strictEqual(gate.ok, false);
    assert.match(gate.lines.join("\n"), /CONFIRM_REAL_API=yes npm run test-tasks/);
  }
});

test("the real-AI scripts say the most calls and the estimated cost (with the factor) first", () => {
  const gate = checkRealApiRun({ script: "test-tasks", calls: 16, listUsdPerCall: 0.04, confirm: "yes", spentUsd: 1, budgetUsd: 6 });
  assert.strictEqual(gate.ok, true);
  // 16 x $0.04 x 1.55 = $0.99
  assert.strictEqual(gate.lines[0], "test-tasks calls the real AI: at most 16 calls, about $0.99.");
  assert.strictEqual(gate.lines[1], "This month so far: $1.00 of your $6.00 budget.");
});

test("the real-AI scripts stop at once when the run could pass the budget", () => {
  const over = checkRealApiRun({ script: "test-essays", calls: 3, listUsdPerCall: 0.06, confirm: "yes", spentUsd: 5.8, budgetUsd: 6 });
  assert.strictEqual(over.ok, false);
  assert.match(over.lines.join("\n"), /Stopped before the first call/);
  // Exactly reaching the budget is still allowed (the next call would then be refused).
  const exact = checkRealApiRun({ script: "test-essays", calls: 1, listUsdPerCall: 1, confirm: "yes", spentUsd: 6 - 1.55, budgetUsd: 6 });
  assert.strictEqual(exact.ok, true);
});

test("tests can never reach the real AI, even with a key set", async () => {
  clear();
  assert.strictEqual(fakeAiOnly(), true); // "node --test" is running this file
  process.env.ANTHROPIC_API_KEY = "sk-ant-looks-real-but-is-not";
  try {
    // The real client, not faked: its way to the internet is replaced, so the call fails here.
    await assert.rejects(
      getClient().messages.create({ model: "claude-haiku-4-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] }),
      (error) => {
        const why = (error.cause && error.cause.message) || error.message;
        assert.match(why, /Real AI calls are switched off in tests/);
        return true;
      }
    );
    // The same through the app's own code: a plain error, and no cost is logged.
    await assert.rejects(analyzeEssay("A short essay about towns."), /Could not reach the AI service/);
    assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM ai_calls").get().n, 0);
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
  }
});

test("the browser tests' servers and the empty preview have no key and fake AI only", () => {
  const config = require("../playwright.config.js");
  const servers = [].concat(config.webServer);
  assert.ok(servers.length >= 1);
  for (const server of servers) {
    assert.strictEqual(server.env.ANTHROPIC_API_KEY, "");
    assert.strictEqual(server.env.BETTERWRITE_FAKE_AI, "1");
    assert.strictEqual(server.env.BETTERWRITE_DB, ":memory:");
    assert.doesNotMatch(server.command, /env-file/); // never reads .env
  }
  const launch = JSON.parse(fs.readFileSync(path.join(__dirname, "..", ".claude", "launch.json"), "utf8"));
  const empty = launch.configurations.find((c) => c.name === "betterwrite-empty");
  assert.strictEqual(empty.env.BETTERWRITE_FAKE_AI, "1");
});

test("npm test runs node --test without .env, and the real-AI scripts are separate commands", () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
  assert.doesNotMatch(scripts.test, /env-file/);
  assert.doesNotMatch(scripts["test:e2e"], /env-file/);
});
