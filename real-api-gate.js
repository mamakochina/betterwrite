// The gate in front of the scripts that call the real AI and cost real money:
// npm run test-essays, npm run test-tasks and npm run test-levels.
// Each script only runs when it is started with CONFIRM_REAL_API=yes. Before the first call it
// says how many AI calls it may make at most and about what they cost, and it stops at once when
// that could take this month's cost past the budget (MONTHLY_BUDGET_USD in config.js).
// During the run, every call also checks the budget itself (getClient() in analyze.js).
const { PROVIDER_PRICE_FACTOR } = require("./config");
const { monthCostUsd, monthlyBudget } = require("./cost-guard");

// Pure code, so the tests can try every case. listUsdPerCall: the most one call has cost at
// list prices in earlier runs; the provider factor is added here.
// Returns { ok, lines }: ok false = do not start; lines = what to print.
function checkRealApiRun({ script, calls, listUsdPerCall, confirm, spentUsd, budgetUsd }) {
  const estimate = calls * listUsdPerCall * PROVIDER_PRICE_FACTOR;
  const plan = script + " calls the real AI: at most " + calls + (calls === 1 ? " call" : " calls") + ", about $" + estimate.toFixed(2) + ".";
  if (confirm !== "yes") {
    return {
      ok: false,
      lines: [
        plan,
        "This costs real money, so it only runs when you start it like this:",
        "  CONFIRM_REAL_API=yes npm run " + script,
        "(In PowerShell: $env:CONFIRM_REAL_API=\"yes\"; npm run " + script + ")",
      ],
    };
  }
  const month = "This month so far: $" + spentUsd.toFixed(2) + " of your $" + budgetUsd.toFixed(2) + " budget.";
  if (spentUsd + estimate > budgetUsd) {
    return { ok: false, lines: [plan, month, "Stopped before the first call: this run could go over the budget. You can raise MONTHLY_BUDGET_USD in config.js."] };
  }
  return { ok: true, lines: [plan, month] };
}

// For the scripts: prints the lines and returns true when the run may start.
// When it may not, it also sets the exit code to 1, so the command shows it failed.
function openRealApiGate({ script, calls, listUsdPerCall }) {
  const { ok, lines } = checkRealApiRun({
    script, calls, listUsdPerCall,
    confirm: process.env.CONFIRM_REAL_API,
    spentUsd: monthCostUsd(),
    budgetUsd: monthlyBudget(),
  });
  for (const line of lines) console.log(line);
  if (!ok) process.exitCode = 1;
  return ok;
}

module.exports = { checkRealApiRun, openRealApiGate };
