// Browser tests for the Practice page (practice.html), the coach's offer on a stuck point (Today) and the offer in
// the "What to fix" list of a skill without the coach (a B2 skill), at phone (360px) and desktop (1280px) width: the
// page, every step from See it to Ready, the easier item, a practice that ends without 3 right, the coach's offer
// ("Practise it now" / "Keep trying the task" / "Show me the answer"), the B2 Practice page (Made for you, B2 words,
// no C1), the list offer (after the 2nd try, after hint 2, Carry on, after Ready, my edit kept for the trip), the nav,
// and pictures of every moment in light and dark.
// The server's answers are faked in the browser. The fake runs the REAL rules (move-practice.js: the run,
// the Spot it result, the view), so the page is tested against the same views the server sends; the routes
// themselves are tested in test/move-practice-e2e.test.js. The coach view on Today is the real coachView().
process.env.BETTERWRITE_DB = ":memory:"; // coach.js logs through the database: never the real one here

const { test, expect } = require("@playwright/test");
const { loadCurriculum, loadLevels } = require("../curriculum");
const { todayPage } = require("../today");
const { coachView, COACH_RULES } = require("../coach");
const mp = require("../move-practice");

const CONTENT = loadCurriculum();
const CURRICULUM = CONTENT.curriculum;
const PRACTICE = mp.loadMovePractice(CURRICULUM).moves.so_what;
const SKILL_ID = "c1-example-comment";
const SKILL = CURRICULUM.skills.find((s) => s.id === SKILL_ID);
const TOPIC = "what travel teaches us";
const TEXT =
  "Travelling not only broadens our understanding of the world but also exposes us to different cultures and traditions. For example, when I travelled to China last year, I discovered that chopsticks are commonly used for eating, which was unfamiliar to me at the time. This experience helped me realise that everyday habits can vary significantly across cultures.";

// ---- The fake set and the fake server ----

const SET = {
  move: "so_what",
  source: "tailored",
  see: {
    examples: PRACTICE.see.slice(0, 2).map((e) => e.text),
    pair: { you: "This suggests that technology has improved his life.", change: "This suggests that technology has **ended his loneliness.**", note: "Say the exact change, not ‘improved’." },
  },
  spot: PRACTICE.spot.map(({ point, example, options }) => ({ point, example, options })),
  finish: PRACTICE.finish.map(({ point, example }) => ({ point, example })),
  fix: [
    { example: "…I learned that people here use chopsticks to eat.", sentence: "This suggests that travelling did not only open my eyes to the world but also taught me about the culture.", hints: ["What did chopsticks show you about other people?", "What changed in the way you saw them?"] },
    { example: "My cousin cycles every day and is never ill.", sentence: "This suggests that cycling has improved his life.", hints: PRACTICE.hints },
  ],
  write: PRACTICE.write.map(({ point, example }) => ({ point, example })),
  hints: PRACTICE.hints,
};
const rightIndex = (item) => item.options.findIndex((o) => o.kind === "move");
const wrongIndex = (item) => item.options.findIndex((o) => o.kind === "repeat");

const RIGHT = { verdict: "right", line: "That works: it says what the example shows.", question: "" };
const NOT_YET = { verdict: "not_yet", line: "Not yet: it says the point again.", question: "What changed for the person in your example?" };
// The fake judge: too short is a nudge; "shows" or "because" is right; anything else is not yet.
const judge = (text) => (text.trim().split(/\s+/).length < 3 ? { counts: false, verdict: "not_yet", line: "Write a full sentence.", question: "" } : /shows|because/i.test(text) ? RIGHT : NOT_YET);

const HOME = {
  available: true, level: "C1", minutes: 5,
  madeForYou: { move: "so_what", title: "Say what your example proves", status: null, line: "This point stopped 10 of your 14 tries on this skill.", setId: null, action: "start", label: "Start the practice", skill: SKILL_ID },
  moves: [
    { move: "picture", title: "Give a specific example", status: "practising", line: "This point stopped 4 of your 14 tries on this skill.", setId: 5, action: "carry_on", label: "Carry on" },
    { move: "chain", title: "Each step leads to the next", status: "ready", line: "You did this right on 22 Oct.", setId: null, action: "start", label: "Practise again" },
  ],
  past: [{ setId: 3, move: "chain", title: "Each step leads to the next", date: "22 Oct", rights: 3, ready: true }],
  current: { setId: 5, move: "picture", title: "Give a specific example" },
};

// Fakes /api/moves, /api/moves/set, /api/moves/start and /api/moves/answer with the real run rules.
// answers = the answers already given (true / false for each, in order); from = the open task, or null.
// set = the set the fake serves (the C1 one, or a B2 one); targetLevel = the profile the page sees.
async function fakePractice(page, { answers = [], from = null, home = HOME, set = SET, targetLevel = "C1" } = {}) {
  const state = {
    answers: answers.map((correct) => ({ correct, step: "x", easier: false, answer: "x", line: "", question: "" })),
    seen: false,
    starts: [],
    posts: [],
  };
  const reply = () => {
    const run = state.answers.length > 0 || state.seen ? mp.replay(set, state.answers) : mp.emptyRun();
    const newest = state.answers[state.answers.length - 1];
    const last = !run.ended && run.wrong > 0 && newest && !newest.correct ? { answer: newest.answer, line: newest.line, question: newest.question } : null;
    const proof = [];
    if (run.ready) {
      for (const step of mp.WRITING_STEPS) {
        const right = state.answers.find((a) => a.step === step && !a.easier && a.correct);
        if (right) proof.push({ step: mp.STEP_NAMES[step], text: right.answer });
      }
    }
    return { setId: 7, move: set.move, title: mp.MOVE_INFO[set.move].title, status: mp.setStatus(run), source: "tailored", view: mp.runView(set, run), last, proof, from };
  };
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel, goal: "General" } } }));
  await page.route("**/api/moves", (route) => route.fulfill({ json: home }));
  await page.route(/\/api\/moves\/set/, (route) => {
    if (new URL(route.request().url()).searchParams.get("seen") === "1") state.seen = true;
    return route.fulfill({ json: reply() });
  });
  await page.route("**/api/moves/start", (route) => {
    state.starts.push(JSON.parse(route.request().postData()));
    return route.fulfill({ json: reply() });
  });
  await page.route("**/api/moves/answer", (route) => {
    const body = JSON.parse(route.request().postData());
    state.posts.push(body);
    const run = mp.replay(set, state.answers);
    const cur = mp.currentOf(set, run);
    let result;
    let saved;
    if (cur.kind === "spot") {
      const picked = mp.spotResult(cur.item, body.choice, set.move);
      result = { kind: "choice", correct: picked.correct, rightIndex: picked.rightIndex, line: picked.line };
      saved = { step: cur.step, easier: cur.easier, answer: String(body.choice), correct: picked.correct, line: picked.line, question: "" };
    } else {
      const judged = judge(body.answer);
      result = { kind: "sentence", verdict: judged.verdict, line: judged.line, question: judged.question, counts: judged.counts !== false };
      if (judged.counts === false) return route.fulfill({ json: { result, ...reply() } });
      saved = { step: cur.step, easier: false, answer: body.answer.trim(), correct: judged.verdict === "right", line: judged.line, question: judged.question };
    }
    state.answers.push(saved);
    state.seen = true;
    return route.fulfill({ json: { result, ...reply() } });
  });
  return state;
}

const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const next = (page, text) => page.getByRole("button", { name: text });
const barStates = (page) => page.locator("#stage .pr-bar li").evaluateAll((items) => items.map((li) => li.className || "later"));

// Plays the whole practice with right answers (the test used by several pictures).
async function playToFinish(page) {
  await page.getByRole("button", { name: "Start the practice" }).click();
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
  await next(page, "Next: Spot it").click();
  await page.locator(".pr-option").nth(rightIndex(SET.spot[0])).click();
  await next(page, "Next: Finish it").click();
}

// ---- The page ----

test("the Practice page: Made for you, the other moves, my past practice", async ({ page }) => {
  await fakePractice(page);
  await page.goto("/practice.html");
  await expect(page.locator("h1")).toHaveText("Practice");
  await expect(page.locator("#made")).toBeVisible();
  await expect(page.locator("#made-title")).toHaveText("Say what your example proves");
  await expect(page.locator("#made-why")).toHaveText("This point stopped 10 of your 14 tries on this skill.");
  await expect(page.locator(".pr-band-meta")).toHaveText("About 5 minutes");
  await expect(page.locator(".pr-path li")).toHaveText(["1See it", "2Spot it", "3Finish it", "4Fix yours", "5Write it"]);
  await expect(page.locator("#made-start")).toHaveText("Start the practice");
  await expect(page.locator("#others-title")).toHaveText("Other moves");
  await expect(page.locator("#others details.row")).toHaveCount(2);
  await expect(page.locator("#others .pr-tag.practising")).toHaveText("Practising");
  await expect(page.locator("#others .pr-tag.ready")).toHaveText("Ready");
  await page.locator("#others details.row").first().locator("summary").click();
  await expect(page.getByRole("button", { name: "Carry on" })).toBeVisible();
  await expect(page.locator("#past-count")).toHaveText("1 practice");
  await page.locator("#past summary").click();
  await expect(page.locator("#past-list li")).toHaveText(["Each step leads to the next22 Oct · 3 right"]);
  await expect(page.locator(".nav a[aria-current=page]")).toHaveText("Practice");
  expect(await noSideways(page)).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot("practice-home.png", { fullPage: true });
});

test("a practice from See it to Ready: five steps, three right answers in my own words", async ({ page }) => {
  const fake = await fakePractice(page, { from: { taskId: "task-1", topic: TOPIC } });
  await page.goto("/practice.html");
  await page.getByRole("button", { name: "Start the practice" }).click();
  expect(fake.starts).toEqual([{ move: "so_what" }]);

  // 1 See it: two examples with the part that does the job in bold, the shape, one small change.
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
  await expect(page.locator(".learn-prompt")).toHaveText("A good comment says what the example shows.");
  await expect(page.locator("#stage .learn-slip .pr-text")).toHaveCount(2);
  await expect(page.locator("#stage .learn-slip .pr-text b").first()).toHaveText("This shows bikes beat traffic.");
  await expect(page.locator(".pr-shape")).toHaveText("The shape: This shows that …");
  await expect(page.locator(".pr-pair-row.you .pr-text")).toHaveText("This suggests that technology has improved his life.");
  await expect(page.locator(".pr-pair-row.fix .pr-text b")).toHaveText("ended his loneliness.");
  await expect(page.locator(".pr-pair-note")).toHaveText("Say the exact change, not ‘improved’.");
  expect(await barStates(page)).toEqual(["now", "later", "later", "later", "later"]);
  await expect(page).toHaveURL(/practice\.html\?set=7$/);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("#stage")).toHaveScreenshot("practice-see.png");

  // 2 Spot it: a wrong choice shows what is wrong, the right one is marked.
  await next(page, "Next: Spot it").click();
  await expect(page.locator(".pr-count")).toHaveText("Step 2 of 5");
  await expect(page.locator(".learn-prompt")).toHaveText("Which comment says what the example shows?");
  await expect(page.locator(".pr-option")).toHaveCount(3);
  await page.locator(".pr-option").nth(wrongIndex(SET.spot[0])).click();
  await expect(page.locator(".pr-option.wrong")).toHaveCount(1);
  await expect(page.locator(".pr-option.right")).toHaveCount(1);
  await expect(page.locator(".learn-feedback")).toContainText("Not this time.");
  await expect(page.locator(".learn-feedback")).toContainText("That says the point again.");
  await expect(page.locator(".pr-option").first()).toBeDisabled();
  expect(await barStates(page)).toEqual(["done", "now", "later", "later", "later"]);
  await next(page, "Next: Finish it").click();

  // 3 Finish it: the start of the sentence is fixed; a not-yet keeps the same item and asks a question.
  await expect(page.locator(".pr-count")).toHaveText("Step 3 of 5");
  await expect(page.locator(".pr-prefix")).toHaveText("This shows that");
  await expect(page.locator("#stage .learn-slip")).toContainText(SET.finish[0].point);
  await next(page, "Check my comment").click();
  await expect(page.locator(".pr-nudge")).toHaveText("Write a few words first.");
  await page.locator(".pr-fill").fill("birds sing and it is calm");
  await next(page, "Check my comment").click();
  await expect(page.locator(".pr-coach .say")).toHaveText("Not yet. It says the point again. What changed for the person in your example?");
  await expect(page.locator("#stage .learn-slip")).toContainText(SET.finish[0].point); // the same item stays
  await expect(page.locator(".pr-fill")).toBeEditable();
  await page.locator(".pr-fill").fill("it shows that a calm start helps me think");
  await next(page, "Check my comment").click();
  await expect(page.locator(".pr-coach .say")).toHaveText("Right! It says what the example shows.");
  await expect(page.locator(".pr-fill")).not.toBeEditable();
  await expect(page.getByRole("button", { name: "Check my comment" })).toBeHidden();
  await next(page, "Next: Fix yours").click();

  // 4 Fix yours: my own weak sentence, a hint link with questions only.
  await expect(page.locator(".pr-count")).toHaveText("Step 4 of 5");
  await expect(page.locator(".learn-prompt")).toHaveText("Rewrite your comment: say what the example shows.");
  await expect(page.locator(".pr-slip-weak .pr-text")).toHaveText(SET.fix[0].sentence);
  await expect(page.locator("#stage .learn-slip-label").first()).toHaveText("Your example");
  await page.getByRole("button", { name: "Get a hint" }).click();
  await expect(page.locator(".pr-hints li")).toHaveCount(1);
  await expect(page.locator(".pr-hints li")).toContainText("Hint 1 of 2: Ask yourself");
  await expect(page.locator(".pr-hints li")).toContainText("What did chopsticks show you about other people?");
  await next(page, "Next hint").click();
  await expect(page.locator(".pr-hints li")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Next hint" })).toBeHidden();
  await page.locator("#fix-box").fill("This shows there is more than one way to eat.");
  await next(page, "Check my sentence").click();
  await expect(page.locator(".pr-coach .say")).toHaveText("Right! It says what the example shows.");
  await next(page, "Next: Write it").click();

  // 5 Write it: no frame; the third right answer makes me Ready.
  await expect(page.locator(".pr-count")).toHaveText("Step 5 of 5");
  await page.locator("#write-box").fill("This shows a calm start helps me think.");
  await next(page, "Check my comment").click();
  await expect(page.locator(".pr-coach .say")).toHaveText("Right! It says what the example shows.");
  await next(page, "See your result").click();

  // Ready: my three right answers, and the way back to the task.
  await expect(page.locator(".pr-count")).toHaveText("All 5 steps done");
  await expect(page.locator(".pr-ready-title")).toHaveText("Ready! You did this move on your own.");
  await expect(page.locator(".pr-ready-line")).toHaveText("Your task is waiting.");
  await expect(page.locator(".pr-proof li")).toHaveCount(3);
  await expect(page.locator(".pr-proof li").nth(0)).toContainText("Finish it");
  await expect(page.locator(".pr-proof li").nth(0)).toContainText("it shows that a calm start helps me think");
  await expect(page.locator(".pr-proof li").nth(2)).toContainText("This shows a calm start helps me think.");
  const back = page.getByRole("link", { name: "Back to your task: " + TOPIC });
  await expect(back).toHaveAttribute("href", "index.html");
  await expect(page.getByRole("button", { name: "Back to Practice" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop and go back" })).toBeHidden();
  expect(await barStates(page)).toEqual(["done", "done", "done", "done", "done"]);
  expect(await noSideways(page)).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("#stage")).toHaveScreenshot("practice-ready.png");
});

test("two wrong answers in a row on a step: one easier Spot it item, then the step again", async ({ page }) => {
  await fakePractice(page);
  await page.goto("/practice.html");
  await playToFinish(page);
  const firstPoint = SET.finish[0].point;
  await expect(page.locator("#stage .learn-slip")).toContainText(firstPoint);
  await page.locator(".pr-fill").fill("nothing special here");
  await next(page, "Check my comment").click();
  await expect(page.locator(".pr-coach .say")).toContainText("Not yet");
  await page.locator(".pr-fill").fill("nothing special at all");
  await next(page, "Check my comment").click();
  await expect(page.locator(".pr-coach .say")).toContainText("Not yet");
  await expect(page.getByRole("button", { name: "Check my comment" })).toBeHidden();
  await next(page, "Try an easier one").click();
  await expect(page.locator(".learn-prompt")).toHaveText("Try an easier one first.");
  await expect(page.locator(".learn-meaning")).toHaveText("Which comment says what the example shows?");
  await expect(page.locator(".pr-option")).toHaveCount(3);
  expect(await barStates(page)).toEqual(["done", "done", "now", "later", "later"]);
  await page.locator(".pr-option").nth(rightIndex(SET.spot[1])).click();
  await next(page, "Next: Finish it").click();
  await expect(page.locator("#stage .learn-slip")).toContainText(SET.finish[1].point);
  await expect(page.locator("#stage .learn-slip")).not.toContainText(firstPoint);
  await expect(page.locator(".pr-fill")).toHaveText("");
});

// The owner's live bug (24 Oct, practice_answers rows 19 and 20): two wrong answers on the step again give the item up
// and the run goes on to Fix yours, but the page kept the Finish it box open, so the next answers were judged against
// my own sentence about 'fresher air' while the screen still showed 'Rain fell all weekend'.
test("two wrong answers on the step again give the item up: the page goes on to the next step and closes the old box", async ({ page }) => {
  const state = await fakePractice(page);
  await page.goto("/practice.html");
  await playToFinish(page);
  for (const text of ["nothing special here", "nothing special at all"]) {
    await page.locator(".pr-fill").fill(text);
    await next(page, "Check my comment").click();
    await expect(page.locator(".pr-coach .say")).toContainText("Not yet");
  }
  await next(page, "Try an easier one").click();
  await page.locator(".pr-option").nth(rightIndex(SET.spot[1])).click();
  await next(page, "Next: Finish it").click();
  await expect(page.locator("#stage .learn-slip")).toContainText(SET.finish[1].point);
  // The step again: two wrong answers give this item up, and there is no second easier item.
  await page.locator(".pr-fill").fill("nothing special here");
  await next(page, "Check my comment").click();
  await expect(page.locator(".pr-coach .say")).toContainText("Not yet");
  await expect(page.locator(".pr-fill")).toHaveAttribute("contenteditable", "plaintext-only");
  await page.locator(".pr-fill").fill("nothing special at all");
  await next(page, "Check my comment").click();
  await expect(page.locator(".pr-coach .say")).toContainText("Not yet");
  // The old box is closed and the way on is a button (it used to stay open for another "try").
  await expect(page.getByRole("button", { name: "Check my comment" })).toBeHidden();
  await expect(page.locator(".pr-fill")).toHaveAttribute("contenteditable", "false");
  const answersSent = state.posts.length;
  await next(page, "Next: Fix yours").click();
  await expect(page.locator(".pr-count")).toHaveText("Step 4 of 5");
  await expect(page.locator("#stage .pr-slip-weak")).toContainText(SET.fix[0].sentence);
  expect(state.posts.length).toBe(answersSent);
});

test("a practice that ends without 3 right says one more round tomorrow", async ({ page }) => {
  // 11 wrong answers are on record; the next one is the 12th and ends the run.
  await fakePractice(page, { answers: Array(11).fill(false) });
  await page.goto("/practice.html?set=7");
  await expect(page.locator(".pr-count")).toHaveText(/Step \d of 5/);
  await page.locator(".pr-fill, #fix-box, #write-box").first().fill("nothing special here");
  await page.getByRole("button", { name: /^Check my/ }).click();
  await next(page, "See your result").click();
  await expect(page.locator(".pr-ready-title")).toHaveText("Good practice. One more round tomorrow.");
  await expect(page.locator(".pr-tick")).toHaveCount(0);
  await expect(page.locator(".pr-proof")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Back to your task/ })).toHaveCount(0);
  await next(page, "Back to Practice").click();
  await expect(page.locator("h1")).toHaveText("Practice");
  await expect(page).toHaveURL(/practice\.html$/);
});

test("a set that is not there is a calm message, and the back button works", async ({ page }) => {
  await fakePractice(page);
  await page.route(/\/api\/moves\/set\?id=99/, (route) => route.fulfill({ status: 404, json: { error: "That practice is not here. Go back to Practice." } }));
  await page.goto("/practice.html?set=99");
  await expect(page.locator("#page-message")).toHaveText("That practice is not here. Go back to Practice.");
  await expect(page.locator("#made")).toBeVisible();
  await page.getByRole("button", { name: "Start the practice" }).click();
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
  await page.goBack();
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator("#stage")).toBeHidden();
});

// ---- Practice for a B2 learner ----

// The fixed B2 practice for "say what your example proves", served as a set (the real rules run on it).
const B2 = loadLevels().B2.curriculum;
const B2_PRACTICE = mp.loadMovePractice(B2).moves.so_what;
const B2_SET = {
  move: "so_what",
  source: "fixed",
  see: { examples: B2_PRACTICE.see.slice(0, 2).map((e) => e.text), pair: null },
  spot: B2_PRACTICE.spot.map(({ point, example, options }) => ({ point, example, options })),
  finish: B2_PRACTICE.finish.map(({ point, example }) => ({ point, example })),
  fix: [{ example: "A neighbour helped many people last year.", sentence: "This shows that kindness is good.", hints: B2_PRACTICE.hints }],
  write: B2_PRACTICE.write.map(({ point, example }) => ({ point, example })),
  hints: B2_PRACTICE.hints,
};
const B2_HOME = {
  available: true, level: "B2", minutes: 5,
  madeForYou: { move: "so_what", title: "Say what your example proves", status: null, line: "This point stopped 3 of your 4 tries on this skill.", setId: null, action: "start", label: "Start the practice", skill: "b2-example" },
  moves: [
    { move: "picture", title: "Give a specific example", status: null, line: "Nothing has stopped you here yet.", setId: null, action: "start", label: "Start the practice" },
    { move: "chain", title: "Each step leads to the next", status: null, line: "Nothing has stopped you here yet.", setId: null, action: "start", label: "Start the practice" },
  ],
  past: [],
  current: null,
};

test("a B2 learner sees Made for you and a practice step in B2 words, with no C1 anywhere", async ({ page }, testInfo) => {
  const fake = await fakePractice(page, { set: B2_SET, home: B2_HOME, targetLevel: "B2" });
  await page.goto("/practice.html");
  await expect(page.locator("#made")).toBeVisible();
  await expect(page.locator("#made-title")).toHaveText("Say what your example proves");
  await expect(page.locator("#made-why")).toHaveText("This point stopped 3 of your 4 tries on this skill.");
  await expect(page.locator("#others details.row")).toHaveCount(2);
  await expect(page.locator("main")).not.toContainText("C1");
  expect(await noSideways(page)).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "e2e-output/practice/b2-home-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });

  await page.getByRole("button", { name: "Start the practice" }).click();
  expect(fake.starts).toEqual([{ move: "so_what" }]);
  // 1 See it: the two B2 examples, the part that does the job in bold.
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
  await expect(page.locator("#stage .learn-slip .pr-text")).toHaveCount(2);
  await expect(page.locator("#stage .learn-slip .pr-text").nth(0)).toContainText("My uncle cycles to work and is never late.");
  await expect(page.locator("#stage .learn-slip .pr-text b").nth(0)).toHaveText("This shows that bikes can beat traffic.");
  await expect(page.locator(".pr-shape")).toHaveText("The shape: This shows that …");
  await expect(page.locator("main")).not.toContainText("C1");
  expect(await noSideways(page)).toBe(true);
  await page.screenshot({ path: "e2e-output/practice/b2-see-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });

  // 2 Spot it: B2 options, the right one is marked after a wrong choice.
  await next(page, "Next: Spot it").click();
  await expect(page.locator(".pr-count")).toHaveText("Step 2 of 5");
  await expect(page.locator("#stage .learn-slip")).toContainText(B2_SET.spot[0].point);
  await expect(page.locator(".pr-option")).toHaveText(B2_SET.spot[0].options.map((o) => o.text));
  await page.locator(".pr-option").nth(wrongIndex(B2_SET.spot[0])).click();
  await expect(page.locator(".pr-option.wrong")).toHaveCount(1);
  await expect(page.locator(".pr-option.right")).toHaveText("This shows that shops can make people feel at home.");
  await expect(page.locator(".learn-feedback")).toContainText("That says the point again.");
  expect(await noSideways(page)).toBe(true);
  await page.screenshot({ path: "e2e-output/practice/b2-spot-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });

  // 3 Finish it: the B2 point and example, the start of the sentence fixed.
  await next(page, "Next: Finish it").click();
  await expect(page.locator(".pr-prefix")).toHaveText("This shows that");
  await expect(page.locator("#stage .learn-slip")).toContainText(B2_SET.finish[0].point);
  await page.locator(".pr-fill").fill("it shows that a quick run can wake the whole day");
  await next(page, "Check my comment").click();
  await expect(page.locator(".pr-coach .say")).toHaveText("Right! It says what the example shows.");
  await next(page, "Next: Fix yours").click();
  await expect(page.locator(".pr-slip-weak .pr-text")).toHaveText("This shows that kindness is good.");
  await expect(page.locator("main")).not.toContainText("C1");
});

test("a level with no practice content shows a calm line and nothing to start", async ({ page }) => {
  await fakePractice(page, { home: { available: false, level: "A2", minutes: 5, madeForYou: null, moves: [], past: [], current: null } });
  await page.goto("/practice.html");
  await expect(page.locator("#page-message")).toHaveText("There is no practice for A2 yet. It comes later.");
  await expect(page.locator("#made")).toBeHidden();
  await expect(page.locator("#others details")).toHaveCount(0);
});

// ---- The six moves added later: one with a given point and what they say, one that gives only a topic ----

// The fixed practice of a new move on a ladder, served as a set (the real rules run on it; Fix yours has no sentence
// of mine here, so it is skipped).
function fixedSet(ladder, move) {
  const part = mp.loadMovePractice(ladder).moves[move];
  return {
    move,
    source: "fixed",
    see: { examples: part.see.slice(0, 2).map((e) => e.text), pair: null },
    spot: part.spot.map(({ point, example, options }) => ({ point, example, options })),
    finish: part.finish.map(({ point, example }) => ({ point, example })),
    fix: [],
    write: part.write.map(({ point, example }) => ({ point, example })),
    hints: part.hints,
  };
}
const homeOf = (level, titles) => ({
  available: true, level, minutes: 5, madeForYou: null,
  moves: Object.entries(titles).map(([move, title]) => ({ move, title, status: null, line: "Nothing has stopped you here yet.", setId: null, action: "start", label: "Start the practice" })),
  past: [], current: null,
});
const NINE_TITLES = {
  so_what: "Say what your example proves", picture: "Give a specific example", chain: "Each step leads to the next", point: "Make a clear point", because: "Give a real reason",
  other_side: "Answer the other side", limit: "Say when it is not true", weigh: "Say which matters more", what_follows: "End with what follows",
};

test("the Practice page lists the nine moves of C1 and the eight of B2 (no limit) with plain names", async ({ page }) => {
  await fakePractice(page, { home: homeOf("C1", NINE_TITLES) });
  await page.goto("/practice.html");
  await expect(page.locator("#made")).toBeHidden();
  await expect(page.locator("#others-title")).toHaveText("The moves");
  await expect(page.locator("#others details.row .pr-title")).toHaveText(Object.values(NINE_TITLES));
  expect(await noSideways(page)).toBe(true);
  const { limit, ...eight } = NINE_TITLES;
  const b2 = await page.context().newPage();
  await fakePractice(b2, { home: homeOf("B2", eight), targetLevel: "B2" });
  await b2.goto("/practice.html");
  await expect(b2.locator("#others details.row .pr-title")).toHaveText(Object.values(eight));
  await expect(b2.locator("main")).not.toContainText("Say when it is not true");
  await expect(b2.locator("main")).not.toContainText("C1");
  await b2.close();
});

test("a new move with a given view and what they say: See it, Spot it and Finish it show their own words (C1)", async ({ page }, testInfo) => {
  const set = fixedSet(CURRICULUM, "other_side");
  const fake = await fakePractice(page, { set, home: homeOf("C1", NINE_TITLES) });
  await page.goto("/practice.html");
  await page.locator("#others details.row").nth(5).locator("summary").click();
  await expect(page.locator("#others details.row").nth(5).locator(".pr-title")).toHaveText("Answer the other side");
  await page.locator("#others details.row").nth(5).getByRole("button", { name: "Start the practice" }).click();
  expect(fake.starts).toEqual([{ move: "other_side" }]);

  // 1 See it: the two examples with the answer in bold, the shape in the move's own words.
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
  await expect(page.locator(".learn-prompt")).toHaveText("A good answer gives a reason, not only a no.");
  await expect(page.locator("#stage .learn-slip .pr-text")).toHaveCount(2);
  await expect(page.locator("#stage .learn-slip .pr-text b").first()).toHaveText("But in rush hour they often arrive first.");
  await expect(page.locator(".pr-shape")).toHaveText("The shape: Some say …, but … (a reason).");
  await expect(page.locator(".learn-meaning")).toHaveText("Stronger: say why your view is still better.");
  expect(await noSideways(page)).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "e2e-output/practice/other-side-see-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });

  // 2 Spot it: the given view and what they say have their own labels; a wrong choice says why.
  await next(page, "Next: Spot it").click();
  await expect(page.locator(".pr-count")).toHaveText("Step 2 of 5");
  await expect(page.locator(".learn-prompt")).toHaveText("Which answer gives a real reason?");
  await expect(page.locator("#stage .learn-slip-label")).toHaveText(["Your view", "Their view"]);
  await expect(page.locator("#stage .learn-slip .pr-text")).toHaveText([set.spot[0].point, set.spot[0].example]);
  await expect(page.locator(".pr-option")).toHaveText(set.spot[0].options.map((o) => o.text));
  await page.locator(".pr-option").nth(wrongIndex(set.spot[0])).click();
  await expect(page.locator(".pr-option.wrong")).toHaveCount(1);
  await expect(page.locator(".pr-option.right")).toHaveText(set.spot[0].options.find((o) => o.kind === "move").text);
  await expect(page.locator(".learn-feedback")).toContainText("That says your view again: it does not answer them.");
  expect(await noSideways(page)).toBe(true);
  await page.screenshot({ path: "e2e-output/practice/other-side-spot-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });

  // 3 Finish it: the start of the sentence is "But", the button names what is checked.
  await next(page, "Next: Finish it").click();
  await expect(page.locator(".pr-prefix")).toHaveText("But");
  await expect(page.locator("#stage .learn-slip-label")).toHaveText(["Your view", "Their view"]);
  await expect(page.getByRole("button", { name: "Check my answer" })).toBeVisible();
  await expect(page.locator(".pr-fill")).toHaveAttribute("data-ph", "your answer, with a reason");
  expect(await noSideways(page)).toBe(true);
});

test("a new move that gives only a topic: the card says Topic with no Example, and the sentence starts 'I think that' (C1 point)", async ({ page }, testInfo) => {
  const set = fixedSet(CURRICULUM, "point");
  await fakePractice(page, { set, home: homeOf("C1", NINE_TITLES) });
  await page.goto("/practice.html");
  await page.locator("#others details.row").nth(3).locator("summary").click();
  await page.locator("#others details.row").nth(3).getByRole("button", { name: "Start the practice" }).click();
  await expect(page.locator(".learn-prompt")).toHaveText("A good point is one someone could disagree with.");
  await expect(page.locator(".pr-shape")).toHaveText("The shape: Topic: … Point: what you think about it.");
  await expect(page.locator("#stage .learn-slip .pr-text b").first()).toHaveText("Point: night buses should be free.");
  expect(await noSideways(page)).toBe(true);
  await page.screenshot({ path: "e2e-output/practice/point-see-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });

  await next(page, "Next: Spot it").click();
  await expect(page.locator(".learn-prompt")).toHaveText("Which sentence makes a clear point?");
  await expect(page.locator("#stage .learn-slip-label")).toHaveText(["Topic"]);
  await expect(page.locator("#stage .learn-slip .pr-text")).toHaveText([set.spot[0].point]);
  await page.locator(".pr-option").nth(rightIndex(set.spot[0])).click();
  await expect(page.locator(".pr-option.right")).toHaveCount(1);
  await expect(page.locator(".learn-feedback")).toContainText("Right!");
  await expect(page.locator(".learn-feedback")).toContainText("It makes a point someone could disagree with.");
  expect(await noSideways(page)).toBe(true);
  await page.screenshot({ path: "e2e-output/practice/point-spot-" + testInfo.project.name + ".png", fullPage: true, animations: "disabled" });

  await next(page, "Next: Finish it").click();
  await expect(page.locator(".pr-prefix")).toHaveText("I think that");
  await expect(page.locator("#stage .learn-slip-label")).toHaveText(["Topic"]);
  await expect(page.getByRole("button", { name: "Check my sentence" })).toBeVisible();
});

test("a B2 learner's new move (weigh): B2 words, the two sides labelled, no C1 anywhere", async ({ page }) => {
  const set = fixedSet(B2, "weigh");
  await fakePractice(page, { set, home: homeOf("B2", { weigh: "Say which matters more" }), targetLevel: "B2" });
  await page.goto("/practice.html");
  await page.locator("#others details.row").first().locator("summary").click();
  await page.getByRole("button", { name: "Start the practice" }).click();
  await expect(page.locator(".pr-shape")).toHaveText("The shape: A is good, but B matters more, because …");
  await expect(page.locator("#stage .learn-slip .pr-text b").first()).toHaveText("Overall, speed matters more: you can rest later.");
  await next(page, "Next: Spot it").click();
  await expect(page.locator("#stage .learn-slip-label")).toHaveText(["The two sides"]);
  await expect(page.locator(".pr-option")).toHaveText(set.spot[0].options.map((o) => o.text));
  await page.locator(".pr-option").nth(wrongIndex(set.spot[0])).click();
  await expect(page.locator(".learn-feedback")).toContainText("That only repeats the two sides: no choice.");
  await expect(page.locator("main")).not.toContainText("C1");
  expect(await noSideways(page)).toBe(true);
});

// ---- The offer in "What to fix" of a skill without Fix it together (a B2 skill) ----

const B2_SKILL = B2.skills.find((s) => s.id === "b2-example"); // point, specific-example (picture), shows (so_what)
const B2_TASK_TEXT = "Kindness is good for a street. A neighbour helped many people last year. This shows that kindness is good.";
const B2_TOPIC = "the value of hobbies";
const B2_START = new Date(2026, 9, 23, 9);

function b2Result(notYet = ["specific-example", "shows"], hintRungs = null) {
  const quote = { "specific-example": "A neighbour helped many people last year", shows: "kindness is good" };
  const reason = { "specific-example": "A reader cannot picture who helped, or how.", shows: "This only says the point again." };
  const fix = { "specific-example": "Say who the neighbour is and what exactly they did.", shows: "Say what the neighbour's help shows that your point does not." };
  const verdicts = [...B2_SKILL.checklist.map((i) => i.id), "accuracy"].map((id) =>
    notYet.includes(id)
      ? { id, verdict: "not_yet", evidence: quote[id], reason: reason[id], how_to_fix: fix[id], example: "", fault: "", questions: ["What did the neighbour's help show you?"] }
      : { id, verdict: "met", evidence: "Kindness is good for a street", reason: "A plain reason.", fault: "", questions: [], how_to_fix: "", example: "" }
  );
  return { verdicts, on_topic: { verdict: "met", reason: "You stay on the topic." }, other_issues: [], small_things: [], summary: "The comment only says the point again.", ...(hintRungs ? { hint_rungs: hintRungs } : {}) };
}

// The tries of the task as the server keeps them (oldest first); n = how many; the newest try read lastText.
function b2Tries(n, hintRungs = null, lastText = B2_TASK_TEXT) {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1, taskId: "task-b2", skillId: B2_SKILL.id, topic: B2_TOPIC, text: i === n - 1 ? lastText : B2_TASK_TEXT, passed: false, revealed: false, practice: false,
    result: b2Result(["specific-example", "shows"], i === n - 1 ? hintRungs : null), date: new Date(2026, 9, 23, 9, i).toISOString(),
  }));
}

// The Today page of a B2 learner with the open task (as GET /api/today sends it): the real rules decide the offers.
function b2Page({ tries = 2, hintRungs = null, sets = [], lastText = B2_TASK_TEXT } = {}) {
  const list = b2Tries(tries, hintRungs, lastText);
  const page = todayPage(B2, list, new Date(2026, 9, 23, 15));
  const last = list[list.length - 1];
  const practice = mp.outsideOffers({ skill: B2_SKILL, tries: list, hintRungs: last.result.hint_rungs || {}, sets });
  if (practice.length > 0) page.open.practice = practice;
  delete page.open.result.hint_rungs; // the server's notes never go to the page
  return { ...page, words: { saved: [], suggested: [], topicWords: [], tryToUse: [] }, grammarFix: null, thinkCheck: null, focus: null };
}

async function fakeB2Today(page, options = {}) {
  const state = { options, hints: [], checks: [] };
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "B2", goal: "General" } } }));
  await page.route("**/api/today", (route) => route.fulfill({ json: b2Page(state.options) }));
  return state;
}

const listOffer = (page, key) => page.locator('.item[data-k="' + key + '"] .pr-today');

test("the 2nd try that is still not yet: a stuck item shows one quiet line and the button, in the What to fix list", async ({ page }, testInfo) => {
  const fake = await fakePractice(page, { set: B2_SET, targetLevel: "B2", from: { taskId: "task-b2", topic: B2_TOPIC } });
  await fakeB2Today(page);
  await page.goto("/");
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  const first = listOffer(page, "c-specific-example");
  await expect(first.locator(".pr-today-line")).toHaveText("Stuck on this? Practise it for 5 minutes.");
  await expect(first.getByRole("button", { name: "Practise it now (5 min)" })).toBeVisible();
  // Number 2 is folded until I open it; its offer is there (the same words).
  await page.locator('.item[data-k="c-shows"] .item-toggle').click();
  await expect(listOffer(page, "c-shows").locator(".pr-today-line")).toHaveText("Stuck on this? Practise it for 5 minutes.");
  // The items that are not a practice move have no offer (the point is met here).
  await expect(page.locator(".pr-today")).toHaveCount(2);
  await expect(page.locator("main")).not.toContainText("Show me a C1 version");
  expect(await noSideways(page)).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  await first.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "e2e-output/practice/b2-list-offer-" + testInfo.project.name + ".png", animations: "disabled" });

  // "Practise it now" asks the server for a set for THIS item of THIS task and opens the Practice page.
  await first.getByRole("button", { name: "Practise it now (5 min)" }).click();
  await expect(page).toHaveURL(/practice\.html\?set=7$/);
  expect(fake.starts).toEqual([{ move: "picture", taskId: "task-b2", key: "c-specific-example" }]);
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
});

test("the 1st try shows no offer; hint 1 neither; hint 2 on that item makes it appear at once", async ({ page }) => {
  await fakePractice(page, { set: B2_SET, targetLevel: "B2" });
  const fake = await fakeB2Today(page, { tries: 1 });
  await page.route("**/api/today/hint", (route) => {
    const body = JSON.parse(route.request().postData());
    fake.hints.push(body);
    // The server keeps the highest rung with the try; from rung 2 the item is stuck and the answer carries the offer.
    fake.options = { tries: 1, hintRungs: { "specific-example": body.rung } };
    const answer = { rung: body.rung, hint: body.rung === 1 ? "Who is the neighbour in your example?" : "Say who helped and what they did.", lastRung: false, name: body.rung === 1 ? "Ask yourself" : "Name the missing step", itemId: "specific-example" };
    const practice = b2Page(fake.options).open.practice;
    return route.fulfill({ json: practice ? { ...answer, practice } : answer });
  });
  await page.goto("/");
  await expect(page.locator(".pr-today")).toHaveCount(1); // the hint item has its (hidden, empty) place
  await expect(page.locator(".pr-today:visible")).toHaveCount(0);
  await page.getByRole("button", { name: "Get a hint" }).click();
  await expect(page.locator(".hints li")).toHaveCount(1);
  await expect(page.locator(".pr-today:visible")).toHaveCount(0); // hint 1 is not enough
  await page.getByRole("button", { name: "Next hint" }).click();
  await expect(page.locator(".hints li")).toHaveCount(2);
  await expect(listOffer(page, "c-specific-example").locator(".pr-today-line")).toBeVisible();
  await expect(listOffer(page, "c-specific-example").getByRole("button", { name: "Practise it now (5 min)" })).toBeVisible();
  expect(fake.hints.map((h) => h.rung)).toEqual([1, 2]);
  // A reload brings it back (the server kept the rung).
  await page.reload();
  await expect(listOffer(page, "c-specific-example").getByRole("button", { name: "Practise it now (5 min)" })).toBeVisible();
});

test("a practice I started shows Carry on, and after Ready the item says what to do now; neither has the button", async ({ page }) => {
  await fakePractice(page, { set: B2_SET, targetLevel: "B2" });
  const fake = await fakeB2Today(page, { sets: [{ id: 7, pointKey: "c-shows", status: "started" }] });
  await page.goto("/");
  await expect(listOffer(page, "c-specific-example").getByRole("button", { name: "Practise it now (5 min)" })).toBeVisible();
  await page.locator('.item[data-k="c-shows"] .item-toggle').click();
  await expect(page.getByRole("link", { name: "Carry on your practice" })).toHaveAttribute("href", "practice.html?set=7");
  await expect(listOffer(page, "c-shows").getByRole("button")).toHaveCount(0);
  fake.options = { sets: [{ id: 7, pointKey: "c-shows", status: "ready" }] };
  await page.reload();
  await page.locator('.item[data-k="c-shows"] .item-toggle').click();
  await expect(listOffer(page, "c-shows").locator(".pr-today-line")).toHaveText("You practised this move. Now fix your sentence.");
  await expect(listOffer(page, "c-shows").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Carry on your practice" })).toHaveCount(0);
  await expect(page.locator(".bubble")).toHaveCount(0); // it is the normal list, not the coach
});

test("a check answer with an offer draws it, and my edit is kept for the trip to the Practice page and back", async ({ page }) => {
  await fakePractice(page, { set: B2_SET, targetLevel: "B2", from: { taskId: "task-b2", topic: B2_TOPIC } });
  // Today starts at the first try, already checked; the second check (its text is the one I send) carries the offers,
  // and from then on the server's Today page is the page of two tries.
  const checked = B2_TASK_TEXT + " It matters.";
  const list = b2Tries(2, null, checked);
  let sent = false;
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "B2", goal: "General" } } }));
  await page.route("**/api/today", (route) => route.fulfill({ json: sent ? b2Page({ tries: 2, lastText: checked }) : b2Page({ tries: 1 }) }));
  await page.route("**/api/today/check", (route) => {
    sent = true;
    return route.fulfill({ json: { taskId: "task-b2", tries: 2, triesLeft: 3, passed: false, passDays: 0, secure: false, wordNote: null, c1Available: true, hintItem: "specific-example", coachMode: false, coach: null, result: b2Result(), practice: mp.outsideOffers({ skill: B2_SKILL, tries: list }) } });
  });
  await page.goto("/");
  await expect(page.locator(".pr-today:visible")).toHaveCount(0);
  await page.locator("#annotated").fill(checked);
  await page.locator("#check").click();
  await expect(page.locator(".count-try")).toHaveText("Try 2 of 5");
  await expect(listOffer(page, "c-specific-example").getByRole("button", { name: "Practise it now (5 min)" })).toBeVisible();
  // The edit of the checked text is kept when I leave for the Practice page, and comes back with the task.
  await page.locator("#annotated").fill(checked + " Really.");
  await listOffer(page, "c-specific-example").getByRole("button", { name: "Practise it now (5 min)" }).click();
  await expect(page).toHaveURL(/practice\.html\?set=7$/);
  const record = JSON.parse(await page.evaluate(() => localStorage.getItem("betterwrite-today-edit")));
  expect(record).toEqual({ taskId: "task-b2", base: checked, text: checked + " Really." });
  // Back to the task: my edit is in the text, its marks sit on their words, the Check button shows, the offer waits.
  await page.goto("/");
  await expect(page.locator("#annotated")).toContainText("It matters. Really.");
  expect(await page.evaluate(() => document.getElementById("draft").value)).toBe(checked + " Really.");
  await expect(page.locator("#annotated mark").first()).toHaveText("A neighbour helped many people last year");
  await expect(page.locator("#check")).toBeVisible();
  await expect(listOffer(page, "c-specific-example").getByRole("button", { name: "Practise it now (5 min)" })).toBeVisible();
});

test("the offer fits a phone: the button is full width, nothing scrolls sideways", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "the phone size is the point");
  await fakePractice(page, { set: B2_SET, targetLevel: "B2" });
  await fakeB2Today(page);
  await page.goto("/");
  const button = listOffer(page, "c-specific-example").getByRole("button", { name: "Practise it now (5 min)" });
  await expect(button).toBeVisible();
  const [wide, inner] = await page.evaluate(() => {
    const b = document.querySelector('.item[data-k="c-specific-example"] .pr-today .btn');
    return [b.getBoundingClientRect().width, b.parentElement.getBoundingClientRect().width];
  });
  expect(Math.abs(wide - inner)).toBeLessThanOrEqual(1);
  expect(await noSideways(page)).toBe(true);
  expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
});

// ---- The coach's offer on a stuck point ----

const FOCUS = { habit: { kind: "idea", name: "Say the exact change", short: "the exact change", plain: "Your idea stays general." }, stopped: 10, of: 14, pairs: [], grammar: null, test: "If the sentence would fit any topic, it is not C1 yet." };

function stuckResult(practice) {
  const ready = Boolean(practice && practice.ready);
  const result = {
    verdicts: [
      { id: "point", verdict: "met", evidence: "Travelling not only broadens our understanding of the world.", reason: "A clear point.", fault: "", questions: [] },
      { id: "specific-example", verdict: "met", evidence: "I discovered that chopsticks are commonly used for eating", reason: "A reader can picture it.", fault: "", questions: [] },
      { id: "comment", verdict: "not_yet", evidence: "everyday habits can vary significantly across cultures", reason: "It says the point again.", fault: "restates_point", questions: ["What did chopsticks show you?"] },
      { id: "accuracy", verdict: "met", evidence: "", reason: "Fine.", fault: "", questions: [] },
    ],
    on_topic: { verdict: "met", reason: "On topic." },
    other_issues: [],
    small_things: [],
    summary: "Not yet.",
    coach: {
      calls: 3, text: "", keepNoteShown: true, answers: 0, checked: null, extra: [],
      points: {
        "c-comment": {
          stage: "ask", rung: 2, misses: 0, pool: [], asked: ["What did chopsticks show you?"], question: "", line: "", firstQuestion: "What changed?", missing: 0,
          parts: [{ name: "What changed", called: "what changed", ok: false, has: "" }, { name: "Why", called: "the why", ok: false, has: "" }],
          directions: null, direction: "", answer: "", shown: null, frameKind: "feeling", anchor: null, feedback: "", explained: [], rules: COACH_RULES,
          examples: { items: [], shape: "" }, sentence: "This experience helped me realise that everyday habits can vary significantly across cultures.",
          turns: [
            { who: "coach", text: "‘everyday habits can vary’ repeats your point. What did chopsticks show you?" },
            { who: "you", text: "Some people eat in a different way." },
            { who: "coach", text: "Not yet: that still says the point again." },
          ],
          ...(practice ? { practice } : {}),
        },
      },
    },
  };
  if (ready) {
    // Back from a Ready practice (coach.js finishPractice): the counters start again, one new line.
    Object.assign(result.coach.points["c-comment"], { notYets: 0, rung: 0, stage: "frame", question: "" });
    result.coach.points["c-comment"].turns.push({ who: "coach", text: mp.AFTER_LINE });
  }
  return result;
}

// The Today page with an open pilot task and the coach already stuck on its comment point.
function stuckPage(practice) {
  const skills = CURRICULUM.skills;
  const before = skills.slice(0, skills.findIndex((s) => s.id === SKILL_ID));
  const attempts = [];
  before.forEach((skill, i) => {
    for (const day of [1, 2]) attempts.push({ taskId: "t" + i + "-" + day, skillId: skill.id, topic: skill.topics[0], text: "x", result: { summary: "x" }, passed: true, date: new Date(2026, 9, day, 9).toISOString() });
  });
  const result = stuckResult(practice);
  attempts.push({ taskId: "task-1", skillId: SKILL_ID, topic: TOPIC, text: TEXT, result, passed: false, date: new Date(2026, 9, 11, 9).toISOString() });
  const page = todayPage(CURRICULUM, attempts, new Date(2026, 9, 11, 15));
  page.open.coach = coachView({ skill: SKILL, curriculum: CURRICULUM, result, focus: FOCUS, writing: TEXT });
  return { ...page, words: { saved: [], suggested: [], topicWords: [], tryToUse: [] }, grammarFix: null, thinkCheck: null, focus: FOCUS };
}

async function fakeToday(page, practice) {
  const state = { posts: [], practice };
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
  await page.route("**/api/today", (route) => route.fulfill({ json: stuckPage(state.practice) }));
  await page.route("**/api/today/coach", async (route) => {
    const body = JSON.parse(route.request().postData());
    state.posts.push(body);
    if (body.action === "practice_keep") state.practice = { ...(state.practice || {}), kept: true };
    const open = stuckPage(state.practice).open;
    await route.fulfill({ json: { coach: open.coach } });
  });
  return state;
}

const offer = (page) => page.locator(".pr-offer").first();

test("a stuck point offers practice as its newest bubble, with \"Show me the answer\" still there", async ({ page }) => {
  await fakeToday(page);
  await page.goto("/");
  await expect(page.locator(".bubble.newest .say")).toHaveText(mp.OFFER_LINE);
  await expect(offer(page).getByRole("button", { name: "Practise it now (5 min)" })).toBeVisible();
  await expect(offer(page).getByRole("button", { name: "Keep trying the task" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me the answer" })).toBeVisible();
  await expect(page.locator(".pr-offer")).toHaveCount(1);
  await expect(page.locator(".bubble.newest").getByRole("button", { name: "Rate this" })).toHaveCount(0);
  expect(await noSideways(page)).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".bubble.newest").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "e2e-output/practice/offer-" + test.info().project.name + ".png", animations: "disabled" });
});

test("\"Keep trying the task\" turns the offer down and leaves the rest of the chat as it was", async ({ page }) => {
  const fake = await fakeToday(page);
  await page.goto("/");
  await offer(page).getByRole("button", { name: "Keep trying the task" }).click();
  await expect(page.locator(".pr-offer")).toHaveCount(0);
  expect(fake.posts).toHaveLength(1);
  expect(fake.posts[0]).toMatchObject({ taskId: "task-1", key: "c-comment", action: "practice_keep" });
  await expect(page.locator(".bubble.newest .say")).toHaveText("Not yet: that still says the point again.");
  await expect(page.getByRole("button", { name: "Show me the answer" })).toBeVisible();
});

test("\"Practise it now\" makes the set for this point and opens step 1 on the Practice page", async ({ page }) => {
  const fake = await fakePractice(page, { from: { taskId: "task-1", topic: TOPIC } });
  await fakeToday(page);
  await page.goto("/");
  await offer(page).getByRole("button", { name: "Practise it now (5 min)" }).click();
  await expect(page).toHaveURL(/practice\.html\?set=7$/);
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
  expect(fake.starts).toEqual([{ move: "so_what", taskId: "task-1", key: "c-comment" }]);
});

test("a practice I started and did not finish: no new offer, a link to carry on; after Ready the coach adds one line", async ({ page }) => {
  await fakeToday(page, { setId: 7 });
  await page.goto("/");
  await expect(page.locator(".pr-offer")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Carry on your practice" })).toHaveAttribute("href", "practice.html?set=7");
  // Ready: the server starts the point's counters again and the coach adds the line (here: the saved state).
  const done = await page.context().newPage();
  await fakeToday(done, { setId: 7, ready: true });
  await done.goto("/");
  await expect(done.getByRole("link", { name: "Carry on your practice" })).toHaveCount(0);
  await expect(done.locator(".pr-offer")).toHaveCount(0);
  await expect(done.locator(".bubble.newest .say")).toHaveText(mp.AFTER_LINE);
  await expect(done.getByRole("button", { name: "Show me the answer" })).toHaveCount(0);
});

// ---- My edit survives a visit to the Practice page ----

// Today keeps my edit of the checked text in this browser (today.js: EDIT_KEY) while I am away.
const EDIT_KEY = "betterwrite-today-edit";
const kept = (page) => page.evaluate((key) => localStorage.getItem(key), EDIT_KEY);
const draftValue = (page) => page.evaluate(() => document.getElementById("draft").value);
const EDITED = TEXT.replace("last year", "two years ago") + " It changed me.";

test("an edit I made before pressing Practise it now is still there, with its marks, when I come back to the task", async ({ page }) => {
  await fakePractice(page, { from: { taskId: "task-1", topic: TOPIC } });
  await fakeToday(page);
  await page.goto("/");
  await page.locator("#annotated").fill(EDITED);
  await offer(page).getByRole("button", { name: "Practise it now (5 min)" }).click();
  await expect(page).toHaveURL(/practice\.html\?set=7$/);
  expect(JSON.parse(await kept(page))).toEqual({ taskId: "task-1", base: TEXT, text: EDITED });

  // Back to the task: the text is my edit, the marks sit on their words again, and the Check button shows as
  // after any edit (here waiting for the points, as in Fix it together).
  await page.goto("/");
  await expect(page.locator("#annotated")).toHaveClass(/can-edit/);
  await expect(page.locator("#annotated")).toContainText("It changed me.");
  expect(await draftValue(page)).toBe(EDITED);
  await expect(page.locator("#annotated mark")).toHaveText("everyday habits can vary significantly across cultures");
  await expect(page.locator("#check")).toBeVisible();
  await expect(page.locator(".count-try")).toHaveText("Try 2 of 5");
  await expect(page.locator(".pr-offer")).toBeVisible(); // the offer waits: I may still choose

  // I can go on editing, and the kept edit follows my last words.
  await page.locator("#annotated").fill(EDITED + " Really.");
  await expect.poll(async () => JSON.parse((await kept(page)) || "{}").text).toBe(EDITED + " Really.");
  // Changing it back to what the check read drops the record.
  await page.locator("#annotated").fill(TEXT);
  await expect.poll(() => kept(page)).toBeNull();
});

test("an edit kept for another task, or for an older check, is not put back, and the record is dropped", async ({ page }) => {
  await fakeToday(page);
  for (const record of [{ taskId: "task-9", base: TEXT, text: EDITED }, { taskId: "task-1", base: TEXT + " Older.", text: EDITED }, { taskId: "task-1", base: TEXT, text: "  " }, { taskId: "task-1", base: TEXT, text: TEXT }]) {
    await page.goto("/");
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [EDIT_KEY, JSON.stringify(record)]);
    await page.reload();
    await expect(page.locator("#annotated")).toContainText("Travelling not only broadens");
    expect(await draftValue(page), JSON.stringify(record)).toBe(TEXT);
    expect(await kept(page)).toBeNull();
    await expect(page.locator(".count-try")).toHaveText("Try 1 of 5");
  }
  // Not even JSON: ignored, and the page still works.
  await page.evaluate(([key]) => localStorage.setItem(key, "{not json"), [EDIT_KEY]);
  await page.reload();
  await expect(page.locator("#annotated")).toContainText("Travelling not only broadens"); // wait for the task first: the read below raced the page load
  expect(await draftValue(page)).toBe(TEXT);
  await expect(page.locator("#annotated mark")).toHaveText("everyday habits can vary significantly across cultures");
});

test("when this browser blocks storage, Today and Practise it now still work (the edit is just not kept)", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("storage is blocked"); } });
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await fakePractice(page, { from: { taskId: "task-1", topic: TOPIC } });
  await fakeToday(page);
  await page.goto("/");
  await page.locator("#annotated").fill(EDITED);
  await expect(page.locator(".count-try")).toHaveText("Try 2 of 5");
  await offer(page).getByRole("button", { name: "Practise it now (5 min)" }).click();
  await expect(page).toHaveURL(/practice\.html\?set=7$/);
  await expect(page.locator(".pr-count")).toHaveText("Step 1 of 5");
  await page.goto("/");
  await expect(page.locator("#annotated")).toContainText("Travelling not only broadens");
  expect(await draftValue(page)).toBe(TEXT); // nothing was kept: the checked text, as before
  await expect(page.locator("#annotated mark")).toHaveText("everyday habits can vary significantly across cultures");
  expect(errors).toEqual([]);
});

// ---- The nav ----

test("Practice sits right after Learn on every page, and eight tabs fit on a phone", async ({ page }, testInfo) => {
  await fakePractice(page);
  for (const name of ["", "write.html", "warmup.html", "learn.html", "practice.html", "words.html", "ledger.html", "progress.html", "settings.html"]) {
    await page.goto("/" + name);
    const links = await page.locator(".site-header .nav a").allTextContents();
    expect(links, name || "index").toEqual(["Today", "Warm-up", "Free write", "Learn", "Practice", "Word bank", "My ledger", "Progress"]);
  }
  await page.goto("/practice.html");
  await expect(page.locator(".nav a.n-practice")).toHaveAttribute("aria-current", "page");
  if (testInfo.project.name === "phone") {
    // The tab bar: eight tabs, none cut off, none outside the screen.
    const fit = await page.locator(".nav a").evaluateAll((links) => links.map((a) => {
      const box = a.getBoundingClientRect();
      return { text: a.textContent, inside: box.left >= 0 && box.right <= window.innerWidth + 0.5, wide: a.scrollWidth <= a.clientWidth + 1 };
    }));
    for (const tab of fit) expect(tab, tab.text).toMatchObject({ inside: true, wide: true });
    expect(fit).toHaveLength(8);
  }
});

// ---- Pictures of every moment, light and dark, at phone and desktop size ----

for (const scheme of ["light", "dark"]) {
  test.describe(scheme + " pictures", () => {
    test.use({ colorScheme: scheme });
    for (const [label, size] of [["phone", { width: 375, height: 812 }], ["desktop", { width: 1280, height: 800 }]]) {
      test("every moment of a practice on " + label, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== "desktop", "one project is enough: the size is set here");
        await page.setViewportSize(size);
        const fake = await fakePractice(page, { from: { taskId: "task-1", topic: TOPIC } });
        const shot = async (name) => {
          expect(await noSideways(page), name + " has no sideways scroll").toBe(true);
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: "e2e-output/practice/" + name + "-" + scheme + "-" + label + ".png", fullPage: true, animations: "disabled" });
        };
        await page.goto("/practice.html");
        await page.locator("#others details.row").first().locator("summary").click();
        await page.locator("#past summary").click();
        await shot("1-home");
        await page.getByRole("button", { name: "Start the practice" }).click();
        await shot("2-see");
        await next(page, "Next: Spot it").click();
        await shot("3-spot");
        await page.locator(".pr-option").nth(wrongIndex(SET.spot[0])).click();
        await shot("4-spot-answered");
        await next(page, "Next: Finish it").click();
        await page.locator(".pr-fill").fill("birds sing and it is calm");
        await next(page, "Check my comment").click();
        await expect(page.locator(".pr-coach .say")).toContainText("Not yet");
        await shot("5-finish-not-yet");
        await page.locator(".pr-fill").fill("it shows that a calm start helps me think");
        await next(page, "Check my comment").click();
        await expect(page.locator(".pr-coach.pr-right .pr-lead")).toHaveText("Right!"); // a right answer is the green bubble
        await shot("5b-finish-right");
        await next(page, "Next: Fix yours").click();
        await page.getByRole("button", { name: "Get a hint" }).click();
        await shot("6-fix-hint");
        await page.locator("#fix-box").fill("This shows there is more than one way to eat.");
        await next(page, "Check my sentence").click();
        await next(page, "Next: Write it").click();
        await shot("7-write");
        await page.locator("#write-box").fill("This shows a calm start helps me think.");
        await next(page, "Check my comment").click();
        await next(page, "See your result").click();
        await shot("8-ready");
        expect(fake.posts).toHaveLength(5); // Spot it, Finish it twice, Fix yours, Write it
      });
    }
  });
}
