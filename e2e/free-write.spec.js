// Browser tests for "Before you write" on the Free write page. The API answers are faked,
// so the AI is never called.
const { test, expect } = require("@playwright/test");

const PLAN = [
  { id: "point", title: "Make your point", size: "1 sentence", tip: "Answer the question with one clear side. Every other sentence must support it.", frame: "There are strong grounds for believing that ..." },
  { id: "reason1", title: "Give your first reason and explain it", size: "2-3 sentences", tip: "Say why, then explain how.", frame: "The most convincing reason is ..., which means that ..." },
  { id: "reason2", title: "Give a second, different reason", size: "2 sentences", tip: "A new reason.", frame: "Equally important is ..." },
  { id: "example", title: "Make it concrete", size: "1-2 sentences", tip: "One real example.", frame: "A case in point is ..." },
  { id: "other_side", title: "Answer the other side", size: "2 sentences", tip: "Name the objection, then answer it.", frame: "Admittedly, ... Even so, ..." },
  { id: "close", title: "Round it off", size: "1 sentence", tip: "Say what follows.", frame: "Taken together, these points suggest that ..." },
];

const PAGE = {
  topic: "working from home",
  plan: PLAN,
  planWords: { min: 150, max: 220 },
  saved: ["to some extent", "a hybrid model"],
  mission: {
    skill: { id: "c1-hedging", title: "Make a careful claim (hedging)" },
    habit: { pattern: "missing_article", title: "Articles (a, an, the)", errors: 4, lastSlip: "Government should act now." },
    phrase: { id: 1, phrase: "to some extent", meaning: "partly, not completely" },
  },
};

const IDEAS = {
  "working from home": {
    question: "Has working from home made teams more productive, or only more isolated?",
    angles: ["Who saves money: the company or the worker?", "What happens to new staff who learn by watching others?", "Picture a city centre full of empty offices."],
    skills: [
      { id: "c1-noun-phrase", title: "Turn an action into one idea", how: "Make the rise in home working one idea, then say what it changed for teams." },
      { id: "c1-hedging", title: "Make a careful claim (hedging)", how: "Soften your claim about who works better at home: not everyone does." },
    ],
  },
  "online shopping": {
    question: "Is online shopping killing the high street, or forcing it to improve?",
    angles: ["Think of one shop near you that closed.", "Who loses when deliveries replace trips?", "What can a real shop offer that a website cannot?"],
  },
};

const WORDS = ["a hybrid model", "a daily commute", "blur the line", "remote collaboration", "a sense of isolation", "flexible hours"].map((phrase) => ({
  phrase, meaning: "a plain meaning", saved: phrase === "a hybrid model",
}));

// The setup screen is skipped once a profile exists. "asked" keeps what the page sent.
async function setUp(page, data = PAGE) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  const asked = { ideas: [], topics: [] };
  await page.route("**/api/freewrite", (route) => route.fulfill({ json: data }));
  await page.route("**/api/freewrite/history", (route) => route.fulfill({ json: { checks: [] } }));
  await page.route("**/api/freewrite/ideas", async (route) => {
    const { topic } = route.request().postDataJSON();
    asked.ideas.push(topic);
    const ideas = IDEAS[topic] || { question: "What is the real question about " + topic + "?", angles: ["One.", "Two.", "Three."] };
    await route.fulfill({ json: { topic, ...ideas } });
  });
  await page.route("**/api/freewrite/topic", async (route) => {
    const body = route.request().postDataJSON();
    asked.topics.push(body);
    if (body.own !== undefined) {
      const own = body.own.trim();
      await route.fulfill(own ? { json: { topic: own } } : { status: 400, json: { error: "Type a topic first." } });
    } else {
      await route.fulfill({ json: { topic: "online shopping" } });
    }
  });
  await page.route("**/api/words/topic", async (route) => {
    const { topic } = route.request().postDataJSON();
    await route.fulfill({ json: { topic, words: WORDS } });
  });
  // Start each test on the topic of the day, whatever an earlier test picked.
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("started")) localStorage.clear();
      sessionStorage.setItem("started", "1");
    } catch {}
  });
  return asked;
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("start here: topic, question, ideas, plan and words", async ({ page }) => {
  const asked = await setUp(page);
  await page.goto("/write.html");
  const before = page.locator("#before");
  await expect(before.locator("h2")).toHaveText("Start here: get ready to write");
  await expect(page.locator("#fw-topic")).toHaveText("working from home");
  await expect(page.locator("#fw-question")).toHaveText(IDEAS["working from home"].question);
  await expect(page.locator("#fw-ideas li")).toHaveText(IDEAS["working from home"].angles);
  expect(asked.ideas).toEqual(["working from home"]);

  // Ideas is selected on arrival: its panel shows, the other two panels are hidden.
  const help = page.locator("#fw-help");
  await expect(page.locator("#tab-fw-help")).toHaveAttribute("aria-selected", "true");
  await expect(help).toBeVisible();
  await expect(page.locator("#fw-plan-more")).toBeHidden();
  await expect(page.locator("#fw-words-more")).toBeHidden();

  // Skills from Today: each skill with where it fits on this topic.
  const skills = page.locator("#fw-skills li");
  await expect(skills).toHaveCount(2);
  await expect(skills.first().locator("b")).toHaveText("Turn an action into one idea");
  await expect(skills.first().locator("p")).toHaveText(IDEAS["working from home"].skills[0].how);

  // The plan: 6 steps, each with its title, how much to write, tip and frame. It is its own tab.
  await expect(page.locator("#tab-fw-plan-more")).toHaveText("Plan");
  await expect(page.locator(".write-side #fw-plan-more")).toHaveCount(1);
  await expect(page.locator("#fw-help #fw-plan-more")).toHaveCount(0);
  await page.locator("#tab-fw-plan-more").click();
  await expect(page.locator("#fw-plan-more")).toBeVisible();
  await expect(help).toBeHidden();
  await expect(page.locator("#fw-plan-words")).toHaveText("Together the steps make one paragraph of 150-220 words.");
  await expect(page.locator("#fw-plan li")).toHaveCount(6);
  await expect(page.locator("#fw-plan li").first()).toHaveText(
    "Make your point1 sentenceAnswer the question with one clear side. Every other sentence must support it.There are strong grounds for believing that ..."
  );

  // Words for this topic: their own tab; a saved one has a tick; a tap saves another.
  await expect(page.locator("#tab-fw-words-more")).toHaveText("Words");
  await page.locator("#tab-fw-words-more").click();
  await expect(page.locator("#fw-words-more")).toBeVisible();
  await expect(page.locator("#fw-words li")).toHaveCount(6);
  await expect(page.locator("#fw-words .chip.saved")).toHaveText(["a hybrid model✓"]);
  await page.route("**/api/words/save", (route) => route.fulfill({ json: { phrase: "flexible hours", alreadySaved: false } }));
  await page.getByRole("button", { name: "Save flexible hours to your word bank" }).click();
  await expect(page.locator("#fw-words-status")).toHaveText("Saved to your word bank.");
  await expect(page.locator("#fw-words .chip.saved")).toHaveCount(2);

  // There is no "mission" block on the page any more.
  await expect(page.locator("#mission")).toHaveCount(0);

  // Writing still works.
  await page.locator("#essay").fill("one two three");
  await expect(page.locator("#word-count")).toHaveText("3 words");
  await expectNoSideScroll(page);
});

test("More words in the Words tab: new words for the same topic, saved like the first 6, then back; a failed call keeps the words", async ({ page }, testInfo) => {
  await setUp(page);
  const asked = [];
  let fail = true; // the first press fails
  await page.route("**/api/words/more", async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    if (fail) {
      fail = false;
      return route.fulfill({ status: 502, json: { error: "The AI service had a problem. Wait a moment and try again." } });
    }
    const words = body.set === 0 ? WORDS : ["a", "b", "c", "d", "e", "f"].map((l) => ({ phrase: `new word ${body.set} ${l}`, meaning: "a plain meaning", saved: false }));
    await route.fulfill({ json: { topic: body.topic, set: body.set, last: body.set === 4, words } });
  });
  const saves = [];
  await page.route("**/api/words/save", async (route) => {
    saves.push(route.request().postDataJSON());
    await route.fulfill({ json: { phrase: "new word 1 c", alreadySaved: false } });
  });
  await page.goto("/write.html");
  await page.locator("#tab-fw-words-more").click();
  await expect(page.locator("#fw-words li")).toHaveCount(6);
  const more = page.locator("#fw-more-words");
  await expect(more).toHaveText("More words");
  const height = (await more.boundingBox()).height;
  expect(height).toBeGreaterThanOrEqual(testInfo.project.name === "phone" ? 44 : 40);

  await more.click();
  await expect(page.locator("#fw-words-status")).toHaveText("No new words just now. The words on screen stay.");
  await expect(page.locator("#fw-words li").first()).toContainText("a hybrid model");
  await expect(more).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.locator("#fw-words li").first()).toContainText("new word 1 a");
  await expect(more).toBeFocused();
  await page.getByRole("button", { name: "Save new word 1 c to your word bank" }).click();
  await expect(page.locator("#fw-words-status")).toHaveText("Saved to your word bank.");
  expect(saves).toEqual([{ source: "topic", topic: "working from home", phrase: "new word 1 c" }]);
  await page.screenshot({ path: "e2e-output/more-words/free-write-more-" + testInfo.project.name + ".png", animations: "disabled" });

  for (const set of [2, 3, 4]) {
    await more.click();
    await expect(page.locator("#fw-words li").first()).toContainText(`new word ${set} a`);
  }
  await expect(more).toHaveText("Back to the first words");
  await more.click();
  await expect(page.locator("#fw-words li").first()).toContainText("a hybrid model");
  await expect(more).toHaveText("More words");
  expect(asked.map((body) => body.set)).toEqual([1, 1, 2, 3, 4, 0]);
  await expectNoSideScroll(page);
});

test("Different topic and My own topic bring new ideas and words; the topic stays after a reload", async ({ page }) => {
  const asked = await setUp(page);
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText(IDEAS["working from home"].question);

  await page.getByRole("button", { name: "Different topic" }).click();
  await expect(page.locator("#fw-topic")).toHaveText("online shopping");
  await expect(page.locator("#fw-question")).toHaveText(IDEAS["online shopping"].question);
  expect(asked.topics[0]).toEqual({ current: "working from home" });

  await page.getByRole("button", { name: "My own topic" }).click();
  await expect(page.getByRole("button", { name: "My own topic" })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Use this topic" }).click();
  await expect(page.locator("#fw-topic-status")).toHaveText("Type a topic first.");
  await page.getByLabel("Your own topic").fill("space tourism");
  await page.getByRole("button", { name: "Use this topic" }).click();
  await expect(page.locator("#fw-topic")).toHaveText("space tourism");
  await expect(page.locator("#fw-question")).toHaveText("What is the real question about space tourism?");
  await expect(page.locator("#fw-own")).toBeHidden();

  await page.reload();
  await expect(page.locator("#fw-topic")).toHaveText("space tourism");
});

test("the draft is saved while I type and comes back after a reload; an empty box removes it", async ({ page }) => {
  await setUp(page);
  await page.goto("/write.html");
  const note = page.locator("#draft-note");
  await expect(note).toBeHidden(); // nothing saved yet

  await page.locator("#essay").fill("Working from home has changed how teams talk.");
  await page.reload();
  await expect(page.locator("#essay")).toHaveValue("Working from home has changed how teams talk.");
  await expect(page.locator("#word-count")).toHaveText("8 words");
  await expect(note).toHaveText("Your draft is back.");

  // Typing again hides the note; clearing the box clears the draft.
  await page.locator("#essay").fill("");
  await expect(note).toBeHidden();
  await page.reload();
  await expect(page.locator("#essay")).toHaveValue("");
  await expect(note).toBeHidden();
});

test("blocked storage: the page still works, with no draft", async ({ page }) => {
  await setUp(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
  });
  await page.goto("/write.html");
  await page.locator("#essay").fill("one two three");
  await expect(page.locator("#word-count")).toHaveText("3 words");
  await page.reload();
  await expect(page.locator("#essay")).toHaveValue("");
  await expect(page.locator("#draft-note")).toBeHidden();
});

test("the band check link comes after the writing and opens the C1 level check", async ({ page }) => {
  await setUp(page);
  await page.goto("/write.html");
  const link = page.locator("#band-check");
  await expect(link).toHaveText("Not sure of your level? Take the C1 level check (one essay)");
  await expect(link).toHaveAttribute("href", "level.html");
  // It is the last thing on the page, after the writing and the side panel.
  await expect(page.locator("main.page > .band-check #band-check")).toBeVisible();
  const box = await page.locator(".composer").boundingBox();
  const linkBox = await link.boundingBox();
  expect(linkBox.y).toBeGreaterThan(box.y + box.height);
  await expectNoSideScroll(page);
});

test("on a phone the top of the writing box shows above the tab bar", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setUp(page);
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText(IDEAS["working from home"].question);
  const editor = await page.locator(".editor").boundingBox();
  const tabBar = await page.locator(".nav").boundingBox();
  expect(tabBar.y - editor.y).toBeGreaterThanOrEqual(80); // at least a few lines of the paper show
  // The quick tips switch is part of the writing card, not a loose line above it.
  await expect(page.locator(".composer .toggle")).toBeVisible();
  await expectNoSideScroll(page);
});

test("all three tabs are in view on load; Ideas is selected; Plan and Next change the panel", async ({ page }) => {
  await setUp(page);
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText(IDEAS["working from home"].question);
  // The yellow band says what to do and how long it takes.
  await expect(page.locator("#before .skill-band")).toContainText("Start here: get ready to write");
  await expect(page.locator("#before .start-kicker")).toHaveText("about 3 minutes");
  // The tabs are in the order Ideas, Plan, Words, and every one is inside the first screen.
  await expect(page.locator("#before [role=tab]")).toHaveText(["Ideas", "Plan", "Words"]);
  await expect(page.locator("#before [role=tablist]")).toHaveAttribute("aria-label", "Get ready to write");
  // Also on a small laptop (1280x720).
  for (const height of [850, 720]) {
    await page.setViewportSize({ width: height === 850 ? 1400 : 1280, height });
    for (const tab of await page.locator("#before [role=tab]").all()) {
      const box = await tab.boundingBox();
      expect(box.y + box.height).toBeLessThan(height);
    }
  }
  await page.setViewportSize({ width: 1400, height: 850 });
  await expect(page.locator("#tab-fw-help")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#tab-fw-help")).toHaveAttribute("aria-controls", "fw-help");
  await expect(page.locator("#fw-help")).toHaveAttribute("role", "tabpanel");
  await expect(page.locator("#fw-help")).toBeVisible();

  // Plan shows its panel and hides Ideas.
  await page.getByRole("tab", { name: "Plan" }).click();
  await expect(page.locator("#tab-fw-plan-more")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#tab-fw-help")).toHaveAttribute("aria-selected", "false");
  await expect(page.locator("#fw-plan-more")).toBeVisible();
  await expect(page.locator("#fw-help")).toBeHidden();
  // Arrow keys move between the tabs.
  await page.getByRole("tab", { name: "Plan" }).press("ArrowRight");
  await expect(page.locator("#fw-words-more")).toBeVisible();
  await expect(page.locator("#tab-fw-words-more")).toBeFocused();
  await page.getByRole("tab", { name: "Words" }).press("ArrowLeft");
  await expect(page.locator("#fw-plan-more")).toBeVisible();

  // "Next" at the end of a panel: Ideas > Plan > Words, and Words has none.
  await page.getByRole("tab", { name: "Ideas" }).click();
  await page.getByRole("button", { name: "Next: Plan your paragraph" }).click();
  await expect(page.locator("#fw-plan-more")).toBeVisible();
  await page.getByRole("button", { name: "Next: Pick words to use" }).click();
  await expect(page.locator("#fw-words-more")).toBeVisible();
  await expect(page.locator("#fw-words-more .start-next")).toHaveCount(0);
});

test("wide screen: the yellow card is never clipped, and the side panel scrolls to the end of it", async ({ page }) => {
  await setUp(page);
  await page.setViewportSize({ width: 1400, height: 700 });
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText(IDEAS["working from home"].question);
  // The Plan tab is the longest: the card is taller than the panel (100vh - 32px).
  await page.getByRole("tab", { name: "Plan" }).click();
  await expect(page.locator("#fw-plan li")).toHaveCount(6);
  const clipped = await page.locator("#before").evaluate((card) => card.scrollHeight > card.clientHeight + 1);
  expect(clipped).toBe(false); // the card keeps its height; the panel scrolls, not the card
  const sizes = await page.locator(".write-side").evaluate((panel) => ({ scroll: panel.scrollHeight, client: panel.clientHeight }));
  expect(sizes.scroll).toBeGreaterThan(sizes.client); // there is something to scroll to
  // Scroll the panel to its end: the last step and the bottom of the card are in view.
  await page.locator(".write-side").evaluate((panel) => { panel.scrollTop = panel.scrollHeight; });
  await expect(page.locator("#fw-plan li").last()).toBeInViewport();
  const panel = await page.locator(".write-side").boundingBox();
  const card = await page.locator("#before").boundingBox();
  expect(card.y + card.height).toBeLessThanOrEqual(panel.y + panel.height + 1);
  // "Next" scrolls the panel so the tab bar is at its top, and the Words tab shows.
  await page.getByRole("button", { name: "Next: Pick words to use" }).click();
  await expect(page.locator("#fw-words-more")).toBeVisible();
  await expect(page.locator("#tab-fw-words-more")).toBeInViewport();
});

test("the help buttons (1 Ideas, 2 Plan, 3 Words) show under 1200px only and open their row", async ({ page }) => {
  await setUp(page);
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText(IDEAS["working from home"].question);
  await expect(page.locator(".help-wrap")).toBeHidden();
  await expect(page.locator(".composer-label .step-badge")).toBeVisible(); // the blue "4"
  await expect(page.locator(".composer-label")).toContainText("Write your paragraph");

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator(".help-wrap")).toBeVisible();
  await expect(page.locator(".group-label")).toHaveText("Stuck? Start here");
  await expect(page.locator(".help-btn")).toHaveText(["Ideas", "Plan", "Words"]);
  expect(await page.locator(".help-btn").evaluateAll((buttons) => buttons.map((b) => b.dataset.fold))).toEqual(["fw-help", "fw-plan-more", "fw-words-more"]);
  await expect(page.locator(".composer-label .step-badge")).toBeHidden(); // no "4" when the panel is below
  await expect(page.locator("#fw-plan-more")).toBeHidden();
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(page.locator("#tab-fw-plan-more")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#fw-plan-more")).toBeVisible();
  await page.getByRole("button", { name: "Words", exact: true }).click();
  await expect(page.locator("#tab-fw-words-more")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#fw-words-more")).toBeVisible();
});

test("ideas that come back empty hide the ideas part", async ({ page }) => {
  await setUp(page);
  await page.route("**/api/freewrite/ideas", (route) => route.fulfill({ json: { topic: "working from home", question: "A question?", angles: [], skills: [] } }));
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText("A question?");
  await expect(page.locator("#fw-ideas-part")).toBeHidden();
});

test("no ideas and no skills: the Ideas tab and its help button are hidden, and Plan is selected", async ({ page }) => {
  await setUp(page);
  await page.route("**/api/freewrite/ideas", (route) => route.fulfill({ json: { topic: "working from home", question: "A question?", angles: [], skills: [] } }));
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText("A question?");
  await expect(page.locator("#tab-fw-help")).toBeHidden();
  await expect(page.locator('.help-btn[data-fold="fw-help"]')).toBeHidden();
  await expect(page.locator("#before [role=tab]:visible")).toHaveText(["Plan", "Words"]); // the others stay
  await expect(page.locator("#tab-fw-plan-more")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#fw-plan-more")).toBeVisible();
  await expect(page.locator("#fw-help")).toBeHidden();
});

test("failed ideas give one calm line and no empty ideas part", async ({ page }) => {
  await setUp(page, { ...PAGE, mission: { skill: null, habit: null, phrase: null } });
  await page.route("**/api/freewrite/ideas", (route) => route.fulfill({ status: 502, json: { error: "Could not find ideas for this topic. Try again." } }));
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText("No question for this topic today. Write about it in your own way: any angle is fine.");
  await expect(page.locator("#fw-question")).toHaveClass(/none/);
  await expect(page.locator("#fw-ideas-status")).toBeEmpty(); // the server's words stay out of the page
  await expect(page.locator("#fw-ideas-part")).toBeHidden(); // no "Ideas to get you thinking" over an empty list
  await expect(page.locator("#tab-fw-help")).toBeHidden(); // and no empty Ideas tab
  await expect(page.locator("#fw-words li")).toHaveCount(6);
});

// ---- The check: loading and error states ----

const ANALYSIS = {
  band: "solid B2",
  band_evidence: "Clear points with a few slips.",
  strengths: ["Clear linking words"],
  issues: [{ pattern: "missing_article", quote: "Government should act", explanation: "Add the before Government." }],
};

test("while the check runs, the button says so and the wait line shows; then the result comes into view with the keyboard on it", async ({ page }) => {
  await setUp(page);
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  await page.route("**/api/analyze", async (route) => {
    await answered;
    await route.fulfill({ json: ANALYSIS });
  });
  await page.goto("/write.html");
  await page.locator("#essay").fill("Working from home has changed how teams talk. ".repeat(30));
  await page.locator("#submit").click();

  await expect(page.locator("#submit")).toHaveText("Checking your writing…");
  await expect(page.locator("#submit")).toBeDisabled();
  // A bar with the step it is on, in the writing card; a screen reader hears one line.
  await expect(page.locator(".composer #wait")).toBeVisible();
  await expect(page.locator("#wait-step")).toHaveText("Reading your writing");
  await expect(page.locator("#wait-time")).toHaveText("Usually 30 to 60 seconds");
  await expect(page.locator("#wait-note")).toHaveText("Checking your writing. This can take up to a minute.");
  await expect(page.locator("#wait-note")).toHaveAttribute("role", "status");
  // The capsule takes the buttons' place (Check my writing and the plan link hide).
  await expect(page.locator("#plan-check")).toBeHidden();
  const waitBox = await page.locator("#wait").boundingBox();
  expect(waitBox.height).toBeGreaterThanOrEqual(48);
  expect(waitBox.height).toBeLessThan(60);
  await page.screenshot({ path: "e2e-output/free-write-wait-capsule.png", clip: { x: 0, y: Math.max(0, waitBox.y - 160), width: page.viewportSize().width, height: 260 } });

  answer();
  await expect(page.locator("#band")).toHaveText("solid B2");
  await expect(page.locator("#plan-check")).toBeVisible();
  await expect(page.locator("#submit")).toHaveText("Check my writing");
  await expect(page.locator("#submit")).toBeEnabled();
  await expect(page.locator("#wait")).toBeHidden();
  await expect(page.locator("#wait-note")).toBeEmpty();
  // Wide screens: the band in the side panel has the keyboard. Stacked layouts: the strip above the paper.
  const stacked = (page.viewportSize()?.width ?? 1280) < 1200;
  const where = page.locator(stacked ? "#band-strip" : "#band");
  await expect(where).toBeFocused();
  await expect(where).toBeInViewport();
  await expect(page.locator(stacked ? "#strip-meter .seg.on" : "#band-meter .seg.on")).toHaveCount(5); // solid B2
  await expectNoSideScroll(page);
});

test("a failed check: one calm panel that is read out, says what to do and that the writing is still here", async ({ page }) => {
  await setUp(page);
  const errors = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  let fail = true;
  await page.route("**/api/analyze", (route) =>
    route.fulfill(fail
      ? { status: 500, json: { error: "The AI is not set up yet: the API key is missing. Add ANTHROPIC_API_KEY to the .env file, then restart the server." } }
      : { json: ANALYSIS })
  );
  await page.goto("/write.html");
  const message = page.locator("#message");
  await expect(message).toHaveAttribute("role", "status");
  await expect(message).toBeEmpty();

  await page.locator("#essay").fill("Working from home has changed how teams talk.");
  await page.locator("#submit").click();
  await expect(message).toHaveText("The check did not finish. Wait a moment, then press Check my writing again. Your writing is still here.");
  await expect(message).not.toContainText("ANTHROPIC_API_KEY");
  await expect(page.locator(".composer #message")).toBeVisible(); // a panel at the foot of the writing card
  await expect(page.locator("#essay")).toHaveValue("Working from home has changed how teams talk.");
  await expect(page.locator("#submit")).toHaveText("Check my writing");
  await expect(page.locator("#wait")).toBeHidden();
  await expect(page.locator("#wait-note")).toBeEmpty();
  expect(errors.join(" ")).toContain("ANTHROPIC_API_KEY"); // the set-up detail is in the console

  // Typing does not wipe it while I may still be reading; the next check does.
  await page.locator("#essay").pressSequentially(" More.");
  await expect(message).toContainText("Your writing is still here.");
  fail = false;
  await page.locator("#submit").click();
  await expect(page.locator("#band")).toHaveText("solid B2");
  await expect(message).toBeEmpty();
});

test("a failed check: too many checks keeps the server's calm words; no connection says so", async ({ page }) => {
  await setUp(page);
  await page.route("**/api/analyze", (route) => route.fulfill({ status: 429, json: { error: "Too many requests right now. Wait a minute and try again." } }));
  await page.goto("/write.html");
  await page.locator("#essay").fill("Working from home has changed how teams talk.");
  await page.locator("#submit").click();
  await expect(page.locator("#message")).toHaveText("Too many requests right now. Wait a minute and try again. Your writing is still here.");

  await page.unroute("**/api/analyze");
  await page.route("**/api/analyze", (route) => route.abort());
  await page.locator("#submit").click();
  await expect(page.locator("#message")).toHaveText("The app could not be reached. Check your connection, then press Check my writing again. Your writing is still here.");
});

test("an empty box: a hint in the panel that goes as soon as I type", async ({ page }) => {
  await setUp(page);
  await page.goto("/write.html");
  await page.locator("#submit").click();
  await expect(page.locator("#message")).toHaveText("Write something first, then press Check my writing.");
  await page.locator("#essay").pressSequentially("Working");
  await expect(page.locator("#message")).toBeEmpty();
});

// ---- The result: marks in my writing box, notes in text order ----

const MARKED_TEXT = "Many people discuss about it every day, but the managers say Government should act soon.\nIn my opinion remote work give people more freedom.";
const MARKED_ANALYSIS = {
  band: "solid B2",
  band_evidence: "Clear points and good linking, with a few small slips.",
  target_feedback: "To move from solid B2 toward C1, vary your sentence openings.",
  strengths: ["Clear linking words", "A logical order of ideas"],
  // The AI lists the most important issue first; the page numbers them in the order of my text.
  issues: [
    { pattern: "subject_verb_agreement", quote: "remote work give people", explanation: "Work is singular, so use gives.", sentence: "In my opinion remote work give people more freedom." },
    { pattern: "discuss_about", quote: "discuss about it", explanation: "Discuss needs no about.", sentence: "Many people discuss about it every day, but the managers say Government should act soon." },
    { pattern: "missing_article", quote: "Government should act", explanation: "Add the before Government.", sentence: "Many people discuss about it every day, but the managers say Government should act soon." },
  ],
};

async function checkWriting(page, analysis, text = MARKED_TEXT) {
  await setUp(page);
  await page.route("**/api/analyze", (route) => route.fulfill({ json: analysis }));
  await page.goto("/write.html");
  await page.locator("#essay").fill(text);
  await page.locator("#submit").click();
  await expect(page.locator("#band")).toHaveText(analysis.band);
}

test("the result: the banner, numbered marks in my writing box, notes in text order, what worked", async ({ page }) => {
  await checkWriting(page, MARKED_ANALYSIS);
  await expect(page.locator("#band-evidence")).toHaveText(MARKED_ANALYSIS.band_evidence);
  await expect(page.locator("#target-feedback")).toContainText("toward C1");
  // Compact card: the Notes tab and the top of note 1 are on the first screen (wide screens).
  if ((page.viewportSize()?.width ?? 1280) >= 1200) {
    await expect(page.locator("#tab-notes")).toBeInViewport();
    await expect(page.locator("#note-body-1")).toBeInViewport();
  }

  // The marks are in the writing box itself (behind the text), numbered by place in the text.
  const marks = page.locator("#backdrop mark.bad");
  await expect(marks).toHaveCount(3);
  await expect(marks.nth(0)).toHaveText("discuss about it");
  await expect(marks.nth(0)).toHaveAttribute("data-n", "1");
  await expect(marks.nth(1)).toHaveText("Government should act");
  await expect(marks.nth(2)).toHaveText("remote work give people");
  await expect(marks.nth(2)).toHaveAttribute("data-n", "3");
  expect(await marks.first().evaluate((el) => getComputedStyle(el).textDecorationStyle)).toBe("wavy");
  await expect(page.locator("#essay")).toHaveValue(MARKED_TEXT); // still editable, still mine
  await expect(page.locator("#marked-note")).toBeHidden();

  // The notes follow the same numbers and order.
  const notes = page.locator("#issues > li");
  await expect(notes).toHaveCount(3);
  await expect(notes.nth(0)).toContainText('Discuss (no "about")'); // the plain lesson title, not the tag
  await expect(notes.nth(0)).toContainText("Your words: discuss about it");
  await expect(notes.nth(0)).toContainText("Discuss needs no about.");
  await expect(notes.nth(2)).toContainText("Subject-verb agreement");
  // Only the two most important issues (first in the AI's list) get a guided fix.
  await expect(page.locator("#issues .guided-fix")).toHaveCount(2);
  await expect(notes.nth(2).locator(".guided-fix")).toHaveCount(1); // "remote work", the AI's number 1
  await expect(notes.nth(1).locator(".guided-fix")).toHaveCount(0); // "Government", the AI's number 3

  await expect(page.locator("#strengths li")).toHaveCount(2);
  await expect(page.locator("#band-evidence")).toBeHidden(); // in the closed "Why this band" fold
  await page.locator("#why-band summary").click();
  await expect(page.locator("#band-evidence")).toBeVisible();

  // Plain labels: the hint button says what it does, and the result says where mistakes went.
  await expect(notes.nth(2).locator(".guided-fix button").first()).toHaveText("Fix it step by step");
  await expect(page.locator("#ledger-note")).toContainText("saved in My ledger");
  await expect(page.locator("#ledger-note a")).toHaveAttribute("href", "ledger.html");
});

test("quick tips look different from real mistakes: a blue note and a dotted underline", async ({ page }) => {
  await setUp(page);
  await page.goto("/write.html");
  await expect(page.locator(".toggle")).toContainText("Show quick tips as I write");
  await page.locator("#warnings-toggle").check();
  await page.locator("#essay").fill("It was good and very good and good again.");
  await expect(page.locator("#warning-notes")).toContainText("Quick tip:", { timeout: 6000 });
  const style = await page.locator("#backdrop mark").first().evaluate((el) => getComputedStyle(el).textDecorationStyle);
  expect(style).toBe("dotted"); // the real mistakes in the result are wavy
});

test("I fix the marked words in the box: Find in my text selects them, the caret shows the note, a changed mark goes", async ({ page }) => {
  await checkWriting(page, MARKED_ANALYSIS);
  const essay = page.locator("#essay");

  // "Find in my text" selects the words of note 1, so typing replaces them.
  await page.locator("#note-1 .find-btn").click();
  await expect(essay).toBeFocused();
  expect(await essay.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe("discuss about it");
  // With the caret in marked words, their note opens (one at a time) and the keyboard stays in the box.
  await expect(page.locator("#note-1")).toHaveClass(/current/);
  await expect(page.locator("#note-1 .note-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(essay).toBeFocused();
  // Tap mark 2: note 2 opens, note 1 becomes a one-line row, the Notes tab shows.
  await page.locator("#tab-worked").click();
  await essay.evaluate((el) => {
    const at = el.value.indexOf("Government should act") + 3;
    el.setSelectionRange(at, at);
    el.dispatchEvent(new Event("click"));
  });
  await expect(page.locator("#note-2")).toHaveClass(/current/);
  await expect(page.locator("#note-1")).not.toHaveClass(/current/);
  await expect(page.locator("#note-body-1")).toBeHidden();
  await expect(page.locator("#note-body-2")).toBeVisible();
  await expect(page.locator("#tab-notes")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#note-pos")).toHaveText("Note 2 of 3");
  // Previous and next move between the notes; a tap on a one-line row opens it.
  await page.locator("#note-next").click();
  await expect(page.locator("#note-3")).toHaveClass(/current/);
  await expect(page.locator("#note-next")).toBeDisabled();
  await page.locator("#note-prev").click();
  await page.locator("#note-1 .note-toggle").click();
  await expect(page.locator("#note-1")).toHaveClass(/current/);
  await expect(page.locator("#note-prev")).toBeDisabled();

  // Fix it in place: the mark goes and the note says I changed it; the other marks keep their numbers.
  await page.locator("#note-1 .find-btn").click();
  await page.keyboard.type("discuss it");
  await expect(page.locator("#backdrop mark.bad")).toHaveCount(2);
  await expect(page.locator('#backdrop mark[data-n="1"]')).toHaveCount(0);
  await expect(page.locator('#backdrop mark[data-n="3"]')).toHaveText("remote work give people");
  await expect(page.locator("#note-1 .note-changed")).toBeVisible();
  await expect(page.locator("#note-1 .find-btn")).toBeHidden();
  await expect(essay).toHaveValue(MARKED_TEXT.replace("discuss about it", "discuss it"));

  // Pointing at a note lights up its words in the box.
  await page.locator("#note-3 .note-toggle").hover();
  await expect(page.locator('#backdrop mark[data-n="3"]')).toHaveClass(/focus/);
});

test("a result with no issues says nothing is marked; strengths are optional", async ({ page }) => {
  await checkWriting(page, { ...MARKED_ANALYSIS, issues: [], strengths: [] });
  await expect(page.locator("#backdrop mark.bad")).toHaveCount(0);
  await expect(page.locator("#marked-note")).toHaveText("No problems stood out in this text, so nothing is marked.");
  await expect(page.locator("#notes-part")).toBeHidden();
  await expect(page.locator("#worked-part")).toBeHidden();
  await expect(page.locator("#result-tabs")).toBeHidden(); // nothing to show: no tabs at all
});

const PROGRESS = {
  before: { discuss_about: 2, subject_verb_agreement: 0 },
  moves: [
    { pattern: "missing_article", before: "Learning", after: "Improving", errors: 0, corrects: 1, next: { status: "Retired", uses: 2, after: null } },
    { pattern: "subject_verb_agreement", before: null, after: "Learning", errors: 1, corrects: 0, next: { status: "Improving", uses: 3, after: null } },
    { pattern: "discuss_about", before: "Learning", after: "Learning", errors: 1, corrects: 0, next: { status: "Improving", uses: 1, after: null } },
  ],
};

test("what moved in my ledger, and New / Again on each note (fresh check only)", async ({ page }) => {
  await checkWriting(page, { ...MARKED_ANALYSIS, progress: PROGRESS });
  const moves = page.locator("#moves > li");
  await expect(page.locator("#tab-notes")).toContainText("Notes 3");
  await page.locator("#tab-ledger").click();
  await expect(page.locator("#moves-part")).toBeVisible();
  await expect(moves).toHaveCount(3);
  await expect(moves.nth(0)).toContainText("Moved up");
  await expect(moves.nth(0)).toContainText("Still learning → Improving");
  await expect(moves.nth(0)).toContainText("Use it right 2 more times in your writing to reach Retired.");
  await expect(moves.nth(1)).toContainText("New");
  await expect(moves.nth(2)).toContainText("Use it right 1 more time in your writing to reach Improving.");

  // Notes: "Again" when I made this kind of mistake before, "New" when not, nothing for the rest.
  await expect(page.locator("#note-1 .note-title .need")).toHaveText("Again: 2 times before");
  await expect(page.locator("#note-2 .note-title .need")).toHaveCount(0);
  await expect(page.locator("#note-3 .note-title .need")).toHaveText("New");
});

const SKILL_USES = [
  { id: "c1-noun-phrase", title: "Turn an action into one idea", evidence: "The rapid growth of cities worries planners.", reason: "The noun phrase 'rapid growth of cities' turns the verb into one idea." },
  { id: "c1-hedging", title: "Make a careful claim (hedging)", evidence: "remote work may well give people more freedom", reason: "May well softens the claim." },
];

test("skills from my ladder that the text showed: a line in the banner and a list under What worked", async ({ page }) => {
  await checkWriting(page, { ...MARKED_ANALYSIS, skill_uses: SKILL_USES });
  await expect(page.locator("#skills-line-text")).toHaveText("You used 2 skills from your ladder correctly in this text.");
  await expect(page.locator("#skill-uses-part")).toBeHidden(); // in the What worked tab, not the first tab
  await page.locator("#skills-line-open").click();
  await expect(page.locator("#tab-worked")).toHaveAttribute("aria-selected", "true");
  const uses = page.locator("#skill-uses > li");
  await expect(uses).toHaveCount(2);
  await expect(uses.nth(0)).toContainText("Turn an action into one idea");
  await expect(uses.nth(0)).toContainText("Used well");
  await expect(uses.nth(0)).toContainText("Your words: The rapid growth of cities worries planners.");
  await expect(uses.nth(0)).toContainText("turns the verb into one idea");
  await expect(page.locator("#skill-uses-part a")).toHaveAttribute("href", "index.html");
});

test("one skill use is singular; a result without skill uses (an older one) shows nothing about skills", async ({ page }) => {
  await checkWriting(page, { ...MARKED_ANALYSIS, skill_uses: SKILL_USES.slice(0, 1) });
  await expect(page.locator("#skills-line-text")).toHaveText("You used 1 skill from your ladder correctly in this text.");
  await page.unroute("**/api/analyze");
  await page.route("**/api/analyze", (route) => route.fulfill({ json: MARKED_ANALYSIS }));
  await page.locator("#essay").fill(MARKED_TEXT + " More words so this is a new text.");
  await page.locator("#submit").click();
  await expect(page.locator("#skills-line")).toBeHidden();
  await expect(page.locator("#skill-uses-part")).toBeHidden();
});

test("skill uses and no strengths still give a What worked tab", async ({ page }) => {
  await checkWriting(page, { ...MARKED_ANALYSIS, strengths: [], skill_uses: SKILL_USES });
  await expect(page.locator("#tab-worked")).toBeVisible();
});

test("the page sends no mission with the check, and a result without one has no mission part", async ({ page }) => {
  let sent = null;
  await setUp(page);
  await page.route("**/api/analyze", (route) => {
    sent = route.request().postDataJSON();
    route.fulfill({ json: MARKED_ANALYSIS });
  });
  await page.goto("/write.html");
  await page.locator("#essay").fill(MARKED_TEXT);
  await page.locator("#submit").click();
  await expect(page.locator("#band")).toHaveText("solid B2");
  expect(sent.mission).toBeNull();
  await expect(page.locator("#mission-part")).toBeHidden();
  await expectNoSideScroll(page);
});

test("a reused result has no progress, so nothing about moves shows", async ({ page }) => {
  await checkWriting(page, { ...MARKED_ANALYSIS, reused: true });
  await expect(page.locator("#moves-part")).toBeHidden();
  await expect(page.locator("#mission-part")).toBeHidden();
  await expect(page.locator(".note-title .need")).toHaveCount(0);
});

test("a note on a slip that fits no group has a plain title, a spelling note has the lesson title", async ({ page }) => {
  await checkWriting(page, {
    ...MARKED_ANALYSIS,
    issues: [
      { pattern: "other", quote: "discuss about it", explanation: "A slip that fits no group.", sentence: "" },
      { pattern: "spelling", quote: "Government", explanation: "Check the spelling.", sentence: "" },
    ],
  });
  await expect(page.locator("#issues > li").first()).toContainText("Another slip (fits no group)");
  await expect(page.locator("#issues > li").nth(1)).toContainText(/spelling/i);
});

test("a quote that is not in the text still gets its note, last, with a calm line", async ({ page }) => {
  await checkWriting(page, {
    ...MARKED_ANALYSIS,
    issues: [{ pattern: "missing_article", quote: "A sentence that is not here", explanation: "Add the.", sentence: "" }],
  });
  await expect(page.locator("#backdrop mark.bad")).toHaveCount(0);
  await expect(page.locator("#marked-note")).toHaveText("The notes below could not be matched to your words, so nothing is marked.");
  await expect(page.locator("#issues > li")).toHaveCount(1);
});

test("the notes are about the text that was checked, even if I type while I wait", async ({ page }) => {
  await setUp(page);
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  await page.route("**/api/analyze", async (route) => {
    await answered;
    await route.fulfill({ json: MARKED_ANALYSIS });
  });
  await page.goto("/write.html");
  await page.locator("#essay").fill(MARKED_TEXT);
  await page.locator("#submit").click();
  await page.locator("#essay").pressSequentially(" Extra words.");
  answer();
  await expect(page.locator("#band")).toHaveText("solid B2");
  await expect(page.locator("#issues > li")).toHaveCount(3);
  await expect(page.locator("#backdrop mark.bad")).toHaveCount(3); // the words are still in the box
});

// ---- The guided fix: hints that build on each other, the right sentence, ask the coach ----

async function openFix(page) {
  await checkWriting(page, { ...MARKED_ANALYSIS, mistakes: [{ pattern: "subject_verb_agreement", sentence: "In my opinion remote work give people more freedom.", words: "give", fix: "gives" }] });
  await page.locator("#note-3 .note-toggle").click();
  const fix = page.locator("#note-3 .guided-fix");
  await fix.locator("button", { hasText: "Fix it step by step" }).click();
  return fix;
}

test("hints build on each other; the right sentence comes after hint 2 and goes into my text", async ({ page }) => {
  const sent = { hint: [], answer: [] };
  await page.route("**/api/hint", async (route) => {
    const body = route.request().postDataJSON();
    sent.hint.push(body);
    await route.fulfill({ json: { rung: body.rung, hint: "Hint number " + body.rung + ".", lastRung: body.rung === 4 } });
  });
  await page.route("**/api/answer", async (route) => {
    sent.answer.push(route.request().postDataJSON());
    await route.fulfill({ json: { fixed_sentence: "In my opinion remote work gives people more freedom.", why: "'work' is one thing, so 'give' becomes 'gives'." } });
  });
  const fix = await openFix(page);
  const answerButton = fix.locator(".answer-btn");
  await expect(answerButton).toBeHidden(); // not before I have tried

  await fix.locator("button", { hasText: "Show hint 1 of 4" }).click();
  await expect(fix.locator(".hint")).toHaveCount(1);
  await expect(answerButton).toBeHidden();
  await fix.locator("button", { hasText: "Show hint 2 of 4" }).click();
  await expect(fix.locator(".hint").nth(1)).toContainText("2. What is wrong and what to do");
  expect(sent.hint[1].earlier).toEqual(["Hint number 1."]); // hint 2 knows hint 1
  await expect(answerButton).toBeVisible();

  await answerButton.click();
  const answer = fix.locator(".fix-answer");
  await expect(answer.locator(".fix-was del")).toHaveText("give");
  await expect(answer.locator(".fix-now ins")).toHaveText("gives");
  await expect(answer.locator(".fix-why")).toContainText("becomes 'gives'");
  expect(sent.answer[0].tried).toBe(true);
  expect(sent.answer[0].rightWords).toEqual({ words: "give", fix: "gives" }); // from the same check

  await answer.locator(".put-btn").click();
  await expect(answer.locator(".put-note")).toHaveText("Done: it is in your writing box.");
  await expect(page.locator("#essay")).toHaveValue(MARKED_TEXT.replace("remote work give people", "remote work gives people"));
  await expect(page.locator('#backdrop mark[data-n="3"]')).toHaveCount(0);
});

test("an attempt also unlocks the right sentence; attempts after it say it was shown", async ({ page }) => {
  const attempts = [];
  await page.route("**/api/attempt", async (route) => {
    attempts.push(route.request().postDataJSON());
    await route.fulfill({ json: { outcome: "error", feedback: "'give' still does not match 'work'." } });
  });
  await page.route("**/api/answer", (route) => route.fulfill({ json: { fixed_sentence: "In my opinion remote work gives people more freedom.", why: "One thing: 'gives'." } }));
  const fix = await openFix(page);
  await fix.locator("textarea").first().fill("In my opinion remote work give people freedom.");
  await fix.locator("button", { hasText: "Check my sentence" }).click();
  await expect(fix.locator(".attempt-result")).toContainText("Not yet.");
  await fix.locator(".answer-btn").click();
  await expect(fix.locator(".fix-answer")).toBeVisible();
  await fix.locator("button", { hasText: "Check my sentence" }).click();
  await expect.poll(() => attempts.length).toBe(2);
  expect(attempts[0].revealed).toBe(false);
  expect(attempts[1].revealed).toBe(true);
});

test("ask the coach: my question and the answer stay under it; earlier questions go along", async ({ page }) => {
  const asked = [];
  await page.route("**/api/ask", async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    await route.fulfill({ json: { answer: "Answer " + asked.length + ": 'work' here is one thing." } });
  });
  const fix = await openFix(page);
  await fix.locator(".coach summary").click();
  await fix.locator(".coach textarea").fill("Why gives and not give?");
  await fix.locator(".coach button", { hasText: "Ask the coach" }).click();
  await expect(fix.locator(".coach-a")).toHaveText("Answer 1: 'work' here is one thing.");
  await expect(fix.locator(".coach-q")).toHaveText("Why gives and not give?");
  await expect(fix.locator(".coach textarea")).toHaveValue("");
  await fix.locator(".coach textarea").fill("And with 'works'?");
  await fix.locator(".coach button", { hasText: "Ask the coach" }).click();
  await expect(fix.locator(".coach-a")).toHaveCount(2);
  expect(asked[1].earlier).toEqual([{ question: "Why gives and not give?", answer: "Answer 1: 'work' here is one thing." }]);
  expect(asked[1].revealed).toBe(false);
});

// ---- Your past writing ----

const PAST = [
  { id: 7, date: "2026-10-14T09:00:00.000Z", band: "low C1", words: 18, preview: "Short videos have changed how people read, and the change …", notes: 3 },
  { id: 5, date: "2026-10-13T09:00:00.000Z", band: "solid B2", words: 9, preview: "An older text.", notes: 0 },
];

test("past writing: the list, and Open puts the text back with its marks and notes", async ({ page }) => {
  await setUp(page);
  await page.route("**/api/freewrite/history", (route) => route.fulfill({ json: { checks: PAST } }));
  await page.route("**/api/freewrite/history/7", (route) => route.fulfill({ json: { id: 7, date: PAST[0].date, band: "low C1", text: MARKED_TEXT, result: { ...MARKED_ANALYSIS, band: "low C1" } } }));
  await page.goto("/write.html");
  // The list is a popover that the "Past writing" button on the "Your writing" line opens.
  await expect(page.locator("#history-open")).toHaveText("Past writing · 2");
  await expect(page.locator("#history")).toBeHidden();
  await page.locator("#history-open").click();
  await expect(page.locator("#history")).toBeVisible();
  const rows = page.locator("#history-list .history-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("14 Oct · low C1 · 18 words · 3 notes");
  await expect(rows.first()).toContainText("Short videos have changed");

  // Other text in the box: asked first; Cancel keeps it.
  await page.locator("#essay").fill("Something new I am writing.");
  // The question comes after the fetch, so wait for each one before answering it.
  let dialog = page.waitForEvent("dialog");
  await rows.first().click();
  await (await dialog).dismiss();
  await expect(page.locator("#essay")).toHaveValue("Something new I am writing.");
  await expect(page.locator("#history")).toBeVisible();
  dialog = page.waitForEvent("dialog");
  await rows.first().click();
  await (await dialog).accept();
  await expect(page.locator("#essay")).toHaveValue(MARKED_TEXT);
  await expect(page.locator("#history")).toBeHidden(); // the popover closes
  await expect(page.locator("#result-from")).toHaveText("Your writing from 14 Oct");
  await expect(page.locator("#band")).toHaveText("low C1");
  await expect(page.locator("#backdrop mark.bad")).toHaveCount(3);
  await expect(page.locator("#issues > li")).toHaveCount(3);
});

test("no past writing: the card stays hidden", async ({ page }) => {
  await setUp(page);
  await page.goto("/write.html");
  await expect(page.locator("#essay")).toBeVisible();
  await expect(page.locator("#history")).toBeHidden();
  await expect(page.locator("#history-open")).toBeHidden();
});


// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("start here", async ({ page }, testInfo) => {
      await setUp(page);
      await page.goto("/write.html");
      await expect(page.locator("#fw-ideas li")).toHaveCount(3);
      await expect(page.locator("#fw-words li")).toHaveCount(6);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: "e2e-output/free-write-" + scheme + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
      await expect(page).toHaveScreenshot("free-write-" + scheme + ".png", { fullPage: true });
    });

    test("the result with marks in the box", async ({ page }, testInfo) => {
      await checkWriting(page, MARKED_ANALYSIS);
      await page.evaluate(() => document.fonts.ready);
      const result = page.locator("#result");
      await page.screenshot({ path: "e2e-output/free-write-result-" + scheme + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
      await expect(result).toHaveScreenshot("free-write-result-" + scheme + ".png");
    });
  });
}

test("the same text again: the saved result with a quiet note; a new check hides the note", async ({ page }) => {
  await setUp(page);
  let reused = false;
  await page.route("**/api/analyze", (route) => route.fulfill({ json: reused ? { ...ANALYSIS, reused: true } : ANALYSIS }));
  await page.goto("/write.html");
  await page.locator("#essay").fill("Working from home has changed how teams talk.");
  await page.locator("#submit").click();
  await expect(page.locator("#band")).toHaveText(ANALYSIS.band);
  await expect(page.locator("#reused-note")).toBeHidden();

  reused = true;
  await page.locator("#submit").click();
  await expect(page.locator("#reused-note")).toBeVisible();
  await expect(page.locator("#reused-note")).toHaveText("You already checked this exact text, so here is that result again. No new check was used.");

  reused = false;
  await page.locator("#essay").fill("Working from home has changed how our teams talk.");
  await page.locator("#submit").click();
  await expect(page.locator("#reused-note")).toBeHidden();
});

// ---- Check my plan, and the length line ----

const DRAFT =
  "Streaming is overtaking cinemas. The most convincing reason is that streaming is convenient, which means that you " +
  "do not need to leave your couch. Admittedly, cinemas offer an immersive experience, but pausing is unbeatable.";

const PLAN_CHECK = {
  words: 34,
  reused: false,
  steps: [
    { id: "point", title: "Make your point", status: "done", quote: "Streaming is overtaking cinemas.", note: "Your first sentence takes a clear side." },
    { id: "reason1", title: "Give your first reason and explain it", status: "thin", quote: "streaming is convenient", note: "Say what convenience changes for people who choose a film." },
    { id: "reason2", title: "Give a second, different reason", status: "missing", quote: "", note: "Add a second reason, for example the price." },
    { id: "example", title: "Make it concrete", status: "missing", quote: "", note: "Add one real example: a named service or a number." },
    { id: "other_side", title: "Answer the other side", status: "thin", quote: "Admittedly, cinemas offer an immersive experience", note: "Say why pausing matters more than the big screen." },
    { id: "close", title: "Round it off", status: "missing", quote: "", note: "End with what follows for cinemas." },
  ],
};

test("the length line: under 150 words it says how long a developed paragraph is", async ({ page }) => {
  await setUp(page);
  await page.goto("/write.html");
  await expect(page.locator("#length-note")).toBeHidden();
  await page.locator("#essay").fill(DRAFT);
  await expect(page.locator("#length-note")).toHaveText("A developed C1 paragraph needs 150-220 words.");
  await page.locator("#essay").fill("word ".repeat(160));
  await expect(page.locator("#length-note")).toBeHidden();
});

test("the word count and the length line follow text the browser puts back (back button)", async ({ page }) => {
  await setUp(page);
  await page.goto("/write.html");
  // Text in the box with no "input" event and no saved draft, like the browser's own restore.
  await page.evaluate(() => {
    localStorage.clear();
    document.getElementById("essay").value = "word ".repeat(40);
  });
  await page.goto("/settings.html");
  await page.goBack();
  await expect(page.locator("#essay")).toHaveValue("word ".repeat(40));
  await expect(page.locator("#word-count")).toHaveText("40 words");
  await expect(page.locator("#length-note")).toHaveText("A developed C1 paragraph needs 150-220 words.");

  // 160 words: the count is right and the length line is gone.
  await page.evaluate(() => {
    document.getElementById("essay").value = "word ".repeat(160);
    window.dispatchEvent(new Event("pageshow"));
  });
  await expect(page.locator("#word-count")).toHaveText("160 words");
  await expect(page.locator("#length-note")).toBeHidden();
});

test("past writing: the word count and the length line match the opened text", async ({ page }) => {
  await setUp(page);
  const text = "word ".repeat(40).trim();
  await page.route("**/api/freewrite/history", (route) =>
    route.fulfill({ json: { checks: [{ id: 7, date: "2026-10-14T10:00:00Z", band: "low C1", words: 40, notes: 0, preview: "word word" }] } }));
  await page.route("**/api/freewrite/history/7", (route) =>
    route.fulfill({ json: { id: 7, date: "2026-10-14T10:00:00Z", band: "low C1", text, result: { band: "low C1", band_evidence: "", issues: [], strengths: [], mistakes: [], phrase_uses: [] } } }));
  await page.goto("/write.html");
  await page.locator("#history-open").click();
  await page.locator("#history-list .history-row").first().click();
  await expect(page.locator("#essay")).toHaveValue(text);
  await expect(page.locator("#word-count")).toHaveText("40 words");
  await expect(page.locator("#length-note")).toHaveText("A developed C1 paragraph needs 150-220 words.");
});

test("check my plan: each step done, too thin or missing, with my words and what to add", async ({ page }) => {
  await setUp(page);
  const sent = [];
  await page.route("**/api/freewrite/plan-check", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ json: PLAN_CHECK });
  });
  await page.goto("/write.html");

  // Too short: a hint, no call.
  await page.locator("#essay").fill("Streaming is great.");
  await page.getByRole("button", { name: "Check my plan" }).click();
  await expect(page.locator("#message")).toHaveText("Write a few sentences first (at least 30 words), then check your plan.");
  expect(sent).toHaveLength(0);

  await page.locator("#essay").fill(DRAFT);
  await page.getByRole("button", { name: "Check my plan" }).click();
  const card = page.locator("#plan-result");
  await expect(card).toBeVisible();
  await expect(card).toBeFocused();
  expect(sent).toEqual([{ text: DRAFT }]);
  await expect(page.locator("#plan-lead")).toHaveText("1 of 6 steps are there. Add what is missing or too thin, then check your plan again.");
  const rows = page.locator("#plan-steps li");
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(0).locator(".need")).toHaveText("Done");
  await expect(rows.nth(1).locator(".need")).toHaveText("Too thin");
  await expect(rows.nth(1)).toContainText("Your words: streaming is convenient");
  await expect(rows.nth(3).locator(".need")).toHaveText("Missing");
  await expect(rows.nth(3).locator(".note-quote")).toHaveCount(0);
  await expect(rows.nth(3)).toContainText("Add one real example: a named service or a number.");
  await expect(page.locator("#plan-reused")).toBeHidden();
  await expect(page.getByRole("button", { name: "Check my plan" })).toBeEnabled();
  await expectNoSideScroll(page);
});

test("after a check the side panel scrolls by itself so the band is at its top, even below a plan check", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) < 1200, "stacked layouts scroll the page to the band strip instead");
  await setUp(page);
  await page.route("**/api/freewrite/plan-check", (route) => route.fulfill({ json: PLAN_CHECK }));
  await page.route("**/api/analyze", (route) => route.fulfill({ json: ANALYSIS }));
  await page.goto("/write.html");
  await page.locator("#essay").fill(DRAFT);
  await page.getByRole("button", { name: "Check my plan" }).click();
  await expect(page.locator("#plan-result")).toBeVisible();

  await page.locator("#submit").click();
  await expect(page.locator("#band")).toHaveText("solid B2");
  // The plan check is above the band in the panel; the panel must have scrolled past it, so
  // the band is inside the panel's visible part and the panel itself did not move on the page.
  await expect.poll(() => page.locator(".write-side").evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  await expect.poll(async () => {
    const side = await page.locator(".write-side").boundingBox();
    const band = await page.locator("#band").boundingBox();
    return band.y >= side.y && band.y + band.height <= side.y + side.height;
  }).toBe(true);
  await expect(page.locator("#band")).toBeInViewport();
});

test("check my plan: a failed call is one calm line and the writing stays", async ({ page }) => {
  await setUp(page);
  await page.route("**/api/freewrite/plan-check", (route) => route.fulfill({ status: 502, json: { error: "The plan check did not work this time. Try again." } }));
  await page.goto("/write.html");
  await page.locator("#essay").fill(DRAFT);
  await page.getByRole("button", { name: "Check my plan" }).click();
  await expect(page.locator("#message")).toHaveText("The plan check did not finish. Wait a moment, then press Check my plan again. Your writing is still here.");
  await expect(page.locator("#plan-result")).toBeHidden();
  await expect(page.locator("#essay")).toHaveValue(DRAFT);
});

// ---- "Ask yourself:" under a note, under the target feedback and under a plan step ----

const IDEA_ANALYSIS = {
  band: "solid B1",
  band_evidence: "Short, accurate sentences, but one reason repeated.",
  target_feedback: "To move toward B2, give a reason after 'but this is not always true'.",
  target_questions: ["Why is it not always true?", "Which lanes are really safe?"],
  strengths: ["'Some people think' gives the other side."],
  issues: [
    {
      pattern: "other", quote: "but this is not always true", sentence: "Some people think that lanes are dangerous, but this is not always true.",
      explanation: "A reader still wonders why the danger is not real.", questions: ["What makes a lane safe?", "Who has already tried it?"],
    },
    { pattern: "discuss_about", quote: "discuss about it", explanation: "Discuss needs no about.", questions: [], sentence: "We discuss about it every day." },
  ],
  mistakes: [],
};
const IDEA_TEXT = "Some people think that lanes are dangerous, but this is not always true. We discuss about it every day.";

test("an idea note shows 'Ask yourself:' and no guided fix; a word note does not; the target feedback has its own questions", async ({ page }, info) => {
  await checkWriting(page, IDEA_ANALYSIS, IDEA_TEXT);
  const notes = page.locator("#issues > li");
  await expect(notes).toHaveCount(2);
  // The idea note (text order: the idea note comes first) has the questions, open at once.
  await expect(notes.nth(0).locator(".note-title")).toContainText("An idea to develop");
  await expect(notes.nth(0).locator(".ask b")).toHaveText("Ask yourself:");
  await expect(notes.nth(0).locator(".ask li")).toHaveText(["What makes a lane safe?", "Who has already tried it?"]);
  await expect(notes.nth(0).locator(".guided-fix")).toHaveCount(0); // the guided fix is about wrong words
  // The word note has no questions and keeps its guided fix and its lesson title.
  await expect(notes.nth(1).locator(".ask")).toHaveCount(0);
  await expect(notes.nth(1).locator(".guided-fix")).toHaveCount(1);
  await expect(notes.nth(1)).toContainText('Discuss (no "about")');

  // The target feedback: its questions are under it, and the fold "Why this band" opens by itself.
  await expect(page.locator("#why-band")).toHaveAttribute("open", "");
  await expect(page.locator("#target-questions .ask b")).toHaveText("Ask yourself:");
  await expect(page.locator("#target-questions .ask li")).toHaveText(["Why is it not always true?", "Which lanes are really safe?"]);

  // On the blue band card the panel is a white slip, so it can be read; it also reads in dark mode.
  const slip = await page.locator("#target-questions .ask").evaluate((el) => getComputedStyle(el).backgroundColor);
  const band = await page.locator(".band-box").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(slip).not.toBe(band);
  await expectNoSideScroll(page);
  const project = info.project.name;
  await page.screenshot({ path: "e2e-output/free-write-ask-yourself-light-" + project + ".png", fullPage: true, animations: "disabled" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(notes.nth(0).locator(".ask")).toBeVisible();
  await page.screenshot({ path: "e2e-output/free-write-ask-yourself-dark-" + project + ".png", fullPage: true, animations: "disabled" });
});

test("an older saved check without questions shows plain notes and no 'Ask yourself:'", async ({ page }) => {
  const old = { ...IDEA_ANALYSIS, target_questions: undefined, issues: IDEA_ANALYSIS.issues.map(({ questions, ...rest }) => rest) };
  await checkWriting(page, old, IDEA_TEXT);
  await expect(page.locator("#issues > li")).toHaveCount(2);
  await expect(page.locator(".ask")).toHaveCount(0);
  await expect(page.locator("#issues > li").first().locator(".note-title")).not.toContainText("An idea to develop");
  await expect(page.locator("#why-band")).not.toHaveAttribute("open", "");
});

test("check my plan: a thin or missing step shows 'Ask yourself:'; a done step and an older saved plan check do not", async ({ page }) => {
  await setUp(page);
  const withQuestions = {
    ...PLAN_CHECK,
    steps: PLAN_CHECK.steps.map((step) => ({
      ...step,
      questions: step.status === "done" ? [] : step.id === "example" ? ["Which service or film shows this?", "What number would show it?"] : ["Why does that matter to people?"],
    })),
  };
  let answer = withQuestions;
  await page.route("**/api/freewrite/plan-check", (route) => route.fulfill({ json: answer }));
  await page.goto("/write.html");
  await page.locator("#essay").fill(DRAFT);
  await page.getByRole("button", { name: "Check my plan" }).click();
  const rows = page.locator("#plan-steps > li");
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(0).locator(".ask")).toHaveCount(0); // done
  await expect(rows.nth(1).locator(".ask b")).toHaveText("Ask yourself:");
  await expect(rows.nth(3).locator(".ask li")).toHaveText(["Which service or film shows this?", "What number would show it?"]);
  await expect(page.locator("#plan-steps .ask")).toHaveCount(5);
  // The questions come after the note, inside the step.
  const order = await rows.nth(3).evaluate((li) => [...li.children].map((child) => child.className.split(" ")[0]));
  expect(order.indexOf("plan-note")).toBeLessThan(order.indexOf("ask"));
  await expectNoSideScroll(page);

  // A plan check saved before (no questions) still shows.
  answer = PLAN_CHECK;
  await page.locator("#essay").fill(DRAFT + " Streaming also costs less than a ticket.");
  await page.getByRole("button", { name: "Check my plan" }).click();
  await expect(page.locator("#plan-steps > li")).toHaveCount(6);
  await expect(page.locator("#plan-steps .ask")).toHaveCount(0);
});

// ---- The Practice offer under a note about an idea (the same thinking move was thin in my last two checks) ----

// The check's answer when the server found the same move on this check and the previous one: the note about the
// idea is issue 0, and the server names the saved check the practice is made from.
const OFFER_ANALYSIS = {
  ...IDEA_ANALYSIS,
  issues: IDEA_ANALYSIS.issues.map((issue, i) => (i === 0 ? { ...issue, move: "so_what", fault: "restates_point" } : issue)),
  checkId: 41,
  practice: [{ move: "so_what", title: "Say what your example proves", issueIndex: 0 }],
};

test("the note about an idea offers Practice: a quiet line, the button, and the draft is kept for the way back", async ({ page }, info) => {
  const sent = [];
  await page.route("**/api/freewrite/practice", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ json: { setId: 77, move: "so_what", status: "started", from: { freeWrite: true } } });
  });
  await page.route("**/practice.html**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Practice</title><p>Practice page</p>" }));
  await checkWriting(page, OFFER_ANALYSIS, IDEA_TEXT);

  const offer = page.locator("#note-1 .pr-today");
  await expect(offer).toHaveCount(1);
  await expect(offer.locator(".pr-today-line")).toHaveText("Stuck on this? Practise it for 5 minutes.");
  await expect(offer.getByRole("button", { name: "Practise it now (5 min)" })).toBeVisible();
  // Under the questions, before the votes; only on the idea note.
  const order = await page.locator("#note-1 .note-body").evaluate((body) => [...body.children].map((child) => child.className.split(" ")[0]));
  expect(order.indexOf("ask")).toBeLessThan(order.indexOf("pr-today"));
  await expect(page.locator("#note-2 .pr-today")).toHaveCount(0);
  await expect(page.locator(".pr-today")).toHaveCount(1);
  await expectNoSideScroll(page);
  // A hairline above, a quiet button, like the offer in Today's "What to fix" list.
  const style = await offer.evaluate((el) => ({ display: getComputedStyle(el).display, borderTop: getComputedStyle(el).borderTopWidth }));
  expect(style).toEqual({ display: "flex", borderTop: "1px" });
  const project = info.project.name;
  await page.screenshot({ path: "e2e-output/free-write-practice-offer-light-" + project + ".png", fullPage: true, animations: "disabled" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(offer).toBeVisible();
  await page.screenshot({ path: "e2e-output/free-write-practice-offer-dark-" + project + ".png", fullPage: true, animations: "disabled" });
  await page.emulateMedia({ colorScheme: "light" });
  if ((page.viewportSize()?.width ?? 1280) <= 560) {
    const [box, button] = await Promise.all([offer.boundingBox(), offer.locator(".btn").boundingBox()]);
    expect(button.width).toBeGreaterThan(box.width - 4); // full width on a phone
  }

  // The button asks the server for the practice of this move and this check, then opens the Practice page.
  await page.locator("#essay").fill(IDEA_TEXT + " I changed one word here.");
  await offer.getByRole("button").click();
  await page.waitForURL("**/practice.html?set=77");
  expect(sent).toEqual([{ move: "so_what", checkId: 41 }]);

  // The writing box was saved first, so it is back when I return.
  await page.goBack();
  await expect(page.locator("#essay")).toHaveValue(IDEA_TEXT + " I changed one word here.");
});

test("while the practice is made the button waits; a refusal gives the button back with the reason, and the writing stays", async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await page.route("**/api/freewrite/practice", async (route) => {
    await gate;
    await route.fulfill({ status: 409, json: { error: "Practice is offered when the same kind of idea note shows in two checks in a row." } });
  });
  await checkWriting(page, OFFER_ANALYSIS, IDEA_TEXT);
  const offer = page.locator("#note-1 .pr-today");
  await offer.getByRole("button").click();
  await expect(offer.getByRole("button")).toBeDisabled();
  await expect(offer.locator(".pr-today-status")).toHaveText("Making your practice… this usually takes 15 to 30 seconds.");
  await expect(offer.locator(".pr-today-status")).toHaveAttribute("role", "status");
  release();
  await expect(offer.locator(".pr-today-status")).toHaveText("Practice is offered when the same kind of idea note shows in two checks in a row.");
  await expect(offer.getByRole("button")).toBeEnabled();
  await expect(page.locator("#essay")).toHaveValue(IDEA_TEXT);
  await expectNoSideScroll(page);
});

test("no offer when the server named none, when the offer is for a note that is not about an idea, or for a result without a check id", async ({ page }) => {
  await checkWriting(page, IDEA_ANALYSIS, IDEA_TEXT);
  await expect(page.locator(".pr-today")).toHaveCount(0); // a plain check: no practice field

  await page.unroute("**/api/analyze");
  await page.route("**/api/analyze", (route) => route.fulfill({ json: { ...OFFER_ANALYSIS, practice: [{ move: "so_what", title: "x", issueIndex: 1 }] } }));
  await page.locator("#essay").fill(IDEA_TEXT + " One more sentence here.");
  await page.locator("#submit").click();
  await expect(page.locator("#issues > li")).toHaveCount(2);
  await expect(page.locator(".pr-today")).toHaveCount(0); // issue 1 is the word note

  await page.unroute("**/api/analyze");
  await page.route("**/api/analyze", (route) => route.fulfill({ json: { ...OFFER_ANALYSIS, checkId: undefined } }));
  await page.locator("#essay").fill(IDEA_TEXT + " Yet another sentence here.");
  await page.locator("#submit").click();
  await expect(page.locator("#issues > li")).toHaveCount(2);
  await expect(page.locator(".pr-today")).toHaveCount(0);
});

test("the offer follows its note when the notes are put in text order", async ({ page }) => {
  // The AI lists the word note first and the idea note second; the page orders notes by place in the text, so the
  // offer is for the note whose issue index the server named (1), wherever that note ends up.
  const swapped = { ...OFFER_ANALYSIS, issues: [...OFFER_ANALYSIS.issues].reverse(), practice: [{ move: "so_what", title: "x", issueIndex: 1 }] };
  await checkWriting(page, swapped, IDEA_TEXT);
  const note = page.locator("#issues > li", { has: page.locator(".pr-today") });
  await expect(note).toHaveCount(1);
  await expect(note.locator(".note-title")).toContainText("An idea to develop");
});
