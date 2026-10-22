// Loads every page at phone width (360px) and desktop width (1280px), in light
// and dark mode, and checks that key things are visible and nothing overflows.
const { test, expect } = require("@playwright/test");

// The setup screen is skipped once a profile exists, so save one first (these tests are not about setup). It is C1 because target B2 now gets the B2 ladder, and these tests are about the C1 content (B2 has e2e/b2.spec.js).
test.beforeEach(async ({ request }) => {
  await request.put("/api/profile", { data: JSON.stringify({ targetLevel: "C1", goal: "General" }) });
});

const SIZES = [
  { name: "360px", width: 360, height: 740 },
  { name: "1280px", width: 1280, height: 800 },
];
const SCHEMES = ["light", "dark"];

const PAGES = [
  {
    name: "Today page",
    path: "/index.html",
    visible: ["#skill-title", "#task", "#draft", "#check", "#ladder", ".site-header"],
  },
  {
    name: "Free write page",
    path: "/write.html",
    visible: ["h1", "#essay", "#word-count", "#submit", ".site-header"],
  },
  {
    name: "ledger page",
    path: "/ledger.html",
    visible: ["h1", "#empty", ".site-header"],
  },
  {
    name: "settings page",
    path: "/settings.html",
    visible: ["h1", "#import-file", ".site-header", "a[href='/api/export']"],
  },
  {
    name: "warm-up page",
    path: "/warmup.html",
    visible: ["h1", ".site-header", "#message, #nothing"],
  },
];

// A fake ledger row so we can check a filled-in ledger (including a very long word).
const FAKE_LEDGER = [
  {
    pattern: "discuss_about",
    status: "Learning",
    errors: 3,
    opportunities: 4,
    avoided: 1,
    lastSeen: "2026-10-01T10:00:00Z",
    examples: ["We discussed about " + "averyveryveryverylongwordwithoutspaces".repeat(3) + " yesterday."],
  },
];

async function expectNoHorizontalScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const size of SIZES) {
  for (const scheme of SCHEMES) {
    test.describe(`${size.name} ${scheme}`, () => {
      test.use({ viewport: { width: size.width, height: size.height }, colorScheme: scheme });

      for (const p of PAGES) {
        test(`${p.name}: key elements visible, no overflow`, async ({ page }) => {
          await page.goto(p.path);
          for (const selector of p.visible) {
            await expect(page.locator(selector).first()).toBeVisible();
          }
          await expectNoHorizontalScroll(page);
        });
      }

      test("every page uses the one shared stylesheet", async ({ page }) => {
        for (const p of PAGES) {
          await page.goto(p.path);
          await expect(page.locator("link[rel=stylesheet]")).toHaveCount(1);
          await expect(page.locator("link[rel=stylesheet]")).toHaveAttribute("href", "style.css");
          await expect(page.locator("style")).toHaveCount(0);
        }
      });

      test("page colors follow the color scheme", async ({ page }) => {
        await page.goto("/index.html");
        const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        const brightness = background.match(/\d+/g).slice(0, 3).map(Number).reduce((a, b) => a + b, 0) / 3;
        if (scheme === "dark") expect(brightness).toBeLessThan(80);
        else expect(brightness).toBeGreaterThan(200);
      });

      test("write page: result and message fit", async ({ page }) => {
        await page.route("**/api/analyze", (route) =>
          route.fulfill({
            json: {
              band: "Solid B2",
              band_evidence: "Clear structure with some slips. ".repeat(6),
              strengths: ["Good linking words", "Varied vocabulary"],
              issues: [
                { pattern: "discuss_about", quote: "we discuss about it", explanation: "Drop the word about. ".repeat(5) },
              ],
            },
          })
        );
        await page.goto("/write.html");
        await page.locator("#essay").fill("word ".repeat(150));
        await page.locator("#submit").click();
        await expect(page.locator("#result")).toBeVisible();
        await expect(page.locator("#band")).toHaveText("Solid B2");
        await expectNoHorizontalScroll(page);
      });

      test("ledger page: filled ledger fits", async ({ page }) => {
        await page.route("**/api/ledger", (route) => route.fulfill({ json: FAKE_LEDGER }));
        await page.goto("/ledger.html");
        await expect(page.locator(".pattern")).toBeVisible();
        await expect(page.locator(".status")).toBeVisible();
        await expectNoHorizontalScroll(page);
      });
    });
  }
}

// A broken script is reported to the problem log (error-report.js): message, page and line,
// never my writing, and at most 5 reports per page load.
test("a script error and a rejected promise are reported once each, at most 5 per page load", async ({ page }) => {
  const reports = [];
  await page.route("**/api/log/error", async (route) => {
    reports.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, saved: true } });
  });
  await page.goto("/ledger.html");
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("test boom");
    });
    Promise.reject(new Error("test rejection"));
  });
  await expect.poll(() => reports.length).toBe(2);
  expect(reports.map((r) => r.message).sort()).toEqual(["Uncaught Error: test boom", "Unhandled rejection: test rejection"]);
  expect(reports[0].page).toBe("/ledger.html");

  await page.evaluate(() => {
    for (let i = 0; i < 8; i++) setTimeout(() => { throw new Error("more " + i); });
  });
  await page.waitForTimeout(500);
  expect(reports.length).toBe(5);
});
