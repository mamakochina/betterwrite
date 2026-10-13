// The "AI cost" section on the Settings page: today's estimated cost, this month's cost
// against the monthly budget ("$0.61 of $6.00"), both from the ai_calls log, and how many
// of today's checks are used (GET /api/costs).

// Dollars for people: "$0.00", "under $0.01", "$0.61".
function formatUsd(usd) {
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return "under $0.01";
  return "$" + usd.toFixed(2);
}

async function loadCosts() {
  try {
    const response = await fetch("/api/costs");
    if (!response.ok) throw new Error();
    const costs = await response.json();
    document.getElementById("cost-today").textContent = formatUsd(costs.todayUsd);
    document.getElementById("cost-month").textContent = costs.budgetOn === false ? formatUsd(costs.budgetSpentUsd) + " (no monthly limit)" : formatUsd(costs.budgetSpentUsd) + " of " + formatUsd(costs.budgetUsd);
    document.getElementById("checks-today").textContent = costs.dailyLimit === null ? costs.checksToday + " (no daily limit)" : costs.checksToday + " of " + costs.dailyLimit;
  } catch {
    document.getElementById("cost-note").textContent = "Could not load the costs. Check that the server is running, then reload the page.";
  }
}

loadCosts();
