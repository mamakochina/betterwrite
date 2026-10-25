// Browser tests for the placement check (build step 9, new page 2026-10-25: design/placement-sketch.html), at phone
// (360px) and desktop (1280px) width. The page is one screen at a time: welcome, choose a question, write, checking,
// your start. Every placement answer is faked in the browser, so the tests never call the AI and never change the
// placement on the shared test server.
const { test, expect } = require("@playwright/test");

const TOPICS = [
  "Should young people take a gap year before they start university or work?",
  "How has technology changed the way families spend time together?",
  "Should a town try to attract big companies or support its small local businesses?",
];
const TASK = "Write one paragraph (150-220 words) that answers this question: {topic} Give your view and support it.";

// The C1 ladder as the server sends it (GET /api/placement `ladder`): 21 skills in 5 stages.
const STAGES = [
  ["Sentence", ["c1-noun-phrase", "c1-hedging", "c1-concession", "c1-participle", "c1-collocation", "c1-emphasis"]],
  ["Linked sentences", ["c1-summary-nouns", "c1-cause-chain", "c1-example-comment", "c1-contrast-linkers", "c1-punctuation"]],
  ["Short paragraph", ["c1-controlling-idea", "c1-counterargument", "c1-problem-solution", "c1-abstract-idea"]],
  ["Full paragraph", ["c1-developed-argument", "c1-formal-register", "c1-weigh-and-judge"]],
  ["Short essay", ["c1-essay-introduction", "c1-essay-paragraphing", "c1-essay-conclusion"]],
];
const ladderOf = (stages) =>
  stages.map(([name, ids], i) => ({ stage: i + 1, name, skills: ids.map((id) => ({ id, title: id === "c1-noun-phrase" ? "Turn an action into one idea" : "Skill " + id })) }));
const LADDER = ladderOf(STAGES);
const OPEN = { level: "C1", status: "open", topics: TOPICS, task: TASK, words: [150, 220], ladder: LADDER };

// B2: 19 skills (6, 4, 3, 3, 3), its own stage skills, ids and word limits.
const B2_TOPICS = ["Is it better to live in a city or in a village?", "Should schools give homework?", "Are online friends real friends?"];
const B2_STAGES = [
  ["Sentence", ["b2-s1-1", "b2-s1-2", "b2-s1-3", "b2-s1-4", "b2-s1-5", "b2-s1-6"]],
  ["Linked sentences", ["b2-s2-1", "b2-s2-2", "b2-s2-3", "b2-s2-4"]],
  ["Short paragraph", ["b2-s3-1", "b2-s3-2", "b2-s3-3"]],
  ["Full paragraph", ["b2-s4-1", "b2-s4-2", "b2-s4-3"]],
  ["Short essay", ["b2-s5-1", "b2-s5-2", "b2-s5-3"]],
];
const B2_OPEN = {
  level: "B2",
  status: "open",
  topics: B2_TOPICS,
  task: "Write one paragraph (110-170 words) that answers this question: {topic} Give your view and support it.",
  words: [110, 170],
  ladder: ladderOf(B2_STAGES),
};

// About 181 words on the second question, with the quotes used below.
const TEXT =
  "The arrival of smartphones has quietly changed the way many families spend their evenings together. " +
  "Twenty years ago, a family would typically gather in front of one television and watch the same programme, " +
  "which, although passive, at least gave them something to talk about afterwards. " +
  "Nowadays, it is arguably more common for each person to sit with their own screen, following a different story in a different world. " +
  "Admittedly, technology has also brought distant relatives closer: grandparents who live abroad can now see their grandchildren every week on a video call, " +
  "something that was unthinkable a generation ago. " +
  "Even so, I would argue that the overall effect on everyday family life has been negative, " +
  "because shared attention is what turns time spent in the same room into time spent together. " +
  "Having noticed this in my own home, my parents introduced a simple rule: no phones at dinner. " +
  "This small change has, to some extent, brought back the conversations we used to have, " +
  "which suggests that the problem lies not in the devices themselves but in how we choose to use them.";

// n separate words ("word word ...").
const words = (n) => Array.from({ length: n }, () => "word").join(" ");

const DONE = {
  ...OPEN,
  status: "done",
  topic: TOPICS[1],
  band: "solid B2",
  bandReason: "Your paragraph argues one clear view with good linking, but some sentences are long and loose.",
  summary: "You already hedge and concede well. Packing ideas into noun phrases is the next step.",
  shown: [
    { id: "c1-hedging", title: "Make a careful claim (hedging)", evidence: "it is arguably more common", reason: "You make a careful claim instead of a fact." },
    { id: "c1-concession", title: "Admit a point, then make yours (concession)", evidence: "Admittedly, technology has also brought distant relatives closer", reason: "You admit the other side, then answer it." },
    { id: "c1-participle", title: "Start with an -ing or -ed phrase", evidence: "Having noticed this in my own home", reason: "You open with a participle clause that links two actions." },
  ],
  notShown: [
    { id: "c1-noun-phrase", title: "Turn an action into one idea" },
    { id: "c1-collocation", title: "Exact words and natural word pairs" },
    { id: "c1-emphasis", title: "Make the key idea stand out" },
    { id: "c1-summary-nouns", title: "Link back with this + a noun" },
    { id: "c1-cause-chain", title: "Explain a chain of causes and effects" },
    { id: "c1-example-comment", title: "Give an example, then comment on it" },
    { id: "c1-contrast-linkers", title: "Contrast ideas across sentences" },
    { id: "c1-controlling-idea", title: "Open a paragraph with a clear point" },
    { id: "c1-counterargument", title: "Present the other side fairly, then answer it" },
    { id: "c1-problem-solution", title: "Problem, cause and solution" },
  ],
  start: { id: "c1-noun-phrase", title: "Turn an action into one idea" },
};

const WORD_NOTE = { count: 230, min: 150, max: 220, note: "Your paragraph has 230 words. Aim for 150 to 220 next time." };
const NO_SKILL_NOTE = "The paragraph did not clearly show a C1 skill yet, so you start at the beginning of the ladder.";

// The setup is done (a profile exists). GET /api/placement answers "start"; a check answers "answer" (an object, or a
// function that returns the route answer, also an async one, for an error or a wait). "sent" keeps what the page posted.
async function setUp(page, start = OPEN, answer = { ...DONE, wordNote: null }) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: start.level || "C1", goal: "General" } } }));
  await page.route("**/api/placement", (route) => route.fulfill({ json: start }));
  const sent = { checks: [], skips: [] };
  await page.route("**/api/placement/check", async (route) => {
    sent.checks.push(route.request().postDataJSON());
    await route.fulfill(typeof answer === "function" ? await answer() : { json: answer });
  });
  await page.route("**/api/placement/skip", async (route) => {
    sent.skips.push(route.request().postDataJSON());
    await route.fulfill({ json: { ...OPEN, status: "skipped" } });
  });
  return sent;
}

// A check that answers only when the test says so, so a screen of the wait can be looked at.
function gate() {
  let open;
  const opened = new Promise((resolve) => (open = resolve));
  return { opened, open };
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

// Welcome -> choose -> write, with the first question (or the one given).
async function toWrite(page, topic) {
  await page.getByRole("button", { name: /begin/ }).click();
  if (topic) await page.getByLabel(topic).check();
  await page.getByRole("button", { name: "Write about this question" }).click();
  await expect(page.locator("#screen-write")).toBeVisible();
}

const draftSaved = (page) =>
  page.evaluate(() => {
    const raw = localStorage.getItem("betterwrite-placement-draft");
    return raw === null ? null : JSON.parse(raw);
  });

// ---- A: welcome ----

test("welcome: what is about to happen, the ladder lights up and the pin drops, no nav", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await expect(page.locator("#screen-welcome")).toBeVisible();
  await expect(page.locator("#welcome-title")).toHaveText(/Let.s find where you start/);
  await expect(page.locator("#screen-welcome .pl-lead")).toContainText("the C1 skills you already use");
  // Part of the first launch: no nav yet.
  await expect(page.locator(".nav")).toHaveCount(0);

  const facts = page.locator(".pl-facts li");
  await expect(facts).toHaveCount(3);
  await expect(facts.nth(0)).toContainText("About 5 minutes.");
  await expect(page.locator("#fact-words")).toHaveText("One paragraph, 150 to 220 words.");
  await expect(facts.nth(1)).toContainText("Not a test.");
  await expect(facts.nth(2)).toContainText("Nothing is lost.");
  await expect(page.locator("#screen-welcome [data-skip]")).toHaveText("Skip: start at skill 1");

  // The demo ladder: one tick per skill, stage names, some skills light up, then the pin drops on the first one left.
  await expect(page.locator("#demo-bar .tick")).toHaveCount(21);
  await expect(page.locator("#demo-bar .st-name")).toHaveText(["Sentence", "Linked sentences", "Short paragraph", "Full paragraph", "Short essay"]);
  await expect(page.locator("#demo-caption")).toHaveText("21 skills in 5 stages. The ones you already show turn green.");
  await expect(page.locator("#demo-pin")).toHaveClass(/on/);
  await expect(page.locator("#demo-pin")).toHaveText("You start here");
  await expect(page.locator("#demo-bar .tick.done")).toHaveCount(6);
  await expect(page.locator("#demo-bar .tick.now")).toHaveCount(1);
  // Only the welcome screen shows, and the steps bar waits for the next screen.
  await expect(page.locator("#screen-choose")).toBeHidden();
  await expect(page.locator("#steps")).toBeHidden();
  await expect(page.locator("#placement-result")).toBeEmpty();
  await expectNoSideScroll(page);
});

test("welcome on the B2 ladder: 19 skills and its own word range, named B2", async ({ page }) => {
  await setUp(page, B2_OPEN);
  await page.goto("/placement.html");
  await expect(page.locator("#demo-bar .tick")).toHaveCount(19);
  await expect(page.locator("#demo-caption")).toHaveText("19 skills in 5 stages. The ones you already show turn green.");
  await expect(page.locator("#fact-words")).toHaveText("One paragraph, 110 to 170 words.");
  await expect(page.locator("#screen-welcome .pl-lead")).toContainText("the B2 skills you already use");
  await expect(page.locator("#screen-welcome .pl-lead")).not.toContainText("C1");
  await expect(page.locator("#demo-pin")).toHaveClass(/on/);
  await expect(page.locator("#demo-bar .tick.done")).toHaveCount(6);
  await expectNoSideScroll(page);
});

test("welcome with reduced motion: the ladder and the pin are there at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setUp(page);
  await page.goto("/placement.html");
  await expect(page.locator("#demo-pin")).toHaveClass(/on/);
  await expect(page.locator("#demo-bar .tick.done")).toHaveCount(6);
});

// ---- B: choose ----

test("choose: three cards, the first one chosen, and the question follows the chosen card", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await page.getByRole("button", { name: /begin/ }).click();
  await expect(page.locator("#screen-choose")).toBeVisible();
  await expect(page.locator("#screen-welcome")).toBeHidden();
  await expect(page.locator("#choose-title")).toBeFocused();
  // The steps bar: Choose is the one I am on.
  await expect(page.locator("#steps")).toBeVisible();
  await expect(page.locator("#step-choose")).toHaveClass("now");
  await expect(page.locator("#step-choose")).toHaveAttribute("aria-current", "step");
  await expect(page.locator("#step-write")).not.toHaveClass(/now|done/);

  const radios = page.locator('#questions input[name="topic"]');
  await expect(radios).toHaveCount(3);
  await expect(page.locator("#questions label")).toHaveText(TOPICS.map((topic, i) => String(i + 1) + topic));
  await expect(radios.nth(0)).toBeChecked();
  await expect(page.locator("#screen-choose [data-skip]")).toHaveText("Skip: start at skill 1");

  await page.getByLabel(TOPICS[2]).check();
  await expect(radios.nth(2)).toBeChecked();
  await expect(radios.nth(0)).not.toBeChecked();
  await page.getByRole("button", { name: "Write about this question" }).click();
  await expect(page.locator("#screen-write")).toBeVisible();
  await expect(page.locator("#task em")).toHaveText(TOPICS[2]);
  await expect(page.locator("#step-choose")).toHaveClass("done");
  await expect(page.locator("#step-write")).toHaveClass("now");
  await expectNoSideScroll(page);
});

test("choose with the keyboard: the arrow keys move the choice", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await page.getByRole("button", { name: /begin/ }).click();
  await page.locator('#questions input[name="topic"]').nth(0).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('#questions input[name="topic"]').nth(1)).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('#questions input[name="topic"]').nth(2)).toBeChecked();
});

// ---- C and D: write ----

test("write: the question strip, the length meter and the coach line follow what I type", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page, TOPICS[1]);

  await expect(page.locator("#write-title")).toHaveText("Write your paragraph");
  await expect(page.locator("#task em")).toHaveText(TOPICS[1]);
  await expect(page.locator("#task")).toHaveText(TOPICS[1]);
  await expect(page.locator("#task-sub")).toHaveText("One paragraph, 150 to 220 words. Give your view and support it.");
  await expect(page.locator("#screen-write .pl-task-top")).toContainText("Your question");
  await expect(page.locator("#draft")).toBeFocused();
  await expect(page.locator("#draft")).toHaveAttribute("placeholder", "Start anywhere. Your first sentence can be rough.");
  await expect(page.locator("#screen-write [data-skip]")).toHaveText("Skip: start at skill 1");
  await expect(page.locator("#check")).toHaveText("Check my paragraph");

  // 0 words
  await expect(page.locator("#count")).toHaveText("0 words");
  await expect(page.locator("#meter-aim")).toHaveText("150 more to reach 150");
  await expect(page.locator("#coach")).toHaveText("Start anywhere. Your first sentence can be rough: you can change it later.");
  await expect(page.locator("#meter-fill")).toHaveAttribute("style", /width: 0%/);
  await expect(page.locator("#meter-zone")).toHaveAttribute("style", /left: 57\.6.*width: 26\.9/);
  await expect(page.locator("#meter")).not.toHaveClass(/good|long/);

  // short: a first thought, then a real try
  await page.locator("#draft").fill(words(10));
  await expect(page.locator("#count")).toHaveText("10 words");
  await expect(page.locator("#meter-aim")).toHaveText("140 more to reach 150");
  await expect(page.locator("#coach")).toHaveText("Good start. Keep going: say what you think, and why.");
  await page.locator("#draft").fill(words(60));
  await expect(page.locator("#coach")).toHaveText("Nice. Add a reason, or an example someone could picture.");
  await page.locator("#draft").fill(words(120));
  await expect(page.locator("#count")).toHaveText("120 words");
  await expect(page.locator("#coach")).toHaveText("Nearly a full paragraph. One more idea, then you can check.");
  await expect(page.locator("#meter")).not.toHaveClass(/good|long/);

  // in the zone: green, and the coach says the paragraph is full
  await page.locator("#draft").fill(TEXT);
  await expect(page.locator("#count")).toHaveText("181 words");
  await expect(page.locator("#meter-aim")).toHaveText("right in the zone");
  await expect(page.locator("#meter")).toHaveClass(/good/);
  await expect(page.locator("#meter-fill")).toHaveAttribute("style", /width: 69\.6/);
  await expect(page.locator("#coach")).toHaveText("That is a full paragraph. Read it once, then check it.");
  await expect(page.locator("#coach")).toHaveClass(/good/);

  // long: orange, and a calm line (never a block)
  await page.locator("#draft").fill(words(250));
  await expect(page.locator("#count")).toHaveText("250 words");
  await expect(page.locator("#meter-aim")).toHaveText("aim for 150 to 220");
  await expect(page.locator("#meter")).toHaveClass(/long/);
  await expect(page.locator("#coach")).toHaveText("A little long. That is fine, or cut the sentence you like least.");
  await expect(page.locator("#coach")).not.toHaveClass(/good/);
  await expect(page.locator("#check")).toBeEnabled();
  await expectNoSideScroll(page);
});

test("write on the B2 ladder: the meter uses 110 to 170", async ({ page }) => {
  await setUp(page, B2_OPEN);
  await page.goto("/placement.html");
  await toWrite(page);
  await expect(page.locator("#task-sub")).toHaveText("One paragraph, 110 to 170 words. Give your view and support it.");
  await expect(page.locator("#meter-aim")).toHaveText("110 more to reach 110");
  await expect(page.locator("#meter-zone")).toHaveAttribute("style", /left: 54\.7.*width: 29\.8/);
  await page.locator("#draft").fill(words(120));
  await expect(page.locator("#meter-aim")).toHaveText("right in the zone");
  await expect(page.locator("#coach")).toHaveClass(/good/);
  await page.locator("#draft").fill(words(180));
  await expect(page.locator("#meter-aim")).toHaveText("aim for 110 to 170");
  await expect(page.locator("#meter")).toHaveClass(/long/);
});

test("write: 'Need a way in?' opens, and each opener goes in at the caret with one space", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page);
  const draft = page.locator("#draft");
  const help = page.locator(".pl-help");
  await expect(help).not.toHaveAttribute("open", "");
  await expect(page.getByRole("button", { name: "However," })).toBeHidden();
  await help.locator("summary").click();
  await expect(help.locator("li")).toHaveText(["Say what you think.", "Give a reason.", "Add an example someone could picture."]);
  await expect(help.locator(".pl-chip")).toHaveText(["In my view,", "One reason is that", "For example,", "However,"]);

  // an empty box: no leading space, the caret goes after the opener, and the count follows
  await page.getByRole("button", { name: "In my view," }).click();
  await expect(draft).toHaveValue("In my view, ");
  await expect(page.locator("#count")).toHaveText("3 words");
  await expect(draft).toBeFocused();
  expect(await draft.evaluate((box) => [box.selectionStart, box.selectionEnd])).toEqual([12, 12]);

  // after a letter: one space is added; after a space: none
  await draft.fill("I like it");
  await page.getByRole("button", { name: "However," }).click();
  await expect(draft).toHaveValue("I like it However, ");
  await page.getByRole("button", { name: "One reason is that" }).click();
  await expect(draft).toHaveValue("I like it However, One reason is that ");

  // in the middle: at the caret
  await draft.fill("First idea.\nSecond idea.");
  await draft.evaluate((box) => box.setSelectionRange(11, 11));
  await page.getByRole("button", { name: "For example," }).click();
  await expect(draft).toHaveValue("First idea. For example, \nSecond idea.");
  expect(await draft.evaluate((box) => box.selectionStart)).toBe("First idea. For example, ".length);
});

test("write: Change question goes back to the three cards and keeps the paragraph", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page, TOPICS[1]);
  await page.locator("#draft").fill("My first lines.");
  await page.getByRole("button", { name: "Change question" }).click();
  await expect(page.locator("#screen-choose")).toBeVisible();
  await expect(page.locator("#screen-write")).toBeHidden();
  await expect(page.locator("#step-choose")).toHaveClass("now");
  await expect(page.locator('#questions input[name="topic"]').nth(1)).toBeChecked();
  await page.getByLabel(TOPICS[0]).check();
  await page.getByRole("button", { name: "Write about this question" }).click();
  await expect(page.locator("#task em")).toHaveText(TOPICS[0]);
  await expect(page.locator("#draft")).toHaveValue("My first lines.");
});

test("write: the question strip and the Check button stay on the screen while the page scrolls", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#draft").fill(TEXT);
  const height = page.viewportSize().height;
  const scrollable = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(scrollable).toBeGreaterThan(160); // the page really scrolls here, past the place where the strip starts
  const checkBottom = async () => (await page.locator("#check").boundingBox()).y + (await page.locator("#check").boundingBox()).height;
  expect(await checkBottom()).toBeLessThanOrEqual(height + 1);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect((await page.locator("#screen-write .pl-task").boundingBox()).y).toBeGreaterThanOrEqual(-1);
  expect((await page.locator("#screen-write .pl-task").boundingBox()).y).toBeLessThanOrEqual(1);
  expect(await checkBottom()).toBeLessThanOrEqual(height + 1);
  await expectNoSideScroll(page);
});

test("empty writing is not sent, and the box asks for a paragraph", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page);
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  await expect(page.locator("#message")).toHaveText("Write your paragraph first.");
  await page.locator("#draft").fill("   \n  ");
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  await expect(page.locator("#message")).toHaveText("Write your paragraph first.");
  await expect(page.locator("#screen-write")).toBeVisible();
  await expect(page.locator("#draft")).toBeFocused();
  // the message sits in the bar above the Check button, so it is on the screen even at the top of the page
  await expect(page.locator("#message")).toBeInViewport();
  expect(sent.checks).toHaveLength(0);
  // typing takes the message away again
  await page.locator("#draft").fill("Now I write.");
  await expect(page.locator("#message")).toBeEmpty();
});

// ---- E and F: checking and your start ----

test("checking: the wait screen shows at least 1.6 s, then the result; the page sends exactly { topic, text }", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page, TOPICS[1]);
  await page.locator("#draft").fill(TEXT);
  const started = Date.now();
  await page.getByRole("button", { name: "Check my paragraph" }).click();

  // the server answers at once, and still the checking screen is on for a moment
  await expect(page.locator("#screen-wait")).toBeVisible();
  await expect(page.locator("#screen-write")).toBeHidden();
  await expect(page.locator("#wait-title")).toHaveText("Reading your paragraph");
  await expect(page.locator("#wait-steps li")).toHaveText(["Reading what you wrote", "Looking for the C1 skills you use", "Finding where you start"]);
  await expect(page.locator("#wait-steps li").nth(0)).toHaveClass("on");
  await expect(page.locator("#screen-wait .pl-lead")).toHaveText("This usually takes about 30 seconds. Your paragraph is safe.");
  await expect(page.locator("#step-start")).toHaveClass("now");
  await expect(page.locator("#step-write")).toHaveClass("done");
  await expect(page.locator("#announce")).toHaveText("Checking your paragraph. This usually takes about 30 seconds.");

  await expect(page.locator("#placement-result .pl-start")).toBeVisible();
  expect(Date.now() - started).toBeGreaterThanOrEqual(1500);
  await expect(page.locator("#screen-wait")).toBeHidden();
  expect(sent.checks).toEqual([{ topic: TOPICS[1], text: TEXT }]);
});

test("checking: the three steps tick over while the server works", async ({ page }) => {
  await page.clock.install();
  const hold = gate();
  await setUp(page, OPEN, async () => {
    await hold.opened;
    return { json: { ...DONE, wordNote: null } };
  });
  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  const steps = page.locator("#wait-steps li");
  await expect(page.locator("#screen-wait")).toBeVisible();
  await expect(steps).toHaveClass(["on", "", ""]);
  await page.clock.fastForward(7000);
  await expect(steps).toHaveClass(["done", "on", ""]);
  await page.clock.fastForward(10000);
  await expect(steps).toHaveClass(["done", "done", "on"]);
  hold.open();
  await page.clock.runFor(3000);
  await expect(page.locator("#placement-result .pl-start")).toBeVisible();
});

test("the result: the band, a count that goes up, the ladder lit, the proof folded in rows, and where I start", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page, TOPICS[1]);
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my paragraph" }).click();

  const result = page.locator("#placement-result");
  await expect(result.locator(".pl-start")).toBeVisible();
  await expect(page.locator("#screen-wait")).toBeHidden();
  await expect(page.locator("#step-start")).toHaveClass("now");
  await expect(page.locator("#step-write")).toHaveClass("done");
  // the keyboard starts at the top of the result
  await expect(result.locator(".pl-kicker")).toHaveText("Your starting point");
  await expect(result.locator(".pl-kicker")).toBeFocused();

  const band = result.locator(".pl-band");
  await expect(band.locator(".label")).toHaveText("Your starting band");
  await expect(band.locator(".pl-band-word")).toHaveText("solid B2");
  await expect(band).toContainText(DONE.bandReason);
  await expect(band.locator(".small")).toHaveText(DONE.summary);
  // No word note when the length was fine.
  await expect(result.locator(".quiet-note")).toHaveCount(0);

  // The count goes up to 3 with the ladder lighting up
  await expect(result.locator(".pl-count b")).toHaveText("3");
  await expect(result.locator(".pl-count span")).toHaveText("skills you already show");
  await expect(result.locator(".pl-after")).toHaveText("That's 3 lessons you can skip. Each one counts as one pass: it comes back once as a quick review on another day, instead of a full lesson.");
  await expect(result.locator(".bar .tick")).toHaveCount(21);
  await expect(result.locator(".bar .tick.done")).toHaveCount(3);
  const lit = await result.locator(".bar .tick.done").evaluateAll((ticks) => ticks.map((tick) => tick.dataset.skill));
  expect(lit).toEqual(["c1-hedging", "c1-concession", "c1-participle"]);
  await expect(result.locator(".pl-pin")).toHaveClass(/on/);
  await expect(result.locator(".pl-pin")).toHaveText("You start here");
  await expect(result.locator(".bar .tick.now")).toHaveAttribute("data-skill", "c1-noun-phrase");

  // The proof: one folded row per skill, the first open, with my words and the reason
  const rows = result.locator(".pl-ev");
  await expect(result.locator(".pl-evidence")).toHaveAttribute("aria-label", "Skills you already show (3)");
  await expect(rows.locator("summary")).toHaveText(DONE.shown.map((skill) => skill.title));
  await expect(rows.nth(0)).toHaveAttribute("open", "");
  await expect(rows.nth(1)).not.toHaveAttribute("open", "");
  await expect(rows.nth(0).locator(".yours")).toHaveText("In your text: " + DONE.shown[0].evidence);
  await expect(rows.nth(0).locator(".pl-ev-body")).toContainText(DONE.shown[0].reason);
  await expect(rows.nth(1).locator(".yours")).toBeHidden();
  await rows.nth(1).locator("summary").click();
  await expect(rows.nth(1).locator(".yours")).toHaveText("In your text: " + DONE.shown[1].evidence);

  // Where I start
  const start = result.locator(".pl-start");
  await expect(start.locator(".label")).toHaveText("You start at");
  await expect(start.locator("h2")).toHaveText("Turn an action into one idea");
  await expect(start.locator(".small")).toHaveText("10 skills of stages 1 to 3 to learn, then stages 4 and 5 (full paragraphs and essays) for everyone.");
  await expect(start.getByRole("link", { name: "Start with this skill" })).toHaveAttribute("href", "index.html");
  await expectNoSideScroll(page);
});

test("the pin stays over its skill when the window changes size", async ({ page }) => {
  await setUp(page, OPEN, { ...DONE, start: { id: "c1-cause-chain", title: "Explain a chain of causes and effects" }, wordNote: null });
  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  const result = page.locator("#placement-result");
  await expect(result.locator(".pl-pin")).toHaveClass(/on/);
  const centre = async (locator) => {
    const box = await locator.boundingBox();
    return box.x + box.width / 2;
  };
  for (const width of [900, 640, 400]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(async () => Math.abs((await centre(result.locator(".pl-pin"))) - (await centre(result.locator(".bar .tick.now"))))).toBeLessThanOrEqual(2);
  }
});

test("a word count outside the limits is only a quiet note", async ({ page }) => {
  await setUp(page, OPEN, { ...DONE, wordNote: WORD_NOTE });
  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  await expect(page.locator("#placement-result .quiet-note")).toHaveText(WORD_NOTE.note);
  await expect(page.locator("#placement-result .pl-band-word")).toHaveText("solid B2");
  await expectNoSideScroll(page);
});

test("no skill clearly shown: a quiet note, nothing lit, and I start at the beginning", async ({ page }) => {
  await setUp(page, OPEN, { ...DONE, band: "low B2", shown: [], notShown: [{ id: "c1-noun-phrase", title: "Turn an action into one idea" }], wordNote: null });
  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  const result = page.locator("#placement-result");
  await expect(result.locator(".pl-band-word")).toHaveText("low B2");
  await expect(result.locator(".quiet-note")).toHaveText(NO_SKILL_NOTE);
  await expect(result.locator(".pl-count")).toHaveCount(0);
  await expect(result.locator(".pl-evidence")).toHaveCount(0);
  await expect(result.locator(".pl-pin")).toHaveClass(/on/);
  await expect(result.locator(".bar .tick.done")).toHaveCount(0);
  await expect(result.locator(".pl-start")).toContainText("1 skill of stages 1 to 3 to learn");
});

test("no skill shown on the B2 ladder: the note says B2", async ({ page }) => {
  await setUp(page, B2_OPEN, {
    ...B2_OPEN,
    status: "done",
    topic: B2_TOPICS[0],
    band: "high B1",
    bandReason: "Your paragraph is clear but stays with simple words.",
    summary: "",
    shown: [],
    notShown: [{ id: "b2-s1-1", title: "First B2 skill" }],
    start: { id: "b2-s1-1", title: "First B2 skill" },
    wordNote: null,
  });
  await page.goto("/placement.html");
  await toWrite(page);
  await expect(page.locator("#wait-steps li").nth(1)).toHaveText("Looking for the B2 skills you use");
  await page.locator("#draft").fill(words(130));
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  const result = page.locator("#placement-result");
  await expect(result.locator(".quiet-note")).toHaveText("The paragraph did not clearly show a B2 skill yet, so you start at the beginning of the ladder.");
  await expect(result.locator(".bar .tick")).toHaveCount(19);
  await expect(result.locator(".pl-start h2")).toHaveText("First B2 skill");
});

test("no skill left to start at: the card says a review and goes to today's task", async ({ page }) => {
  await setUp(page, OPEN, { ...DONE, start: null, notShown: [], wordNote: null });
  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  const start = page.locator("#placement-result .pl-start");
  await expect(start.locator("h2")).toHaveText("A review");
  await expect(start.getByRole("link", { name: "Go to today's task" })).toHaveAttribute("href", "index.html");
  await expect(page.locator("#placement-result .pl-pin")).not.toHaveClass(/on/);
});

test("a fresh result plays one big moment, and a reload does not", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  const big = () => page.evaluate(() => window.Moments.played.filter((moment) => moment.size === "big").length);
  await expect.poll(big).toBe(1);
  await page.waitForTimeout(800);
  expect(await big()).toBe(1);
  expect(await page.evaluate(() => window.Moments.played.length)).toBe(1);

  // A reload of a finished placement shows the result at once and plays nothing
  await page.unroute("**/api/placement");
  await page.route("**/api/placement", (route) => route.fulfill({ json: DONE }));
  await page.reload();
  await expect(page.locator("#placement-result .pl-start")).toBeVisible();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.Moments.played.length)).toBe(0);
});

test("a reload after the placement shows what it found at once: no steps bar, no animation, no moment", async ({ page }) => {
  await setUp(page, DONE);
  await page.goto("/placement.html");
  await page.waitForSelector("#placement-result .pl-start");
  // everything is already there in the same moment the result is drawn
  const state = await page.evaluate(() => ({
    lit: document.querySelectorAll("#placement-result .tick.done").length,
    pin: document.querySelector("#placement-result .pl-pin").classList.contains("on"),
    count: document.querySelector("#placement-result .pl-count b").textContent,
    steps: document.getElementById("steps").hidden,
    welcome: document.getElementById("screen-welcome").hidden,
  }));
  expect(state).toEqual({ lit: 3, pin: true, count: "3", steps: true, welcome: true });
  await expect(page.locator("#placement-result .pl-band-word")).toHaveText("solid B2");
  await expect(page.locator("#placement-result .pl-ev")).toHaveCount(3);
  await expect(page.locator("#placement-result .pl-start h2")).toHaveText("Turn an action into one idea");
  await expect(page.locator("#placement-result .quiet-note")).toHaveCount(0);
  await expect(page.locator("#screen-write")).toBeHidden();
  await expect(page.locator("#screen-wait")).toBeHidden();
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => window.Moments.played.length)).toBe(0);
  await expectNoSideScroll(page);
});

test("every screen fits the screen (no sideways scroll)", async ({ page }) => {
  const hold = gate();
  await setUp(page, OPEN, async () => {
    await hold.opened;
    return { json: { ...DONE, wordNote: WORD_NOTE } };
  });
  await page.goto("/placement.html");
  await expect(page.locator("#screen-welcome")).toBeVisible();
  await expectNoSideScroll(page);
  await page.getByRole("button", { name: /begin/ }).click();
  await expectNoSideScroll(page);
  await page.getByRole("button", { name: "Write about this question" }).click();
  await expectNoSideScroll(page);
  await page.locator(".pl-help summary").click();
  await expectNoSideScroll(page);
  await page.locator("#draft").fill(TEXT);
  await expectNoSideScroll(page);
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  await expect(page.locator("#screen-wait")).toBeVisible();
  await expectNoSideScroll(page);
  hold.open();
  await expect(page.locator("#placement-result .pl-start")).toBeVisible();
  await expectNoSideScroll(page);
});

// ---- failed check, skip, the calm notes, a page that cannot load ----

test("a failed check shows the server's message and gives the buttons back, with the paragraph kept", async ({ page }) => {
  await setUp(page, OPEN, () => ({ status: 502, json: { error: "Could not reach the AI service. Check your internet connection and try again." } }));
  await page.goto("/placement.html");
  await toWrite(page, TOPICS[1]);
  await page.locator("#draft").fill(TEXT);
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  await expect(page.locator("#message")).toHaveText("Could not reach the AI service. Check your internet connection and try again.");
  await expect(page.locator("#screen-write")).toBeVisible();
  await expect(page.locator("#screen-wait")).toBeHidden();
  await expect(page.locator("#check")).toHaveText("Check my paragraph");
  await expect(page.locator("#check")).toBeEnabled();
  await expect(page.locator("#check")).toBeFocused();
  await expect(page.locator("#message")).toBeInViewport();
  await expect(page.locator("#screen-write [data-skip]")).toBeEnabled();
  await expect(page.locator("#draft")).toHaveValue(TEXT);
  await expect(page.locator("#task em")).toHaveText(TOPICS[1]);
  await expect(page.locator("#placement-result")).toBeEmpty();
  expect(await draftSaved(page)).toEqual({ topic: TOPICS[1], text: TEXT });
  await expectNoSideScroll(page);
});

test("Skip: start at skill 1 (from the welcome screen) tells the server and goes to the Today page", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/placement.html");
  await page.locator("#screen-welcome").getByRole("button", { name: "Skip: start at skill 1" }).click();
  await expect(page).toHaveURL(/index\.html$/);
  expect(sent.skips).toEqual([{}]);
  expect(sent.checks).toHaveLength(0);
});

test("Skip on the choose and write screens works too, and the saved paragraph is cleared", async ({ page }) => {
  const sent = await setUp(page);
  await page.goto("/placement.html");
  await page.getByRole("button", { name: /begin/ }).click();
  await page.locator("#screen-choose").getByRole("button", { name: "Skip: start at skill 1" }).click();
  await expect(page).toHaveURL(/index\.html$/);
  expect(sent.skips).toEqual([{}]);

  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#draft").fill("A paragraph I wrote.");
  await expect.poll(() => draftSaved(page)).not.toBeNull();
  await page.locator("#screen-write").getByRole("button", { name: "Skip: start at skill 1" }).click();
  await expect(page).toHaveURL(/index\.html$/);
  expect(sent.skips).toEqual([{}, {}]);
  expect(await page.evaluate(() => localStorage.getItem("betterwrite-placement-draft"))).toBeNull();
});

test("a skip the server refuses shows its message on the write screen", async ({ page }) => {
  await setUp(page);
  await page.route("**/api/placement/skip", (route) => route.fulfill({ status: 500, json: { error: "Could not save that just now." } }));
  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#screen-write").getByRole("button", { name: "Skip: start at skill 1" }).click();
  await expect(page.locator("#message")).toHaveText("Could not save that just now.");
  await expect(page).toHaveURL(/placement\.html$/);
});

test("skipped earlier: a calm note and the way to today's task", async ({ page }) => {
  await setUp(page, { ...OPEN, status: "skipped" });
  await page.goto("/placement.html");
  const note = page.locator("#placement-result .rest");
  await expect(note.locator("h2")).toHaveText("You skipped the placement check");
  await expect(note).toContainText("You start at skill 1 and work up the ladder.");
  await expect(note.getByRole("link", { name: "Go to today's task" })).toHaveAttribute("href", "index.html");
  await expect(page.locator("#screen-welcome")).toBeHidden();
  await expect(page.locator("#steps")).toBeHidden();
  await expectNoSideScroll(page);
});

test("already started: the placement is closed", async ({ page }) => {
  await setUp(page, { ...OPEN, status: "closed" });
  await page.goto("/placement.html");
  const note = page.locator("#placement-result .rest");
  await expect(note.locator("h2")).toHaveText("You have already started");
  await expect(note).toContainText("The placement check is only for a fresh start.");
  await expect(note.getByRole("link", { name: "Go to today's task" })).toHaveAttribute("href", "index.html");
  await expect(page.locator("#screen-welcome")).toBeHidden();
  await expect(page.locator("#steps")).toBeHidden();
});

test("a page that cannot load says so", async ({ page }) => {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/placement", (route) => route.fulfill({ status: 500, json: { error: "Something went wrong." } }));
  await page.goto("/placement.html");
  await expect(page.locator("#page-message")).toHaveText("Could not load the placement check. Something went wrong.");
  for (const id of ["welcome", "choose", "write", "wait"]) await expect(page.locator("#screen-" + id)).toBeHidden();
  await expect(page.locator("#placement-result")).toBeEmpty();
});

// ---- the paragraph is kept in this browser ----

test("a typed paragraph is kept, and comes back after a reload straight on the write screen", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page, TOPICS[1]);
  await expect(page.locator("#draft-note")).toBeHidden();
  await page.locator("#draft").fill(TEXT);
  await expect.poll(() => draftSaved(page)).toEqual({ topic: TOPICS[1], text: TEXT });

  await page.reload();
  await expect(page.locator("#screen-write")).toBeVisible();
  await expect(page.locator("#screen-welcome")).toBeHidden();
  await expect(page.locator("#draft")).toHaveValue(TEXT);
  await expect(page.locator("#draft-note")).toHaveText("Your draft is back.");
  await expect(page.locator("#task em")).toHaveText(TOPICS[1]);
  await expect(page.locator("#count")).toHaveText("181 words");
  await expect(page.locator("#step-write")).toHaveClass("now");
  await expect(page.locator('#questions input[name="topic"]').nth(1)).toBeChecked();
});

test("changing the question keeps the paragraph for the new question; an emptied box forgets it", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page, TOPICS[1]);
  await page.locator("#draft").fill("Some words.");
  await expect.poll(() => draftSaved(page)).toEqual({ topic: TOPICS[1], text: "Some words." });
  await page.getByRole("button", { name: "Change question" }).click();
  await page.getByLabel(TOPICS[2]).check();
  await expect.poll(() => draftSaved(page)).toEqual({ topic: TOPICS[2], text: "Some words." });
  await page.getByRole("button", { name: "Write about this question" }).click();
  await page.locator("#draft").fill("");
  await expect.poll(() => draftSaved(page)).toBeNull();
});

test("after a check the paragraph is not kept any more", async ({ page }) => {
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page);
  await page.locator("#draft").fill(TEXT);
  await expect.poll(() => draftSaved(page)).not.toBeNull();
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  await expect(page.locator("#placement-result .pl-start")).toBeVisible();
  expect(await draftSaved(page)).toBeNull();
  // leaving the page does not save it again either
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  expect(await draftSaved(page)).toBeNull();
});

test("a saved paragraph of a question that is gone is ignored", async ({ page }) => {
  await setUp(page);
  await page.addInitScript(() => localStorage.setItem("betterwrite-placement-draft", JSON.stringify({ topic: "An old question?", text: "Old text." })));
  await page.goto("/placement.html");
  await expect(page.locator("#screen-welcome")).toBeVisible();
  await expect(page.locator("#draft")).toHaveValue("");
});

test("blocked browser storage does not break the page", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const sent = await setUp(page);
  await page.goto("/placement.html");
  await expect(page.locator("#screen-welcome")).toBeVisible();
  await toWrite(page, TOPICS[1]);
  await page.locator("#draft").fill(TEXT);
  await expect(page.locator("#count")).toHaveText("181 words");
  await page.waitForTimeout(600); // the draft would be saved by now
  await page.getByRole("button", { name: "Check my paragraph" }).click();
  await expect(page.locator("#placement-result .pl-band-word")).toHaveText("solid B2");
  expect(sent.checks).toEqual([{ topic: TOPICS[1], text: TEXT }]);
  expect(errors).toEqual([]);
});

// ---- the monthly budget is used up ----

test("budget used: one calm note, the check is off with its reason, writing still works", async ({ page }) => {
  await page.route("**/api/costs", (route) => route.fulfill({ json: { budgetReached: true, budgetResumes: "2026-11-01" } }));
  const sent = await setUp(page);
  await page.goto("/placement.html");
  await expect(page.locator("#budget-note")).toHaveText("Checks are paused until 1 Nov because this month's AI budget is used. You can still write; your writing stays here.");
  await toWrite(page);
  await expect(page.locator("#budget-reason")).toHaveText("Checking is paused until 1 Nov.");
  await expect(page.locator("#check")).toBeDisabled();
  await page.locator("#draft").fill(TEXT);
  await expect(page.locator("#count")).toHaveText("181 words");
  await expect(page.locator("#check")).toBeDisabled();
  await expect(page.locator("#screen-write [data-skip]")).toBeEnabled();
  expect(sent.checks).toHaveLength(0);
  await expectNoSideScroll(page);
});

test("budget not used: no note, the check works", async ({ page }) => {
  await page.route("**/api/costs", (route) => route.fulfill({ json: { budgetReached: false } }));
  await setUp(page);
  await page.goto("/placement.html");
  await toWrite(page);
  await expect(page.locator("#budget-note")).toBeHidden();
  await expect(page.locator("#budget-reason")).toBeHidden();
  await expect(page.locator("#check")).toBeEnabled();
});

// ---- Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare. ----
// The pictures are cut to the screen width. Reduced motion makes the ladder, the pin and the count final at once (and
// plays no burst), so a picture never catches a moment half way.
async function snap(page, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const clip = { x: 0, y: 0, width: page.viewportSize().width, height };
  await page.screenshot({ path: "e2e-output/" + name + "-" + testInfo.project.name + ".png", fullPage: true, clip, animations: "disabled" });
  await expect(page).toHaveScreenshot(name + ".png", { fullPage: true, clip });
}

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme, reducedMotion: "reduce" });

    test("placement welcome", async ({ page }, testInfo) => {
      await setUp(page);
      await page.goto("/placement.html");
      await expect(page.locator("#demo-pin")).toHaveClass(/on/);
      await expect(page.locator("#demo-bar .tick.done")).toHaveCount(6);
      await snap(page, testInfo, "placement-welcome-" + scheme);
    });

    test("placement choose", async ({ page }, testInfo) => {
      await setUp(page);
      await page.goto("/placement.html");
      await page.getByRole("button", { name: /begin/ }).click();
      await page.getByLabel(TOPICS[1]).check();
      await page.locator("#choose-title").focus();
      await snap(page, testInfo, "placement-choose-" + scheme);
    });

    test("placement write", async ({ page }, testInfo) => {
      await setUp(page);
      await page.goto("/placement.html");
      await toWrite(page, TOPICS[1]);
      await page.locator("#draft").fill(TEXT);
      await page.locator("#draft").blur();
      await expect(page.locator("#count")).toHaveText("181 words");
      await snap(page, testInfo, "placement-write-" + scheme);
    });

    test("placement result", async ({ page }, testInfo) => {
      await setUp(page, OPEN, { ...DONE, wordNote: WORD_NOTE });
      await page.goto("/placement.html");
      await toWrite(page, TOPICS[1]);
      await page.locator("#draft").fill(TEXT);
      await page.getByRole("button", { name: "Check my paragraph" }).click();
      await expect(page.locator("#placement-result .pl-start")).toBeVisible();
      await expect(page.locator("#placement-result .pl-pin")).toHaveClass(/on/);
      await expect(page.locator("#placement-result .pl-count b")).toHaveText("3");
      await expectNoSideScroll(page);
      await snap(page, testInfo, "placement-result-" + scheme);
    });
  });
}
