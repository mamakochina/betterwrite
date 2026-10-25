// Browser tests for profiles: the profile block in the sidebar (a pill in the top bar on
// phones), the menu, the kept Guest, adding a friend, and keeping each profile's data apart.
// Real test server (empty database, fake AI). Each test has its own cookies, so it starts as AYB.
const { test, expect } = require("@playwright/test");

// AYB has done the setup, so its pages open normally. The `request` fixture has no cookie, so it is AYB.
async function aybHasSetup(request) {
  await request.put("/api/profile", { data: { targetLevel: "C1", goal: "General" } });
}

// The Guest is kept between tests, so empty it first: then it opens on setup like a new person.
// The page's own request context shares the browser's cookies; the last line is back to AYB.
async function emptyGuest(page) {
  await page.request.post("/api/profiles/guest");
  await page.request.post("/api/reset");
  await page.request.post("/api/profiles/switch", { data: { id: 1 } });
}

const pill = (page) => page.locator(".profile-btn");

async function openMenu(page) {
  await pill(page).click();
  await expect(page.locator("#profile-menu")).toBeVisible();
}

test("the block shows who I am, and AYB is the default", async ({ page, request }) => {
  await aybHasSetup(request);
  await page.goto("/");
  await expect(pill(page)).toContainText("AYB");
  await expect(pill(page)).toHaveAttribute("data-kind", "ayb");
  await openMenu(page);
  await expect(page.locator(".profile-item[aria-current='true']")).toContainText("AYB");
  // Other tests add friends to this shared server, so the picture shows only AYB in the list.
  await page.addStyleTag({ content: ".profile-item:not([aria-current]) { display: none; }" });
  await expect(page).toHaveScreenshot("profile-menu.png", { maxDiffPixelRatio: 0.02 });
});

test("the Guest button opens an empty guest on setup; the menu there goes back to AYB", async ({ page, request }) => {
  await aybHasSetup(request);
  await emptyGuest(page);
  await page.goto("/");
  await openMenu(page);
  await page.getByRole("button", { name: "Guest profile" }).click();
  await expect(page).toHaveURL(/setup\.html$/);
  await expect(pill(page)).toContainText("Guest");
  await expect(pill(page)).toHaveAttribute("data-kind", "guest");

  // The guest chooses a level like a new person; AYB's setup is not touched.
  await page.getByLabel("B2").check();
  await page.getByLabel("General").check();
  await page.getByRole("button", { name: "Start writing" }).click();
  await expect(page).toHaveURL(/placement\.html$/);
  expect(await (await request.get("/api/profile")).json()).toEqual({ profile: { targetLevel: "C1", goal: "General" } });

  await openMenu(page);
  await page.locator(".profile-item", { hasText: "AYB" }).click();
  await expect(page).toHaveURL(/index\.html$/);
  await expect(pill(page)).toContainText("AYB");
});

test("a friend's profile can be added; a name used twice is refused calmly", async ({ page, request }, testInfo) => {
  await aybHasSetup(request);
  const name = "Sam " + testInfo.project.name;
  await page.goto("/");
  await openMenu(page);
  await page.getByPlaceholder("Name").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page).toHaveURL(/setup\.html$/);
  await expect(pill(page)).toContainText(name);
  await expect(pill(page)).toHaveAttribute("data-kind", "friend");

  await openMenu(page);
  await page.getByPlaceholder("Name").fill(name.toLowerCase());
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".profile-message")).toContainText("already");
});

test("the Free write draft stays with its profile", async ({ page, request }) => {
  await aybHasSetup(request);
  await emptyGuest(page);
  await page.goto("/write.html");
  await page.locator("#essay").fill("This draft belongs to AYB only.");
  await page.waitForTimeout(700); // the draft is saved after a short pause

  await openMenu(page);
  await page.getByRole("button", { name: "Guest profile" }).click();
  await expect(page).toHaveURL(/setup.html$/);
  await page.request.put("/api/profile", { data: { targetLevel: "B2", goal: "General" } });
  await page.goto("/write.html");
  await expect(page.locator("#essay")).toHaveValue("");

  await openMenu(page);
  await page.locator(".profile-item", { hasText: "AYB" }).click();
  await expect(page).toHaveURL(/index\.html$/);
  await page.goto("/write.html");
  await expect(page.locator("#essay")).toHaveValue("This draft belongs to AYB only.");
});
