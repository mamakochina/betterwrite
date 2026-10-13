// The "checks are paused" note, shared by Today, Free write, the C1 level check and the
// placement check. When this month's AI budget is used up (GET /api/costs says budgetReached),
// it shows one calm note, turns off the buttons that need the AI (marked data-needs-ai in the
// page) and writes the reason next to them. Writing itself always stays possible.
// A page needs: <p id="budget-note" role="status" hidden></p>, <p id="budget-reason" hidden></p>,
// the buttons marked data-needs-ai, and this script. Its own click code should end with
// "button.disabled = budgetWatch.paused" instead of "= false", so a finished check does not
// turn a paused button back on.
const budgetWatch = {
  paused: false,
  ready: null, // a promise that is done once the server has answered (it never fails)
};

// "2026-11-01" -> "1 Nov". The parts are read by hand, so the time zone cannot shift the day.
function budgetDateText(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

async function startBudgetWatch() {
  try {
    const response = await fetch("/api/costs");
    if (!response.ok) return;
    const costs = await response.json();
    if (!costs.budgetReached) return;
    const until = budgetDateText(costs.budgetResumes);
    budgetWatch.paused = true;
    document.getElementById("budget-note").textContent =
      "Checks are paused until " + until + " because this month's AI budget is used. You can still write; your writing stays here.";
    document.getElementById("budget-note").hidden = false;
    document.getElementById("budget-reason").textContent = "Checking is paused until " + until + ".";
    document.getElementById("budget-reason").hidden = false;
    for (const button of document.querySelectorAll("[data-needs-ai]")) button.disabled = true;
  } catch {
    // No answer: the pages work as before, and a check explains itself if it fails.
  }
}

budgetWatch.ready = startBudgetWatch();
