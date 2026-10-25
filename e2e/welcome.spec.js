// Browser tests for the landing page (welcome.html, welcome.js) and the sign-in pieces in the browser (clerk-load.js,
// and the account menu in profile-menu.js), at phone (360px) and desktop (1280px) width. The test server has no
// Clerk keys, so sign-in is off unless a test fakes /api/auth/config; Clerk's own scripts are never loaded from the
// internet.
const { test, expect } = require("@playwright/test");

async function noSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("the page tells search engines who it is: one canonical address, share tags, robots.txt and a sitemap", async ({ page, request }) => {
  await page.goto("/welcome.html");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://betterwrite.fly.dev/");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "BetterWrite: English Writing Coach for B2 and C1");
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", "https://betterwrite.fly.dev/");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /one skill at a time/);
  expect(await page.locator("h1").count()).toBe(1);
  // Search engines and share cards: a picture, a large card, and structured data that matches the page.
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", "https://betterwrite.fly.dev/og-image.png");
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
  expect((await request.get("/og-image.png")).status()).toBe(200);
  const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  const kinds = data["@graph"].map((item) => item["@type"]);
  expect(kinds).toEqual(["WebSite", "Organization", "WebApplication", "FAQPage"]);
  const faq = data["@graph"].find((item) => item["@type"] === "FAQPage");
  for (const question of faq.mainEntity) {
    // every question in the data is also written on the page, with the same answer
    const item = page.locator(".lp-faq li", { has: page.getByRole("heading", { name: question.name }) });
    await expect(item).toContainText(question.acceptedAnswer.text);
  }
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain("Sitemap: https://betterwrite.fly.dev/sitemap.xml");
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).toContain("<loc>https://betterwrite.fly.dev/</loc>");
});

test("the landing page tells what the app is, with the ladder, a day, then and now, and the three rules", async ({ page }) => {
  await page.goto("/welcome.html");
  await expect(page).toHaveTitle("BetterWrite: English Writing Coach for B2 and C1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Write English at your next level, one skill at a time.");
  for (const name of ["Your ladder", "A day with BetterWrite", "Progress you can see in your own words", "Three rules the coach keeps", "Your first step is one sentence."]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  await expect(page.locator(".lp-stage:visible")).toHaveCount(5);
  await expect(page.locator(".lp-day li")).toHaveCount(5);
  await noSideScroll(page);
});

test("the level switch shows the B2 version first and the C1 version after 'B2 to C1', and the arrow keys work", async ({ page }) => {
  await page.goto("/welcome.html");
  const b2 = page.getByRole("radio", { name: "B1 to B2" });
  const c1 = page.getByRole("radio", { name: "B2 to C1" });
  await expect(b2).toBeChecked();
  // B2 first: the example, the ladder (19 skills, the B2 level check) and the then-and-now card
  await expect(page.locator(".lp-demo .lp-word:visible")).toHaveText("Meets B2!");
  await expect(page.locator(".lp-demo [data-for='c1'] .lp-word")).toBeHidden();
  await expect(page.locator(".lp-stages:visible .lp-segs i")).toHaveCount(19);
  await expect(page.locator(".lp-journey-head span:visible")).toHaveText("5 stages · 19 skills · from one sentence to a short essay");
  await expect(page.locator(".lp-stage:visible").first()).toContainText("Join two ideas in one sentence");
  await expect(page.locator(".lp-goal:visible h3")).toHaveText("Then: the B2 level check");
  await expect(page.locator(".lp-then dl:visible")).toContainText("Phones can distract students in class, so they learn less.");
  await expect(page.locator(".lp-then-note:visible")).toContainText("like a B2 writer");
  // a tap on the second option: the C1 version
  await page.locator(".lp-opt", { hasText: "C1" }).click();
  await expect(c1).toBeChecked();
  await expect(page.locator(".lp-demo .lp-word:visible")).toHaveText("Meets C1!");
  await expect(page.locator(".lp-demo [data-for='b2'] .lp-word")).toBeHidden();
  await expect(page.locator(".lp-stages:visible .lp-segs i")).toHaveCount(21);
  await expect(page.locator(".lp-journey-head span:visible")).toHaveText("5 stages · 21 skills · from one sentence to a short essay");
  await expect(page.locator(".lp-stage:visible").first()).toContainText("Make a careful claim");
  await expect(page.locator(".lp-goal:visible h3")).toHaveText("Then: the C1 level check");
  await expect(page.locator(".lp-then dl:visible")).toContainText("Heavy use of social media may leave some teenagers less happy.");
  await expect(page.locator(".lp-then-note:visible")).toContainText("like a C1 writer");
  await noSideScroll(page);
  // the arrow keys move between the two options, as they do for any radios
  await c1.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(b2).toBeChecked();
  await expect(page.locator(".lp-demo .lp-word:visible")).toHaveText("Meets B2!");
  await page.keyboard.press("ArrowRight");
  await expect(c1).toBeChecked();
  // and the focus is easy to see: a ring around the option that has it
  await expect(page.locator(".lp-opt:has(input[value='c1'])")).toHaveCSS("outline-style", "solid");
});

test("the example's sheets line up: 'Meets' has the same edges as 'Your writing', and the coach's reply is indented from 960px", async ({ page }) => {
  await page.goto("/welcome.html");
  const wide = page.viewportSize().width >= 960;
  for (const level of ["b2", "c1"]) {
    if (level === "c1") await page.locator(".lp-opt", { hasText: "C1" }).click();
    const edges = async (sheet) => {
      const box = await page.locator(".lp-demo [data-for='" + level + "'] " + sheet).boundingBox();
      return { left: box.x, right: box.x + box.width };
    };
    const paper = await edges(".lp-paper");
    const coach = await edges(".lp-coach");
    const met = await edges(".lp-met");
    expect(met.left).toBeCloseTo(paper.left, 1);
    expect(met.right).toBeCloseTo(paper.right, 1);
    expect(coach.right).toBeCloseTo(paper.right, 1);
    expect(Math.round(coach.left - paper.left)).toBe(wide ? 32 : 0);
  }
});

test.describe("with motion", () => {
  // Nothing is saved in this browser, so the sounds are on: the example must stay silent all by itself.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    // Counts the notes (Web Audio oscillators) the page plays.
    await page.addInitScript(() => {
      window.__notes = 0;
      const Real = window.AudioContext || window.webkitAudioContext;
      if (!Real) return;
      window.AudioContext = class extends Real {
        createOscillator() {
          window.__notes += 1;
          return super.createOscillator();
        }
      };
    });
  });

  test("the example plays once when it is in view, ends done, and plays again on 'Watch it again', without a sound", async ({ page }) => {
    await page.goto("/welcome.html");
    await expect(page.locator("html")).toHaveClass(/lp-motion/);
    await expect(page.locator(".lp-hero h1 .lp-hl")).toHaveClass(/is-drawn/); // the title's stroke has drawn itself
    const figure = page.locator(".lp-demo");
    const again = page.getByRole("button", { name: "Watch it again" });
    await expect(again).toBeHidden();
    await figure.scrollIntoViewIfNeeded();
    await expect(figure).toHaveAttribute("data-state", "playing");
    await expect(again).toBeHidden();
    await expect(figure).toHaveAttribute("data-state", "done", { timeout: 10000 });
    await expect(again).toBeVisible();
    // at the end all three sheets are there
    for (const part of [".lp-paper", ".lp-coach", ".lp-met"]) {
      await expect(page.locator(".lp-demo [data-for='b2'] " + part)).toHaveCSS("opacity", "1");
    }
    // one medium moment, played without its sound
    expect(await page.evaluate(() => window.Moments.played)).toEqual([{ size: "medium", sound: false }]);
    // again
    await again.click();
    await expect(figure).toHaveAttribute("data-state", "playing");
    await expect(again).toBeHidden();
    await expect(figure).toHaveAttribute("data-state", "done", { timeout: 10000 });
    expect(await page.evaluate(() => window.Moments.played)).toEqual([{ size: "medium", sound: false }, { size: "medium", sound: false }]);
    expect(await page.evaluate(() => window.__notes)).toBe(0);
    await noSideScroll(page);
  });

  test("switching the level plays the example again, for the new level", async ({ page }) => {
    await page.goto("/welcome.html");
    const figure = page.locator(".lp-demo");
    await figure.scrollIntoViewIfNeeded();
    await expect(figure).toHaveAttribute("data-state", "done", { timeout: 10000 });
    await page.locator(".lp-opt", { hasText: "C1" }).click();
    await expect(figure).toHaveAttribute("data-state", "playing");
    await expect(page.locator(".lp-demo .lp-word:visible")).toHaveText("Meets C1!");
    await expect(figure).toHaveAttribute("data-state", "done", { timeout: 10000 });
    expect(await page.evaluate(() => window.Moments.played.length)).toBe(2);
  });

  test("the ladder lights up: the skills turn green one after another once it is in view, the first one stays yellow", async ({ page }) => {
    await page.goto("/welcome.html");
    const skills = page.locator(".lp-stages:visible .lp-segs i");
    await expect(skills).toHaveCount(19);
    await expect(skills.last()).toHaveCSS("background-color", "rgb(227, 223, 215)"); // the grey of --rule, until it is seen
    await page.locator(".lp-journey").scrollIntoViewIfNeeded();
    await expect(skills.last()).toHaveCSS("background-color", "rgb(127, 220, 170)", { timeout: 6000 }); // --g-hl
    await expect(skills.nth(1)).toHaveCSS("background-color", "rgb(127, 220, 170)");
    await expect(skills.first()).toHaveCSS("background-color", "rgb(255, 216, 77)"); // --y-hl
    await expect(page.locator(".lp-start-tag:visible")).toHaveText("You start here");
  });
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the page is static and complete: all three sheets at once, every stroke drawn, no 'Watch it again'", async ({ page }) => {
    await page.goto("/welcome.html");
    await expect(page.locator("html")).not.toHaveClass(/lp-motion/);
    for (const part of [".lp-paper", ".lp-coach", ".lp-met"]) {
      const sheet = page.locator(".lp-demo [data-for='b2'] " + part);
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveCSS("opacity", "1");
    }
    await expect(page.locator(".lp-demo")).not.toHaveAttribute("data-state", /.*/);
    await expect(page.getByRole("button", { name: "Watch it again" })).toBeHidden();
    await expect(page.locator(".lp-hero h1 .lp-hl")).toHaveCSS("background-size", "auto"); // drawn in full, not at 0%
    // the ladder: the first skill yellow, the others grey (nothing runs)
    const skills = page.locator(".lp-stages:visible .lp-segs i");
    await page.locator(".lp-journey").scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await expect(skills.first()).toHaveCSS("background-color", "rgb(255, 216, 77)");
    await expect(skills.last()).toHaveCSS("background-color", "rgb(227, 223, 215)");
    expect(await page.evaluate(() => window.Moments.played.length)).toBe(0);
    await noSideScroll(page);
  });
});

test("without sign-in (no Clerk keys) the buttons simply open the app", async ({ page }) => {
  await page.goto("/welcome.html");
  const create = page.locator(".lp-hero [data-auth='sign-up']");
  await expect(create).toHaveAttribute("href", "/");
  await expect(page.locator("[data-auth-open]").first()).toBeHidden();
  await create.click();
  await page.waitForURL((url) => !url.pathname.endsWith("welcome.html"));
});

test("when Clerk's sign-in box cannot load, the page says so instead of doing nothing", async ({ page }) => {
  await page.route("**/api/auth/config", (route) => route.fulfill({ json: { on: true, publishableKey: "pk_test_eA", frontendApi: "clerk.invalid" } }));
  await page.route("https://clerk.invalid/**", (route) => route.abort());
  await page.goto("/welcome.html");
  const note = page.locator(".lp-hero [data-auth-note]");
  await expect(note).toHaveText("The sign-in box could not load. Check your internet connection, then reload the page.");
  await page.locator(".lp-hero [data-auth='sign-in']").click();
  await expect(page).toHaveURL(/welcome\.html$/);
});

test("an /api/ call that says 'signed out' sends the page back to the start", async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/costs", (route) => route.fulfill({ status: 401, headers: { "X-Auth": "signed-out" }, json: { error: "Please sign in again.", signedOut: true } }));
  await page.goto("/settings.html");
  await page.waitForURL((url) => !url.pathname.endsWith("settings.html"));
});

test("with sign-in on, the profile block is the account menu: who is signed in, Manage your account, Sign out", async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/profiles", (route) =>
    route.fulfill({ json: { current: { id: 3, name: "Lina", isGuest: false }, people: [{ id: 3, name: "Lina", isGuest: false }], signedIn: true, email: "lina@example.com" } })
  );
  await page.goto("/settings.html");
  const block = page.locator(".profile-btn");
  await expect(block).toContainText("Lina");
  await expect(block).toHaveAttribute("aria-label", "Your account: Lina. Open the account menu.");
  await block.click();
  const menu = page.locator("#profile-menu");
  await expect(menu.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(menu.locator(".profile-email")).toHaveText("Lina · lina@example.com");
  await expect(menu.getByRole("button", { name: "Manage your account" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(menu.getByText("Add a profile for a friend")).toBeHidden();
  await expect(menu.getByRole("button", { name: /Guest profile/ })).toBeHidden();
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare. Reduced motion:
// the page is static and complete, so a picture never catches the example half way.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme, reducedMotion: "reduce" });

    test("the landing page", async ({ page }) => {
      await page.goto("/welcome.html");
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot("welcome-" + scheme + ".png", { fullPage: true });
    });
  });
}

// Google Analytics (public/analytics.js): nothing from Google loads before a yes. The ID comes from a faked
// /api/analytics/config; Google's script itself is faked too, so the tests never touch the internet.
async function fakeAnalytics(page, id = "G-TEST123456") {
  const googleRequests = [];
  await page.route("**/api/analytics/config", (route) => route.fulfill({ json: { id } }));
  await page.route("https://www.googletagmanager.com/**", (route) => {
    googleRequests.push(route.request().url());
    route.fulfill({ contentType: "text/javascript", body: "" });
  });
  return googleRequests;
}

test("analytics is off without an ID: no banner and no request to Google", async ({ page }) => {
  const googleRequests = [];
  await page.route("https://www.googletagmanager.com/**", (route) => { googleRequests.push(route.request().url()); route.abort(); });
  await page.goto("/welcome.html");
  await expect(page.locator("#analytics-banner")).toHaveCount(0);
  await expect(page.locator("[data-analytics-choice]")).toBeHidden();
  expect(googleRequests).toEqual([]);
});

test("the banner asks first, and Google loads only after 'Allow analytics'", async ({ page }) => {
  const googleRequests = await fakeAnalytics(page);
  await page.goto("/welcome.html");
  const banner = page.locator("#analytics-banner");
  await expect(banner).toBeVisible();
  await noSideScroll(page);
  expect(googleRequests).toEqual([]);
  await banner.getByRole("button", { name: "Allow analytics" }).click();
  await expect(banner).toHaveCount(0);
  await expect.poll(() => googleRequests.length).toBeGreaterThan(0);
  expect(googleRequests[0]).toContain("id=G-TEST123456");
  await page.reload();
  await expect(banner).toHaveCount(0);
  await expect.poll(() => googleRequests.length).toBeGreaterThan(1);
});

test("'No thanks' is remembered and Google never loads; the footer button lets me change my mind", async ({ page }) => {
  const googleRequests = await fakeAnalytics(page);
  await page.goto("/welcome.html");
  await page.locator("#analytics-banner").getByRole("button", { name: "No thanks" }).click();
  await page.reload();
  await expect(page.locator("#analytics-banner")).toHaveCount(0);
  await expect(page.locator("[data-analytics-choice]")).toBeVisible();
  expect(googleRequests).toEqual([]);
  await page.locator("[data-analytics-choice]").click();
  await expect(page.locator("#analytics-banner")).toBeVisible();
  await page.locator("#analytics-banner").getByRole("button", { name: "Allow analytics" }).click();
  await expect.poll(() => googleRequests.length).toBeGreaterThan(0);
});

test("blocked storage: the page still works and the banner shows", async ({ page }) => {
  await fakeAnalytics(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
  });
  await page.goto("/welcome.html");
  await expect(page.locator("#analytics-banner")).toBeVisible();
  await page.locator("#analytics-banner").getByRole("button", { name: "No thanks" }).click();
  await expect(page.locator("#analytics-banner")).toHaveCount(0);
});

test("the Contact us page is a form with no email address, and has no sideways scroll", async ({ page }) => {
  await page.goto("/contact.html");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Contact us");
  expect(await page.content()).not.toContain("@");
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
  await expect(page.getByLabel("Your message")).toBeVisible();
  await expect(page.getByLabel("Leave this empty")).not.toBeInViewport();
  await noSideScroll(page);
});

test("the Contact us form: the landing page links to it, an empty message is refused, a real one is sent", async ({ page }) => {
  await page.goto("/welcome.html");
  await page.getByRole("link", { name: "Contact us" }).click();
  await expect(page).toHaveURL(/contact\.html$/);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator("#c-status")).toHaveText("Write your message first.");
  let sent = null;
  await page.route("**/api/contact", (route) => {
    sent = route.request().postDataJSON();
    route.fulfill({ json: { ok: true } });
  });
  await page.getByLabel("Your name").fill("Lina");
  await page.getByLabel("Your message").fill("Hello, the page works well.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator("#c-status")).toHaveText("Thank you! Your message was sent.");
  expect(sent).toMatchObject({ name: "Lina", message: "Hello, the page works well.", website: "" });
  await expect(page.getByLabel("Your message")).toHaveValue("");
});

test("the Contact us form keeps the text and says so when sending fails", async ({ page }) => {
  await page.route("**/api/contact", (route) => route.abort());
  await page.goto("/contact.html");
  await page.getByLabel("Your message").fill("A message that cannot go yet.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator("#c-status")).toContainText("could not be sent");
  await expect(page.getByLabel("Your message")).toHaveValue("A message that cannot go yet.");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
});
