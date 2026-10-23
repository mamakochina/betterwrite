// Browser tests for the B2 level (B2-PLAN.md), at phone (360px) and desktop (1280px) width.
// A profile with target B2 gets the B2 ladder, words and checks, and every page names B2.
// Real test server (empty database, fake AI): the pages load the real B2 files. The check itself is
// faked in the browser, so the AI is never called.
// The tests run as the kept Guest profile, emptied before and after, so AYB's data on the shared
// server is never touched (the same way e2e/profiles.spec.js does it).
const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

const TEXT = "Although cooking at home takes time, I enjoy it because it helps me relax.";

// The Guest with target B2: empty first, then set up like a new learner who chose B2.
async function guestOnLevel(page, level) {
  await page.request.post("/api/profiles/guest");
  await page.request.post("/api/reset");
  await page.request.put("/api/profile", { data: { targetLevel: level, goal: "General" } });
}

// The Guest back to empty (and the context back to AYB, like the profiles spec does).
test.afterEach(async ({ page }) => {
  await page.request.post("/api/profiles/guest");
  await page.request.post("/api/reset");
  await page.request.post("/api/profiles/switch", { data: { id: 1 } });
});

// A check answer shaped like the server's, for the first B2 skill (b2-joined-ideas).
function b2Check({ passed, tries = 1 }) {
  const triesLeft = passed ? 0 : 5 - tries;
  const met = (id, evidence, reason) => ({ id, verdict: "met", evidence, reason, how_to_fix: "", example: "" });
  return {
    taskId: "task-b2-1",
    tries,
    triesLeft,
    hintItem: !passed && triesLeft > 0 ? "joiner" : null,
    passed,
    passDays: passed ? 1 : 0,
    secure: false,
    wordNote: null,
    c1Available: true,
    result: {
      verdicts: [
        met("two-ideas", "takes time", "The second idea is a real surprise next to the first."),
        passed
          ? met("joiner", "Although", "Although fits the surprise between the two ideas.")
          : {
              id: "joiner", verdict: "not_yet", evidence: "and", reason: "You join the ideas with only and, which does not say how they connect.",
              how_to_fix: "Choose a joining word that shows a surprise or a reason, and put it at the start of one part.",
              example: "Although the trains are late, many people still use them.",
            },
        met("complete", TEXT, "One complete sentence with a comma in the right place."),
        met("accuracy", "helps me relax", "No mistakes a reader would notice."),
      ],
      on_topic: { verdict: "met", reason: "You write about cooking at home." },
      other_issues: [],
      mistakes: [],
      correct_uses: [],
      summary: passed ? "The two ideas are joined with a word that fits." : "The joining word does not show how the ideas connect.",
      small_things: [],
      c1_version: {
        text: "Although cooking at home takes time, I enjoy it because it helps me relax after work.",
        changes: [{ from: "helps me relax", to: "helps me relax after work", why: "A few more words make the reason more exact." }],
      },
    },
  };
}

async function fakeCheck(page, answer) {
  const sent = [];
  await page.route("**/api/today/check", async (route) => {
    sent.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: answer });
  });
  return sent;
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("Today: the B2 skill 1 card, the B2 journey and the B2 task", async ({ page }, testInfo) => {
  await guestOnLevel(page, "B2");
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Join two ideas in one sentence");
  await expect(page.locator("#skill")).toContainText("I can join two connected ideas in one sentence");
  await expect(page.locator("#ladder .progress-line")).toHaveText("B2 Stage 1 of 5: SentenceSkill 1 of 19");
  await expect(page.locator(".bar .tick")).toHaveCount(19);
  await expect(page.locator("#task-meta")).toHaveText("Your task: one sentence, 8 to 40 words");
  await expect(page.locator("#task em")).not.toBeEmpty();
  await expect(page.locator("#check")).toHaveText("Check my sentence");
  // No C1 skill, and no thinking card: B2 skills have no Think first.
  await expect(page.locator("body")).not.toContainText("Turn an action into one idea");
  await expect(page.locator("#think-panel")).toBeHidden();
  await expectNoSideScroll(page);

  // Pictures of the B2 Today page for the report (not screenshot baselines).
  await page.emulateMedia({ colorScheme: "light" });
  const folder = path.join(__dirname, "..", "e2e-output", "b2");
  fs.mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: path.join(folder, "today-" + page.viewportSize().width + ".png"), fullPage: true });
});

test("Today: a passing check says Meets B2", async ({ page }) => {
  await guestOnLevel(page, "B2");
  const sent = await fakeCheck(page, b2Check({ passed: true }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets B2");
  expect(sent).toHaveLength(1);
  expect(sent[0].skillId).toBe("b2-joined-ideas");
  await expect(page.locator("body")).not.toContainText("Meets C1");
  await expectNoSideScroll(page);
});

test("Today: after a not yet the button says Show me a B2 version", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await fakeCheck(page, b2Check({ passed: false }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.getByRole("button", { name: "Show me a B2 version" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me a C1 version" })).toHaveCount(0);
});

test("Word bank: the core list is Core B2 phrases, with B2 phrases", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/words.html");
  await expect(page.locator("#core-title")).toHaveText("Core B2 phrases");
  await expect(page.locator("main")).toContainText("Giving your opinion");
  await expect(page.locator("main")).not.toContainText("Core C1 phrases");
  await expectNoSideScroll(page);
});

test("Learn: today's practice shows B2 words from the B2 list", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/learn.html");
  await expect(page.locator("main")).toContainText("Swap weak words for strong B2 ones");
  await expect(page.locator("main")).toContainText("From the B2 word list");
  // The first B2 word and the weak words it replaces.
  await expect(page.locator("main")).toContainText("essential");
  await expect(page.locator("main")).toContainText("instead of “very important”");
  await expect(page.locator("main")).not.toContainText("From the C1 word list");
  await expectNoSideScroll(page);
});

test("Free write: checks against B2, and its plan aims at 110-170 words", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/write.html");
  await expect(page.locator(".lead")).toHaveText("Write about anything, up to 1000 words. Then check your writing against B2.");
  await expect(page.locator("#band-check")).toContainText("Take the B2 level check");
  // The plan of a developed paragraph: B2 words, six steps.
  await expect(page.locator("#fw-plan-words")).toHaveText("Together the steps make one paragraph of 110-170 words.");
  await expect(page.locator("#fw-plan > li")).toHaveCount(6);
  // Under 110 words the length note says what a developed B2 paragraph needs.
  await page.locator("#essay").fill("In my view, children should learn to swim at school.");
  await expect(page.locator("#length-note")).toHaveText("A developed B2 paragraph needs 110-170 words.");
  await expectNoSideScroll(page);
});

test("Level check: the page is the B2 level check, one essay of 140-220 words", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/level.html");
  await expect(page.locator("h1")).toHaveText("B2 level check");
  await expect(page).toHaveTitle("BetterWrite: B2 level check");
  await expect(page.locator("main")).toContainText("B2");
  await expect(page.locator("main")).toContainText("140 to 220");
  await expect(page.locator("main")).not.toContainText("C1");
  await expectNoSideScroll(page);
});

test("Practice: a B2 profile gets the B2 practice from the real server, in B2 words and with no C1", async ({ page }, testInfo) => {
  // The real routes and the real B2 file: with no AI in this server the practice is the fixed B2 content ("a practice always works").
  const b2 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "move-practice", "B2.json"), "utf8")).moves;
  await guestOnLevel(page, "B2");
  await page.goto("/practice.html");
  await expect(page.locator("h1")).toHaveText("Practice");
  await expect(page.locator("#page-message")).toBeHidden(); // not "There is no practice for B2 yet"
  await expect(page.locator("#others-title")).toHaveText("The three moves");
  await expect(page.locator("#others details.row")).toHaveCount(3);
  await expect(page.locator("main")).not.toContainText("C1");
  await expectNoSideScroll(page);

  // Start the first move: the fixed B2 examples, in B2 words, with the part that does the job in bold.
  await page.locator("#others details.row").first().locator("summary").click();
  await page.getByRole("button", { name: "Start the practice" }).first().click();
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
  await expect(page.locator("#stage .learn-slip .pr-text")).toHaveCount(2);
  await expect(page.locator("#stage .learn-slip .pr-text").nth(0)).toContainText(b2.so_what.see[0].text.split(" **")[0]);
  await expect(page.locator("#stage .learn-slip .pr-text b").nth(0)).toHaveText(b2.so_what.see[0].text.match(/\*\*(.+)\*\*/)[1]);
  await expect(page.locator("main")).not.toContainText("C1");
  await expectNoSideScroll(page);

  // Spot it: a choice checked by the server's own rules; the right option is one of the B2 options.
  await page.getByRole("button", { name: "Next: Spot it" }).click();
  await expect(page.locator(".pr-count")).toHaveText("Step 2 of 5");
  const point = await page.locator("#stage .learn-slip .pr-text").first().textContent();
  const item = b2.so_what.spot.find((s) => s.point === point);
  expect(item, "the point on screen is a B2 Spot it item").toBeTruthy();
  const right = item.options.find((o) => o.kind === "move").text;
  await page.locator(".pr-option", { hasText: right }).click();
  await expect(page.locator(".learn-feedback")).toContainText("Correct.");
  await expect(page.locator(".pr-option.right")).toHaveText(right);
  await expect(page.getByRole("button", { name: "Next: Finish it" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("C1");
  await expectNoSideScroll(page);
  await page.evaluate(() => document.fonts.ready);
  const folder = path.join(__dirname, "..", "e2e-output", "b2");
  fs.mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: path.join(folder, "practice-spot-" + page.viewportSize().width + ".png"), fullPage: true, animations: "disabled" });
});

test("Settings: choosing C1 again brings back the C1 skill card, and B2 comes back too", async ({ page }) => {
  await guestOnLevel(page, "B2");
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Join two ideas in one sentence");

  // A phrase saved on B2 belongs to the profile: it is still in the Word bank on C1.
  await page.request.post("/api/words/save", { data: { source: "core", id: "b2-v-in-my-view" } });

  // Back to C1 in Settings.
  await page.goto("/settings.html");
  await page.getByLabel("C1").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#message")).not.toBeEmpty();
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Turn an action into one idea");
  await expect(page.locator("#ladder .progress-line")).toHaveText("C1 Stage 1 of 5: SentenceSkill 1 of 21");
  await expect(page.locator("#task-meta")).toHaveText("Your task: one sentence, 8 to 50 words");
  await expect(page.locator("body")).not.toContainText("Join two ideas in one sentence");
  await page.goto("/words.html");
  await expect(page.locator("#core-title")).toHaveText("Core C1 phrases");
  await expect(page.locator("main")).toContainText("in my view");

  // And to B2 once more: the B2 ladder is there again.
  await page.request.put("/api/profile", { data: { targetLevel: "B2", goal: "General" } });
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Join two ideas in one sentence");
  await expect(page.locator("#ladder .progress-line")).toHaveText("B2 Stage 1 of 5: SentenceSkill 1 of 19");
});
