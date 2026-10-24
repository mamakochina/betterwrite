// Browser tests for the private Problem log page (problems.html), at phone (360px) and
// desktop (1280px) width. The report is faked in the browser (built by the real buildReport()
// from fake log rows), so the AI is never called and nothing is read from the test server.
const { test, expect } = require("@playwright/test");
const { buildReport } = require("../usage-report");

const NAMES = {
  skills: { "c1-noun-phrase": "Turn an action into one idea" },
  items: { "c1-noun-phrase|noun-phrase": "Packed idea", "c1-noun-phrase|accuracy": "Correct English" },
};

let nextId = 1;
function row(kind, name, details, extra = {}) {
  const { skillId = null, taskId = null, createdAt = "2026-10-10T10:00:00.000Z" } = extra;
  return { id: nextId++, userId: 1, createdAt, kind, name, skillId, taskId, details };
}
const vote = (name, details, extra = {}) =>
  row("report", name, { topic: "online shopping", text: "Online shopping destroys small shops in every town.", tryNumber: 1, ...details }, { skillId: "c1-noun-phrase", taskId: "t1", ...extra });
const check = (taskId, details) => row("check", "task", { kind: "learn", words: 20, ms: 21000, onTopic: true, blocking: [], mistakes: [], ...details }, { skillId: "c1-noun-phrase", taskId });

const ROWS = [
  vote("feedback", { vote: "not_helpful", reason: "got_it_wrong", note: "My sentence already starts with a packed idea.", itemId: "c-noun-phrase", title: "Packed idea", verdict: "not_yet", quote: "Online shopping", why: "Your sentence starts with a simple name for the topic.", howToFix: "Put a describing word and a change in front of your topic.", point: "a" }, { createdAt: "2026-10-12T10:00:00.000Z" }),
  vote("feedback", { vote: "helpful", itemId: "c-accuracy", title: "Correct English", verdict: "met", quote: "in every town", why: "No mistakes a reader would notice.", point: "b" }),
  vote("hint", { vote: "not_helpful", reason: "gives_away_answer", itemId: "c-noun-phrase", title: "Packed idea", rung: 3, hintText: "Start with 'The rapid rise of ...'.", point: "c" }, { createdAt: "2026-10-13T10:00:00.000Z" }),
  vote("c1_change", { vote: "helpful", changeIndex: 0, from: "destroys", to: "is forcing", why: "More exact.", point: "d" }),
  check("t1", { try: 1, passed: false, notYet: ["noun-phrase"], mistakes: [{ pattern: "article", sentence: "I bought a apple." }, { pattern: "subject_verb", sentence: "People buys a lot." }] }),
  check("t1", { try: 2, passed: true, notYet: [] }),
  check("t2", { try: 1, passed: false, notYet: ["noun-phrase", "accuracy"], mistakes: [{ pattern: "article", sentence: "She ate a orange." }] }),
  row("action", "hint", { itemId: "noun-phrase", rung: 1 }, { skillId: "c1-noun-phrase", taskId: "t2" }),
  row("action", "reveal", { when: "after_last_try" }, { skillId: "c1-noun-phrase", taskId: "t2" }),
  row("quality", "tidied", { purpose: "task_check", notes: ["verdicts[0]: example removed, it shares words with the writing: shops", "c1_version dropped: A change's from is not in the writing."] }),
  row("quality", "plain_words", { purpose: "task_hint", rung: 2, swapped: ["noun phrase"] }),
  row("error", "route", { route: "/api/today/check", status: 502, message: "The AI's answer was not valid JSON. Try again." }, { createdAt: "2026-10-11T10:00:00.000Z" }),
  row("error", "browser", { message: "Cannot read properties of null (reading 'value')", page: "/index.html", line: 42 }),
  check("t3", { try: 1, passed: true, notYet: [], ms: 9000 }),
  row("check", "free_write", { band: "solid B2", issues: 3, mistakes: [], words: 200, ms: 34000 }),
  // The day's to-do (section 7).
  row("action", "todo_made", { day: "2026-10-12", level: "C1", items: ["warmup", "task", "learn"], minutes: 12 }),
  row("action", "todo_done", { key: "task", kind: "task", result: "Done: passed" }),
  row("action", "todo_opened", { key: "learn", kind: "learn", more: false, from: "practice" }),
];

const FILLED = buildReport(ROWS, { since: "2026-09-15T00:00:00.000Z", now: new Date("2026-10-15T08:00:00Z"), names: NAMES });
const EMPTY = buildReport([], { since: "2026-09-15T00:00:00.000Z", now: new Date("2026-10-15T08:00:00Z") });

// Fakes the profile (so the page is not sent to setup) and the report. `report` is a function
// that gets the days from the request, or a plain answer.
async function setUp(page, report) {
  const requests = [];
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/usage-report**", (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("format") === "md") return route.fulfill({ body: "# Problem log report", contentType: "text/markdown" });
    requests.push(url.searchParams.get("days"));
    return route.fulfill(typeof report === "function" ? report(url.searchParams.get("days")) : report);
  });
  return requests;
}

test("shows the six sections with the numbers and every Not helpful in full", async ({ page }) => {
  await setUp(page, { json: FILLED });
  await page.goto("/problems.html");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Problem log");
  await expect(page.locator("#pl-status")).toContainText("log rows");

  for (const heading of ["Helpful and not helpful", "Where you get stuck", "Most common mistakes", "AI slips", "Errors", "How long checks take"]) {
    await expect(page.getByRole("heading", { level: 2, name: heading })).toBeVisible();
  }

  const feedback = page.locator("#pl-feedback");
  await expect(feedback).toContainText("Points on Today (what to fix, what went well)");
  await expect(feedback).toContainText("Packed idea");
  await expect(feedback).toContainText("My sentence already starts with a packed idea."); // the note
  await expect(feedback).toContainText("The coach got this wrong");
  await expect(feedback).toContainText("It gives away the answer");
  await expect(feedback.locator(".pl-entry")).toHaveCount(2);

  await expect(page.locator("#pl-stuck")).toContainText("Turn an action into one idea");
  await expect(page.locator("#pl-stuck")).toContainText("3 tasks");
  await expect(page.locator("#pl-stuck")).toContainText("Packed idea 2");
  await expect(page.locator("#pl-mistakes")).toContainText("article");
  await expect(page.locator("#pl-mistakes")).toContainText("2 times");
  await expect(page.locator("#pl-mistakes")).toContainText("I bought a apple.");
  await expect(page.locator("#pl-slips")).toContainText("Example copied my words (example removed)");
  await expect(page.locator("#pl-errors")).toContainText("/api/today/check (502)");
  await expect(page.locator("#pl-errors")).toContainText("browser: /index.html");
  await expect(page.locator("#pl-speed")).toContainText("Today checks");
  await expect(page.locator("#pl-speed")).toContainText("average 18.0 s, slowest 21.0 s");
  await expect(page.locator("#pl-todo")).toContainText("Lists on 1 day, all done on 0. About 3 lines a list.");
  await expect(page.locator("#pl-todo")).toContainText("Today's skill");
  await expect(page.locator("#pl-todo")).toContainText("After a practice");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("text from the log is shown as text, never as HTML", async ({ page }) => {
  const tricky = buildReport([row("error", "route", { route: "/api/<b>x</b>", status: 500, message: "<img src=x onerror=alert(1)>" })], { names: NAMES });
  await setUp(page, { json: tricky });
  await page.goto("/problems.html");
  await expect(page.locator("#pl-errors")).toContainText("<img src=x onerror=alert(1)>");
  await expect(page.locator("#pl-errors img")).toHaveCount(0);
});

test("the 7 / 30 / all choice loads that range and points the download at it", async ({ page }) => {
  const requests = await setUp(page, { json: FILLED });
  await page.goto("/problems.html");
  await expect(page.locator("#pl-sections")).toBeVisible();
  expect(requests).toEqual(["30"]);
  await expect(page.locator("#pl-download")).toHaveAttribute("href", "/api/usage-report?days=30&format=md");
  await expect(page.locator("#pl-download")).toHaveAttribute("download", "");

  await page.getByLabel("Last 7 days").check();
  await expect.poll(() => requests).toEqual(["30", "7"]);
  await expect(page.locator("#pl-download")).toHaveAttribute("href", "/api/usage-report?days=7&format=md");
  await page.getByLabel("All time").check();
  await expect.poll(() => requests).toEqual(["30", "7", "all"]);
  await expect(page.locator("#pl-download")).toHaveAttribute("href", "/api/usage-report?days=all&format=md");
});

test("the range can be chosen with the keyboard", async ({ page }) => {
  const requests = await setUp(page, { json: FILLED });
  await page.goto("/problems.html");
  await expect(page.locator("#pl-sections")).toBeVisible();
  await page.getByLabel("Last 30 days").focus();
  await page.keyboard.press("ArrowRight"); // radios: the arrow keys move the choice
  await expect.poll(() => requests).toEqual(["30", "all"]);
  await expect(page.getByLabel("All time")).toBeChecked();
});

test("an empty log is one calm card with a way to get started", async ({ page }) => {
  await setUp(page, { json: EMPTY });
  await page.goto("/problems.html");
  await expect(page.locator("#pl-empty")).toBeVisible();
  await expect(page.locator("#pl-empty")).toContainText("Nothing in the log for this time.");
  await expect(page.getByRole("link", { name: "Go to Today" })).toBeVisible();
  await expect(page.locator("#pl-sections")).toBeHidden();
});

test("an empty section says so in one quiet sentence", async ({ page }) => {
  const onlyErrors = buildReport([row("error", "route", { route: "/api/x", status: 500, message: "boom" })]);
  await setUp(page, { json: onlyErrors });
  await page.goto("/problems.html");
  await expect(page.locator("#pl-feedback")).toContainText("No votes yet.");
  await expect(page.locator("#pl-stuck")).toContainText("No task checks yet.");
  await expect(page.locator("#pl-mistakes")).toContainText("No mistakes saved yet.");
  await expect(page.locator("#pl-slips")).toContainText("No AI slips caught.");
  await expect(page.locator("#pl-speed")).toContainText("No timed checks yet.");
  await expect(page.locator("#pl-todo")).toContainText("No to-do lists in this time.");
});

test("a failed load is a calm blue panel with Try again, and it recovers", async ({ page }) => {
  let fail = true;
  await setUp(page, () => (fail ? { status: 500, json: { error: "x" } } : { json: FILLED }));
  await page.goto("/problems.html");
  await expect(page.locator("#pl-status")).toContainText("Could not load the problem log just now. Wait a moment, then try again.");
  await expect(page.locator("#pl-status")).not.toContainText("npm");
  await expect(page.locator("#pl-sections")).toBeHidden();
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#pl-sections")).toBeVisible();
  await expect(page.locator("#pl-status")).not.toContainText("Could not load");
});

test("Settings has an Improve the coach card that opens the problem log", async ({ page }) => {
  await setUp(page, { json: FILLED });
  await page.route("**/api/costs", (route) => route.fulfill({ json: { todayUsd: 0, monthUsd: 0, checksToday: 0, dailyLimit: null, budgetUsd: 45, budgetSpentUsd: 0, budgetOn: false } }));
  await page.goto("/settings.html");
  await expect(page.getByRole("heading", { name: "Improve the coach" })).toBeVisible();
  await page.getByRole("link", { name: "Open the problem log" }).click();
  await expect(page).toHaveURL(/problems\.html$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Problem log");
});

test("the problem log is not in the main nav", async ({ page }) => {
  await setUp(page, { json: FILLED });
  await page.goto("/problems.html");
  await expect(page.locator("nav.nav a", { hasText: /problem/i })).toHaveCount(0);
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("problem log with data", async ({ page }) => {
      await setUp(page, { json: FILLED });
      await page.goto("/problems.html");
      await expect(page.locator("#pl-sections")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot("problems-" + scheme + ".png", { fullPage: true });
    });

    test("problem log with nothing in it", async ({ page }) => {
      await setUp(page, { json: EMPTY });
      await page.goto("/problems.html");
      await expect(page.locator("#pl-empty")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot("problems-empty-" + scheme + ".png", { fullPage: true });
    });

    test("problem log that could not load", async ({ page }) => {
      await setUp(page, { status: 500, json: { error: "x" } });
      await page.goto("/problems.html");
      await expect(page.locator("#pl-status")).toContainText("Could not load the problem log");
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot("problems-error-" + scheme + ".png", { fullPage: true });
    });
  });
}
