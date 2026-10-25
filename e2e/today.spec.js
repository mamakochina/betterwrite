// Browser tests for the Today page, at phone (360px) and desktop (1280px) width.
// Loading the page and changing topics use the real test server (empty in-memory database,
// no API key). The check itself is faked in the browser, so the AI is never called.
const { test, expect } = require("@playwright/test");

const TEXT = "Online shopping destroys small shops in every town.";

// A check answer shaped like the server's, with evidence quoted from TEXT.
function checkAnswer({ passed, tries = 1 }) {
  const triesLeft = passed ? 0 : 5 - tries;
  return {
    taskId: "task-1",
    tries,
    triesLeft,
    hintItem: !passed && triesLeft > 0 ? "noun-phrase" : null,
    passed,
    passDays: passed ? 1 : 0,
    secure: false,
    wordNote: null,
    // The server keeps the C1 version back until a pass or the last try.
    c1Available: true,
    result: {
      verdicts: [
        passed
          ? { id: "noun-phrase", verdict: "met", evidence: "Online shopping", reason: "Your subject packs a whole idea into a few words.", how_to_fix: "", example: "" }
          : {
              id: "noun-phrase", verdict: "not_yet", evidence: "Online shopping", reason: "Your sentence starts with a simple name for the topic, not a full idea.",
              how_to_fix: "Put a describing word and a change in front of your topic, so the subject says what happened.",
              example: "The steady decline of local cinemas has left many villages without a meeting place.",
            },
        { id: "says-something", verdict: "met", evidence: "destroys small shops", reason: "You say what the idea has changed.", how_to_fix: "", example: "" },
        { id: "readable", verdict: "met", evidence: TEXT, reason: "One complete, easy sentence.", how_to_fix: "", example: "" },
        { id: "accuracy", verdict: "met", evidence: "in every town", reason: "No mistakes a reader would notice.", how_to_fix: "", example: "" },
      ],
      on_topic: { verdict: "met", reason: "You write about online shopping." },
      other_issues: passed ? [] : [{
        pattern: "other", title: "Claim too strong", quote: "every town", explanation: "Your claim is stronger than what most readers would accept.",
        how_to_fix: "Make the claim smaller, so it fits what is really true.", example: "Late trains annoy many commuters in larger cities.",
        correct: "in many towns",
      }],
      mistakes: [],
      correct_uses: [],
      summary: passed ? "The idea is packed into a noun phrase and the effect is clear." : "The sentence still starts from a simple noun.",
      small_things: [],
      ...(passed || triesLeft === 0 ? { c1_version: C1_VERSION } : {}),
    },
  };
}

const C1_VERSION = {
  text: "The rapid rise of online shopping is forcing small shops to close in many towns.",
  changes: [
    { from: "Online shopping", to: "The rapid rise of online shopping", why: "The subject now holds a whole idea, not just a name." },
    { from: "destroys small shops in every town", to: "is forcing small shops to close in many towns", why: "This is more exact and does not overstate the claim." },
  ],
};

// The setup screen is skipped once a profile exists. Checks are faked; "sent" keeps what the page sent.
async function setUp(page, answer) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  const sent = [];
  await page.route("**/api/today/check", async (route) => {
    sent.push(JSON.parse(route.request().postData()));
    await route.fulfill(typeof answer === "function" ? answer() : { json: answer });
  });
  return sent;
}

// On phones "Different topic" and "My own topic" sit behind one "Change topic" button.
// Edit my checked text right where it is: click the far end of its last line, then type there.
// The underlines stay (the text is edited in place).
async function editAtEnd(page, extra = " Really.") {
  const box = await page.locator("#annotated").boundingBox();
  await page.locator("#annotated").click({ position: { x: box.width - 6, y: box.height - 6 } });
  await page.keyboard.press("Control+End");
  await page.keyboard.type(extra);
}

async function openTopicMenu(page) {
  const menu = page.getByRole("button", { name: "Change topic" });
  if (await menu.isVisible() && (await menu.getAttribute("aria-expanded")) === "false") await menu.click();
}

async function expectNoSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("shows today's skill, the task with its topic, and the progress bar", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await expect(page.locator("#skill-title")).toHaveText("Turn an action into one idea");
  // When to use it: in plain words, for any topic.
  await expect(page.locator(".skill .when b")).toHaveText("When to use it");
  await expect(page.locator("#skill-when")).toContainText("When something grows, falls or changes");
  await expect(page.locator("#kicker")).toHaveText("Today's skill");
  await expect(page.locator("#model mark").first()).toHaveText("The sudden arrival of rental e-scooters");
  await expect(page.locator("#model-topic")).toHaveText("Example on another topic: Electric scooters in cities");
  await expect(page.locator("#task em")).toHaveText("online shopping");
  await expect(page.locator("#task-meta")).toHaveText("Your task: one sentence, 8 to 50 words");
  await expect(page.locator("#ladder .progress-line")).toHaveText("C1 Stage 1 of 5: SentenceSkill 1 of 21");
  await expect(page.locator(".bar .tick")).toHaveCount(21);
  await expect(page.locator(".bar .tick.now")).toHaveCount(1);
  await expect(page.locator("#draft-label")).toHaveText("Your sentence");
  await expect(page.locator("#draft")).toHaveAttribute("placeholder", "Write your sentence here.");
  await expect(page.locator("#check")).toHaveText("Check my sentence");
  await page.locator("#draft").fill("one two three");
  await expect(page.locator("#count")).toHaveText("3 words (aim for 8 to 50)");
  await expectNoSideScroll(page);
});

test("'See the example and tips' starts closed on every screen, the step 1 band changes after a check, and the skill card never scrolls inside itself", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.goto("/");
  await expect(page.locator("#skill-title")).not.toBeEmpty();
  const wide = page.viewportSize().width >= 1200; // the two-column layout in public/style.css
  // On wide screens the writing box is on the first screen, beside the skill card.
  if (wide) {
    const box = await page.locator("#draft").boundingBox();
    expect(box.y).toBeLessThan(page.viewportSize().height - 200);
  }
  // The example and tips are open on arrival; the yellow band says to read first.
  await expect(page.locator("#skill-more")).toHaveAttribute("open", "");
  await expect(page.locator("#skill-step")).toHaveText("Read this before you write");
  await expect(page.locator("#skill-more .when-closed")).toBeHidden();
  await expect(page.locator("#skill-more .when-open")).toBeVisible();
  await expect(page.locator("#skill-more summary")).toHaveText("Hide the example and tips", { useInnerText: true });

  // Open, the card never grows a scrollbar of its own.
  const scrolls = await page.locator("#skill").evaluate((card) => card.scrollHeight > card.clientHeight + 1);
  expect(scrolls).toBe(false);
  // I can still close it myself.
  await page.locator("#skill-more summary").click();
  await expect(page.locator("#skill-more summary")).toHaveText("See the example and tips", { useInnerText: true });
  await page.locator("#skill-more summary").click();

  // It stays open after a check, and the band now says what I am practising.
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.locator("#skill-more")).toHaveAttribute("open", "");
  await expect(page.locator("#skill-step")).toHaveText("The skill you are practising");
});

test("Different topic and My own topic change the topic in the task", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await openTopicMenu(page);
  await page.getByRole("button", { name: "Different topic" }).click();
  await expect(page.locator("#task em")).toHaveText("working from home");

  await page.getByRole("button", { name: "My own topic" }).click();
  await page.getByLabel("Your own topic").fill("  night trains in Europe ");
  await page.getByRole("button", { name: "Use this topic" }).click();
  await expect(page.locator("#task em")).toHaveText("night trains in Europe");
  await expect(page.locator("#own")).toBeHidden();
});

test("empty writing is not sent", async ({ page }) => {
  const sent = await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await page.locator("#check").click();
  await expect(page.locator("#message")).toHaveText("Write something first.");
  expect(sent).toHaveLength(0);
});

test("while the check runs, a bar and the current step show, and they go away after", async ({ page }) => {
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  await setUp(page, checkAnswer({ passed: true }));
  await page.route("**/api/today/check", async (route) => {
    await answered; // hold the check until the line has been seen
    await route.fallback();
  });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#wait")).toBeVisible();
  await expect(page.locator("#wait-step")).toHaveText("Reading your sentence");
  await expect(page.locator("#wait-time")).toHaveText("About 10 to 15 seconds");
  // The capsule takes the Check button's place: the button hides, and the capsule is as tall as it was.
  await expect(page.locator("#check")).toBeHidden();
  const box = await page.locator("#wait").boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(48);
  expect(box.height).toBeLessThan(60);
  await page.screenshot({ path: "e2e-output/today-wait-capsule.png", clip: { x: 0, y: Math.max(0, box.y - 200), width: page.viewportSize().width, height: 300 } });

  await expect(page.locator("#announce")).toHaveText("Checking your sentence. This usually takes 10 to 15 seconds.");
  // The bar has started to fill, and it never looks finished before the answer.
  await expect.poll(() => page.locator("#wait-fill").evaluate((n) => n.style.transform)).not.toBe("scaleX(0)");
  answer();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  await expect(page.locator("#wait")).toBeHidden();
  await expect(page.locator(".is-waiting")).toHaveCount(0);
  await expect(page.locator("#message")).toHaveText("");
});

test("not yet: my checked text is editable in place, the highlights stay, and a tap on one opens its explanation", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  const box = page.locator("#annotated");
  await expect(box).toHaveClass(/can-edit/);
  await expect(box).toHaveAttribute("role", "textbox");
  await expect(page.locator("#check")).toBeHidden(); // it comes back with my first edit

  // A tap on an underline opens its explanation, and the caret stays in my text.
  const item = page.locator('.item[data-k="c-noun-phrase"]');
  await page.locator("#annotated mark.bad").click();
  await expect(item.locator(".item-rest")).toBeVisible();
  await expect(box).toBeFocused();
  await expect(page.locator("#draft")).toBeHidden();

  // Typing goes into my text, with the underlines still in place, and the Check button appears.
  await editAtEnd(page);
  await expect(box).toContainText(TEXT + " Really.");
  await expect(page.locator("#annotated mark.bad")).toHaveText("Online shopping");
  await expect(page.locator("#annotated mark.flag")).toHaveText("every town");
  await expect(page.locator("#draft")).toHaveValue(TEXT + " Really.");
  await expect(page.locator("#check")).toBeVisible();
  await expect(page.locator("#count")).toContainText("Try 2 of 5");

  // The next check reads my edited text and draws the new result.
  const sent = [];
  await page.route("**/api/today/check", (route) => {
    sent.push(JSON.parse(route.request().postData()));
    route.fallback();
  });
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  expect(sent[0].text).toBe(TEXT + " Really.");
});

test("not yet: my edit is kept in this browser and comes back after a reload with its marks; a new check drops it", async ({ page }) => {
  const answer = checkAnswer({ passed: false });
  const sent = await setUp(page, answer);
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await editAtEnd(page);
  const kept = () => page.evaluate(() => localStorage.getItem("betterwrite-today-edit"));
  await expect.poll(async () => JSON.parse((await kept()) || "{}").text).toBe(TEXT + " Really."); // after a short pause in typing
  expect(JSON.parse(await kept())).toEqual({ taskId: "task-1", base: TEXT, text: TEXT + " Really." });

  // The server would send the task as I left it (the faked check saved nothing, so the test builds that answer).
  const real = await (await page.request.get("/api/today")).json();
  const open = { taskId: "task-1", topic: real.topic, tries: 1, triesLeft: 4, text: TEXT, result: answer.result, c1Available: true, hintItem: "noun-phrase" };
  await page.route("**/api/today", (route) => route.fulfill({ json: { ...real, open } }));
  await page.reload();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.locator("#annotated")).toHaveClass(/can-edit/);
  await expect(page.locator("#annotated")).toContainText(TEXT + " Really.");
  await expect(page.locator("#annotated mark.bad")).toHaveText("Online shopping");
  await expect(page.locator("#annotated mark.flag")).toHaveText("every town");
  await expect(page.locator("#draft")).toHaveValue(TEXT + " Really.");
  await expect(page.locator("#check")).toBeVisible(); // it comes back with my edit, as after any edit
  await expect(page.locator("#count")).toContainText("Try 2 of 5");

  // The next check reads my restored text, and once it is checked the kept edit is gone.
  await page.locator("#check").click();
  await expect(page.locator("#wait")).toBeHidden(); // the check has run
  await expect(page.locator("#check")).toBeHidden(); // the new result is drawn: it hides again until my next edit
  expect(sent.at(-1).text).toBe(TEXT + " Really.");
  expect(await kept()).toBeNull();
  await page.reload();
  await expect(page.locator("#annotated")).toContainText(TEXT);
  await expect(page.locator("#draft")).toHaveValue(TEXT); // the task as the server has it: nothing is put back
  await expect(page.locator("#check")).toBeHidden();
});

test("not yet: a task that is closed (I asked for the C1 version) drops the kept edit", async ({ page }) => {
  const answer = checkAnswer({ passed: false });
  await setUp(page, answer);
  await page.route("**/api/today/reveal", (route) => route.fulfill({ json: { c1Version: C1_VERSION } }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await editAtEnd(page);
  const kept = () => page.evaluate(() => localStorage.getItem("betterwrite-today-edit"));
  await expect.poll(kept).not.toBeNull();
  await page.getByRole("button", { name: "Show me a C1 version" }).click();
  await expect(page.locator(".c1-version")).toBeVisible();
  expect(await kept()).toBeNull();
});

test("not yet: one What to fix list, points met, highlights, then revise my own text", async ({ page }) => {
  const sent = await setUp(page, checkAnswer({ passed: false }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();

  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.locator(".verdict-box")).toContainText("The sentence still starts from a simple noun.");
  expect(sent[0]).toEqual({ skillId: "c1-noun-phrase", topic: "online shopping", text: TEXT, taskId: null, practice: false });

  // My text stays in the composer, with the evidence marked.
  await expect(page.locator("#annotated")).toHaveText(TEXT);
  await expect(page.locator("#annotated mark.bad")).toHaveText("Online shopping");
  await expect(page.locator("#annotated mark.flag")).toHaveText("every town");
  // Each underline carries the number of its item in "What to fix".
  await expect(page.locator("#annotated mark.bad")).toHaveAttribute("data-n", "1");
  await expect(page.locator("#annotated mark.flag")).toHaveAttribute("data-n", "2");

  // What I did well after a "not yet": one short line in the verdict box (the met skill points,
  // not accuracy or topic). The reasons are in the folded row further down.
  await expect(page.locator(".did-well")).toHaveCount(0);
  await expect(page.locator(".verdict-lead")).toHaveText(/^(Nearly there! 4 of 5 points already meet C1\. One to fix: |4 of 5 points already meet C1\. \w+ to fix, one at a time\. Start with: )/);
  // Nothing changed yet on a first try.
  await expect(page.locator(".changed")).toHaveCount(0);

  // What to fix: one numbered list. The not-yet item comes first, tagged "Needed to pass",
  // and teaches the same way every time: my words, what to do, an example when I ask.
  const groups = page.locator(".group");
  await expect(groups).toHaveCount(1);
  await expect(groups.locator(".label")).toHaveText("What to fix");
  const items = groups.locator(".item");
  await expect(items).toHaveCount(2);
  const first = items.nth(0);
  await expect(first.locator("h3")).toHaveText("Start with the idea as a noun");
  await expect(first.locator(".need")).toHaveText("Needed to pass");
  await expect(first.locator(".yours")).toHaveText("In your text: Online shopping");
  await expect(first.locator(".fix")).toHaveText("What to do: Put a describing word and a change in front of your topic, so the subject says what happened.");
  await expect(first.locator(".example")).toBeHidden();
  await first.getByRole("button", { name: "See an example" }).click();
  await expect(first.locator(".example span")).toHaveText("Example on another topic");
  await expect(first.locator(".example q")).toHaveText("The steady decline of local cinemas has left many villages without a meeting place.");
  await expect(first.getByRole("button", { name: "See an example" })).toHaveCount(0);
  await expect(first.getByRole("button", { name: "Get a hint" })).toBeVisible();

  // Then the other issue, by its plain title (never the pattern id), tagged "Good to fix".
  // Only number 1 is open: this one is a single line until I tap its title.
  const other = items.nth(1);
  await expect(other.locator("h3")).toHaveText(/^Claim too strong/);
  await expect(other.locator(".need")).toHaveText("Good to fix");
  const toggle = other.getByRole("button", { name: "Claim too strong" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(other.locator(".yours")).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  // It shows my words, and the right words only when I ask for them.
  await expect(other.locator(".yours")).toHaveText("In your text: every town");
  await expect(other.locator(".right-words")).toBeHidden();
  await expect(first.getByRole("button", { name: "Show the right words" })).toHaveCount(0);
  await other.getByRole("button", { name: "Show the right words" }).click();
  await expect(other.locator(".right-words")).toHaveText("Right words: in many towns");
  await expect(other.getByRole("button", { name: "Show the right words" })).toHaveCount(0);
  await expect(page.locator("#verdict")).not.toContainText("Other");

  // The met points, with their reasons, are folded into one row.
  const metRow = page.locator(".met-row");
  await expect(metRow.locator("summary")).toContainText("4 of 5 points met");
  await expect(metRow.locator(".met-list")).toBeHidden();
  await metRow.locator("summary").click();
  await expect(metRow.locator(".met-list li b")).toHaveText(["Say what it causes or changes.", "Keep it one clear sentence.", "Correct English.", "On topic."]);

  // The C1 version is not on the page yet; I can ask for it. The try line says what that means.
  await expect(page.locator(".c1-version")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show me a C1 version" })).toBeVisible();
  await expect(page.locator(".next .small")).toHaveText("Try 1 of 5. Not sure the check is right? A second check runs, and the kinder answer counts. Seeing the C1 version ends this task, and you practise on a new topic instead.");
  await expect(page.locator("#count")).toHaveText("8 words (aim for 8 to 50)Try 1 of 5");

  // Focusing an item lights up its words.
  await first.focus();
  await expect(page.locator('#annotated mark[data-k~="c-noun-phrase"]')).toHaveClass(/focus/);

  // The topic is locked ("Words for this topic" stays).
  await expect(page.locator("#swap")).toBeHidden();
  await expect(page.locator("#own-open")).toBeHidden();
  await expect(page.locator("#words-open")).toBeVisible();
  await expectNoSideScroll(page);

  // Revise: my text comes back to edit, and the next check keeps the same task and topic.
  // The fix list stays under the writing box, short: same items, no buttons.
  const names = (await page.locator(".group-fix .item h3").allTextContents()).map((n) => n.replace(/(Needed to pass|Good to fix)$/, ""));
  // A quiet line in the writing card's foot says how to revise: there is no button.
  await expect(page.locator(".composer-foot #revise")).toHaveText("Fix your sentence right here. The highlights stay.");
  await expect(page.getByRole("button", { name: "Revise my sentence" })).toHaveCount(0);
  await editAtEnd(page, "");
  await expect(page.locator("#draft")).toHaveValue(TEXT);
  // The feedback stays under the writing box while I edit, so there is nothing to remember.
  await expect(page.locator(".verdict-box")).toHaveCount(1);
  await expect(page.locator(".group-fix .item h3")).toHaveCount(names.length);
  await expectNoSideScroll(page);
  await page.locator("#annotated").fill("Online shopping destroys small shops in many towns.");
  await expect(page.locator("#count")).toContainText("Try 2 of 5");
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  expect(sent[1].taskId).toBe("task-1");
  expect(sent[1].topic).toBe("online shopping");

  // Code compares the two tries: only the words I changed, with a tick when nothing is flagged there.
  const changed = page.locator(".changed");
  await expect(changed.locator(".label")).toHaveText("What you changed since try 1");
  await expect(changed.locator("li")).toHaveCount(1);
  await expect(changed.locator("li q")).toHaveText(["every town", "many towns"]);
  await expect(changed.locator(".changed-mark")).toHaveText("✓ Fixed");
});

test("keyboard and screen reader: the verdict is announced short, and each underline is a button that opens its point", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");

  // The feedback region is not live (it would read the whole list); one short line is.
  await expect(page.locator("#announce")).toHaveText("Not yet. 2 points to fix. Start with number 1: Start with the idea as a noun.");
  await expect(page.locator("#verdict")).not.toHaveAttribute("aria-live", /.*/);

  // While my text can be edited, an underline is part of the text (a tap opens its point, see the
  // test above); the list of points has the buttons for the keyboard.
  const mark = page.locator("#annotated mark.flag");
  await expect(mark).toHaveText("every town");
  await expect(mark).not.toHaveAttribute("role", /.*/);
  const second = page.locator(".item").nth(1);
  await expect(second.locator(".item-rest")).toBeHidden();
  await second.getByRole("button", { name: "Claim too strong" }).click();
  await expect(second.locator(".item-rest")).toBeVisible();
  await expect(second.getByRole("button", { name: "Claim too strong" })).toHaveAttribute("aria-expanded", "true");
});

test("off topic and small things stop the pass; a double space is only a quiet note", async ({ page }) => {
  await setUp(page, notYetAnswer());
  await page.goto("/");
  await page.locator("#draft").fill(PROTO_TEXT);
  await page.locator("#check").click();

  const items = page.locator(".group").first().locator(".item h3");
  // The two points that stop the pass come first; the other issue comes after them.
  await expect(items).toHaveText(["Stay on your topic", /^Capital letter at the start/, /^A vague phrase/]);
  await expect(page.locator(".group").first().locator(".need")).toHaveText(["Needed to pass", "Needed to pass", "Good to fix"]);
  await expect(page.locator(".group").first().locator(".item").first().locator(".fix")).toHaveText("What to do: Make your noun phrase about working from home itself.");
  await expect(page.locator(".group").first().locator(".quiet-note")).toHaveText("Double space: Remove the double space after “of”.");
  // Every checklist item is met, so there is no hint to give.
  await expect(page.locator(".hint-btn")).toHaveCount(0);
  await expect(page.locator(".met-row summary")).toContainText("4 of 5 points met");
});

test("an old server without maxTries still shows a real try line", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.route("**/api/today", async (route) => {
    const real = await (await route.fetch()).json();
    delete real.maxTries;
    await route.fulfill({ json: real });
  });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#count")).toContainText("Try 1 of 5");
  await expect(page.locator("body")).not.toContainText("NaN");
  await expect(page.locator("body")).not.toContainText("undefined");
});

// The "Your focus" data as GET /api/today sends it (focus.js).
const FOCUS = {
  habit: { kind: "idea", name: "Say the exact change, not a general result", short: "the exact change", plain: "Your idea stays general. At C1 you say exactly what changes, for whom, and why." },
  stopped: 16,
  of: 19,
  pairs: [
    { mine: "improved his life", c1: "a sense of closeness", why: "", topic: "technology helping older people", skillTitle: "Give an example and say what it proves" },
    { mine: "buyers learn more", c1: "buyers compare the battery life", why: "", topic: "online reviews", skillTitle: "Show how one thing leads to another" },
  ],
  grammar: { pattern: "missing_article", title: "articles (a, an, the)", errors: 21 },
  test: "If the sentence would fit any topic, it is not C1 yet.",
};

test("Your focus: one line on the journey card opens the focus under the skill card (a skill without tabs)", async ({ page }, testInfo) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.route("**/api/today", async (route) => {
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: { ...real, focus: FOCUS } });
  });
  await page.goto("/");
  const line = page.locator("#ladder button.focus-line");
  if (testInfo.project.name === "phone") await expect(line).toContainText("Focus: the exact change · 16 of 19 tries", { useInnerText: true });
  else await expect(line).toContainText("Your focus: say the exact change, not a general result · 16 of your last 19 tries", { useInnerText: true });
  // One line, also on a phone.
  expect((await line.locator(".focus-line-text").boundingBox()).height).toBeLessThan(26);
  const panel = page.locator("#focus-panel");
  await expect(panel).toBeHidden();
  await expect(page.locator("#tab-focus")).toHaveCount(0); // no tabs on this skill

  await line.click();
  await expect(panel).toBeVisible();
  await expect(line).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByRole("heading", { name: "Say the exact change, not a general result." })).toBeVisible();
  await expect(panel.locator(".focus-count")).toHaveText("It stopped 16 of your last 19 tries.");
  await expect(panel.locator(".focus-list li")).toHaveText([
    "You wrote: improved his life → C1: a sense of closeness",
    "You wrote: buyers learn more → C1: buyers compare the battery life",
  ]);
  await expect(panel.locator(".focus-test")).toHaveText("The test: If the sentence would fit any topic, it is not C1 yet.");
  await expect(panel.locator(".focus-grammar")).toHaveText("Also: articles (a, an, the), 21 slips in your writing.");
  // Under the skill card: in the side panel from 1200px, before the writing card under it.
  const top = (selector) => page.locator(selector).evaluate((n) => Math.round(n.getBoundingClientRect().top + window.scrollY));
  expect(await top("#focus-panel")).toBeGreaterThan(await top("#skill"));
  if (testInfo.project.name === "phone") expect(await top("#focus-panel")).toBeLessThan(await top(".write-step"));
  else expect(await panel.evaluate((n) => n.parentElement.id)).toBe("today-side");
  await page.screenshot({ path: "e2e-output/today-focus-" + testInfo.project.name + ".png", fullPage: false });
  await expectNoSideScroll(page);

  await line.click();
  await expect(panel).toBeHidden();

  // No focus yet (fewer than 5 tries): no line.
  await page.unroute("**/api/today");
  await page.goto("/");
  await expect(page.locator("#ladder")).toBeVisible();
  await expect(page.locator(".focus-line")).toHaveCount(0);
});

test("meets C1: an even stronger version, no try line, then next skill or done for today", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  await expect(page.locator(".verdict-box .small")).toHaveText("Once more on another day and this skill is secure.");
  await expect(page.locator("#revise")).toHaveCount(0);
  await expect(page.locator("#count")).toHaveText("8 words (aim for 8 to 50)");

  // The C1 version sits right under the verdict, with every change numbered and explained.
  // After a pass the card has two tabs (the second is the one-step-up version, see e2e/stepup.spec.js):
  // the first is the C1 version, and it is the one that is open.
  await expect(page.locator(".verdict-box + .c1-version .c1-tab").first()).toHaveText("Optional polish");
  await expect(page.locator(".verdict-box + .c1-version .c1-tab").first()).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".c1-version h2")).toHaveText("How a C1 writer might write it");
  await expect(page.locator(".version.mine del")).toHaveText(["Online shopping", "destroys small shops in every town"]);
  await expect(page.locator(".version.c1 ins")).toHaveText(["The rapid rise of online shopping", "is forcing small shops to close in many towns"]);
  await expect(page.locator(".version.c1 sup.n")).toHaveText(["1", "2"]);
  await expect(page.locator(".c1-change")).toHaveCount(2);
  await expect(page.locator(".c1-change").first()).toContainText("The subject now holds a whole idea, not just a name.");
  await expect(page.getByRole("button", { name: "Show me a C1 version" })).toHaveCount(0);
  // What next is in the writing card's foot, where Check was: in view, not below the C1 version.
  await expect(page.locator(".composer-foot").getByRole("button", { name: "Next skill" })).toBeInViewport();
  await expect(page.locator(".composer-foot").getByRole("button", { name: "Done for today" })).toBeVisible();
  await expect(page.locator("#verdict .next")).toHaveCount(0);
  await expect(page.locator("#check")).toBeHidden();
  await expectNoSideScroll(page);

  // Rewrite it yourself: my text to start from; code ticks each change that is now in it,
  // and the small model (faked here) says briefly what works and what is still to fix.
  const reviews = [];
  await page.route("**/api/today/rewrite", async (route) => {
    reviews.push(route.request().postDataJSON());
    const all = reviews.length > 1;
    await route.fulfill({ json: all
      ? { good: "You now use “is forcing small shops to close”, which is more exact.", fix: "" }
      : { good: "Your subject “The rapid rise of online shopping” now holds a whole idea.", fix: "“in every town” still overstates the claim." } });
  });
  await page.getByRole("button", { name: "Rewrite it yourself" }).click();
  await expect(page.locator("#rewrite-text")).toHaveValue(TEXT);
  // My unchanged text: no call, just a note.
  await page.getByRole("button", { name: "Check my rewrite" }).click();
  await expect(page.locator(".rewrite-feedback")).toHaveText("Change something in your text first, then check it.");
  expect(reviews).toHaveLength(0);
  await page.locator("#rewrite-text").fill("The rapid rise of online shopping destroys small shops in every town.");
  await page.getByRole("button", { name: "Check my rewrite" }).click();
  await expect(page.locator(".rewrite-status")).toHaveText("1 of 2 changes are in. The ticked ones are done; look again at the others.");
  await expect(page.locator(".c1-change.done")).toHaveCount(1);
  await expect(page.locator(".rewrite-feedback p")).toHaveText([
    "What works: Your subject “The rapid rise of online shopping” now holds a whole idea.",
    "Still to fix: “in every town” still overstates the claim.",
  ]);
  expect(reviews[0]).toEqual({ taskId: "task-1", text: "The rapid rise of online shopping destroys small shops in every town." });
  // The same text again: the feedback stays, no new call.
  await page.getByRole("button", { name: "Check my rewrite" }).click();
  await expect(page.getByRole("button", { name: "Check my rewrite" })).toBeEnabled();
  expect(reviews).toHaveLength(1);
  await page.locator("#rewrite-text").fill("the rapid rise of online shopping  is forcing small shops to close in many towns.");
  await page.getByRole("button", { name: "Check my rewrite" }).click();
  await expect(page.locator(".rewrite-status")).toHaveText("All 2 changes are in.");
  await expect(page.locator(".c1-change.done")).toHaveCount(2);
  await expect(page.locator(".rewrite-feedback p")).toHaveText([
    "What works: You now use “is forcing small shops to close”, which is more exact.",
    "Still to fix: Nothing important. Well done.",
  ]);
  await expectNoSideScroll(page);

  await page.getByRole("button", { name: "Done for today" }).click();
  await expect(page.locator("#rest-title")).toHaveText("Done for today");
  await expect(page.locator("#grid")).toBeHidden();
});

// "Check my rewrite" compares my rewrite with my text after squeezing spaces and line breaks to one space. That
// was written with /s+/ for a while, which squeezed the letter "s" instead, so a rewrite that only changed
// white space was sent to the check as if it were a change.
test("Check my rewrite: a rewrite that only changes spaces or line breaks is not a change (no call, just a note)", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  const reviews = [];
  await page.route("**/api/today/rewrite", async (route) => {
    reviews.push(route.request().postDataJSON());
    await route.fulfill({ json: { good: "Your subject now holds a whole idea.", fix: "" } });
  });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  await page.getByRole("button", { name: "Rewrite it yourself" }).click();
  const feedbackLines = page.locator(".rewrite-feedback");
  const checkRewrite = page.getByRole("button", { name: "Check my rewrite" });
  const onlySpaces = [
    TEXT + "  ", // spaces at the end
    "  " + TEXT, // spaces at the start
    TEXT.replace("Online shopping", "Online  shopping"), // a double space inside
    TEXT.replace(/ /g, "   "), // every space tripled
    TEXT.replace("destroys small", "destroys\nsmall"), // a line break instead of a space
  ];
  for (const rewrite of onlySpaces) {
    await page.locator("#rewrite-text").fill(rewrite);
    await checkRewrite.click();
    await expect(feedbackLines).toHaveText("Change something in your text first, then check it.");
  }
  expect(reviews).toHaveLength(0);

  // A real change goes to the check; the same words with other spaces are not checked a second time.
  await page.locator("#rewrite-text").fill("The rapid rise of online shopping destroys small shops in every town.");
  await checkRewrite.click();
  await expect(feedbackLines).toContainText("What works:");
  expect(reviews).toHaveLength(1);
  await page.locator("#rewrite-text").fill("The rapid rise of online  shopping destroys small shops in every town. ");
  await checkRewrite.click();
  await expect(checkRewrite).toBeEnabled();
  expect(reviews).toHaveLength(1);
});

test("on a phone, after a pass, Next skill is in view and not under the C1 version", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  await expect(page.locator(".composer-foot").getByRole("button", { name: "Next skill" })).toBeInViewport();
  await expect(page.locator(".composer-foot").getByRole("button", { name: "Done for today" })).toBeInViewport();
  await expectNoSideScroll(page);
  await context.close();
});

test("a failed check shows the server's message and keeps my text", async ({ page }) => {
  await setUp(page, () => ({ status: 502, json: { error: "Could not reach the AI service. Check your internet connection and try again." } }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#message")).toContainText("Could not reach the AI service");
  await expect(page.locator("#draft")).toHaveValue(TEXT);
  await expect(page.locator("#check")).toHaveText("Check my sentence");
});

// The live log had "page is null" in updateCount() 6 times: an input event on the writing box came
// before /api/today had answered (a slow first start of the server).
test("an input event before the task has loaded is no script error", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await setUp(page, checkAnswer({ passed: false }));
  let release;
  const answered = new Promise((resolve) => (release = resolve));
  await page.route("**/api/today", async (route) => {
    await answered;
    await route.continue();
  });
  await page.goto("/");
  await page.locator("#draft").dispatchEvent("input");
  release();
  await expect(page.locator("#count")).toContainText("words");
  expect(errors).toEqual([]);
});

test("the same text again: a quiet note says the result is the saved one and no try was used", async ({ page }) => {
  await setUp(page, { ...checkAnswer({ passed: false }), reused: true });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#message")).toHaveText("Your text has not changed since the last check, so this is the same result. No try was used.");
});

const HINTS = [
  "Look at the words before the verb.",
  "The subject is a simple noun, not an idea.",
  "The arrival of e-scooters has changed how people cross cities.",
  "The ___ of online shopping destroys small shops in every town.",
];

// Fakes the hint route: one hint per rung. Returns the bodies the page sent.
async function fakeHints(page) {
  const sent = [];
  await page.route("**/api/today/hint", async (route) => {
    const body = JSON.parse(route.request().postData());
    sent.push(body);
    await route.fulfill({ json: { rung: body.rung, hint: HINTS[body.rung - 1], lastRung: body.rung === 4, itemId: "noun-phrase" } });
  });
  return sent;
}

test("hint ladder: one rung at a time under the first item, and the try counter", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  const sent = await fakeHints(page);
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#count")).toContainText("Try 1 of 5");

  // Only the first not-yet item has the ladder.
  await expect(page.locator(".hint-btn")).toHaveCount(1);
  const item = page.locator('.item[data-k="c-noun-phrase"]');
  await item.getByRole("button", { name: "Get a hint" }).click();
  await expect(item.locator(".hints li")).toHaveCount(1);
  await expect(item.locator(".hints li").first()).toContainText("Hint 1 of 4: Locate" + HINTS[0]); // and its Helpful / Not helpful buttons

  for (let rung = 2; rung <= 4; rung++) await item.getByRole("button", { name: "Next hint" }).click();
  await expect(item.locator(".hint-label")).toHaveText(["Hint 1 of 4: Locate", "Hint 2 of 4: Name it", "Hint 3 of 4: Another topic", "Hint 4 of 4: Partial frame"]);
  await expect(item.locator(".hint-btn")).toBeHidden();
  expect(sent).toEqual([1, 2, 3, 4].map((rung) => ({ taskId: "task-1", rung })));
  await expectNoSideScroll(page);

  // Editing shows which try I am writing, and the hints I got stay in the list.
  await editAtEnd(page);
  await expect(page.locator("#count")).toContainText("Try 2 of 5");
  await expect(item.locator(".hints li")).toHaveCount(4);
  await expect(item.locator(".hint-label").first()).toHaveText("Hint 1 of 4: Locate");
});

test("an idea item shows 'Ask yourself:' with its questions, and its hints use the thinking names", async ({ page }) => {
  // "says-something" is an idea item of the first skill: its not-yet comes with simple questions.
  const answer = checkAnswer({ passed: false });
  answer.hintItem = "says-something";
  answer.result.verdicts[0] = { id: "noun-phrase", verdict: "met", evidence: "Online shopping", reason: "Your subject packs an idea into a few words.", how_to_fix: "", example: "" };
  answer.result.verdicts[1] = {
    id: "says-something", verdict: "not_yet", evidence: "destroys small shops",
    reason: "A reader still wonders what happens to the shops.",
    how_to_fix: "Say what changes for the shops, and where it goes in the sentence.",
    example: "Late trains have left many commuters without a plan.",
    questions: ["Which shops close first?", "What happens to the people who work there?"],
  };
  answer.result.other_issues = [];
  await setUp(page, answer);
  const names = ["Ask yourself", "Name the missing step", "See the move", "Fill the frame"];
  await page.route("**/api/today/hint", async (route) => {
    const body = JSON.parse(route.request().postData());
    await route.fulfill({ json: { rung: body.rung, hint: HINTS[body.rung - 1], lastRung: body.rung === 4, name: names[body.rung - 1], itemId: "says-something" } });
  });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();

  const item = page.locator('.item[data-k="c-says-something"]');
  await expect(item.locator(".ask b")).toHaveText("Ask yourself:");
  await expect(item.locator(".ask li")).toHaveText(["Which shops close first?", "What happens to the people who work there?"]);
  // Open at once, after "What to do:" and before the example button.
  await expect(item.locator(".ask")).toBeVisible();
  const order = await item.locator(".item-rest .advice > *").evaluateAll((nodes) => nodes.map((n) => n.className));
  expect(order.indexOf("fix")).toBeLessThan(order.indexOf("ask"));
  expect(order.indexOf("ask")).toBeLessThan(order.indexOf("item-shows"));
  // Only the not-yet idea item has questions: a met point shows none.
  await expect(page.locator(".ask")).toHaveCount(1);
  await expectNoSideScroll(page);
  await page.screenshot({ path: "e2e-output/today-ask-yourself-" + test.info().project.name + ".png", fullPage: true, animations: "disabled" });

  await item.getByRole("button", { name: "Get a hint" }).click();
  for (let rung = 2; rung <= 4; rung++) await item.getByRole("button", { name: "Next hint" }).click();
  await expect(item.locator(".hint-label")).toHaveText([
    "Hint 1 of 4: Ask yourself", "Hint 2 of 4: Name the missing step", "Hint 3 of 4: See the move", "Hint 4 of 4: Fill the frame",
  ]);
});

test("the fast check: 'What to do' is written when a point is opened (number 1 at once), once", async ({ page }) => {
  // The fast check sends what is wrong only; the advice comes from POST /api/today/fix.
  const answer = checkAnswer({ passed: false });
  for (const v of answer.result.verdicts) {
    delete v.how_to_fix;
    delete v.example;
  }
  for (const issue of answer.result.other_issues) {
    delete issue.how_to_fix;
    delete issue.example;
    delete issue.correct;
  }
  await setUp(page, answer);
  const asked = [];
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/today/fix", async (route) => {
    const body = JSON.parse(route.request().postData());
    asked.push(body.key);
    if (body.key === "c-noun-phrase") await held; // hold the first one, so the waiting line is seen
    await route.fulfill({
      json: body.key === "c-noun-phrase"
        ? { key: body.key, how_to_fix: "Put a describing word and a change in front of 'Online shopping'.", example: "The steady decline of local cinemas has left many villages without a meeting place.", correct: "", questions: [] }
        : { key: body.key, how_to_fix: "Make the claim smaller, so it fits what is really true.", example: "", correct: "in many towns", questions: [] },
    });
  });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();

  const first = page.locator('.item[data-k="c-noun-phrase"]');
  await expect(first.locator(".fix-loading")).toHaveText("Writing what to do…");
  release();
  await expect(first.locator(".fix")).toHaveText("What to do: Put a describing word and a change in front of 'Online shopping'.");
  await expect(first.locator(".fix-loading")).toHaveCount(0);
  await first.getByRole("button", { name: "See an example" }).click();
  await expect(first.locator(".example q")).toHaveText("The steady decline of local cinemas has left many villages without a meeting place.");
  expect(asked).toEqual(["c-noun-phrase"]); // number 2 is closed: nothing asked yet

  const second = page.locator('.item[data-k="o-0"]');
  await second.locator(".item-toggle").click();
  await expect(second.locator(".fix")).toHaveText("What to do: Make the claim smaller, so it fits what is really true.");
  await second.getByRole("button", { name: "Show the right words" }).click();
  await expect(second.locator(".right-words q")).toHaveText("in many towns");
  // Closing and opening again asks nothing new.
  await second.locator(".item-toggle").click();
  await second.locator(".item-toggle").click();
  expect(asked).toEqual(["c-noun-phrase", "o-0"]);
});

test("the fast check: after a pass the C1 version is asked for in its own call, with a quiet line meanwhile", async ({ page }) => {
  const answer = checkAnswer({ passed: true });
  delete answer.result.c1_version; // the fast check never holds one
  await setUp(page, answer);
  let release;
  const held = new Promise((resolve) => (release = resolve));
  const asked = [];
  await page.route("**/api/today/c1", async (route) => {
    asked.push(JSON.parse(route.request().postData()));
    await held;
    await route.fulfill({ json: { taskId: "task-1", c1Version: C1_VERSION } });
  });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  await expect(page.locator(".c1-loading")).toHaveText("Writing a C1 version of your text…");
  release();
  await expect(page.locator(".c1-version h2")).toHaveText("How a C1 writer might write it");
  await expect(page.locator(".version.c1 ins").first()).toHaveText("The rapid rise of online shopping");
  await expect(page.locator(".c1-loading")).toHaveCount(0);
  expect(asked).toEqual([{ taskId: "task-1" }]);
});

test("a not-yet item without questions (an older saved result, or a language item) shows no 'Ask yourself:'", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".item").first()).toBeVisible();
  await expect(page.locator(".ask")).toHaveCount(0);
});

test("a failed hint shows the server's message and keeps the button", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.route("**/api/today/hint", (route) => route.fulfill({ status: 502, json: { error: "Could not make a safe hint. Try again." } }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await page.getByRole("button", { name: "Get a hint" }).click();
  await expect(page.locator(".hint-status")).toHaveText("Could not make a safe hint. Try again.");
  await expect(page.getByRole("button", { name: "Get a hint" })).toBeEnabled();
});

test("the last try: the C1 version and the model, no revise, no hints, then try a new topic", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false, tries: 5 }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();

  await expect(page.locator(".verdict-box .small")).toHaveText("Five tries on one task is real practice. You met 4 of 5 points. Learn from the C1 version below, then try this skill on a new topic.");
  await expect(page.locator(".c1-version .label")).toHaveText("Learn from a stronger version");
  // The task is closed: the fix list is folded under the C1 version and says so.
  await expect(page.locator(".fix-fold")).not.toHaveAttribute("open", "");
  await page.locator(".fix-fold > summary").click();
  await expect(page.locator(".fix-fold .group-lead")).toHaveText("This task is closed. These are the points to work on in your next one.");
  await expect(page.locator(".version.c1 ins").first()).toHaveText("The rapid rise of online shopping");
  await expect(page.getByRole("button", { name: "Show me a C1 version" })).toHaveCount(0);
  await expect(page.locator(".model-again .model mark").first()).toHaveText("The sudden arrival of rental e-scooters");
  await expect(page.locator("#revise")).toHaveCount(0);
  await expect(page.locator(".hint-btn")).toHaveCount(0);
  // The task is closed: no Check button and no try line.
  await expect(page.locator("#check")).toBeHidden();
  await expect(page.locator("#count .count-try")).toHaveCount(0);
  await expectNoSideScroll(page);

  // "Try it on a new topic" loads today again: the same skill comes back as a new task.
  await page.getByRole("button", { name: "Try it on a new topic" }).click();
  await expect(page.locator("#draft")).toBeVisible();
  await expect(page.locator("#draft")).toHaveValue("");
});

test("Show me a C1 version: the task closes, then Try it on a new topic", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  const asked = [];
  await page.route("**/api/today/reveal", async (route) => {
    asked.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: { taskId: "task-1", c1Version: C1_VERSION, closed: true } });
  });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await page.getByRole("button", { name: "Show me a C1 version" }).click();

  expect(asked).toEqual([{ taskId: "task-1" }]);
  await expect(page.locator(".c1-version .label")).toHaveText("Learn from a stronger version");
  await expect(page.locator(".c1-change").first()).toContainText("The subject now holds a whole idea");
  await expect(page.locator(".closed-note")).toContainText("Write it again on a new topic to make it stick.");
  // The button is in the writing card's foot (where Check was), green, and in view.
  await expect(page.locator(".composer-foot").getByRole("button", { name: "Try it on a new topic" })).toBeInViewport();
  await expect(page.locator("#check")).toBeHidden();
  // The task is closed: no verdict items, no revise, no hints, one main button.
  await expect(page.locator(".item")).toHaveCount(0);
  await expect(page.locator("#revise")).toHaveCount(0);
  await expect(page.locator("#annotated mark")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show me a C1 version" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try it on a new topic" })).toBeFocused();
  await expectNoSideScroll(page);

  await page.getByRole("button", { name: "Try it on a new topic" }).click();
  await expect(page.locator("#verdict")).toBeEmpty();
  await expect(page.locator("#draft")).toBeVisible();
});

test("Show me a C1 version after editing my text: Check and the try line go, and the C1 version is about my checked text", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false, tries: 3 }));
  await page.route("**/api/today/reveal", (route) => route.fulfill({ json: { taskId: "task-1", c1Version: C1_VERSION, closed: true } }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#count")).toContainText("Try 3 of 5");
  // An edit brings the Check button back and counts the next try.
  await editAtEnd(page);
  await expect(page.locator("#check")).toBeVisible();
  await expect(page.locator("#count")).toContainText("Try 4 of 5");

  await page.getByRole("button", { name: "Show me a C1 version" }).click();
  await expect(page.locator(".c1-version")).toBeVisible();
  await expect(page.locator("#check")).toBeHidden();
  await expect(page.locator("#count .count-try")).toHaveCount(0);
  await expect(page.locator("#count")).not.toContainText("Try");
  await expect(page.locator(".version.mine .t")).not.toContainText("Really");
  await expect(page.locator("#annotated")).toHaveText(TEXT);
  await expect(page.locator("#annotated")).not.toHaveAttribute("contenteditable", /.*/);
  await expect(page.getByRole("button", { name: "Try it on a new topic" })).toBeVisible();
});

test("a refused reveal shows the server's message and keeps the button", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.route("**/api/today/reveal", (route) => route.fulfill({ status: 409, json: { error: "There is no C1 version for this try. Check your writing again to get one." } }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await page.getByRole("button", { name: "Show me a C1 version" }).click();
  await expect(page.locator(".reveal-status")).toHaveText("There is no C1 version for this try. Check your writing again to get one.");
  await expect(page.getByRole("button", { name: "Show me a C1 version" })).toBeEnabled();
  await expect(page.locator(".c1-version")).toHaveCount(0);
});

// ---- The 4 states of design/today-v2.html, as screenshots ----
// The same writing as the prototype: off topic, a lowercase start and a double space.

const PROTO_TEXT = "the rise of  the internet has caused a major shift in how companies treat employees.";
const PASS_TEXT = "The rapid spread of remote work has forced many companies to rethink how they manage and trust their staff.";
const PROTO_C1 = {
  text: PASS_TEXT,
  changes: [
    { from: "the rise of  the internet", to: "The rapid spread of remote work", why: "Still a noun phrase, but now about your topic. It also starts with a capital letter." },
    { from: "caused a major shift in", to: "forced many companies to rethink", why: "“Forced ... to rethink” shows the exact effect. “A major shift” only says that something changed." },
    { from: "treat employees", to: "they manage and trust their staff", why: "Two precise verbs say what changed for workers." },
  ],
};

const met = (id, evidence, reason) => ({ id, verdict: "met", evidence, reason, how_to_fix: "", example: "" });

function notYetAnswer() {
  return {
    taskId: "task-1", tries: 1, triesLeft: 2, hintItem: null, passed: false, passDays: 0, secure: false, wordNote: null, c1Available: true,
    result: {
      verdicts: [
        met("noun-phrase", "the rise of  the internet", "“The rise of the internet” turns a verb idea into a subject."),
        met("says-something", "has caused a major shift", "You state a clear effect."),
        met("readable", "how companies treat employees", "One clear sentence."),
        met("accuracy", "has caused", "No mistakes a reader would notice."),
      ],
      on_topic: {
        verdict: "not_yet", reason: "Your topic is working from home, but your sentence is about the internet in general.",
        how_to_fix: "Make your noun phrase about working from home itself.",
      },
      other_issues: [{
        pattern: "other", title: "A vague phrase", quote: "major shift",
        explanation: "“A major shift” says something changed, but not what. C1 writers name the change.",
        how_to_fix: "Use a verb that shows the exact effect.", example: "Online banking has forced many branches to close.", correct: "has transformed how",
      }],
      small_things: [
        { id: "capital", blocking: true, title: "Capital letter at the start", howToFix: "Start your first word with a capital letter." },
        { id: "double_space", blocking: false, title: "Double space", howToFix: "Remove the double space after “of”." },
      ],
      mistakes: [], correct_uses: [],
      summary: "Your noun phrase works well. Two things stop the pass: your sentence is not about working from home, and it starts with a small letter.",
    },
  };
}

function passAnswer() {
  return {
    taskId: "task-1", tries: 1, triesLeft: 0, hintItem: null, passed: true, passDays: 1, secure: false, wordNote: null, c1Available: true,
    result: {
      verdicts: [
        met("noun-phrase", "The rapid spread of remote work", "A clear idea as the subject."),
        met("says-something", "forced many companies to rethink", "“Forced ... to rethink” shows the effect."),
        met("readable", "how they manage and trust their staff", "One clear sentence."),
        met("accuracy", "has forced", "No mistakes a reader would notice."),
      ],
      on_topic: { verdict: "met", reason: "About working from home." },
      other_issues: [], small_things: [], mistakes: [], correct_uses: [],
      word_upgrade: [{ from: "many", to: "numerous", meaning: "a large number of" }],
      summary: "“The rapid spread of remote work” packs a whole idea into a noun phrase, and the sentence says exactly what it changed.",
      c1_version: {
        text: "The rapid spread of remote work has forced many firms to rethink how they manage, and trust, their staff.",
        changes: [
          { from: "many companies", to: "many firms", why: "“Firms” is a little more formal and avoids repeating a common word." },
          { from: "manage and trust", to: "manage, and trust,", why: "The commas give “trust” more weight." },
        ],
      },
    },
  };
}

// ---- Word bank pieces ----
// The tests share one server, so saving is faked in the browser: a real save would change
// what later tests see. "saves" keeps what the page sent.
async function fakeSaving(page) {
  const saves = [];
  await page.route("**/api/words/save", async (route) => {
    const body = JSON.parse(route.request().postData());
    saves.push(body);
    await route.fulfill({ json: { phrase: body.phrase || "pose a threat to", alreadySaved: false } });
  });
  return saves;
}

// GET /api/today from the real server, with "try to use" phrases added.
async function withTryToUse(page) {
  await page.route("**/api/today", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.words = {
      saved: ["pose a threat to", "the widespread use of"],
      tryToUse: [
        { id: 1, phrase: "pose a threat to", meaning: "be a possible danger to something" },
        { id: 2, phrase: "the widespread use of", meaning: "the use of something by many people" },
      ],
    };
    await route.fulfill({ response, json });
  });
}

test("a useful-language chip saves its phrase to the word bank", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  const saves = await fakeSaving(page);
  await page.goto("/");
  await page.evaluate(() => (document.getElementById("skill-more").open = true)); // closed on phones
  const chip = page.getByRole("button", { name: "Save a lack of ... to your word bank" });
  await expect(chip).toContainText("+");
  await chip.click();
  await expect(page.getByRole("button", { name: "a lack of ...: saved in your word bank" })).toContainText("✓");
  await expect(page.locator("#phrases-status")).toHaveText("Saved to your word bank.");
  expect(saves).toEqual([{ source: "skill", skillId: "c1-noun-phrase", phrase: "a lack of ..." }]);
});

test("Words for this topic: closed at first, 6 words when opened, still there after a check", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  const saves = await fakeSaving(page);
  await page.goto("/");
  const open = page.getByRole("button", { name: "Words for this topic" });
  await expect(page.locator("#topic-words")).toBeHidden();
  await open.click();
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#word-list li")).toHaveCount(6);
  await expect(page.locator("#word-list li").first()).toContainText("cater to");
  await expect(page.locator("#word-list li").first()).toContainText("give people exactly what they need or want");
  await page.getByRole("button", { name: "Save cater to to your word bank" }).click();
  expect(saves).toEqual([{ source: "topic", topic: "online shopping", phrase: "cater to" }]);

  // A new topic closes the list; it opens again with the new topic's words.
  await openTopicMenu(page);
  await page.getByRole("button", { name: "Different topic" }).click();
  await expect(page.locator("#topic-words")).toBeHidden();
  await open.click();
  await expect(page.locator("#word-list li").first()).toContainText("blur the boundary between");

  // After a check the topic is locked, but the words stay.
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.getByRole("button", { name: "Different topic" })).toBeHidden();
  await expect(open).toBeVisible();
  await expectNoSideScroll(page);
});

// "More words": sets 1 to 4 are faked here (the real route is tested in test/more-words-e2e.test.js);
// set 0, the first words again, goes to the real test server (the vocab file, no AI).
async function fakeMoreWords(page, { failSet = null } = {}) {
  const asked = [];
  await page.route("**/api/words/more", async (route) => {
    const body = JSON.parse(route.request().postData());
    asked.push(body);
    if (body.set === 0) return route.continue();
    if (body.set === failSet) {
      failSet = null; // fails once
      return route.fulfill({ status: 502, json: { error: "The AI service had a problem. Wait a moment and try again." } });
    }
    const words = ["a", "b", "c", "d", "e", "f"].map((l) => ({ phrase: `new word ${body.set} ${l}`, meaning: "a plain meaning " + l, saved: false }));
    await route.fulfill({ json: { topic: body.topic, set: body.set, last: body.set === 4, words } });
  });
  return asked;
}

test("More words: 6 new words for the same topic each time, they can be saved, then back to the first words", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  const saves = await fakeSaving(page);
  const asked = await fakeMoreWords(page);
  await page.goto("/");
  await expect(page.locator("#words-more")).toBeHidden();
  await page.getByRole("button", { name: "Words for this topic" }).click();
  await expect(page.locator("#word-list li")).toHaveCount(6);
  const more = page.locator("#words-more");
  await expect(more).toHaveText("More words");

  // The keyboard: Enter on the button, and the focus stays on it.
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#word-list li")).toHaveCount(6);
  await expect(page.locator("#word-list li").first()).toContainText("new word 1 a");
  await expect(page.locator("#word-list li").first()).toContainText("a plain meaning a");
  await expect(more).toBeFocused();
  await expect(page.locator("#words-status")).toHaveText("6 new words for this topic.");
  await page.getByRole("button", { name: "Save new word 1 b to your word bank" }).click();
  await expect(page.locator("#words-status")).toHaveText("Saved to your word bank.");
  expect(saves).toEqual([{ source: "topic", topic: "online shopping", phrase: "new word 1 b" }]);

  for (const set of [2, 3, 4]) {
    await more.click();
    await expect(page.locator("#word-list li").first()).toContainText(`new word ${set} a`);
  }
  await expect(more).toHaveText("Back to the first words");
  await expect(more).toHaveClass(/back/);
  await expectNoSideScroll(page);
  await more.click();
  await expect(page.locator("#word-list li").first()).toContainText("cater to");
  await expect(more).toHaveText("More words");
  await expect(page.locator("#words-status")).toHaveText("The first words again.");
  expect(asked.map((body) => body.set)).toEqual([1, 2, 3, 4, 0]);
  expect(asked.every((body) => body.topic === "online shopping")).toBe(true);

  // Closing and opening the list keeps the set on screen; a new topic starts again from its first words.
  await more.click();
  await expect(page.locator("#word-list li").first()).toContainText("new word 1 a");
  await page.getByRole("button", { name: "Words for this topic" }).click();
  await page.getByRole("button", { name: "Words for this topic" }).click();
  await expect(page.locator("#word-list li").first()).toContainText("new word 1 a");
  await openTopicMenu(page);
  await page.getByRole("button", { name: "Different topic" }).click();
  await page.getByRole("button", { name: "Words for this topic" }).click();
  await expect(page.locator("#word-list li").first()).toContainText("blur the boundary between");
  await expect(more).toHaveText("More words");
  await more.click();
  expect(asked.at(-1)).toEqual({ topic: "working from home", set: 1 });
});

test("More words: when the new words cannot come, one calm line and the words on screen stay", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await fakeMoreWords(page, { failSet: 1 });
  await page.goto("/");
  await page.getByRole("button", { name: "Words for this topic" }).click();
  await expect(page.locator("#word-list li").first()).toContainText("cater to");
  const more = page.getByRole("button", { name: "More words" });
  await more.click();
  await expect(page.locator("#words-status")).toHaveText("No new words just now. The words on screen stay.");
  await expect(page.locator("#word-list li")).toHaveCount(6);
  await expect(page.locator("#word-list li").first()).toContainText("cater to");
  await expect(more).toBeFocused();
  await more.click();
  await expect(page.locator("#word-list li").first()).toContainText("new word 1 a");
});

test("Try to use shows up to 2 phrases from my word bank under the task", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/");
  await expect(page.locator("#try-use")).toBeHidden(); // an empty bank: nothing to try
  await withTryToUse(page);
  await page.goto("/");
  await expect(page.locator("#try-list li")).toHaveText(["pose a threat to", "the widespread use of"]);
});

test("the word upgrade sits at the end of the verdict and can be saved", async ({ page }) => {
  await setUp(page, passAnswer());
  const saves = await fakeSaving(page);
  await page.goto("/");
  await openTopicMenu(page);
  await page.getByRole("button", { name: "Different topic" }).click();
  await page.locator("#draft").fill(PASS_TEXT);
  await page.locator("#check").click();
  const upgrade = page.locator(".verdict-box .upgrade");
  await expect(upgrade.locator(".upgrade-words")).toHaveText("Word upgrade: many → numerous");
  await expect(upgrade).toContainText("a large number of");
  await upgrade.getByRole("button", { name: "Save to word bank" }).click();
  await expect(upgrade.getByRole("button")).toHaveText("In your word bank");
  expect(saves).toEqual([{ source: "upgrade", taskId: "task-1", phrase: "numerous" }]);
});

// ---- Goes with: the phrase a stronger word is normally used in ----
// The server adds `partners` to a word upgrade whose stronger word is a Learn list word that has them
// (word-bank.js, today-routes.js). The check is faked here, so these tests give the partners themselves.
function passAnswerWithPartners(partners) {
  const answer = passAnswer();
  answer.result.word_upgrade = [{ ...answer.result.word_upgrade[0], partners }];
  return answer;
}

async function checkAndPass(page, answer) {
  await setUp(page, answer);
  await page.goto("/");
  await openTopicMenu(page);
  await page.getByRole("button", { name: "Different topic" }).click();
  await page.locator("#draft").fill(PASS_TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
}

test("the word upgrade shows the first phrase its stronger word goes with, under the meaning", async ({ page }) => {
  await checkAndPass(page, passAnswerWithPartners(["on numerous occasions", "numerous studies"]));
  const upgrade = page.locator(".verdict-box .upgrade");
  await expect(upgrade.locator(".upgrade-goes")).toHaveText("Goes with: on numerous occasions"); // one phrase, the first
  await expect(upgrade.locator(".upgrade-goes .goes-label")).toHaveText("Goes with:");
  // The words, the meaning, the phrase it goes with, then the save button.
  await expect(upgrade.locator(":scope > *")).toHaveClass([/upgrade-words/, /small/, /upgrade-goes/, /btn/, /chip-status/]);
  await expect(upgrade.getByRole("button", { name: "Save to word bank" })).toBeVisible();
  await expectNoSideScroll(page);
});

for (const [name, partners] of [["no partners", undefined], ["an empty list of partners", []], ["partners that are not text", [null, ""]]]) {
  test("a word upgrade with " + name + " has no 'Goes with' line (it looks as before)", async ({ page }) => {
    await checkAndPass(page, partners === undefined ? passAnswer() : passAnswerWithPartners(partners));
    const upgrade = page.locator(".verdict-box .upgrade");
    await expect(upgrade.locator(".upgrade-words")).toHaveText("Word upgrade: many → numerous");
    await expect(upgrade.locator(".upgrade-goes")).toHaveCount(0);
    await expect(upgrade.locator(":scope > *")).toHaveClass([/upgrade-words/, /small/, /btn/, /chip-status/]);
  });
}

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots, Goes with", () => {
    test.use({ colorScheme: scheme });

    test("the verdict with a word upgrade that goes with a phrase", async ({ page }, testInfo) => {
      await checkAndPass(page, passAnswerWithPartners(["on numerous occasions", "numerous studies"]));
      await page.locator("#check").blur();
      await page.evaluate(() => document.fonts.ready);
      const verdict = page.locator(".verdict-box");
      await verdict.screenshot({ path: "e2e-output/today-goes-with-" + scheme + "-" + testInfo.project.name + ".png", animations: "disabled" });
      await expect(verdict).toHaveScreenshot("today-goes-with-" + scheme + ".png", { animations: "disabled" });
    });
  });
}

// ---- The word upgrade arrives after the verdict ----
// The word upgrade is written by the records call, which runs in the background after the check answer is sent,
// so a fresh answer has none. Once the verdict is on screen the page asks once (POST /api/today/upgrade, which
// waits for the records) and adds the upgrade to the end of the verdict box, after a pass too.
const LATE_UPGRADE = { from: "many", to: "numerous", meaning: "a large number of", partners: ["on numerous occasions", "numerous studies"] };

// A fresh pass as the server sends it now: no word upgrade in it.
function freshPassAnswer() {
  const answer = passAnswer();
  delete answer.result.word_upgrade;
  return answer;
}

// The upgrade route, faked: every request body is kept in `asked`; with held: true the answer waits for release().
async function fakeUpgradeRoute(page, reply, { held = false } = {}) {
  const asked = [];
  let release = () => {};
  const gate = held ? new Promise((resolve) => (release = resolve)) : null;
  await page.route("**/api/today/upgrade", async (route) => {
    asked.push(route.request().postDataJSON());
    if (gate) await gate;
    await route.fulfill(reply);
  });
  return { asked, release: () => release() };
}

test("a pass: the word upgrade arrives after the verdict, joins the end of its box, is asked for once and can be saved", async ({ page }) => {
  const upgrade = await fakeUpgradeRoute(page, { json: { taskId: "task-1", word_upgrade: LATE_UPGRADE } }, { held: true });
  const saves = await fakeSaving(page);
  await checkAndPass(page, freshPassAnswer());
  // The verdict is on screen and the upgrade is still on its way.
  await expect.poll(() => upgrade.asked.length).toBe(1);
  expect(upgrade.asked).toEqual([{ taskId: "task-1" }]);
  await expect(page.locator(".verdict-box .upgrade")).toHaveCount(0);

  upgrade.release();
  const slip = page.locator(".verdict-box .upgrade");
  await expect(slip.locator(".upgrade-words")).toHaveText("Word upgrade: many → numerous");
  await expect(slip).toContainText("a large number of");
  await expect(slip.locator(".upgrade-goes")).toHaveText("Goes with: on numerous occasions");
  await expect(page.locator(".verdict-box > :last-child")).toHaveClass(/upgrade/); // at the end of the verdict box, as it always was
  await slip.getByRole("button", { name: "Save to word bank" }).click();
  await expect(slip.getByRole("button")).toHaveText("In your word bank");
  expect(saves).toEqual([{ source: "upgrade", taskId: "task-1", phrase: "numerous" }]);
  expect(upgrade.asked).toHaveLength(1); // once
  await expectNoSideScroll(page);
});

test("a not yet: the word upgrade arrives after the verdict too, after the line that says what to fix first", async ({ page }) => {
  const upgrade = await fakeUpgradeRoute(page, { json: { taskId: "task-1", word_upgrade: { from: "many", to: "numerous", meaning: "a large number of" } } });
  await setUp(page, checkAnswer({ passed: false }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.locator(".verdict-box .upgrade .upgrade-words")).toHaveText("Word upgrade: many → numerous");
  await expect(page.locator(".verdict-box .upgrade .upgrade-goes")).toHaveCount(0); // no partners for this word
  await expect(page.locator(".verdict-box > .verdict-lead ~ .upgrade")).toHaveCount(1);
  await expect(page.locator(".verdict-box > :last-child")).toHaveClass(/upgrade/);
  expect(upgrade.asked).toEqual([{ taskId: "task-1" }]);
});

for (const [name, reply] of [
  ["no upgrade (null)", { json: { taskId: "task-1", word_upgrade: null } }],
  ["an error", { status: 500, json: { error: "Something went wrong on the server. Check the server window." } }],
  ["something the page cannot read", { status: 200, body: "not json" }],
]) {
  test("when the upgrade request answers " + name + ", nothing is added and nothing is said", async ({ page }) => {
    const upgrade = await fakeUpgradeRoute(page, reply);
    await checkAndPass(page, freshPassAnswer());
    await expect.poll(() => upgrade.asked.length).toBe(1);
    await page.waitForTimeout(300);
    await expect(page.locator(".verdict-box .upgrade")).toHaveCount(0);
    await expect(page.locator("#message")).toHaveText("");
    await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  });
}

test("an answer that already has its word upgrade (a saved result) draws it at once and does not ask", async ({ page }) => {
  const upgrade = await fakeUpgradeRoute(page, { json: { taskId: "task-1", word_upgrade: LATE_UPGRADE } });
  await checkAndPass(page, passAnswer());
  await expect(page.locator(".verdict-box .upgrade .upgrade-words")).toHaveText("Word upgrade: many → numerous");
  await expect(page.locator(".verdict-box .upgrade .upgrade-goes")).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(upgrade.asked).toHaveLength(0);
});

test("an answer with an empty word upgrade list (the records found none) draws nothing and does not ask", async ({ page }) => {
  const upgrade = await fakeUpgradeRoute(page, { json: { taskId: "task-1", word_upgrade: LATE_UPGRADE } });
  const none = passAnswer();
  none.result.word_upgrade = [];
  await checkAndPass(page, none);
  await page.waitForTimeout(300);
  await expect(page.locator(".verdict-box .upgrade")).toHaveCount(0);
  expect(upgrade.asked).toHaveLength(0);
});

test("a task left open comes back with its word upgrade, and the page does not ask again", async ({ page }) => {
  const upgrade = await fakeUpgradeRoute(page, { json: { taskId: "task-1", word_upgrade: null } });
  const answer = checkAnswer({ passed: false });
  answer.result.word_upgrade = [LATE_UPGRADE];
  await setUp(page, answer);
  await page.goto("/");
  const real = await (await page.request.get("/api/today")).json();
  const open = { taskId: "task-1", topic: real.topic, tries: 1, triesLeft: 4, text: TEXT, result: answer.result, c1Available: true, hintItem: "noun-phrase" };
  await page.route("**/api/today", (route) => route.fulfill({ json: { ...real, open } }));
  await page.reload();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.locator(".verdict-box .upgrade .upgrade-words")).toHaveText("Word upgrade: many → numerous");
  await expect(page.locator(".verdict-box .upgrade .upgrade-goes")).toHaveText("Goes with: on numerous occasions");
  expect(upgrade.asked).toHaveLength(0);
});

test("a newer check replaces the verdict: the upgrade that arrives late for the older check is not added to it", async ({ page }) => {
  let checks = 0;
  await setUp(page, () => ({ json: checkAnswer({ passed: false, tries: ++checks }) }));
  let asks = 0;
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route("**/api/today/upgrade", async (route) => {
    asks++;
    if (asks === 1) {
      await held; // the first check's upgrade is slow
      await route.fulfill({ json: { taskId: "task-1", word_upgrade: LATE_UPGRADE } });
    } else {
      await route.fulfill({ json: { taskId: "task-1", word_upgrade: null } });
    }
  });
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect.poll(() => asks).toBe(1);

  // A second check, before the first upgrade has come: its verdict replaces the first one.
  await editAtEnd(page);
  await page.locator("#check").click();
  await expect.poll(() => asks).toBe(2);
  expect(checks).toBe(2);

  release();
  await page.waitForTimeout(300);
  await expect(page.locator(".verdict-box .upgrade")).toHaveCount(0);
});

// GET /api/today from the real server (empty database), with skill 1 marked as passed.
// With ?skill=<id> the page asks for a practice task: the answer is turned into one.
async function withPassedSkill(page) {
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: url.origin + "/api/today" });
    const json = await response.json();
    json.ladder[0].skills[1].passed = true; // skill 2; skill 1 is the one on screen
    if (url.searchParams.get("skill")) json.kind = "practice";
    await route.fulfill({ response, json });
  });
}

test("the arrows by \"Skill N of 21\" step to the skill before and after, where it can open", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await withPassedSkill(page);
  await page.goto("/");
  const before = page.locator("#ladder .step-prev");
  const after = page.locator("#ladder .step-next");
  // Skill 1 on screen: nothing before it; skill 2 is passed, so the arrow after opens it as practice.
  await expect(page.locator("#ladder .progress-line")).toHaveText("C1 Stage 1 of 5: SentenceSkill 1 of 21");
  await expect(before).toBeDisabled();
  await expect(after).toBeEnabled();
  await expect(after).toHaveAccessibleName(/Skill after this one: Make a careful claim/);
  await after.click();
  await expect(page).toHaveURL(/index\.html\?skill=c1-hedging$/);
});

test("practise a passed skill: point at its bar segment, click it, practise it, then back to today's task", async ({ page }) => {
  const sent = await setUp(page, checkAnswer({ passed: true }));
  await withPassedSkill(page);
  await page.goto("/");
  await expect(page.locator("#practice-back")).toBeHidden();
  await expect(page.locator("#tick-tip")).toBeHidden();

  // Pointing at a segment shows its skill; a passed skill says how to open it.
  const segment = page.locator("#ladder .bar .tick").nth(1);
  await segment.hover();
  await expect(page.locator("#tick-tip")).toContainText("Make a careful claim (hedging)");
  await expect(page.locator("#tick-tip")).toContainText("Passed once");
  await expect(page.locator("#tick-tip")).toContainText("Click to practise it");
  await expectNoSideScroll(page);
  // A skill not passed yet only says so (and is not a link).
  await page.locator("#ladder .bar .tick").nth(5).hover();
  await expect(page.locator("#tick-tip")).toContainText("Not passed yet");
  await expect(page.locator("#tick-tip")).not.toContainText("practise");

  await segment.click();
  await expect(page).toHaveURL(/index\.html\?skill=c1-hedging$/);
  await expect(page.locator("#kicker")).toHaveText("Practice: a skill you have passed");
  await expect(page.locator("#practice-back")).toBeVisible();

  // The check says it is practice; after a pass: back to today's task, or practise it again.
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  expect(sent[0].practice).toBe(true);
  await expect(page.locator(".composer-foot .closed-action")).toHaveText(["Back to today's task", "Practise it again"]);
  await expect(page.locator("#verdict .next")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to today's task" }).click();
  await expect(page).toHaveURL(/index\.html$/);
  await expect(page.locator("#kicker")).toHaveText("Today's skill");
  await expect(page.locator("#practice-back")).toBeHidden();
});

test("a skill I showed in free writing has a dot on its bar segment and says so in the tip", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await withPassedSkill(page); // skill 2 is passed
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.ladder[0].skills[1].freeWriting = 2;
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  const ticks = page.locator("#ladder .bar .tick");
  await expect(ticks.nth(1)).toHaveClass(/free/);
  await expect(ticks.nth(1)).toHaveAccessibleName(/Used in free writing in 2 texts/);
  await expect(ticks.nth(0)).not.toHaveClass(/free/);
  await ticks.nth(1).hover();
  await expect(page.locator("#tick-tip")).toContainText("✓ Used in free writing: 2 texts");
  await ticks.nth(0).hover();
  await expect(page.locator("#tick-tip")).not.toContainText("free writing");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("on a practice page the next skill's bar segment says so and opens today's task", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    // Pretend today's task is skill 3 while the page shows another skill (like a practice page).
    json.kind = "practice";
    json.current = { id: json.ladder[0].skills[2].id, title: "x", position: 3, stage: { stage: 1, name: "Sentence" } };
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  const next = page.locator("#ladder .bar .tick").nth(2);
  await next.hover();
  await expect(page.locator("#tick-tip")).toContainText("Next up: today's skill");
  await expect(page.locator("#tick-tip")).toContainText("Click to go to it");
  await expect(page.locator("#ladder .bar .tick").nth(3)).not.toHaveClass(/can-open/);
  await next.click();
  await expect(page).toHaveURL(/index\.html$/);
  // The click loads the page again, and its /api/today call may still be inside the handler above.
  // Remove the handler and let that call end quietly, so the test does not stop on a disposed response.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("on a review the next skill says it opens after the review, and does not link back to the same page", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.kind = "review";
    json.current = { id: json.ladder[0].skills[2].id, title: "The next skill", position: 3, stage: { stage: 1, name: "Sentence" } };
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  await expect(page.locator("#ladder .tick-flag")).toHaveText("Review");
  await expect(page.locator("#ladder .tick-flag")).toHaveAttribute("title", /The next skill/);
  await expect(page.locator("#kicker")).toHaveText("Review on a new topic");
  const next = page.locator("#ladder .bar .tick").nth(2);
  await expect(next).not.toHaveClass(/can-open/);
  await next.hover();
  await expect(page.locator("#tick-tip")).toContainText("It opens after today's review");
  await expect(page.locator("#tick-tip")).not.toContainText("Click to");
  await expect(page.locator("#ladder .step-next")).toBeDisabled();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("my correct writing is listed newest first, and the passed skill's bar segment counts it", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.ladder[0].skills[0].passed = true;
    json.ladder[0].skills[1].passed = true;
    const tries = [
      { date: "2026-10-12T09:00:00.000Z", topic: "Open-plan offices", text: "The rise of remote work has changed cities.", placement: false },
      { date: "2026-10-10T09:00:00.000Z", topic: "Cities", text: "Their rapid growth worries planners.", placement: false },
    ];
    json.history = { [json.skill.id]: tries, "c1-hedging": tries };
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  // Pointing at the other passed skill says how many correct writings it has.
  await page.locator("#ladder .bar .tick").nth(1).hover();
  await expect(page.locator("#tick-tip")).toContainText("Your correct writing: 2");
  // On the page of a skill I have passed, the list is open under the writing card.
  const fold = page.locator("#skill-history .history-fold");
  await expect(fold.locator("summary")).toHaveText("Your correct writing (2)");
  await expect(fold.locator(".history-text")).toHaveText(["The rise of remote work has changed cities.", "Their rapid growth worries planners."]);
  await expect(fold.locator(".history-meta").first()).toContainText("Open-plan offices");
  await expectNoSideScroll(page);
});

test("on a phone the first tap on a bar segment shows its skill, the second opens it", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await setUp(page, checkAnswer({ passed: true }));
  await withPassedSkill(page);
  await page.goto("/");
  await page.locator("#ladder .bar .tick").nth(1).tap();
  await expect(page.locator("#tick-tip")).toContainText("practise it");
  await expect(page).not.toHaveURL(/skill=/);
  await expectNoSideScroll(page);
  await page.locator("#ladder .bar .tick").nth(1).tap();
  await expect(page).toHaveURL(/index\.html\?skill=c1-hedging$/);
  await context.close();
});

// A finger is not a mouse: on a 360px phone a bar segment is about 10px wide with 3px gaps, so the second tap
// of "tap again to practise it" often landed in a gap or on the next segment and nothing opened (2026-10-25).
test("on a phone the tip has its own big button, so the second tap does not have to hit a thin segment again", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await setUp(page, checkAnswer({ passed: true }));
  await withPassedSkill(page);
  await page.goto("/");
  await page.locator("#ladder .bar .tick").nth(1).tap();
  const go = page.locator("#tick-tip .tick-tip-go");
  await expect(go).toBeVisible();
  await expect(go).toContainText("practise it");
  const size = await go.boundingBox();
  expect(size.height, "a button a thumb can hit").toBeGreaterThanOrEqual(40);
  expect(size.width).toBeGreaterThan(150);
  await page.screenshot({ path: "e2e-output/ladder-tip-phone.png" }); // for a look at the tip with its button
  // The cause of "Tap again to practise it does nothing": the tip let taps through to the card under it
  expect(await page.evaluate(() => {
    const r = document.querySelector("#tick-tip .tick-tip-go").getBoundingClientRect();
    return Boolean(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).closest("#tick-tip"));
  }), "a tap on the tip's button lands on the tip").toBe(true);
  await go.tap();
  await expect(page).toHaveURL(/index\.html\?skill=c1-hedging$/);
  await context.close();
});

test("on a phone a tap in the thin gap between two segments still picks the nearest one, and a tap elsewhere closes the tip", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await setUp(page, checkAnswer({ passed: true }));
  await withPassedSkill(page);
  await page.goto("/");
  const ticks = page.locator("#ladder .bar .tick");
  const a = await ticks.nth(1).boundingBox();
  const b = await ticks.nth(2).boundingBox();
  expect(b.x - (a.x + a.width), "the gap is thin").toBeLessThan(6);
  await page.touchscreen.tap((a.x + a.width + b.x) / 2, a.y + a.height / 2); // right in the gap
  await expect(page.locator("#tick-tip")).toBeVisible();
  // A tap on the writing (outside the bar and the tip) closes it
  await page.touchscreen.tap(180, 700);
  await expect(page.locator("#tick-tip")).toBeHidden();
  await context.close();
});

test("on the page of a skill I have passed, my correct writing is already open under the writing card", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.ladder[0].skills[0].passed = true;
    json.history = { [json.skill.id]: [{ date: "2026-10-12T09:00:00.000Z", topic: "Cities", text: "Their rapid growth worries planners.", placement: false }] };
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  const past = page.locator("#skill-history");
  await expect(past).toBeVisible();
  await expect(past.locator("summary")).toHaveText("Your correct writing (1)");
  await expect(past.locator(".history-text")).toHaveText("Their rapid growth worries planners.");
  await expectNoSideScroll(page);
});

test("a passed try in the history has a button that shows and hides its C1 version", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.ladder[0].skills[0].passed = true;
    json.history = {
      [json.skill.id]: [
        {
          date: "2026-10-12T09:00:00.000Z", topic: "Cities", text: "Their rapid growth worries planners.", placement: false,
          c1: { text: "Their swift expansion concerns planners.", changes: [{ from: "rapid growth", to: "swift expansion", why: "A more precise pair of words." }] },
        },
        { date: "2026-10-10T09:00:00.000Z", topic: "Work", text: "An older try.", placement: false, c1: null },
      ],
    };
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  const past = page.locator("#skill-history");
  const buttons = past.getByRole("button", { name: /C1 version/ });
  await expect(buttons).toHaveCount(1); // the try without a C1 version has no button
  await expect(past.locator(".c1-version")).toHaveCount(0);
  await buttons.click();
  await expect(past.locator(".c1-version")).toBeVisible();
  await expect(past.locator(".c1-version .version.c1")).toContainText("swift expansion");
  await expect(past.locator(".c1-version .changes")).toContainText("A more precise pair of words.");
  await expect(past.locator(".rewrite")).toHaveCount(0);
  await expectNoSideScroll(page);
  await buttons.click();
  await expect(past.locator(".c1-version")).toBeHidden();
  await expect(buttons).toHaveText("Show the C1 version");
});

test("practice for a skill I have not passed shows the server's message and the way back", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await page.goto("/index.html?skill=c1-hedging");
  await expect(page.locator("#page-message")).toHaveText("Could not load today's task. You can practise a skill once you have passed it.");
  await expect(page.locator("#practice-back")).toBeVisible();
});

// The rest card: "Take the C1 level check" only when the whole ladder is done.
async function restingToday(page, ladderDone) {
  await page.route("**/api/today", async (route) => {
    const real = await (await route.fetch()).json();
    await route.fulfill({ json: { ...real, kind: "done", ladderDone, resting: null, grammarFix: null } });
  });
}

test("the ladder is done: the rest card offers the C1 level check", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await restingToday(page, true);
  await page.goto("/");
  await expect(page.locator("#rest-title")).toHaveText("The C1 ladder is done");
  await expect(page.locator("#rest-text")).toHaveText("Every skill is secure.");
  const link = page.locator("#rest-actions").getByRole("link", { name: "Take the C1 level check" });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "level.html");
  await expectNoSideScroll(page);
});

test("nothing more for today with the ladder not done: no level check link", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: true }));
  await restingToday(page, false);
  await page.goto("/");
  await expect(page.locator("#rest-title")).toHaveText("Nothing more for today");
  await expect(page.locator("#rest-actions")).toBeHidden();
});

// Saves a full-page picture in e2e-output/ (to compare with design/today-v2.html by eye),
// and compares it with the saved snapshot.
async function snap(page, testInfo, name) {
  await page.evaluate(() => document.fonts.ready);
  // The side panel scrolls inside itself (smooth scrolling can stop on a different pixel each run),
  // so put it at the top and wait until it has stopped moving.
  await page.evaluate(async () => {
    window.scrollTo(0, 0);
    const side = document.getElementById("today-side");
    if (side) side.scrollTop = 0;
    let last = -1;
    while (!side || side.scrollTop !== last) {
      last = side ? side.scrollTop : 0;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (!side) break;
    }
  });
  await page.screenshot({ path: "e2e-output/" + name + "-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });
  await expect(page).toHaveScreenshot(name + ".png", { fullPage: true });
}

async function writePrototypeText(page) {
  await page.goto("/");
  await openTopicMenu(page);
  await page.getByRole("button", { name: "Different topic" }).click();
  await expect(page.locator("#task em")).toHaveText("working from home");
  await page.locator("#draft").fill(PROTO_TEXT);
}

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots", () => {
    test.use({ colorScheme: scheme });

    test("writing", async ({ page }, testInfo) => {
      await setUp(page, notYetAnswer());
      await writePrototypeText(page);
      await expect(page.locator("#draft")).toBeFocused();
      await expectNoSideScroll(page);
      await snap(page, testInfo, "today-writing-" + scheme);
    });

    test("word bank pieces: words for this topic and try to use", async ({ page }, testInfo) => {
      await setUp(page, notYetAnswer());
      await withTryToUse(page);
      await page.goto("/");
      await page.getByRole("button", { name: "Words for this topic" }).click();
      await expect(page.locator("#word-list li")).toHaveCount(6);
      await expectNoSideScroll(page);
      await snap(page, testInfo, "today-words-" + scheme);
    });

    test("not yet", async ({ page }, testInfo) => {
      await setUp(page, notYetAnswer());
      await writePrototypeText(page);
      await page.locator("#check").click();
      await expect(page.locator(".verdict-word")).toHaveText("Not yet");
      await page.locator("#check").blur();
      await expectNoSideScroll(page);
      await snap(page, testInfo, "today-not-yet-" + scheme);
    });

    test("meets C1 with the C1 version", async ({ page }, testInfo) => {
      await setUp(page, passAnswer());
      await page.goto("/");
      await openTopicMenu(page);
  await page.getByRole("button", { name: "Different topic" }).click();
      await page.locator("#draft").fill(PASS_TEXT);
      await page.locator("#check").click();
      await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
      await expectNoSideScroll(page);
      await snap(page, testInfo, "today-pass-" + scheme);
    });

    test("after Show me a C1 version", async ({ page }, testInfo) => {
      await setUp(page, notYetAnswer());
      await page.route("**/api/today/reveal", (route) => route.fulfill({ json: { taskId: "task-1", c1Version: PROTO_C1, closed: true } }));
      await writePrototypeText(page);
      await page.locator("#check").click();
      await page.getByRole("button", { name: "Show me a C1 version" }).click();
      await expect(page.locator(".c1-version")).toBeVisible();
      await page.getByRole("button", { name: "Try it on a new topic" }).blur();
      await expectNoSideScroll(page);
      await snap(page, testInfo, "today-c1-version-" + scheme);
    });
  });
}

// ---- Think first and the tabs (pilot skills: c1-cause-chain, c1-example-comment) ----
// The server's page for the cause chain skill is built from the real code (todayPage), so the rows,
// notes, tests and linking words are the curriculum's own. The AI calls are faked in the browser.
const { loadCurriculum } = require("../curriculum");
const { todayPage } = require("../today");
const { todayWords } = require("../word-bank");

const CURRICULUM = loadCurriculum();
const PILOT_ID = "c1-cause-chain";
const NOTES_JUMP = ["people sleep less", "tired brain, more mistakes at work", "companies cut jobs"];
const NOTES_READY = ["people sleep less", "tired brain, more mistakes at work", "mistakes cost the company money, so it cuts jobs"];

// Every skill before the pilot is secure (passed on 2 days), so the cause chain is today's skill.
function pilotTodayPage() {
  const skills = CURRICULUM.curriculum.skills;
  const before = skills.slice(0, skills.findIndex((s) => s.id === PILOT_ID));
  const attempts = [];
  before.forEach((skill, i) => {
    for (const day of [1, 2]) attempts.push({ taskId: "t" + i + "-" + day, skillId: skill.id, topic: skill.topics[0], text: "x", result: { summary: "x" }, passed: true, date: new Date(2026, 9, day, 9).toISOString() });
  });
  const page = todayPage(CURRICULUM.curriculum, attempts, new Date(2026, 9, 11, 15));
  return { ...page, words: todayWords([], CURRICULUM.coreWords, PILOT_ID), grammarFix: null, thinkCheck: null };
}

// What the server says about my notes: every arrow clear, or (jump) a jump after the second note.
function thinkResult(notes, jump) {
  const filled = notes.filter((n) => n !== "");
  const arrows = filled.slice(1).map((note, i) => {
    const fault = jump && i === 1;
    return { fromIndex: i, toIndex: i + 1, from: filled[i], to: note, status: fault ? "jump" : "clear", questions: fault ? ["What do the mistakes cost the company?"] : [] };
  });
  return { rows: filled.map((n, i) => ({ index: i, id: "r" + i, note: n, ok: true, reason: "" })), arrows, ready: !jump, toFix: jump ? 1 : 0, reused: false, checksLeft: 4 };
}

// The pilot page with fake think and check routes. thinkSent / checkSent keep what the page sent.
async function setUpPilot(page, { checkPassed = false } = {}) {
  const thinkSent = [];
  const checkSent = [];
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/today", (route) => route.fulfill({ json: pilotTodayPage() }));
  await page.route("**/api/today/think", async (route) => {
    const body = JSON.parse(route.request().postData());
    thinkSent.push(body);
    const filled = body.notes.map((n) => n.trim()).filter((n) => n !== "");
    await route.fulfill({ json: thinkResult(filled, filled[2] === "companies cut jobs") });
  });
  await page.route("**/api/today/check", async (route) => {
    checkSent.push(JSON.parse(route.request().postData()));
    const answer = checkAnswer({ passed: checkPassed });
    answer.result.verdicts = [
      { id: "chain", verdict: checkPassed ? "met" : "not_yet", evidence: "Online shopping", reason: "Your sentences show one step, not two.", how_to_fix: checkPassed ? "" : "Add the step between the two.", example: "", questions: [] },
      { id: "varied", verdict: "met", evidence: "destroys small shops", reason: "You use two different links.", how_to_fix: "", example: "" },
      { id: "logical", verdict: "met", evidence: "every town", reason: "Each step follows.", how_to_fix: "", example: "" },
      { id: "accuracy", verdict: "met", evidence: "in every town", reason: "No mistakes.", how_to_fix: "", example: "" },
    ];
    answer.hintItem = checkPassed ? null : "chain";
    await route.fulfill({ json: answer });
  });
  return { thinkSent, checkSent };
}

async function fillNotes(page, notes) {
  for (let i = 0; i < notes.length; i++) await page.locator("#think-note-" + i).fill(notes[i]);
}

// A phone starts with the tabs folded: open Think first.
async function openThinkTab(page) {
  if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
  await expect(page.locator("#think-panel")).toBeVisible();
}

test("a pilot skill has the tabs: The skill and Think first, with their statuses, and a task label with no number", async ({ page }, testInfo) => {
  await setUpPilot(page);
  await page.goto("/");
  await expect(page.getByRole("tablist")).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(page.locator("#tab-skill")).toContainText("The skill");
  await expect(page.locator("#tab-skill")).toContainText("Read first");
  await expect(page.locator("#tab-think")).toContainText("Think first");
  await expect(page.locator("#tab-think")).toContainText("Not checked yet");
  await expect(page.locator("#tab-feedback")).toBeHidden();
  const badge = await page.locator("#task-meta").evaluate((node) => getComputedStyle(node, "::before").display);
  expect(badge).toBe("none");
  if (testInfo.project.name === "desktop") {
    // A wide screen: Think first is open by default, beside the writing.
    await expect(page.locator("#tab-think")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#think-panel")).toBeVisible();
    await expect(page.locator("#skill")).toBeHidden();
    const sideLeft = await page.locator("#today-side").evaluate((node) => node.getBoundingClientRect().left);
    const writeLeft = await page.locator("#composer").evaluate((node) => node.getBoundingClientRect().left);
    expect(sideLeft).toBeGreaterThan(writeLeft);
    // The ladder bar is on top of both columns, full width, and the writing card and the tabs start at the same height.
    const ladder = await page.locator("#ladder").boundingBox();
    const write = await page.locator(".write-step").boundingBox();
    const tabs = await page.locator("#side-tabs").boundingBox();
    const sideBox = await page.locator("#today-side").boundingBox();
    expect(ladder.y + ladder.height).toBeLessThanOrEqual(Math.min(write.y, tabs.y));
    expect(ladder.x).toBeLessThanOrEqual(write.x);
    expect(ladder.x + ladder.width).toBeGreaterThanOrEqual(sideBox.x + sideBox.width - 1);
    expect(Math.abs(write.y - tabs.y)).toBeLessThanOrEqual(1);
  } else {
    // A phone starts folded, so the tabs and the top of the writing box are on the first screen.
    await expect(page.locator("#tab-think")).toHaveAttribute("aria-selected", "false");
    await expect(page.locator("#think-panel")).toBeHidden();
    const box = await page.locator("#draft").boundingBox();
    expect(box.y).toBeLessThan(page.viewportSize().height - 80);
    // A second tap on the open tab folds it again.
    await page.locator("#tab-think").click();
    await expect(page.locator("#think-panel")).toBeVisible();
    await page.locator("#tab-think").click();
    await expect(page.locator("#think-panel")).toBeHidden();
  }
  await expectNoSideScroll(page);
});

test("the tabs are real ARIA tabs: arrow keys move between them, and the skill tab holds the model's thinking notes", async ({ page }) => {
  await setUpPilot(page);
  await page.goto("/");
  await openThinkTab(page);
  await page.locator("#tab-think").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#tab-skill")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#tab-skill")).toBeFocused();
  await expect(page.locator("#skill")).toBeVisible();
  await expect(page.locator("#skill")).toHaveAttribute("role", "tabpanel");
  await expect(page.locator("#think-panel")).toBeHidden();
  await expect(page.locator("#skill-title")).toHaveText("Explain a chain of causes and effects");
  await expect(page.locator("#model-notes")).toContainText("How the writer thought about it");
  await expect(page.locator("#model-notes li")).toHaveCount(4);
  // The self-tests are in Think first, not in the skill card.
  await expect(page.locator("#skill")).not.toContainText("Tips for a strong plan");
  await page.keyboard.press("End");
  await expect(page.locator("#tab-think")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(page.locator("#tab-skill")).toHaveAttribute("aria-selected", "true");
  await page.locator("#tab-think").click();
  await page.getByText("Tips for a strong plan").click();
  await expect(page.locator(".tests-list li")).toHaveCount(3);
  await expect(page.locator(".tests-list")).toContainText("Gap test");
});

test("Check my thinking: a jump is shown once on its arrow with a question; fixing it gives the plan with linking words", async ({ page }) => {
  const sent = await setUpPilot(page);
  await page.goto("/");
  await openThinkTab(page);
  // Three needed rows, the optional one behind "+ add a step".
  await expect(page.locator(".t-row")).toHaveCount(3);
  // The card says what to do and names the topic (on a phone it comes before the task).
  await expect(page.locator(".t-intro-title")).toHaveText("Plan your idea first");
  await expect(page.locator(".t-intro-topic")).toHaveText("Your topic: " + pilotTodayPage().topic);
  // Each step: its number and question as the box's label, then an example on another topic.
  await expect(page.locator(".t-row").first().locator(".t-num")).toHaveText("1");
  await expect(page.locator(".t-row").first().locator(".t-q")).toHaveText("What happens or changes first?");
  await expect(page.getByLabel("Step 1: What happens or changes first?")).toHaveAttribute("id", "think-note-0");
  await expect(page.locator(".t-row").first().locator(".t-eg")).toHaveText("Example: The town library closes.");
  await expect(page.locator(".t-how").first()).toHaveText("how exactly?");
  await fillNotes(page, NOTES_JUMP);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("1 to fix");
  await expect(page.locator(".t-tag.bad")).toHaveText("Jump");
  // The jump is shown under the note that must change (note 3), with one plain sentence and its
  // question; notes 1 and 2 say "✓ This step works". Nothing is written between two notes.
  const third = page.locator(".t-row").nth(2).locator("+ .t-result");
  await expect(third).toContainText("A step is missing");
  await expect(third.locator(".ask")).toContainText("What do the mistakes cost the company?");
  await expect(page.locator(".t-row.flag")).toHaveCount(1);
  await expect(page.locator(".t-row").nth(2)).toHaveClass(/flag/);
  await expect(page.locator(".t-tag.ok")).toHaveCount(2);
  await expect(page.locator(".t-arrow .t-tag")).toHaveCount(0);
  expect(sent.thinkSent[0]).toMatchObject({ skillId: PILOT_ID, notes: [...NOTES_JUMP, ""] });
  // Changing the notes makes the old verdicts stale: back to "Not checked yet".
  await page.locator("#think-note-2").fill(NOTES_READY[2]);
  await expect(page.locator("#tab-think")).toContainText("Not checked yet");
  await expect(page.locator(".t-tag.bad")).toHaveCount(0);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("✓ Ready");
  // The full plan, every step, with the linking words on the arrows, and Edit.
  await expect(page.locator(".plan-list .p-step")).toHaveCount(3);
  await expect(page.locator(".plan-list .p-step").nth(2)).toHaveText(NOTES_READY[2]);
  await expect(page.locator(".plan-list .lw").first()).toHaveText("As a result, ...");
  await expect(page.locator(".plan-list .lw").nth(2)).toHaveText("This, in turn, ...");
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.locator("#think-note-0")).toHaveValue("people sleep less");
  await expect(page.locator(".plan-list")).toBeHidden();
});

test("F6: a Think first result has a folded 'Rate this check' vote that names the skill and topic; a new result gets a new vote", async ({ page }) => {
  await setUpPilot(page);
  const reports = [];
  await page.route("**/api/report", async (route) => {
    reports.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: { saved: true } });
  });
  await page.goto("/");
  await openThinkTab(page);
  // No result yet, no vote.
  await expect(page.locator(".t-vote")).toBeHidden();
  await fillNotes(page, NOTES_JUMP);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator(".t-vote")).toBeVisible();
  await expect(page.locator(".t-vote").getByRole("button", { name: "Helpful", exact: true })).toBeHidden(); // folded
  await page.locator(".t-vote").getByRole("button", { name: "Rate this check" }).click();
  await page.locator(".t-vote").getByRole("button", { name: "Helpful", exact: true }).click();
  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]).toMatchObject({ where: "think", vote: "helpful", skillId: PILOT_ID, topic: pilotTodayPage().topic });
  // Fixing the notes and checking again brings a fresh, folded vote.
  await page.locator("#think-note-2").fill(NOTES_READY[2]);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("✓ Ready");
  await expect(page.locator(".t-vote").getByRole("button", { name: "Rate this check" })).toBeVisible();
  await expect(page.locator(".t-vote").getByText("✓ Helpful")).toHaveCount(0);
});

test("an empty check shows a calm line and sends nothing", async ({ page }) => {
  const sent = await setUpPilot(page);
  await page.goto("/");
  await openThinkTab(page);
  await page.locator("#think-note-0").fill("only one step");
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator(".t-error")).toHaveText("Write at least two steps first, then check your thinking.");
  expect(sent.thinkSent).toHaveLength(0);
});

test("Skip thinking: the tab says Skipped, and the writing check is sent without notes", async ({ page }) => {
  const sent = await setUpPilot(page);
  await page.goto("/");
  await openThinkTab(page);
  await fillNotes(page, NOTES_JUMP);
  await page.getByRole("button", { name: "Skip thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("Skipped");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toBeVisible();
  expect(sent.checkSent[0].notes).toBeUndefined();
});

test("after Check my writing the Feedback tab appears, opens by itself and holds the usual feedback; the notes go with the writing", async ({ page }) => {
  const sent = await setUpPilot(page);
  await page.goto("/");
  await openThinkTab(page);
  await fillNotes(page, NOTES_READY);
  await page.getByRole("button", { name: "Check my thinking" }).click();
  await expect(page.locator("#tab-think")).toContainText("✓ Ready");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator("#tab-feedback")).toBeVisible();
  await expect(page.locator("#tab-feedback")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#tab-feedback")).toContainText("Not yet");
  await expect(page.getByRole("tab")).toHaveCount(3);
  await expect(page.locator("#verdict")).toBeVisible();
  await expect(page.locator("#verdict")).toHaveAttribute("role", "tabpanel");
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.locator("#verdict .item").first()).toBeVisible();
  expect(sent.checkSent[0].notes).toEqual(NOTES_READY.concat([""]));
  // Back to Think first: the feedback hides, and the plan is still there.
  await page.locator("#tab-think").click();
  await expect(page.locator("#verdict")).toBeHidden();
  await expect(page.locator(".plan-list .p-step")).toHaveCount(3);
  await page.locator("#tab-feedback").click();
  await expect(page.locator(".verdict-word")).toBeVisible();
  await expectNoSideScroll(page);
});

test("a normal skill keeps the page exactly as it was: no tabs, the skill band and the feedback as before", async ({ page }) => {
  await setUp(page, checkAnswer({ passed: false }));
  await page.goto("/");
  await expect(page.locator("#side-tabs")).toBeHidden();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.locator("#think-panel")).toBeHidden();
  await expect(page.locator("#skill")).toBeVisible();
  await expect(page.locator(".skill-band")).toBeVisible();
  await expect(page.locator("#skill")).toHaveAttribute("aria-labelledby", "skill-title");
  await expect(page.locator("#today-side")).not.toHaveClass(/tabs-on/);
  const badge = await page.locator("#task-meta").evaluate((node) => getComputedStyle(node, "::before").display);
  expect(badge).not.toBe("none");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.getByRole("tab")).toHaveCount(0);
});

for (const scheme of ["light", "dark"]) {
  test.describe("Think first screenshots, " + scheme, () => {
    test.use({ colorScheme: scheme });

    test("checked, with a jump", async ({ page }, testInfo) => {
      await setUpPilot(page);
      await page.goto("/");
      await openThinkTab(page);
      await fillNotes(page, NOTES_JUMP);
      await page.getByRole("button", { name: "Check my thinking" }).click();
      await expect(page.locator(".t-tag.bad")).toHaveText("Jump");
      await page.locator(".btn-think").blur();
      await expectNoSideScroll(page);
      await snap(page, testInfo, "today-think-jump-" + scheme);
    });

    test("ready, with the plan", async ({ page }, testInfo) => {
      await setUpPilot(page);
      await page.goto("/");
      await openThinkTab(page);
      await fillNotes(page, NOTES_READY);
      await page.getByRole("button", { name: "Check my thinking" }).click();
      await expect(page.locator(".plan-list .p-step")).toHaveCount(3);
      await page.locator("#draft").fill(TEXT);
      await page.locator("#draft").blur();
      await expectNoSideScroll(page);
      await snap(page, testInfo, "today-think-ready-" + scheme);
    });

    test("the skill tab and the feedback tab", async ({ page }, testInfo) => {
      await setUpPilot(page);
      await page.goto("/");
      await page.locator("#tab-skill").click();
      await expect(page.locator("#skill")).toBeVisible();
      await snap(page, testInfo, "today-think-skill-" + scheme);
      await page.locator("#draft").fill(TEXT);
      await page.locator("#check").click();
      await expect(page.locator(".verdict-word")).toHaveText("Not yet");
      await page.locator("#check").blur();
      await snap(page, testInfo, "today-think-feedback-" + scheme);
    });
  });
}

test("Your focus on a skill with tabs: its own tab, which the journey line opens", async ({ page }, testInfo) => {
  await setUpPilot(page);
  await page.route("**/api/today", (route) => route.fulfill({ json: { ...pilotTodayPage(), focus: FOCUS } }));
  await page.goto("/");
  const tab = page.locator("#tab-focus");
  await expect(tab).toBeVisible();
  await expect(tab).toContainText("Your focus");
  await expect(page.locator("#focus-panel")).toBeHidden();
  await page.locator("#ladder button.focus-line").click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#focus-panel")).toBeVisible();
  await expect(page.locator("#focus-panel")).toHaveAttribute("role", "tabpanel");
  await expect(page.locator("#think-panel")).toBeHidden();
  await expect(page.locator("#focus-panel h2")).toHaveText("Say the exact change, not a general result.");
  await page.screenshot({ path: "e2e-output/today-focus-tab-" + testInfo.project.name + ".png", fullPage: false });
  // The arrow keys move between the tabs as before.
  await tab.press("ArrowRight");
  await expect(page.locator("#tab-skill")).toHaveAttribute("aria-selected", "true");
});

// ---- Stage 2 of both ladders (COACH-SPREAD, slice 1): which skills have the Think first tabs ----
// Think first only on the skills that train a thinking move; the skills that are mostly about wording (summary nouns,
// punctuation) keep today's page with no tabs, and the first skill of each ladder (stage 1) has neither the tabs nor the coach.
const { todayPageFor } = require("./stage2-harness");

for (const [level, skillId, topic, title] of [
  ["C1", "c1-summary-nouns", "electric cars", "Link back with this + a noun"],
  ["C1", "c1-punctuation", "cycling to work", "Punctuate long sentences so they are easy to read"],
]) {
  test("stage 2 skill without Think first (" + skillId + "): the skill card as before, no tabs", async ({ page }) => {
    await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: level, goal: "General" } } }));
    await page.route("**/api/today", (route) => route.fulfill({ json: todayPageFor(level, skillId, topic) }));
    await page.goto("/");
    await expect(page.locator("#skill-title")).toHaveText(title);
    await expect(page.locator("#skill")).toBeVisible();
    await expect(page.locator("#side-tabs")).toBeHidden();
    await expect(page.locator("#tab-think")).toBeHidden();
    await expect(page.locator("#think-panel")).toBeHidden();
    await expect(page.locator("#draft")).toBeVisible();
  });
}

test("stage 1 skills have no coach: the first skill of the C1 ladder keeps the normal list after a not yet", async ({ page }) => {
  const pageData = await page.request.get("/api/today").then((r) => r.json());
  expect(pageData.coachMode).toBe(false);
  expect(pageData.skill.think).toBeNull();
});

// ---- Stage 3 of both ladders (COACH-SPREAD, slice 2): every skill has the Think first tabs and a plan ----
const STAGE3_PAGES = [
  ["C1", "c1-controlling-idea", "why people move to big cities", "Open a paragraph with a clear point", 3],
  ["C1", "c1-counterargument", "banning advertising aimed at children", "Present the other side fairly, then answer it", 3],
  ["C1", "c1-problem-solution", "litter in public parks", "Problem, cause and solution", 4],
  ["C1", "c1-abstract-idea", "fairness at work", "Explain an abstract idea clearly", 4],
  ["B2", "b2-main-idea", "family meals", "Start a paragraph with its main idea", 3],
  ["B2", "b2-pros-cons", "living in a small village", "Give advantages and disadvantages", 3],
  ["B2", "b2-problem-solution", "plastic on beaches", "Explain a problem and suggest a solution", 4],
];
for (const [level, skillId, topic, title, rows] of STAGE3_PAGES) {
  test("stage 3 skill (" + skillId + "): the skill card, the Think first tab with its plan of " + rows + " steps, and a writing box", async ({ page }) => {
    await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: level, goal: "General" } } }));
    await page.route("**/api/today", (route) => route.fulfill({ json: todayPageFor(level, skillId, topic) }));
    await page.goto("/");
    await expect(page.locator("#skill-title")).toHaveText(title);
    await expect(page.locator("#tab-think")).toBeVisible();
    if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
    await expect(page.locator("#think-panel")).toBeVisible();
    await expect(page.locator(".t-q")).toHaveCount(rows);
    await expect(page.locator(".t-eg")).toHaveCount(rows);
    await expect(page.locator(".t-how")).toHaveText(new Array(rows - 1).fill("does it fit?"));
    await expect(page.locator("#draft")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

// ---- Stage 4 of both ladders (COACH-SPREAD, slice 3): four skills have the Think first tabs and a plan, the two formal-style
// skills (wording skills) keep the plain skill card ----
const STAGE4_PAGES = [
  ["C1", "c1-developed-argument", "children under 14 should not own smartphones", "A fully developed argument", 6],
  ["C1", "c1-weigh-and-judge", "Are exams a fair way to measure ability?", "Compare two views and decide", 4],
  ["B2", "b2-argue-opinion", "a tax on sugary drinks", "Argue your opinion with two reasons", 5],
  ["B2", "b2-other-view", "shops that no longer take cash", "Mention the other view, then answer it", 3],
];
for (const [level, skillId, topic, title, rows] of STAGE4_PAGES) {
  test("stage 4 skill (" + skillId + "): the Think first tab with its plan of " + rows + " steps, and a writing box", async ({ page }) => {
    await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: level, goal: "General" } } }));
    await page.route("**/api/today", (route) => route.fulfill({ json: todayPageFor(level, skillId, topic) }));
    await page.goto("/");
    await expect(page.locator("#skill-title")).toHaveText(title);
    await expect(page.locator("#tab-think")).toBeVisible();
    if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
    await expect(page.locator(".t-q")).toHaveCount(rows);
    await expect(page.locator(".t-how")).toHaveText(new Array(rows - 1).fill("does it fit?"));
    await expect(page.locator("#draft")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
for (const [level, skillId, topic, title] of [
  ["C1", "c1-formal-register", "the role of museums today", "Write in a formal style"],
  ["B2", "b2-formal-style", "cleaner streets in your town", "Write in a formal style"],
]) {
  test("stage 4 wording skill (" + skillId + "): the skill card as before, no Think first tabs", async ({ page }) => {
    await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: level, goal: "General" } } }));
    await page.route("**/api/today", (route) => route.fulfill({ json: todayPageFor(level, skillId, topic) }));
    await page.goto("/");
    await expect(page.locator("#skill-title")).toHaveText(title);
    await expect(page.locator("#side-tabs")).toBeHidden();
    await expect(page.locator("#tab-think")).toBeHidden();
    await expect(page.locator("#draft")).toBeVisible();
  });
}

// ---- Stage 5 of both ladders (COACH-SPREAD, slice 4): every essay skill has the Think first tabs and an essay plan ----
const STAGE5_PAGES = [
  ["C1", "c1-essay-introduction", "Should advertising be banned in public places?", "Open an essay with a clear answer", 5],
  ["C1", "c1-essay-paragraphing", "Are online friendships as valuable as real-life ones?", "Organise and link body paragraphs", 5],
  ["C1", "c1-essay-conclusion", "Should schools start later in the morning?", "End an essay without repeating yourself", 5],
  ["B2", "b2-essay-intro", "Is it better to live alone or with other people?", "Start an essay and give your view", 5],
  ["B2", "b2-essay-body", "Is reading books better than watching films?", "Write clear body paragraphs", 5],
  ["B2", "b2-essay-conclusion", "Should shops close on Sundays?", "End your essay clearly", 4],
];
for (const [level, skillId, topic, title, rows] of STAGE5_PAGES) {
  test("stage 5 skill (" + skillId + "): the Think first tab with its essay plan of " + rows + " steps, and a writing box", async ({ page }) => {
    await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: level, goal: "General" } } }));
    await page.route("**/api/today", (route) => route.fulfill({ json: todayPageFor(level, skillId, topic) }));
    await page.goto("/");
    await expect(page.locator("#skill-title")).toHaveText(title);
    await expect(page.locator("#tab-think")).toBeVisible();
    if ((await page.locator("#tab-think").getAttribute("aria-selected")) !== "true") await page.locator("#tab-think").click();
    await expect(page.locator(".t-q")).toHaveCount(rows);
    await expect(page.locator(".t-how")).toHaveText(new Array(rows - 1).fill("does it fit?"));
    await expect(page.locator("#draft")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

// ---- Then and now (public/then-now.js, then-now.js on the server) ----
// After a pass the check answer may carry `thenNow`: my old sentence next to today's on the same point. The server
// finds it (code only); the page draws it under the verdict, before the C1 version. The check is faked here.
const OLD_SENTENCE = "Remote work has changed how companies treat employees.";
const THEN_NOW = {
  skillId: "c1-noun-phrase",
  item: "noun-phrase",
  itemName: "Start with the idea as a noun",
  sameTopic: true,
  then: { label: "21 Oct", sentence: OLD_SENTENCE },
  now: { sentence: PASS_TEXT },
  changed: [{ start: 0, end: 19 }, { start: 36, end: 47 }, { start: 58, end: 106 }],
};
const NEW_WORDS = ["The rapid spread of", "forced many", "to rethink how they manage and trust their staff"];
const SAME_IDEA = "Same idea, now said like a C1 writer. That is your progress, in your own words.";

function passWithPair(pair = THEN_NOW) {
  const answer = passAnswer();
  if (pair) answer.thenNow = pair;
  return answer;
}

async function passOnToday(page, answer) {
  await setUp(page, answer);
  await page.goto("/");
  await openTopicMenu(page);
  await page.getByRole("button", { name: "Different topic" }).click();
  await page.locator("#draft").fill(PASS_TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText(/^Meets (C1|B2)!$/);
}

test("Then and now: after a pass the old sentence sits next to today's, right under the verdict", async ({ page }) => {
  await passOnToday(page, passWithPair());
  const card = page.locator("#verdict .then-now");
  await expect(card).toBeVisible();
  await expect(card.locator(".then-now-title")).toHaveText("Then and now");
  await expect(card.locator(".tn-then .tn-when")).toHaveText("21 Oct");
  await expect(card.locator(".tn-then p")).toHaveText(OLD_SENTENCE);
  await expect(card.locator(".tn-now .tn-when")).toHaveText("Today");
  await expect(card.locator(".tn-now p")).toHaveText(PASS_TEXT);
  await expect(card.locator(".tn-now .tn-new")).toHaveText(NEW_WORDS); // only the new words carry the stroke
  await expect(card.locator(".tn-then .tn-new")).toHaveCount(0);
  await expect(card.locator(".tn-note")).toHaveText(SAME_IDEA);
  // Between the verdict and the C1 version.
  expect(await page.evaluate(() => {
    const kids = [...document.getElementById("verdict").children];
    return [kids.findIndex((el) => el.classList.contains("verdict-box")), kids.findIndex((el) => el.classList.contains("then-now")), kids.findIndex((el) => el.classList.contains("c1-version"))];
  })).toEqual([0, 1, 2]);
  await expectNoSideScroll(page);
});

test("Then and now: the new words sweep with the green highlighter as part of the pass moment", async ({ page }) => {
  await passOnToday(page, passWithPair());
  const fresh = page.locator("#verdict .then-now .tn-new");
  await expect(fresh).toHaveCount(3);
  for (const span of await fresh.all()) await expect(span).toHaveClass(/moment-swipe/);
  // One moment for the pass (medium), no extra moment and no extra sound for the card.
  expect(await page.evaluate(() => window.Moments.played.map((m) => m.size))).toEqual(["medium"]);
});

test("Then and now: a pair on another topic says 'same skill', not 'same idea'", async ({ page }) => {
  await passOnToday(page, passWithPair({ ...THEN_NOW, sameTopic: false }));
  await expect(page.locator("#verdict .then-now .tn-note")).toHaveText("Same skill, now said like a C1 writer. That is your progress, in your own words.");
});

test("Then and now: a B2 learner reads B2", async ({ page }) => {
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), level: "B2" } });
  });
  await passOnToday(page, passWithPair());
  await expect(page.locator(".verdict-word")).toHaveText("Meets B2!");
  await expect(page.locator("#verdict .then-now .tn-note")).toHaveText("Same idea, now said like a B2 writer. That is your progress, in your own words.");
});

test("Then and now: no card without a pair, after a not-yet, or after a pass the coach helped with", async ({ page }) => {
  await passOnToday(page, passWithPair(null));
  await expect(page.locator(".then-now")).toHaveCount(0);
  await expect(page.locator("#verdict .c1-version")).toBeVisible();

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await setUp(page, { ...checkAnswer({ passed: false }), thenNow: THEN_NOW }); // never sent for a not-yet; the page ignores it too
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.locator(".then-now")).toHaveCount(0);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await setUp(page, { ...passWithPair(), passed: false, helpedPass: true }); // saved as not passed, closed
  await page.goto("/");
  await page.locator("#draft").fill(PASS_TEXT);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toContainText("with help");
  await expect(page.locator(".then-now")).toHaveCount(0);
});

test("Then and now: the label sits beside the sentence on a wide screen and above it on a phone, with no side scroll", async ({ page }) => {
  await passOnToday(page, passWithPair());
  // Both boxes in one go: the page may still be scrolling to the verdict between two separate measurements.
  const { label, sentence } = await page.evaluate(() => {
    const row = document.querySelector("#verdict .then-now .tn-then");
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return { label: box(row.querySelector(".tn-when")), sentence: box(row.querySelector("p")) };
  });
  if (page.viewportSize().width > 560) {
    expect(sentence.x).toBeGreaterThan(label.x + label.width - 1); // beside it
    expect(Math.abs(sentence.y - label.y)).toBeLessThan(12);
  } else {
    expect(sentence.y).toBeGreaterThanOrEqual(label.y + label.height - 1); // stacked
    expect(Math.abs(sentence.x - label.x)).toBeLessThan(2);
  }
  await expectNoSideScroll(page);
});

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " screenshots, Then and now", () => {
    test.use({ colorScheme: scheme });

    test("the Then and now card under the verdict", async ({ page }, testInfo) => {
      await passOnToday(page, passWithPair());
      await page.locator("#check").blur();
      await page.evaluate(() => document.fonts.ready);
      const card = page.locator("#verdict .then-now");
      await card.screenshot({ path: "e2e-output/today-then-now-" + scheme + "-" + testInfo.project.name + ".png", animations: "disabled" });
      await expect(card).toHaveScreenshot("today-then-now-" + scheme + ".png", { animations: "disabled" });
    });
  });
}

// ---- Slips: the right words, "Good to fix" on stages 1-2, and "I think this is right" (2026-10-24) ----
// The audit of the owner's 137 live tries found a third of the not-yets blocked by one small slip alone, riddles
// instead of the right word for a slip, and the same text judged pass and not yet on one day.

// A stage 1 not-yet whose only not-yet point is the accuracy line (marked blocks: false by the server) plus one
// other issue: nothing stops the pass but the missing capital, so both slips are "Good to fix".
function slipsAnswer() {
  const answer = notYetAnswer();
  answer.result.on_topic = { verdict: "met", reason: "About working from home." };
  answer.result.verdicts[3] = { id: "accuracy", verdict: "not_yet", evidence: "has caused", reason: "Two slips, one is allowed: 'a results' and 'in USA'.", blocks: false };
  return answer;
}

test("a stage 1 slip is 'Good to fix', never 'Needed to pass'; the right words come from the records and replace the riddle button", async ({ page }) => {
  await setUp(page, slipsAnswer());
  let asked = 0;
  await page.route("**/api/today/upgrade", async (route) => {
    asked++;
    await route.fulfill({ json: { taskId: "task-1", word_upgrade: null, slips: [{ words: "a results", fix: "a result" }, { words: "major shift", fix: "major change" }] } });
  });
  await writePrototypeText(page);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  const items = page.locator(".items .item");
  // The missing capital is the one thing needed; the accuracy line and the other issue are good to fix.
  await expect(items.nth(0)).toContainText("Capital letter at the start");
  await expect(items.nth(0).locator(".need")).toHaveText("Needed to pass");
  await expect(items.nth(1).locator(".need")).toHaveText("Good to fix");
  await expect(items.nth(2).locator(".need")).toHaveText("Good to fix");
  await expect(page.locator(".group-lead")).toContainText("Fix every “Needed to pass” point");
  // The right words: all pairs under the accuracy line, the matching pair under the other issue, shown at once.
  await expect.poll(() => asked).toBe(1);
  await items.nth(1).getByRole("button").first().click(); // open the folded accuracy item
  await expect(items.nth(1).locator(".right-words")).toContainText("Right words: a results → a result; major shift → major change");
  await items.nth(2).getByRole("button").first().click();
  await expect(items.nth(2).locator(".right-slot .right-words")).toHaveText("Right words: major shift → major change");
  await expect(items.nth(2).getByRole("button", { name: "Show the right words" })).toBeHidden();
});

test("“I think this is right”: a second check of the same text, the kinder verdict counts, no try used", async ({ page }) => {
  const sent = await setUp(page, notYetAnswer());
  const rechecks = [];
  await page.route("**/api/today/recheck", async (route) => {
    rechecks.push(JSON.parse(route.request().postData()));
    await route.fulfill({ json: { ...passAnswer(), tries: 1, triesLeft: 4, recheck: { flipped: ["topic"], agreed: false } } });
  });
  await writePrototypeText(page);
  await page.locator("#check").click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  const again = page.getByRole("button", { name: "I think this is right" });
  await expect(again).toBeVisible();
  await expect(page.locator(".next .small")).toContainText("A second check runs, and the kinder answer counts.");
  await again.click();
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  expect(rechecks).toEqual([{ taskId: "task-1" }]);
  expect(sent).toHaveLength(1); // no new check, no try used
});

test("a second check that agrees: the points stand, the button is gone and the line says so", async ({ page }) => {
  await setUp(page, notYetAnswer());
  await page.route("**/api/today/recheck", async (route) => {
    const answer = notYetAnswer();
    answer.result.recheck = { flipped: [], agreed: true };
    await route.fulfill({ json: { ...answer, recheck: { flipped: [], agreed: true } } });
  });
  await writePrototypeText(page);
  await page.locator("#check").click();
  await page.getByRole("button", { name: "I think this is right" }).click();
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.getByRole("button", { name: "I think this is right" })).toHaveCount(0);
  await expect(page.locator(".next .small")).toContainText("A second check agreed: not yet. The points above stand.");
  await expect(page.locator("#message")).toContainText("A second check agreed");
});
