// Browser tests for "Where you are", the summary at the top of the Progress page.
// The API answers are faked, so the tests do not depend on the database.
const { test, expect } = require("@playwright/test");

// The setup screen is skipped once a profile exists, so save one first (these tests are not about setup).
test.beforeEach(async ({ request }) => {
  await request.put("/api/profile", { data: JSON.stringify({ targetLevel: "C1", goal: "General" }) });
});

const FAKE_PROGRESS = {
  bands: [{ date: "2026-10-08T00:00:00Z", band: "solid B2", level: 10 }],
  levels: [],
  maxLevel: 17,
  patterns: { learning: 2, improving: 1, retired: 1, retiredPatterns: ["discuss_about"] },
};

const FAKE_LEDGER = [
  { pattern: "discuss_about", status: "Retired", errors: 5, lastSeen: "2026-10-01T10:00:00Z", examples: [] },
  { pattern: "other", status: "Learning", errors: 9, lastSeen: "2026-10-11T10:00:00Z", examples: [] },
  { pattern: "subject_verb_agreement", status: "Improving", errors: 6, lastSeen: "2026-10-09T10:00:00Z", examples: [] },
  { pattern: "missing_article", status: "Learning", errors: 4, lastSeen: "2026-10-10T10:00:00Z", examples: [] },
];

// The real /api/today, with the first two skills passed. current = skill 3 (ladder.js decides
// this on the server; here it is faked to match).
async function fakeToday(page, passed, extra = {}) {
  await page.route("**/api/today", async (route) => {
    const today = await (await route.fetch()).json();
    const skills = today.ladder.flatMap((stage) => stage.skills);
    skills.slice(0, passed).forEach((skill) => (skill.passed = true));
    const next = skills[passed];
    const stage = today.ladder.find((s) => s.skills.includes(next));
    today.current = { id: next.id, title: next.title, position: passed + 1, stage: { stage: stage.stage, name: stage.name } };
    await route.fulfill({ json: { ...today, ...extra } });
  });
}

// What GET /api/learn sends that Progress uses: the three counts and the words I have answered about.
const FAKE_LEARN = {
  path: { practising: 3, learned: 2, owned: 1 },
  words: [
    { id: "up-substantial", c1: "substantial", meaning: "large in size, amount or importance", status: "learned", journey: "learned", correctDays: 2, learnedAt: "2026-10-16T10:00:00Z" },
    { id: "up-crucial", c1: "crucial", meaning: "extremely important", status: "learned", journey: "owned", correctDays: 2, learnedAt: "2026-10-12T10:00:00Z" },
    { id: "up-detrimental", c1: "detrimental", meaning: "causing harm", status: "learning", journey: "practising", correctDays: 1, learnedAt: null },
    { id: "up-a", c1: "alpha", meaning: "first", status: "learned", journey: "learned", correctDays: 2, learnedAt: "2026-10-17T10:00:00Z" },
    { id: "up-b", c1: "bravo", meaning: "second", status: "learned", journey: "learned", correctDays: 2, learnedAt: "2026-10-14T10:00:00Z" },
    { id: "up-c", c1: "charlie", meaning: "third", status: "learned", journey: "learned", correctDays: 2, learnedAt: "2026-10-13T10:00:00Z" },
    { id: "up-d", c1: "delta", meaning: "fourth", status: "learned", journey: "learned", correctDays: 2, learnedAt: "2026-10-01T10:00:00Z" },
  ],
};
const NO_LEARN = { path: { practising: 0, learned: 0, owned: 0 }, words: [] };

async function withData(page, learn = FAKE_LEARN, today = {}) {
  await page.route("**/api/learn", (route) => route.fulfill({ json: learn }));
  await page.route("**/api/progress", (route) => route.fulfill({ json: FAKE_PROGRESS }));
  await page.route("**/api/ledger", (route) => route.fulfill({ json: FAKE_LEDGER }));
  await fakeToday(page, 2, today);
}

// Nothing passed and no mistakes yet (other test files share the server's database, so the
// answers are faked rather than trusted to be empty).
async function withNothing(page) {
  await page.route("**/api/learn", (route) => route.fulfill({ json: NO_LEARN }));
  await page.route("**/api/progress", (route) => route.fulfill({ json: { bands: [], levels: [], maxLevel: 17, patterns: { learning: 0, improving: 0, retired: 0, retiredPatterns: [] } } }));
  await page.route("**/api/ledger", (route) => route.fulfill({ json: [] }));
  await fakeToday(page, 0);
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("where you are: stage and skill, the ladder bar, the pattern counts and what to work on first", async ({ page }) => {
  await withData(page);
  await page.goto("/progress.html");
  const where = page.locator("#where");
  await expect(where).toBeVisible();
  await expect(page.locator("main h2").first()).toHaveText("Where you are");
  await expect(where.locator(".progress-line")).toHaveText("C1 Stage 1 of 5: SentenceSkill 3 of 19");
  await expect(where.locator(".bar .tick")).toHaveCount(19);
  await expect(where.locator(".bar .tick.done")).toHaveCount(2);
  await expect(where.locator(".bar .tick.now")).toHaveCount(1);
  await expect(where.locator(".where-counts li")).toHaveText(["2Still learning", "1Improving", "1Retired"]);
  // The top card on My ledger: Learning first, "other" never; the plain lesson title.
  const first = page.locator("#where-first-link");
  await expect(first).toHaveText("Articles (a, an, the)");
  await expect(first).toHaveAttribute("href", "ledger.html");
  await expect(page.locator("#where-empty")).toBeHidden();
  await expect(where.getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "index.html");
  await expectNoSideScroll(page);
});

test("where you are: Your focus, with my words next to the C1 words (none before 5 tries)", async ({ page }, testInfo) => {
  const focus = {
    habit: { kind: "idea", name: "Say the exact change, not a general result", short: "the exact change", plain: "Your idea stays general. At C1 you say exactly what changes, for whom, and why." },
    stopped: 16,
    of: 19,
    pairs: [{ mine: "improved his life", c1: "gave him a sense of being close to his son again", why: "", topic: "technology helping older people", skillTitle: "Give an example and say what it proves" }],
    grammar: { pattern: "missing_article", title: "articles (a, an, the)", errors: 21 },
    test: "If the sentence would fit any topic, it is not C1 yet.",
  };
  await withData(page, FAKE_LEARN, { focus });
  await page.goto("/progress.html");
  const box = page.locator("#where-focus");
  await expect(box).toBeVisible();
  await expect(box.getByRole("heading", { name: "Say the exact change, not a general result." })).toBeVisible();
  await expect(box).toContainText("It stopped 16 of your last 19 tries.");
  await expect(box.locator(".focus-mine")).toContainText("improved his life");
  await expect(box.locator(".focus-c1")).toContainText("gave him a sense of being close to his son again");
  await expect(box).toContainText("The test: If the sentence would fit any topic, it is not C1 yet.");
  await expect(box).toContainText("Also: articles (a, an, the), 21 slips in your writing.");
  await expectNoSideScroll(page);
  await page.screenshot({ path: "e2e-output/progress-focus-" + testInfo.project.name + ".png", fullPage: true });
});

test("where you are: no focus yet means no focus part", async ({ page }) => {
  await withData(page, FAKE_LEARN, { focus: null });
  await page.goto("/progress.html");
  await expect(page.locator("#where")).toBeVisible();
  await expect(page.locator("#where-focus")).toBeHidden();
});

test("where you are: the ladder is done, so it says how many skills are passed", async ({ page }) => {
  await withData(page);
  await page.route("**/api/today", async (route) => {
    const today = await (await route.fetch()).json();
    today.ladder.forEach((stage) => stage.skills.forEach((skill) => (skill.passed = true)));
    today.current = null;
    await route.fulfill({ json: today });
  });
  await page.goto("/progress.html");
  await expect(page.locator("#where .progress-line")).toHaveText("C1 ladder19 of 19 skills passed");
  await expect(page.locator("#where .bar .tick.done")).toHaveCount(19);
});

test("where you are: no first pattern when everything is retired, and no counts without mistakes", async ({ page }) => {
  await page.route("**/api/learn", (route) => route.fulfill({ json: NO_LEARN }));
  await page.route("**/api/progress", (route) => route.fulfill({ json: FAKE_PROGRESS }));
  await page.route("**/api/ledger", (route) => route.fulfill({ json: [] }));
  await fakeToday(page, 1);
  await page.goto("/progress.html");
  await expect(page.locator("#where-ladder")).toBeVisible();
  await expect(page.locator("#where-no-patterns")).toHaveText("No mistakes saved yet.");
  await expect(page.locator("#where-counts")).toBeHidden();
  await expect(page.locator("#where-first")).toBeHidden();
});

test("where you are: empty state with one friendly line and Go to Today", async ({ page }) => {
  await withNothing(page);
  await page.goto("/progress.html");
  await expect(page.locator("#where")).toBeVisible();
  await expect(page.locator("#where-empty")).toHaveText("Nothing here yet. Start with today's task, and your progress will show here.");
  await expect(page.locator("#where-ladder")).toBeHidden();
  await expect(page.locator("#where-patterns")).toBeHidden();
  await expect(page.locator("#where").getByRole("link", { name: "Go to Today" })).toBeVisible();
});

test("your words: the three counts, the newest learned words (at most 5), and Go to Learn", async ({ page }) => {
  await withData(page);
  await page.goto("/progress.html");
  const card = page.locator("#your-words");
  await expect(card).toBeVisible();
  await expect(card.locator("h2")).toHaveText("Your words");
  await expect(card.locator(".words-counts li")).toHaveText(["3Practising", "2Learned", "1Owned"]);
  // Newest first; the practising word has no date and is not there; the oldest of 6 is left out.
  const words = card.locator(".words-newest li");
  await expect(words).toHaveCount(5);
  await expect(words.locator("strong")).toHaveText(["alpha", "substantial", "bravo", "charlie", "crucial"]);
  await expect(words.first().locator(".jtag.learned")).toHaveText("Learned");
  await expect(words.last().locator(".jtag.owned")).toHaveText("Owned");
  await expect(words.first()).toContainText("first");
  await expect(words.first().locator(".words-date")).toHaveText("17 Oct");
  await expect(card.getByRole("link", { name: "Go to Learn" })).toHaveAttribute("href", "learn.html");
  await expect(page.locator("#words-empty")).toBeHidden();
  await expectNoSideScroll(page);
});

test("your words: no word started yet is one calm line and Go to Learn", async ({ page }) => {
  await withNothing(page);
  await page.goto("/progress.html");
  const card = page.locator("#your-words");
  await expect(card).toBeVisible();
  await expect(page.locator("#words-empty")).toHaveText("No word started yet. Today's practice in Learn takes about 5 minutes.");
  await expect(page.locator("#words-body")).toBeHidden();
  await expect(card.getByRole("link", { name: "Go to Learn" })).toBeVisible();
});

test("your words: if Learn cannot be loaded the card stays hidden and the rest of the page works", async ({ page }) => {
  await withData(page);
  await page.route("**/api/learn", (route) => route.fulfill({ status: 500, json: { error: "boom" } }));
  await page.goto("/progress.html");
  await expect(page.locator("#where")).toBeVisible();
  await expect(page.locator("#bands li")).toHaveCount(1);
  await expect(page.locator("#your-words")).toBeHidden();
});

test.describe("phone width", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("where you are fits at 360px with the tab bar", async ({ page }) => {
    await withData(page);
    await page.goto("/progress.html");
    await expect(page.locator("#where .where-counts li")).toHaveCount(3);
    await expect(page.locator(".nav")).toBeVisible();
    // The three count tiles sit side by side, inside the card.
    const tops = await page.locator("#where .where-counts li").evaluateAll((items) => items.map((li) => Math.round(li.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    const button = await page.locator("#where .btn").boundingBox();
    const card = await page.locator("#where").boundingBox();
    expect(button.width).toBeGreaterThan(card.width * 0.8); // full width under 560px
    await expectNoSideScroll(page);
  });

  test("your words fits at 360px: three tiles side by side and a full-width button", async ({ page }) => {
    await withData(page);
    await page.goto("/progress.html");
    await expect(page.locator("#your-words .words-counts li")).toHaveCount(3);
    const tops = await page.locator("#your-words .words-counts li").evaluateAll((items) => items.map((li) => Math.round(li.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    const button = await page.locator("#your-words .btn").boundingBox();
    const card = await page.locator("#your-words").boundingBox();
    expect(button.width).toBeGreaterThan(card.width * 0.8);
    await expectNoSideScroll(page);
  });
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
async function snap(page, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "e2e-output/" + name + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
  await expect(page).toHaveScreenshot(name + ".png", { fullPage: true });
}

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("progress page with where you are", async ({ page }, testInfo) => {
      await withData(page);
      await page.goto("/progress.html");
      await expect(page.locator("#where-first-link")).toHaveText("Articles (a, an, the)");
      await expect(page.locator("#bands li")).toHaveCount(1);
      await snap(page, testInfo, "progress-" + scheme);
    });

    test("your words card (review pictures at 375 and 1280)", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "desktop", "the size is set here");
      await withData(page);
      for (const [label, size] of [["phone", { width: 375, height: 812 }], ["desktop", { width: 1280, height: 800 }]]) {
        await page.setViewportSize(size);
        await page.goto("/progress.html");
        await expect(page.locator("#your-words")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.locator("#your-words").screenshot({ path: "e2e-output/learn-status/7-progress-card-" + scheme + "-" + label + ".png", animations: "disabled" });
      }
    });

    test("progress page, nothing yet", async ({ page }, testInfo) => {
      await withNothing(page);
      await page.goto("/progress.html");
      await expect(page.locator("#where-empty")).toBeVisible();
      await expect(page.locator("#bands-empty")).toBeVisible();
      await snap(page, testInfo, "progress-empty-" + scheme);
    });
  });
}
