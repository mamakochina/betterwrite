// Browser tests for the one-step-up version: the second tab of the C1 version card after a pass on
// Today, at phone (360px) and desktop (1280px) width. Like e2e/today.spec.js, the check and the
// step-up call are faked in the browser, so the AI is never called.
const { test, expect } = require("@playwright/test");

const TEXT = "Online shopping destroys small shops in every town.";
const POLISH = {
  text: "The rapid rise of online shopping is forcing small shops to close in many towns.",
  changes: [
    { from: "Online shopping", to: "The rapid rise of online shopping", why: "The subject now holds a whole idea, not just a name." },
    { from: "destroys small shops in every town", to: "is forcing small shops to close in many towns", why: "This is more exact and does not overstate the claim." },
  ],
};
const STEP_UP = {
  myBand: "low",
  band: "solid",
  touches: false,
  bandReason: "'Online shopping destroys' states the claim as a plain fact.",
  text: "Online shopping is destroying small shops in many towns.",
  changes: [
    { from: "destroys", to: "is destroying", why: "Show the change is still going on." },
    { from: "every town", to: "many towns", why: "Make the claim smaller, so it is true." },
  ],
};

// The step-up text as the page shows it: the small numbers of its two changes are part of the text content.
const STEP_UP_SHOWN = "Online shopping is destroying1 small shops in many towns2.";

function verdicts(passed) {
  const met = (id, evidence) => ({ id, verdict: "met", evidence, reason: "A plain reason.", how_to_fix: "", example: "" });
  return [
    passed
      ? met("noun-phrase", "Online shopping")
      : { id: "noun-phrase", verdict: "not_yet", evidence: "Online shopping", reason: "Your sentence starts with a simple name for the topic.", how_to_fix: "Put a describing word and a change in front of your topic.", example: "The steady decline of local cinemas has left villages without a meeting place." },
    met("says-something", "destroys small shops"),
    met("readable", TEXT),
    met("accuracy", "in every town"),
  ];
}

// A check answer shaped like the server's. withC1 = the C1 version is in the answer (after a pass or the last try).
function checkAnswer({ passed, tries = 1, triesLeft = passed ? 0 : 5 - tries }) {
  return {
    taskId: "task-1",
    tries,
    triesLeft,
    hintItem: !passed && triesLeft > 0 ? "noun-phrase" : null,
    passed,
    passDays: passed ? 1 : 0,
    secure: false,
    wordNote: null,
    c1Available: true,
    result: {
      verdicts: verdicts(passed),
      on_topic: { verdict: "met", reason: "You write about online shopping." },
      other_issues: [],
      mistakes: [],
      correct_uses: [],
      summary: passed ? "The idea is packed into a noun phrase." : "The sentence still starts from a simple noun.",
      small_things: [],
      ...(passed || triesLeft === 0 ? { c1_version: POLISH } : {}),
    },
  };
}

// The profile screen is skipped, the check is faked, and the step-up route is faked and counted.
async function setUp(page, answer, { stepUp = STEP_UP, hold = null } = {}) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/today/check", (route) => route.fulfill({ json: answer }));
  const seen = { stepUp: [], save: [], rewrite: [] };
  await page.route("**/api/today/stepup", async (route) => {
    seen.stepUp.push(route.request().postDataJSON());
    if (hold) await hold;
    const reply = typeof stepUp === "function" ? stepUp(seen.stepUp.length) : { json: { taskId: "task-1", stepUp } };
    await route.fulfill(reply);
  });
  await page.route("**/api/words/save", async (route) => {
    const body = route.request().postDataJSON();
    seen.save.push(body);
    await route.fulfill({ json: { phrase: body.phrase, alreadySaved: false } });
  });
  await page.route("**/api/today/rewrite", async (route) => {
    seen.rewrite.push(route.request().postDataJSON());
    await route.fulfill({ json: { good: "You now say it is still going on.", fix: "" } });
  });
  return seen;
}

async function passTheTask(page) {
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
}

const tabs = (page) => page.locator(".c1-version .c1-tabs [role=tab]");
const stepPanel = (page) => page.locator(".c1-version [role=tabpanel]").nth(1);
const polishPanel = (page) => page.locator(".c1-version [role=tabpanel]").nth(0);

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("after a pass the C1 version card has two tabs; the first, Optional polish, is open and nothing is written yet", async ({ page }) => {
  const seen = await setUp(page, checkAnswer({ passed: true }));
  await passTheTask(page);
  await expect(tabs(page)).toHaveText(["Optional polish", "One step up"]);
  await expect(page.locator(".c1-version .c1-tabs")).toHaveAttribute("role", "tablist");
  await expect(tabs(page).nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "false");
  // The first tab is what the card always was.
  await expect(polishPanel(page)).toBeVisible();
  await expect(stepPanel(page)).toBeHidden();
  await expect(page.locator(".c1-version h2").first()).toHaveText("How a C1 writer might write it");
  await expect(page.locator(".version.mine del")).toHaveText(["Online shopping", "destroys small shops in every town"]);
  await expect(page.locator(".c1-change")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Rewrite it yourself" })).toHaveCount(1);
  // Tabs and panels point at each other.
  const panelId = await tabs(page).nth(1).getAttribute("aria-controls");
  await expect(page.locator("#" + panelId)).toHaveAttribute("aria-labelledby", await tabs(page).nth(1).getAttribute("id"));
  // No AI call until the second tab is opened: golden rule and cost guard.
  expect(seen.stepUp).toHaveLength(0);
  await expectNoSideScroll(page);
});

test("opening the second tab writes it once; it names my band and the band it wrote; going back and forth is free", async ({ page }) => {
  let release;
  const hold = new Promise((resolve) => (release = resolve));
  const seen = await setUp(page, checkAnswer({ passed: true }), { hold });
  await passTheTask(page);
  await tabs(page).nth(1).click();
  await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(polishPanel(page)).toBeHidden();
  await expect(stepPanel(page)).toBeVisible();
  await expect(stepPanel(page).locator(".c1-loading")).toHaveText("Writing your next-step version…");
  await expect(tabs(page).nth(1)).toHaveText("One step up"); // still no band: the model has not judged the text yet
  release();

  await expect(stepPanel(page).locator(".stepup-band")).toHaveText("Your text reads as low C1. This version shows solid C1: one small step up.");
  await expect(stepPanel(page).locator(".stepup-why")).toHaveText("'Online shopping destroys' states the claim as a plain fact.");
  await expect(stepPanel(page).locator("h2")).toHaveText("One step up: how solid C1 might look");
  await expect(tabs(page).nth(1)).toHaveText("Solid C1 version");
  await expect(stepPanel(page).locator(".version.c1 .small")).toHaveText("Solid C1 version");
  await expect(stepPanel(page).locator(".version.c1 .t")).toHaveText(STEP_UP_SHOWN);
  await expect(stepPanel(page).locator(".version.mine del")).toHaveText(["destroys", "every town"]);
  await expect(stepPanel(page).locator(".version.c1 ins")).toHaveText(["is destroying", "many towns"]);
  await expect(stepPanel(page).locator(".c1-change")).toHaveCount(2);
  await expect(stepPanel(page).locator(".c1-change").first()).toContainText("Show the change is still going on.");
  expect(seen.stepUp).toEqual([{ taskId: "task-1" }]);

  // Back to the first tab and again to the second: no new call, the same page.
  await tabs(page).nth(0).click();
  await expect(polishPanel(page)).toBeVisible();
  await expect(stepPanel(page)).toBeHidden();
  await tabs(page).nth(1).click();
  await expect(stepPanel(page).locator(".version.c1 .t")).toHaveText(STEP_UP_SHOWN);
  expect(seen.stepUp).toHaveLength(1);
  await expectNoSideScroll(page);
});

test("the tab is named after the band the model wrote: a solid text gets a high version", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }), { stepUp: { ...STEP_UP, myBand: "solid", band: "high" } });
  await passTheTask(page);
  await expect(tabs(page).nth(1)).toHaveText("One step up"); // the band is only known once the model has judged the text
  await tabs(page).nth(1).click();
  await expect(tabs(page).nth(1)).toHaveText("High C1 version");
  await expect(stepPanel(page).locator(".stepup-band")).toHaveText("Your text reads as solid C1. This version shows high C1: one small step up.");
  await expect(stepPanel(page).locator("h2")).toHaveText("One step up: how high C1 might look");
});

test("a text that is already high gets small touches, and the card says so", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }), { stepUp: { ...STEP_UP, myBand: "high", band: "high", touches: true, changes: [STEP_UP.changes[0]] } });
  await passTheTask(page);
  await tabs(page).nth(1).click();
  await expect(tabs(page).nth(1)).toHaveText("High C1 version");
  await expect(stepPanel(page).locator(".stepup-band")).toHaveText("Your text already reads as high C1, so this version only makes one or two small touches.");
  await expect(stepPanel(page).locator("h2")).toHaveText("Two small touches, still high C1");
  await expect(stepPanel(page).locator(".c1-change")).toHaveCount(1);
});

test("the tabs work from the keyboard, and passing over the second one never makes a call", async ({ page }) => {
  const seen = await setUp(page, checkAnswer({ passed: true }));
  await passTheTask(page);
  await tabs(page).nth(0).focus();
  // Only the open tab is a tab stop; the arrows move between the tabs.
  await expect(tabs(page).nth(0)).toHaveAttribute("tabindex", "0");
  await expect(tabs(page).nth(1)).toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("ArrowRight");
  await expect(tabs(page).nth(1)).toBeFocused();
  await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "false");
  expect(seen.stepUp).toHaveLength(0);
  await page.keyboard.press("ArrowRight"); // wraps round
  await expect(tabs(page).nth(0)).toBeFocused();
  await page.keyboard.press("End");
  await expect(tabs(page).nth(1)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tabs(page).nth(0)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs(page).nth(1)).toBeFocused();
  expect(seen.stepUp).toHaveLength(0);
  // Enter opens it (and Space does the same on the other tab).
  await page.keyboard.press("Enter");
  await expect(tabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(stepPanel(page).locator(".stepup-band")).toBeVisible();
  expect(seen.stepUp).toHaveLength(1);
  await tabs(page).nth(0).focus();
  await page.keyboard.press("Space");
  await expect(tabs(page).nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(polishPanel(page)).toBeVisible();
});

test("a failed call says so and Try again works; nothing is shown until it does", async ({ page }) => {
  const seen = await setUp(page, checkAnswer({ passed: true }), {
    stepUp: (n) => (n === 1 ? { status: 502, json: { error: "The next-step version did not come out right. Try again." } } : { json: { taskId: "task-1", stepUp: STEP_UP } }),
  });
  await passTheTask(page);
  await tabs(page).nth(1).click();
  await expect(stepPanel(page).locator(".c1-loading")).toContainText("The next-step version did not come out right. Try again.");
  await expect(stepPanel(page).locator(".version")).toHaveCount(0);
  await stepPanel(page).getByRole("button", { name: "Try again" }).click();
  await expect(stepPanel(page).locator(".version.c1 .t")).toHaveText(STEP_UP_SHOWN);
  expect(seen.stepUp).toHaveLength(2);
});

test("a change has a save chip for its new words; long words get none; Helpful buttons are not on this tab", async ({ page }) => {
  const long = { ...STEP_UP, changes: [STEP_UP.changes[0], { from: "every town", to: "many towns in a number of different countries across the world", why: "A long change." }] };
  const seen = await setUp(page, checkAnswer({ passed: true }), { stepUp: long });
  await passTheTask(page);
  await tabs(page).nth(1).click();
  const chips = stepPanel(page).locator(".c1-change .chip.save");
  await expect(chips).toHaveCount(1);
  await expect(chips.first()).toHaveAccessibleName("Save is destroying to your word bank");
  await chips.first().click();
  await expect(chips.first()).toHaveClass(/saved/);
  await expect(stepPanel(page).locator(".chip-status").first()).toHaveText("Saved to your word bank.");
  expect(seen.save).toEqual([{ source: "stepup", taskId: "task-1", phrase: "is destroying" }]);
  await expect(stepPanel(page).locator(".c1-change .fb")).toHaveCount(0);
  // (The first tab keeps its Helpful / Not helpful buttons: the server finds those changes in the C1 version.)
  await expect(polishPanel(page).locator(".c1-change .fb")).toHaveCount(2);
});

test("Rewrite it yourself on this tab ticks its changes and is judged against it", async ({ page }) => {
  const seen = await setUp(page, checkAnswer({ passed: true }));
  await passTheTask(page);
  await tabs(page).nth(1).click();
  await expect(stepPanel(page).locator(".c1-change")).toHaveCount(2);
  await stepPanel(page).getByRole("button", { name: "Rewrite it yourself" }).click();
  const box = page.locator("#rewrite-text-stepup");
  await expect(box).toHaveValue(TEXT);
  await box.fill("Online shopping is destroying small shops in every town.");
  await stepPanel(page).getByRole("button", { name: "Check my rewrite" }).click();
  await expect(stepPanel(page).locator(".rewrite-status")).toHaveText("1 of 2 changes are in. The ticked ones are done; look again at the others.");
  await expect(stepPanel(page).locator(".c1-change.done")).toHaveCount(1);
  await expect(stepPanel(page).locator(".rewrite-feedback")).toContainText("You now say it is still going on.");
  expect(seen.rewrite).toEqual([{ taskId: "task-1", text: "Online shopping is destroying small shops in every town.", version: "stepup" }]);
  // The first tab's own rewrite box is a different one and sends no version.
  await tabs(page).nth(0).click();
  await polishPanel(page).getByRole("button", { name: "Rewrite it yourself" }).click();
  await expect(page.locator("#rewrite-text")).toHaveValue(TEXT);
  await page.locator("#rewrite-text").fill("The rapid rise of online shopping is forcing small shops to close.");
  await polishPanel(page).getByRole("button", { name: "Check my rewrite" }).click();
  await expect(polishPanel(page).locator(".rewrite-feedback")).toContainText("You now say it is still going on.");
  expect(seen.rewrite[1].version).toBeUndefined();
});

test("never after a not yet, the last try or Show me a C1 version", async ({ page }) => {
  // A not yet: no C1 version at all.
  let seen = await setUp(page, checkAnswer({ passed: false }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.locator(".c1-version")).toHaveCount(0);
  await expect(page.locator(".c1-tabs")).toHaveCount(0);

  // "Show me a C1 version": the card has no tabs.
  await page.route("**/api/today/reveal", (route) => route.fulfill({ json: { taskId: "task-1", c1Version: POLISH, closed: true } }));
  await page.getByRole("button", { name: "Show me a C1 version" }).click();
  await expect(page.locator(".c1-version")).toBeVisible();
  await expect(page.locator(".c1-version .label")).toHaveText("Learn from a stronger version");
  await expect(page.locator(".c1-tabs")).toHaveCount(0);
  expect(seen.stepUp).toHaveLength(0);

  // The last try: the C1 version comes with the check, still no tabs.
  await page.unroute("**/api/today/check");
  await page.route("**/api/today/check", (route) => route.fulfill({ json: checkAnswer({ passed: false, tries: 5, triesLeft: 0 }) }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".c1-version")).toBeVisible();
  await expect(page.locator(".c1-version .label")).toHaveText("Learn from a stronger version");
  await expect(page.locator(".c1-tabs")).toHaveCount(0);
  expect(seen.stepUp).toHaveLength(0);
});

test("a pass the coach helped with has the C1 version but no second tab", async ({ page }) => {
  const answer = checkAnswer({ passed: false, tries: 2, triesLeft: 0 });
  answer.helpedPass = true;
  const seen = await setUp(page, answer);
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1, with help");
  await expect(page.locator(".c1-version")).toBeVisible();
  await expect(page.locator(".c1-tabs")).toHaveCount(0);
  expect(seen.stepUp).toHaveLength(0);
});

test("a B2 learner's tab says B2", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "B2", goal: "General" } } }));
  await page.route("**/api/today", async (route) => {
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: { ...real, level: "B2" } });
  });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets B2!");
  await expect(tabs(page)).toHaveText(["Optional polish", "One step up"]);
  await tabs(page).nth(1).click();
  await expect(tabs(page).nth(1)).toHaveText("Solid B2 version");
  await expect(stepPanel(page).locator(".stepup-band")).toHaveText("Your text reads as low B2. This version shows solid B2: one small step up.");
});

// ---- Pictures: the open second tab, at both widths, light and dark ----
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("the card with its two tabs, and the open step-up version", async ({ page }, testInfo) => {
      await setUp(page, checkAnswer({ passed: true }));
      await passTheTask(page);
      const card = page.locator(".c1-version");
      await page.evaluate(() => document.fonts.ready);
      await expect(card).toBeVisible();
      await card.screenshot({ path: "e2e-output/stepup/stepup-tabs-closed-" + scheme + "-" + testInfo.project.name + ".png", animations: "disabled" });
      await tabs(page).nth(1).click();
      await expect(stepPanel(page).locator(".version.c1 .t")).toBeVisible();
      await tabs(page).nth(1).blur();
      await expectNoSideScroll(page);
      await card.screenshot({ path: "e2e-output/stepup/stepup-tab-open-" + scheme + "-" + testInfo.project.name + ".png", animations: "disabled" });
      await expect(card).toHaveScreenshot("stepup-tab-open-" + scheme + ".png");
    });
  });
}
