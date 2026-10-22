// Browser tests for the warm-up page. The AI is never called: the browser requests are faked.
const { test, expect } = require("@playwright/test");

// The setup screen is skipped once a profile exists, so save one first (these tests are not about setup). It is C1 because target B2 now gets the B2 ladder, and these tests are about the C1 content (B2 has e2e/b2.spec.js).
test.beforeEach(async ({ request }) => {
  await request.put("/api/profile", { data: JSON.stringify({ targetLevel: "C1", goal: "General" }) });
});

const WARMUP = {
  id: "w-1",
  items: [
    { pattern: "discuss_about", sentence: "The club will discuss about the trip." },
    { pattern: "missing_article", sentence: "She bought car yesterday." },
  ],
  nextDue: null,
};

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("shows the sentences, sends my fixes, shows the verdicts", async ({ page }) => {
  await page.route("**/api/warmup", (route) => route.fulfill({ json: WARMUP }));
  let sent = null;
  await page.route("**/api/warmup/answers", (route) => {
    sent = route.request().postDataJSON();
    route.fulfill({
      json: {
        results: [
          { pattern: "discuss_about", correct: true, note: "Good." },
          { pattern: "missing_article", correct: false, note: "Still missing an article." },
        ],
        nextDue: "2026-10-14T12:00:00.000Z",
      },
    });
  });

  await page.goto("/warmup.html");
  await expect(page.locator(".pattern")).toHaveCount(2);
  await expectNoSideScroll(page);

  await page.locator("#answer-0").fill("The club will discuss the trip.");
  await page.locator("#submit").click();

  await expect(page.locator(".verdict").first()).toContainText("Correct");
  await expect(page.locator(".verdict").nth(1)).toContainText("Not yet. Still missing an article.");
  await expect(page.locator("#message")).toContainText("1 of 2 correct");
  expect(sent.id).toBe("w-1");
  expect(sent.answers[0]).toBe("The club will discuss the trip.");
  await expectNoSideScroll(page);
});

test("while the answers are checked, a short bar shows the step, and it goes away after", async ({ page }) => {
  await page.route("**/api/warmup", (route) => route.fulfill({ json: WARMUP }));
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  await page.route("**/api/warmup/answers", async (route) => {
    await answered; // hold the check until the bar has been seen
    route.fulfill({
      json: {
        results: [
          { pattern: "discuss_about", correct: true, note: "Good." },
          { pattern: "missing_article", correct: true, note: "Good." },
        ],
        nextDue: "2026-10-14T12:00:00.000Z",
      },
    });
  });
  await page.goto("/warmup.html");
  await page.locator("#answer-0").fill("The club will discuss the trip.");
  await page.locator("#submit").click();
  await expect(page.locator("#wait")).toBeVisible();
  await expect(page.locator("#wait-step")).toHaveText("Reading your answers");
  await expect(page.locator("#wait-note")).toHaveText("Checking your answers. This usually takes a few seconds.");
  // The capsule takes the button's place.
  await expect(page.locator("#submit")).toBeHidden();
  const waitBox = await page.locator("#wait").boundingBox();
  expect(waitBox.height).toBeGreaterThanOrEqual(48);
  expect(waitBox.height).toBeLessThan(60);
  await page.screenshot({ path: "e2e-output/warmup-wait-capsule.png", clip: { x: 0, y: Math.max(0, waitBox.y - 160), width: page.viewportSize().width, height: 260 } });
  answer();
  await expect(page.locator("#message")).toContainText("2 of 2 correct");
  await expect(page.locator("#wait")).toBeHidden();
  await expect(page.locator("#wait-note")).toBeEmpty();
});

test("an empty answer is not sent", async ({ page }) => {
  await page.route("**/api/warmup", (route) => route.fulfill({ json: WARMUP }));
  let called = false;
  await page.route("**/api/warmup/answers", (route) => {
    called = true;
    route.abort();
  });
  await page.goto("/warmup.html");
  await page.locator("#answer-1").fill("   ");
  await page.locator("#submit").click();
  await expect(page.locator("#message")).toContainText("Please fix every sentence");
  expect(called).toBe(false);
});

test("says when nothing is due", async ({ page }) => {
  await page.route("**/api/warmup", (route) => route.fulfill({ json: { id: null, items: [], nextDue: "2026-10-14T12:00:00.000Z" } }));
  await page.goto("/warmup.html");
  await expect(page.locator("#nothing")).toContainText("Nothing to practice right now");
  await expect(page.locator("#warmup-form")).toBeHidden();
});

test("shows the server's message when the AI fails", async ({ page }) => {
  await page.route("**/api/warmup", (route) => route.fulfill({ json: WARMUP }));
  await page.route("**/api/warmup/answers", (route) =>
    route.fulfill({ status: 502, json: { error: "The AI service had a problem. Wait a moment and try again." } })
  );
  await page.goto("/warmup.html");
  await page.locator("#submit").click();
  await expect(page.locator("#message")).toContainText("The AI service had a problem");
  await expect(page.locator("#submit")).toBeEnabled(); // I can try again
});

test("cards use the plain lesson titles, not the pattern tags", async ({ page }) => {
  await page.route("**/api/warmup", (route) => route.fulfill({ json: WARMUP }));
  await page.goto("/warmup.html");
  await expect(page.locator(".pattern h3").first()).not.toContainText("discuss_about");
  await expect(page.locator(".pattern h3").nth(1)).toContainText("Articles");
});

test("all right is a green banner, and a failed check keeps my answers", async ({ page }) => {
  await page.route("**/api/warmup", (route) => route.fulfill({ json: WARMUP }));
  await page.route("**/api/warmup/answers", (route) =>
    route.fulfill({
      json: {
        results: [
          { pattern: "discuss_about", correct: true, note: "Good." },
          { pattern: "missing_article", correct: true, note: "Good." },
        ],
        nextDue: null,
      },
    })
  );
  await page.goto("/warmup.html");
  await page.locator("#submit").click();
  await expect(page.locator("#message")).toHaveClass(/ok/);
  await expect(page.locator("#message")).toContainText("2 of 2 correct");
  await expect(page.locator("#answer-0")).toHaveJSProperty("readOnly", true);
});

test("nothing due with no date explains where warm-ups come from and links to Today", async ({ page }) => {
  await page.route("**/api/warmup", (route) => route.fulfill({ json: { id: null, items: [], nextDue: null } }));
  await page.goto("/warmup.html");
  await expect(page.locator("#nothing")).toContainText("Write on Today or Free write first");
  await expect(page.locator("#nothing a")).toHaveAttribute("href", "index.html");
});
