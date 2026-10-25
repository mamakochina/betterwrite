// Browser tests for the moments (public/moments.js: what you see and hear when you really move forward) and the
// coach's new words (public/coach-words.js), at phone (360px) and desktop (1280px) width. The pages come from the
// real test server; checks and the warm-up are faked in the browser, so the AI is never called. Sounds are counted
// (each note the page asks the sound card for), not heard.
const { test, expect } = require("@playwright/test");

const TEXT = "Online shopping destroys small shops in every town.";

async function profile(page) {
  await page.route("**/api/profile", (route) => route.fulfill({ json: { profile: { targetLevel: "C1", goal: "General" } } }));
}

// Counts the notes (Web Audio oscillators) the page plays.
async function countNotes(page) {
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
}
const notes = (page) => page.evaluate(() => window.__notes);
const played = (page) => page.evaluate(() => window.Moments.played.map((m) => m.size));

// A line on the page to hold a moment that does not come from the page's own flow.
async function spot(page) {
  await page.evaluate(() => {
    const p = document.createElement("p");
    p.id = "spot";
    const words = document.createElement("span");
    words.textContent = "Meets C1!";
    p.append(words);
    (document.querySelector("main") || document.body).prepend(p);
  });
}
const SPOT = "({ draw: document.querySelector('#spot span'), burst: document.querySelector('#spot span'), ask: document.querySelector('#spot') })";

test.describe("sounds, with nothing saved yet", () => {
  // Nothing saved in this browser (the other tests start with the sounds off, see playwright.config.js).
  test.use({ storageState: { cookies: [], origins: [] } });

  test("sounds are on from the start, with no question: after a tap, a moment plays", async ({ page }) => {
    await countNotes(page);
    await profile(page);
    await page.goto("/settings.html");
    await spot(page);
    await page.locator("#spot").click(); // a tap on the page: the browser lets it play sounds
    await page.evaluate("Moments.medium(" + SPOT + ")");
    await expect.poll(() => notes(page)).toBeGreaterThan(0);
    await expect(page.locator(".moment-ask")).toHaveCount(0);
    await expect(page.locator("#sound-toggle")).toBeChecked();
  });

  test("a page I have not tapped yet plays no sound (it would come later, at my next tap)", async ({ page }) => {
    await countNotes(page);
    // The test browser counts as already tapped, so the page is told it was not (what a real first visit says).
    await page.addInitScript(() => Object.defineProperty(navigator, "userActivation", { value: { hasBeenActive: false, isActive: false } }));
    await profile(page);
    await page.goto("/settings.html");
    await spot(page);
    await page.evaluate("Moments.big(" + SPOT + ")");
    await page.waitForTimeout(300);
    expect(await notes(page)).toBe(0);
  });

  test("every sound reaches the output loud enough and never clips (they were too quiet to hear on a phone, 2026-10-25)", async ({ page }) => {
    test.setTimeout(60000);
    // A tap on the output: the loudest sample the page sends to the speakers, while a moment plays.
    await page.addInitScript(() => {
      window.__peak = 0;
      const Real = window.AudioContext;
      window.AudioContext = class extends Real {
        constructor(...args) {
          super(...args);
          const analyser = this.createAnalyser();
          analyser.fftSize = 2048;
          const dest = this.destination;
          const connect = AudioNode.prototype.connect;
          AudioNode.prototype.connect = function (target, ...rest) {
            if (target === dest && this !== analyser) connect.call(this, analyser);
            return connect.call(this, target, ...rest);
          };
          const buf = new Float32Array(2048);
          setInterval(() => {
            analyser.getFloatTimeDomainData(buf);
            for (const v of buf) window.__peak = Math.max(window.__peak, Math.abs(v));
          }, 10);
        }
      };
    });
    await profile(page);
    await page.goto("/settings.html");
    await spot(page);
    await page.locator("#spot").click(); // a tap, so the browser lets the sound start
    const loudness = {};
    for (const size of ["tiny", "word", "small", "medium", "big"]) {
      await page.evaluate(() => (window.__peak = 0));
      await page.evaluate((name) => window.Moments[name](), size);
      await page.waitForTimeout(size === "big" ? 2600 : 1600);
      loudness[size] = await page.evaluate(() => window.__peak);
    }
    for (const [size, peak] of Object.entries(loudness)) {
      expect(peak, size + " is loud enough to hear on a phone (at least -10 dB at full volume)").toBeGreaterThan(0.3);
      expect(peak, size + " does not clip").toBeLessThanOrEqual(1);
    }
  });

  test("Settings: 'Play a test sound' plays a note and says what is true (and says so when sounds are off)", async ({ page }) => {
    await countNotes(page);
    await profile(page);
    await page.goto("/settings.html");
    const status = page.locator("#sound-status");
    await expect(status).toHaveText("");
    await page.getByRole("button", { name: "Play a test sound" }).click();
    await expect(status).toContainText("A soft bell is playing");
    await expect(status).toContainText("media volume");
    expect(await notes(page)).toBeGreaterThan(0);
    // Sounds off: no note, and the line says why
    await page.locator("#sound-toggle").uncheck();
    const before = await notes(page);
    await page.getByRole("button", { name: "Play a test sound" }).click();
    await expect(status).toContainText("Sounds are turned off");
    expect(await notes(page)).toBe(before);
  });

  test("the Settings switch turns the sounds off, and on again with a sample note", async ({ page }) => {
    await countNotes(page);
    await profile(page);
    await page.goto("/settings.html");
    const toggle = page.locator("#sound-toggle");
    await toggle.uncheck();
    expect(await page.evaluate(() => localStorage.getItem("bw-sound"))).toBe("off");
    await spot(page);
    await page.evaluate("Moments.medium(" + SPOT + ")");
    await page.waitForTimeout(300);
    expect(await notes(page)).toBe(0);
    await page.reload();
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    expect(await page.evaluate(() => localStorage.getItem("bw-sound"))).toBe("on");
    expect(await notes(page)).toBeGreaterThan(0);
  });
});

test("a medium moment: the stroke draws itself and highlighter strokes burst out, then they are gone", async ({ page }) => {
  await profile(page);
  await page.goto("/settings.html");
  await spot(page);
  await page.evaluate("Moments.medium(" + SPOT + ")");
  await expect(page.locator(".moment-fx i")).toHaveCount(28);
  await expect(page.locator(".moment-fx i")).toHaveCount(0, { timeout: 6000 });
});

test("reduce motion: no flying strokes and no drawing; the words stay", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await profile(page);
  await page.goto("/settings.html");
  await spot(page);
  await page.evaluate("Moments.big({ swipe: document.querySelector('#spot span'), burst: document.querySelector('#spot span') })");
  await expect(page.locator("#spot span")).toHaveClass(/moment-swipe/); // the green highlighter is simply there
  expect(await page.locator(".moment-fx i").count()).toBe(0);
  await expect(page.locator("#spot")).toHaveText("Meets C1!");
});

test("the 'Day done' moment runs once a day", async ({ page }) => {
  await profile(page);
  await page.goto("/settings.html");
  expect(await page.evaluate(() => [Moments.dayDone({}), Moments.dayDone({})])).toEqual([true, false]);
});

// ---- The moments on the pages, and the coach's words ----

// A check answer shaped like the server's (as in e2e/today.spec.js).
function checkAnswer({ passed, secure = false }) {
  return {
    taskId: "task-1",
    tries: 1,
    triesLeft: passed ? 0 : 4,
    hintItem: passed ? null : "noun-phrase",
    passed,
    passDays: passed ? 1 : 0,
    secure,
    wordNote: null,
    c1Available: true,
    result: {
      verdicts: [
        passed
          ? { id: "noun-phrase", verdict: "met", evidence: "Online shopping", reason: "Your subject packs a whole idea into a few words.", how_to_fix: "", example: "" }
          : { id: "noun-phrase", verdict: "not_yet", evidence: "Online shopping", reason: "Your sentence starts with a simple name for the topic.", how_to_fix: "Put a change in front of your topic.", example: "The steady decline of local cinemas has left many villages without a meeting place." },
        { id: "says-something", verdict: "met", evidence: "destroys small shops", reason: "You say what the idea has changed.", how_to_fix: "", example: "" },
        { id: "readable", verdict: "met", evidence: TEXT, reason: "One complete, easy sentence.", how_to_fix: "", example: "" },
        { id: "accuracy", verdict: "met", evidence: "in every town", reason: "No mistakes a reader would notice.", how_to_fix: "", example: "" },
      ],
      on_topic: { verdict: "met", reason: "You write about online shopping." },
      other_issues: [],
      mistakes: [],
      correct_uses: [],
      summary: passed ? "The idea is packed into a noun phrase and the effect is clear." : "The sentence still starts from a simple noun.",
      small_things: [],
      ...(passed ? { c1_version: { text: "The rapid rise of online shopping is forcing small shops to close.", changes: [] } } : {}),
    },
  };
}

async function checkOnToday(page, answer, ladder = null) {
  await profile(page);
  if (ladder) {
    await page.route((url) => url.pathname === "/api/today", async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      ladder(json.ladder);
      await route.fulfill({ response, json });
    });
  }
  await page.route("**/api/today/check", (route) => route.fulfill({ json: answer }));
  await page.goto("/");
  await page.locator("#draft").fill(TEXT);
  await page.locator("#check").click();
}

test("Today, a pass: 'Meets C1!', how close 'secure' is, and a medium moment", async ({ page }) => {
  await checkOnToday(page, checkAnswer({ passed: true }));
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  await expect(page.locator(".verdict-next")).toHaveText("Once more on another day and this skill is secure.");
  await expect.poll(() => played(page)).toEqual(["medium"]);
});

test("Today, a pass that makes the skill secure and finishes stage 1: 'Secure!', the stage line and a big moment", async ({ page }) => {
  // Every other skill of stage 1 is secure already, so this pass finishes the stage (code decides, from the ladder).
  await checkOnToday(page, checkAnswer({ passed: true, secure: true }), (ladder) => {
    ladder[0].skills.forEach((skill, i) => {
      if (i > 0) Object.assign(skill, { passed: true, secure: true });
    });
  });
  await expect(page.locator(".verdict-next")).toHaveText("Secure! You proved this skill on two different days.");
  await expect(page.locator(".verdict-news")).toHaveText("Stage 1 done! Every skill in “Sentence” is now secure.");
  await expect.poll(() => played(page)).toEqual(["big"]);
});

test("Today, not yet: how close the pass is, the one thing to start with, and no moment", async ({ page }) => {
  await checkOnToday(page, checkAnswer({ passed: false }));
  await expect(page.locator(".verdict-word")).toHaveText("Not yet");
  await expect(page.locator(".verdict-lead")).toHaveText(/^Nearly there! 4 of 5 points already meet C1\. One to fix: .+\.$/);
  expect(await played(page)).toEqual([]);
});

// The daily warm-up on Today, faked (as in e2e/daily-warmup.spec.js).
const ARTICLES = { title: "Articles (a, an, the)", rule: "Use a or an for one thing the reader does not know yet.", find: "a mistake with a, an or the" };
const ITEM = { n: 1, kind: "find", pattern: "missing_article", ...ARTICLES, answered: false, sentence: "She bought car yesterday." };
const WARMUP = { id: "w-1", day: "2026-10-24", state: "open", shown: true, total: 1, answered: 0, right: 0, items: [ITEM] };
function answered(item) {
  return { ...WARMUP, items: [item], answered: 1, right: item.correct ? 1 : 0, state: "done" };
}
async function warmupWith(page, reply) {
  await profile(page);
  await page.route(/\/api\/today(\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: url.origin + "/api/today" });
    await route.fulfill({ response, json: { ...(await response.json()), warmup: WARMUP } });
  });
  await page.route("**/api/today/warmup/answer", (route) => route.fulfill({ json: { item: reply, warmup: answered(reply) } }));
  await page.goto("/");
  await page.locator("#dw-answer").fill("She bought a car yesterday.");
  await page.locator("#daily-warmup").getByRole("button", { name: "Check" }).click();
}

test("warm-up, right on another day too: 'Right!' says it's sticking, with a tiny moment", async ({ page }) => {
  await warmupWith(page, { ...ITEM, answered: true, answer: "She bought a car yesterday.", correct: true, note: "", rightBefore: 1, rightVersion: "She bought a car yesterday.", rightMarks: [{ start: 11, end: 16 }] });
  await expect(page.locator(".dw-verdict")).toHaveText("Right! You fixed an old mistake of yours. Two different days now: it's sticking.");
  await expect.poll(() => played(page)).toEqual(["tiny"]);
  // Finish: the warm-up is done, a small moment, with the green highlighter on the folded line.
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.locator(".dw-folded span")).toHaveText("Warm-up done: 1 of 1 right");
  await expect(page.locator(".dw-folded span")).toHaveClass(/moment-swipe/);
  await expect.poll(() => played(page)).toEqual(["tiny", "small"]);
});

test("warm-up, not yet: why trying first helps and when the sentence comes back, with no moment", async ({ page }) => {
  await warmupWith(page, { ...ITEM, answered: true, answer: "She bought the car yesterday.", correct: false, note: "'the car' points at one car the reader already knows.", rightBefore: 0, rightVersion: "She bought a car yesterday.", rightMarks: [{ start: 11, end: 16 }] });
  await expect(page.locator(".dw-verdict")).toHaveText("Not yet. 'the car' points at one car the reader already knows. Trying first helps you remember the right words. This sentence comes back tomorrow.");
  expect(await played(page)).toEqual([]);
});

test("the moments leave no side scroll on the page", async ({ page }) => {
  await checkOnToday(page, checkAnswer({ passed: true }));
  await expect(page.locator(".verdict-word")).toHaveText("Meets C1!");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// Pictures for review (not compared): the pass with its burst and the stage line, the warm-up.
test.describe("pictures", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  for (const scheme of ["light", "dark"]) {
    test("the pass moment, " + scheme, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      await checkOnToday(page, checkAnswer({ passed: true, secure: true }), (ladder) => {
        ladder[0].skills.forEach((skill, i) => {
          if (i > 0) Object.assign(skill, { passed: true, secure: true });
        });
      });
      await expect(page.locator(".verdict-news")).toBeVisible();
      await page.waitForTimeout(350); // the strokes in the air
      const box = page.locator(".verdict-box");
      await box.scrollIntoViewIfNeeded();
      await page.screenshot({ path: "e2e-output/moments/today-pass-" + scheme + "-" + testInfo.project.name + ".png" });
    });
  }
  test("the warm-up after a right answer, then finished", async ({ page }, testInfo) => {
    await warmupWith(page, { ...ITEM, answered: true, answer: "She bought a car yesterday.", correct: true, note: "", rightBefore: 2, rightVersion: "She bought a car yesterday.", rightMarks: [{ start: 11, end: 16 }] });
    await expect(page.locator(".dw-verdict")).toBeVisible();
    await page.locator("#daily-warmup").screenshot({ path: "e2e-output/moments/warmup-right-" + testInfo.project.name + ".png" });
    await page.getByRole("button", { name: "Finish" }).click();
    await page.waitForTimeout(800);
    await page.locator("#daily-warmup").screenshot({ path: "e2e-output/moments/warmup-done-" + testInfo.project.name + ".png" });
  });
});
