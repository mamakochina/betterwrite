// Browser tests for "Before you write" on the Free write page. The API answers are faked,
// so the AI is never called.
const { test, expect } = require("@playwright/test");

const PLAN = [
  { title: "Make your point", tip: "Open with one sentence that takes a clear side. Every other sentence supports it.", frame: "There are strong grounds for believing that ..." },
  { title: "Give your main reason", tip: "Say why, and show how one thing leads to another.", frame: "The most convincing reason is ..., which means that ..." },
  { title: "Make it concrete", tip: "Add one specific example, case or fact, not another general statement.", frame: "A case in point is ..." },
  { title: "Admit the other side", tip: "Name the strongest objection fairly, then answer it.", frame: "Admittedly, ... Even so, ..." },
  { title: "Round it off", tip: "End by answering the question again in new words, or say what follows from it.", frame: "Taken together, these points suggest that ..." },
];

const PAGE = {
  topic: "working from home",
  plan: PLAN,
  tryToUse: [{ id: 1, phrase: "to some extent", meaning: "partly, not completely" }],
  saved: ["to some extent", "a hybrid model"],
  watchOut: { label: "missing article", what: "A missing or wrong a/an/the before a noun.", lastSlip: "Government should act now." },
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

test("before you write: topic, question, ideas, plan, words, try to use and watch out for", async ({ page }) => {
  const asked = await setUp(page);
  await page.goto("/write.html");
  const before = page.locator("#before");
  await expect(before.locator("h2")).toHaveText("Before you write");
  await expect(page.locator("#fw-topic")).toHaveText("working from home");
  await expect(page.locator("#fw-question")).toHaveText(IDEAS["working from home"].question);
  await expect(page.locator("#fw-ideas li")).toHaveText(IDEAS["working from home"].angles);
  expect(asked.ideas).toEqual(["working from home"]);

  // The rest of the help is open beside my writing on wide screens and folded on phones,
  // so the writing box is near the top. One tap opens it.
  const help = page.locator("#fw-help");
  const wide = page.viewportSize().width >= 1100;
  await expect(help).toHaveJSProperty("open", wide);
  if (!wide) await help.locator("> summary").click();

  // Skills from Today: each skill with where it fits on this topic.
  const skills = page.locator("#fw-skills li");
  await expect(skills).toHaveCount(2);
  await expect(skills.first().locator("b")).toHaveText("Turn an action into one idea");
  await expect(skills.first().locator("p")).toHaveText(IDEAS["working from home"].skills[0].how);

  // The plan: 5 steps, each with its title, tip and frame.
  await expect(page.locator("#fw-plan-more summary")).toHaveText("Plan a C1 paragraph in 5 steps");
  // It starts folded on every screen, so the page starts short.
  await expect(page.locator("#fw-plan-more")).toHaveJSProperty("open", false);
  await page.locator("#fw-plan-more summary").click();
  await expect(page.locator("#fw-plan li")).toHaveCount(5);
  await expect(page.locator("#fw-plan li").first()).toHaveText(
    "Make your pointOpen with one sentence that takes a clear side. Every other sentence supports it.There are strong grounds for believing that ..."
  );

  // Words for this topic: a saved one has a tick; a tap saves another.
  await expect(page.locator("#fw-words li")).toHaveCount(6);
  await expect(page.locator("#fw-words .chip.saved")).toHaveText(["a hybrid model✓"]);
  await page.route("**/api/words/save", (route) => route.fulfill({ json: { phrase: "flexible hours", alreadySaved: false } }));
  await page.getByRole("button", { name: "Save flexible hours to your word bank" }).click();
  await expect(page.locator("#fw-words-status")).toHaveText("Saved to your word bank.");
  await expect(page.locator("#fw-words .chip.saved")).toHaveCount(2);

  // Try to use, and what my ledger says to watch out for.
  await expect(page.locator("#fw-try-list li")).toHaveText(["to some extent"]);
  await expect(page.locator("#fw-watch-what")).toHaveText("Missing article. A missing or wrong a/an/the before a noun.");
  await expect(page.locator("#fw-watch-slip")).toHaveText("Your last slip: “Government should act now.”");

  // Writing still works under it.
  await page.locator("#essay").fill("one two three");
  await expect(page.locator("#word-count")).toHaveText("3 words");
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
  // It sits in the writing column, after the writing box, so the box is near the top of the page.
  await expect(page.locator(".write-main > .band-check #band-check")).toBeVisible();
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

test("a closed fold inside the open help keeps its plus; an open one shows a minus", async ({ page }) => {
  await setUp(page);
  await page.goto("/write.html");
  const help = page.locator("#fw-help");
  if (!(await help.evaluate((el) => el.open))) await help.locator("> summary").click();
  const icon = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el.querySelector(":scope > summary"), "::before").content);
  expect(await icon("#fw-help")).toBe('"−"');
  expect(await icon("#fw-plan-more")).toBe('"+"');
  await page.locator("#fw-plan-more > summary").click();
  expect(await icon("#fw-plan-more")).toBe('"−"');
});

test("ideas that come back empty hide the ideas part", async ({ page }) => {
  await setUp(page);
  await page.route("**/api/freewrite/ideas", (route) => route.fulfill({ json: { topic: "working from home", question: "A question?", angles: [], skills: [] } }));
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText("A question?");
  await expect(page.locator("#fw-ideas-part")).toBeHidden();
});

test("nothing to try or watch: those parts stay hidden; failed ideas give one calm line and no empty ideas part", async ({ page }) => {
  await setUp(page, { ...PAGE, tryToUse: [], watchOut: null });
  await page.route("**/api/freewrite/ideas", (route) => route.fulfill({ status: 502, json: { error: "Could not find ideas for this topic. Try again." } }));
  await page.goto("/write.html");
  await expect(page.locator("#fw-question")).toHaveText("No question today. Write about the topic in your own way.");
  await expect(page.locator("#fw-question")).toHaveClass(/none/);
  await expect(page.locator("#fw-ideas-status")).toBeEmpty(); // the server's words stay out of the page
  await expect(page.locator("#fw-ideas-part")).toBeHidden(); // no "Ideas to get you thinking" over an empty list
  await expect(page.locator("#fw-try")).toBeHidden();
  await expect(page.locator("#fw-watch")).toBeHidden();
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
  await expect(page.locator("#wait-note")).toHaveText("This can take up to a minute.");
  await expect(page.locator("#wait-note")).toHaveAttribute("role", "status");
  await expect(page.locator(".composer-foot #wait-note")).toBeVisible(); // in the card's foot, by the word count

  answer();
  await expect(page.locator("#band")).toHaveText("solid B2");
  await expect(page.locator("#submit")).toHaveText("Check my writing");
  await expect(page.locator("#submit")).toBeEnabled();
  await expect(page.locator("#wait-note")).toBeEmpty();
  await expect(page.locator("#band")).toBeFocused();
  await expect(page.locator("#band")).toBeInViewport();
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

// ---- The result: a marked page ----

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

test("the result is a marked page: the banner, my text with numbered marks, notes in text order, what worked", async ({ page }) => {
  await checkWriting(page, MARKED_ANALYSIS);
  await expect(page.locator("#band-evidence")).toHaveText(MARKED_ANALYSIS.band_evidence);
  await expect(page.locator("#target-feedback")).toContainText("toward C1");

  // My writing again, line break kept, a numbered mark on each quote, numbered by place in the text.
  const marks = page.locator("#marked-text mark");
  await expect(marks).toHaveCount(3);
  await expect(marks.nth(0)).toHaveText("discuss about it");
  await expect(marks.nth(0)).toHaveAttribute("data-n", "1");
  await expect(marks.nth(1)).toHaveText("Government should act");
  await expect(marks.nth(2)).toHaveText("remote work give people");
  await expect(marks.nth(2)).toHaveAttribute("data-n", "3");
  expect(await page.locator("#marked-text").evaluate((el) => el.textContent)).toBe(MARKED_TEXT);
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

test("a mark is a button: Enter jumps to its note, and pointing at a note lights up its words", async ({ page }) => {
  await checkWriting(page, MARKED_ANALYSIS);
  const mark = page.locator("#marked-text mark").nth(1);
  await expect(mark).toHaveAttribute("role", "button");
  await expect(mark).toHaveAttribute("aria-label", "Government should act, note 2");
  await mark.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#note-2")).toBeFocused();
  await expect(mark).toHaveClass(/focus/); // the note has the keyboard, so its words are lit
  await page.locator("#note-3").hover();
  await expect(page.locator("#marked-text mark").nth(2)).toHaveClass(/focus/);
});

test("a result with no issues says nothing is marked; strengths are optional", async ({ page }) => {
  await checkWriting(page, { ...MARKED_ANALYSIS, issues: [], strengths: [] });
  await expect(page.locator("#marked-text mark")).toHaveCount(0);
  await expect(page.locator("#marked-note")).toHaveText("No problems stood out in this text, so nothing is marked.");
  await expect(page.locator("#notes-part")).toBeHidden();
  await expect(page.locator("#worked-part")).toBeHidden();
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
  await expect(page.locator("#marked-text mark")).toHaveCount(0);
  await expect(page.locator("#marked-note")).toHaveText("The notes below could not be matched to your words, so nothing is marked.");
  await expect(page.locator("#issues > li")).toHaveCount(1);
});

test("the marked copy is the text that was checked, even if I type while I wait", async ({ page }) => {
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
  await expect(page.locator("#marked-text")).not.toContainText("Extra words.");
  await expect(page.locator("#marked-text mark")).toHaveCount(3);
});

// Screenshot tests (DESIGN.md quality bar). The first run saves the pictures; later runs compare.
for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("before you write", async ({ page }, testInfo) => {
      await setUp(page);
      await page.goto("/write.html");
      await expect(page.locator("#fw-ideas li")).toHaveCount(3);
      await expect(page.locator("#fw-words li")).toHaveCount(6);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: "e2e-output/free-write-" + scheme + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
      await expect(page).toHaveScreenshot("free-write-" + scheme + ".png", { fullPage: true });
    });

    test("the marked page result", async ({ page }, testInfo) => {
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
  await expect(page.locator("#reused-note")).toHaveText("This is the same text as your last check, so here is that result again. No new check was used.");

  reused = false;
  await page.locator("#essay").fill("Working from home has changed how our teams talk.");
  await page.locator("#submit").click();
  await expect(page.locator("#reused-note")).toBeHidden();
});
