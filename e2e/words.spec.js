// Browser tests for the Word bank page, at phone (360px) and desktop (1280px) width.
// The bank itself is faked in the browser (GET /api/words and saving), so the tests do not
// depend on each other or change the shared test server.
const { test, expect } = require("@playwright/test");

const CORE = [
  {
    id: "hedging",
    name: "Careful claims",
    items: [
      { id: "v-tend-to", phrase: "tend to", meaning: "to usually happen or be true, but not always", example: "Teenagers tend to spend more time online during the holidays.", saved: true },
      { id: "v-arguably", phrase: "arguably", meaning: "it is possible to argue this (a softer way to give your view)", example: "The bicycle is arguably the most useful invention for city life.", saved: false },
    ],
  },
  {
    id: "collocation",
    name: "Strong word partnerships",
    items: [
      { id: "v-pose-a-threat-to", phrase: "pose a threat to", meaning: "be a possible danger to something", example: "Plastic waste poses a threat to marine life.", saved: true },
    ],
  },
];

const MINE = [
  {
    id: 3, phrase: "impulse buying", meaning: "buying things without planning", example: "", from: "Words for online shopping",
    status: "saved", correctDays: 0, uses: [],
  },
  {
    id: 2, phrase: "pose a threat to", meaning: "be a possible danger to something", example: "Plastic waste poses a threat to marine life.",
    from: "Strong word partnerships", status: "tried", correctDays: 1,
    uses: [
      { sentence: "The rapid growth of online shopping may pose a threat to small family shops.", correct: true, date: "2026-10-11T10:00:00.000Z", marks: [{ start: 40, end: 56 }] },
      { sentence: "Online shopping pose a threat for small shops.", correct: false, date: "2026-10-10T10:00:00.000Z" },
    ],
  },
  {
    id: 1, phrase: "tend to", meaning: "to usually happen or be true, but not always", example: "Teenagers tend to spend more time online during the holidays.",
    from: "Careful claims", status: "owned", correctDays: 2,
    uses: [{ sentence: "Remote workers tend to start earlier than office staff.", correct: true, date: "2026-10-09T10:00:00.000Z" }],
  },
];

// A word saved from Learn: it says where it stands in the Learn games, in the same words as that page.
const FROM_LEARN = {
  id: 4, phrase: "substantial", meaning: "large in size, amount or importance", example: "The new park will bring substantial benefits.",
  from: "From Learn", source: "learn", upgradeFrom: "big", status: "saved", correctDays: 0, uses: [],
  learn: { journey: "practising", correctDays: 1 },
};

const BANK = { mine: MINE, counts: { saved: 1, tried: 1, owned: 1 }, core: CORE };

async function setUp(page, bank = BANK) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/words", (route) => route.fulfill({ json: bank }));
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("the nav has Word bank, marked on this page", async ({ page }) => {
  await setUp(page);
  await page.goto("/words.html");
  await expect(page.locator('.nav a[aria-current="page"]')).toHaveText("Word bank");
});

test("my phrases: meaning, example, where from, status and my own sentences, owned last", async ({ page }) => {
  await setUp(page);
  await page.goto("/words.html");
  await expect(page.locator("#part-switch button")).toHaveText(["3My phrases", "3Phrases to learn"]);
  await expect(page.locator("#counts button")).toHaveText(["3All", "1Saved", "1Tried", "1Owned"]);
  const rows = page.locator("#mine .bank-row");
  await expect(rows.locator(".bank-phrase")).toHaveText(["impulse buying", "pose a threat to", "tend to"]);
  await expect(rows.locator(".status-pill")).toHaveText(["Saved", "Tried", "Owned"]);

  const tried = rows.nth(1);
  await expect(tried).toContainText("Plastic waste poses a threat to marine life.");
  await expect(tried).toContainText("Used correctly on 1 of 2 days. Use it again on another day to own it.");
  await expect(tried).toContainText("From: Strong word partnerships");
  await expect(tried.locator(".bank-uses li")).toHaveText([
    "✓ Phrase used wellThe rapid growth of online shopping may pose a threat to small family shops.",
    "Phrase not right yetOnline shopping pose a threat for small shops.",
  ]);
  // Only the phrase is highlighted: the mark is about the phrase, not the whole sentence.
  await expect(tried.locator(".bank-uses mark").first()).toHaveText("pose a threat to");
  await expect(rows.nth(0)).toContainText("Not used yet.");
  await expect(rows.nth(2)).toContainText("Yours: used correctly on 2 different days.");
  await expectNoSideScroll(page);
});

test("an empty bank says what to do", async ({ page }) => {
  await setUp(page, { mine: [], counts: { saved: 0, tried: 0, owned: 0 }, core: CORE });
  await page.goto("/words.html");
  await expect(page.locator("#mine-empty")).toBeVisible();
  await expect(page.locator("#counts")).toBeHidden();
  await expect(page.locator("#part-switch button")).toHaveText(["0My phrases", "3Phrases to learn"]);
});

test("the status filter hides the other phrases, and a row opens to show more", async ({ page }) => {
  await setUp(page);
  await page.goto("/words.html");
  const rows = page.locator("#mine .bank-row");
  await expect(rows.locator(".bank-phrase")).toHaveCount(3);
  // Closed rows show the phrase and meaning; the example opens with the row.
  await expect(rows.nth(1).locator(".bank-example")).toBeHidden();
  await rows.nth(1).locator("summary").click();
  await expect(rows.nth(1).locator(".bank-example")).toBeVisible();
  await page.getByRole("button", { name: "Owned" }).click();
  await expect(page.locator("#mine .bank-row:visible .bank-phrase")).toHaveText(["tend to"]);
  await expect(page.locator("#mine .bank-divider")).toBeHidden();
  await page.getByRole("button", { name: "All" }).click();
  await expect(page.locator("#mine .bank-row:visible")).toHaveCount(3);
});

test("a phrase with many sentences shows 2 and a button for the rest", async ({ page }) => {
  const many = JSON.parse(JSON.stringify(BANK));
  const extra = (n) => ({ sentence: "Sentence number " + n + " about shops.", correct: true, date: "2026-10-0" + n + "T10:00:00.000Z" });
  many.mine[1].uses = [extra(5), extra(4), extra(3), extra(2)];
  await setUp(page, many);
  await page.goto("/words.html");
  const row = page.locator("#mine .bank-row").nth(1);
  await row.locator("summary").click();
  await expect(row.locator(".bank-uses li:visible")).toHaveCount(2);
  await row.getByRole("button", { name: "Show all 4 sentences" }).click();
  await expect(row.locator(".bank-uses li:visible")).toHaveCount(4);
});

test("the core list: groups folded, saved phrases ticked, a tap saves and updates the counts", async ({ page }) => {
  await setUp(page);
  const saves = [];
  await page.route("**/api/words/save", async (route) => {
    saves.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: { phrase: "arguably", alreadySaved: false } });
  });
  await page.goto("/words.html");
  await page.getByRole("button", { name: "Phrases to learn" }).click();
  const group = page.locator(".core-group").first();
  await expect(group.locator("summary")).toHaveText("Careful claims (1 of 2 saved)");
  await group.locator("summary").click();
  await expect(group.getByRole("button", { name: "tend to: saved in your word bank" })).toBeVisible();

  // After the save, the page asks the server again: this time "arguably" is saved too.
  const after = JSON.parse(JSON.stringify(BANK));
  after.core[0].items[1].saved = true;
  after.mine.unshift({ id: 4, phrase: "arguably", meaning: "it is possible to argue this", example: "", from: "Careful claims", status: "saved", correctDays: 0, uses: [] });
  after.counts.saved = 2;
  await page.unroute("**/api/words");
  await page.route("**/api/words", (route) => route.fulfill({ json: after }));

  await group.getByRole("button", { name: "Save arguably to your word bank" }).click();
  expect(saves).toEqual([{ source: "core", id: "v-arguably" }]);
  await expect(page.locator("#core-status")).toHaveText("Saved to your word bank.");
  await expect(group.locator("summary")).toHaveText("Careful claims (2 of 2 saved)");
  await expect(page.locator("#part-switch button").first()).toHaveText("4My phrases");
  await expect(page.locator("#counts button")).toHaveText(["4All", "2Saved", "1Tried", "1Owned"]);
});

test("a failed load says what to do", async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/words", (route) => route.fulfill({ status: 500, json: { error: "Could not load your word bank." } }));
  await page.goto("/words.html");
  await expect(page.locator("#page-message")).toHaveText("Could not load your word bank. Your saved phrases are safe. Reload the page to try again.");
  // The empty headings go, so the message is the whole page.
  await expect(page.locator("#mine-title")).toBeHidden();
  await expect(page.locator("#core-title")).toBeHidden();
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("word bank", async ({ page }, testInfo) => {
      await setUp(page);
      await page.goto("/words.html");
      await page.locator("#mine .bank-row summary").nth(1).click();
      await page.locator("#mine .bank-row summary").nth(1).blur();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: "e2e-output/words-" + scheme + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
      await expect(page).toHaveScreenshot("words-" + scheme + ".png", { fullPage: true });
    });

    test("word bank, phrases to learn", async ({ page }, testInfo) => {
      await setUp(page);
      await page.goto("/words.html");
      await page.getByRole("button", { name: "Phrases to learn" }).click();
      await page.locator(".core-group summary").first().click();
      await page.locator(".core-group summary").first().blur();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: "e2e-output/words-learn-" + scheme + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
      await expect(page).toHaveScreenshot("words-learn-" + scheme + ".png", { fullPage: true });
    });
  });
}

test("a phrase from Learn says 'From Learn' and shows its Learn status", async ({ page }) => {
  await setUp(page, { ...BANK, mine: [FROM_LEARN, ...MINE], counts: { saved: 2, tried: 1, owned: 1 } });
  await page.goto("/words.html");
  const row = page.locator(".bank-row", { hasText: "substantial" });
  await row.locator("summary").click();
  await expect(row.locator(".bank-from")).toHaveText("From Learn");
  await expect(row.locator(".bank-learn")).toContainText("In Learn:");
  await expect(row.locator(".bank-learn .jtag.practising")).toHaveText("Practising · right on 1 of 2 days");
  // A phrase that was never in Learn has no such line.
  await expect(page.locator(".bank-row", { hasText: "impulse buying" }).locator(".bank-learn")).toHaveCount(0);
});

// ---- Goes with: the phrases a Learn list word is normally used in ----
// The server sends `partners` only for a word of the Learn list that has some (word-bank.js); here the
// answer of GET /api/words is faked, so the test gives them itself.
const WITH_PARTNERS = { ...FROM_LEARN, partners: ["a substantial increase", "a substantial amount", "a substantial majority"] };
const BANK_WITH_PARTNERS = { ...BANK, mine: [WITH_PARTNERS, ...MINE], counts: { saved: 2, tried: 1, owned: 1 } };

test("a Learn list word shows the phrases it goes with in its open row; other phrases do not", async ({ page }) => {
  await setUp(page, BANK_WITH_PARTNERS);
  await page.goto("/words.html");
  const row = page.locator(".bank-row", { hasText: "substantial" });
  await expect(row.locator(".bank-partners")).toBeHidden(); // inside the closed row
  await row.locator("summary").click();
  await expect(row.locator(".bank-partners")).toHaveText("Goes with: a substantial increase · a substantial amount · a substantial majority");
  await expect(row.locator(".bank-partners .goes-label")).toHaveText("Goes with:");
  // After the example, before the line that says what moves the phrase on.
  await expect(row.locator(".bank-body > p")).toHaveClass([/bank-example/, /bank-partners/, /bank-progress/, /bank-from/, /bank-learn/]);
  // The other phrases have no such line.
  await expect(page.locator(".bank-partners")).toHaveCount(1);
  await expectNoSideScroll(page);
});

for (const [name, partners] of [["no partners", undefined], ["an empty list of partners", []]]) {
  test("a Learn list word with " + name + " has no 'Goes with' line (the row looks as before)", async ({ page }) => {
    const word = { ...FROM_LEARN, ...(partners ? { partners } : {}) };
    await setUp(page, { ...BANK, mine: [word, ...MINE], counts: { saved: 2, tried: 1, owned: 1 } });
    await page.goto("/words.html");
    const row = page.locator(".bank-row", { hasText: "substantial" });
    await row.locator("summary").click();
    await expect(row.locator(".bank-learn")).toBeVisible();
    await expect(page.locator(".bank-partners")).toHaveCount(0);
  });
}

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots, Goes with", () => {
    test.use({ colorScheme: scheme });

    test("word bank row with the phrases it goes with", async ({ page }, testInfo) => {
      await setUp(page, BANK_WITH_PARTNERS);
      await page.goto("/words.html");
      const row = page.locator(".bank-row", { hasText: "substantial" });
      await row.locator("summary").click();
      await row.locator("summary").blur();
      await page.evaluate(() => document.fonts.ready);
      await row.screenshot({ path: "e2e-output/words-goes-with-" + scheme + "-" + testInfo.project.name + ".png", animations: "disabled" });
      await expect(row).toHaveScreenshot("words-goes-with-" + scheme + ".png", { animations: "disabled" });
    });
  });
}
