// The Today page: one skill, one task, my writing, and the check with its evidence.
// The server decides everything that counts (which skill, which topic, pass or not yet);
// this file only draws it and sends my writing. My text is always added as plain text,
// never as HTML.
//
// The page is one column (see DESIGN.md): the skill, the task, the composer (my writing),
// then the feedback directly under my writing.
//
// Word bank pieces: the useful-language chips save a phrase (word-chips.js), "Words for this
// topic" opens 6 words for the topic, "Try to use" shows up to 2 phrases from my bank, and a
// check may end its verdict with a word upgrade that I can save (it arrives a few seconds after
// the verdict: loadRecords()).
//
// Practice: tapping the ladder bar opens the list of skills I have passed. Picking one opens
// index.html?skill=<id>: a practice task for that skill, with a link back to today's task.
//
// Grammar fix: once today's task is finished, an optional card offers a short fix for one
// recurring mistake (fix.html). The server picks it and sends it as page.grammarFix.
//
// Daily warm-up: right after the journey card, an orange card with up to 3 of my own old slips to fix
// (public/daily-warmup.js draws it; the server sends it as page.warmup, null on a practice task).

const el = (id) => document.getElementById(id);
const draft = el("draft");
const annotated = el("annotated");
const feedback = el("verdict");
const message = el("message");

// What each stage asks me to write: the composer label, the placeholder and the buttons.
const PIECE = { 1: "sentence", 2: "sentences", 3: "paragraph", 4: "paragraph", 5: "essay" };
const ACCURACY_ID = "accuracy";
const ACCURACY_NAME = "Correct English";
const DEFAULT_MAX_TRIES = 5; // only used if the server does not say
const MAX_EXPLAINS = 3; // "I don't understand" replies per point (the server counts too)
const MAX_VOCAB_CHIPS = 3; // "Words that could do this job" under a vocabulary point
// The hint ladder's rungs, in order. The server makes one hint at a time.
const HINT_NAMES = ["Locate", "Name it", "Another topic", "Partial frame"]; // only a fallback: the server sends the name
// The state of the page. "page" is what GET /api/today sent.
let page = null;
let topic = "";
let taskId = null; // set after the first check: the topic is then locked
let tries = 0; // checks of this task so far (the server counts; the page only shows it)
let passed = false; // the task on screen is passed: no try line any more
let closed = false; // the task on screen is closed (last try used, or I asked for the C1 version): no Check, no try line
// The last check of the task on screen: { text, items } (its "What to fix" list), so the next
// check can say what I changed since then. Kept on this page only, not after a reload.
let lastChecked = null;
let coaching = false; // the feedback on screen is "Fix it together" (coach mode, public/coach.js)
// The right words for the slips of the check on screen: [{ words, fix }] from the records call (the same pair
// My ledger keeps). A slip is not the skill, so it gets the right word, not a riddle (2026-10-24); the skill's own
// points never get the words (golden rule 3). The records come a few seconds after the check, so the items
// that can show them register in rightSlots and are filled when the list arrives (setRightWords()).
let rightWords = [];
const rightSlots = new Set();
// My edit of the checked text, kept in this browser while I am away (for example on the Practice page): the
// task comes back with my words in the editable text and its marks drawn on them. One record, for the one open
// task: { taskId, base (the text the check read), text (my edit) }. Kept apart for each profile like the Free
// write draft (profile-menu.js). Storage can be blocked, so every read and write is in try/catch: the page
// then works as before and the edit is just not kept.
const EDIT_KEY = "betterwrite-today-edit" + (window.profileKeySuffix ? window.profileKeySuffix() : "");
const EDIT_PAUSE_MS = 300;
let editTimer = null;
let editRestored = false; // the text on screen is an edit that came back after I was away: the Check button shows
// A passed skill I picked from the ladder to practise (from the address: ?skill=<id>), or null.
const practiceId = new URLSearchParams(window.location.search).get("skill");

// ---- Small helpers ----

// A fixed text that says "C1" names the level I am learning instead ("Meets B2", "Show me a B2 version").
function lv(text) {
  return levelName(text, page && page.level);
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className, onClick) {
  const node = make("button", className, text);
  node.type = "button";
  if (onClick) node.addEventListener("click", onClick);
  return node;
}

function countWords(text) {
  const words = text.trim().split(/\s+/);
  return words[0] === "" ? 0 : words.length;
}

function showMessage(text) {
  message.textContent = text || "";
}

function piece() {
  return PIECE[page.stage.stage] || "writing";
}

function maxTries() {
  return Number.isInteger(page.maxTries) ? page.maxTries : DEFAULT_MAX_TRIES;
}

function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Sends JSON and returns the answer. Throws an Error with a message to show.
async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the server. Check that it is running (npm start), then try again.");
  }
  const data = await response.json().catch(() => null);
  if (!data) throw new Error("The server sent an answer the page could not read. Restart it (npm start) and try again.");
  if (!response.ok) throw new Error(data.error || "That did not work. Try again.");
  return data;
}

// Where a quote sits in a text: [start, end], or null. Exact first; then the same words
// with any spaces or line breaks between them (the server's check ignores those too).
function findSpan(text, quote) {
  if (!quote || !quote.trim()) return null;
  const at = text.indexOf(quote);
  if (at !== -1) return [at, at + quote.length];
  const pattern = quote.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  const match = new RegExp(pattern).exec(text);
  return match ? [match.index, match.index + match[0].length] : null;
}

// Fills a node with text, wrapping each span in a tag (a <mark> unless the span says).
// spans = [{ start, end, className, keys, tag, n }], sorted and not overlapping.
// n = a small number after the span (the C1 version's changes).
function fillMarked(node, text, spans) {
  node.textContent = "";
  let at = 0;
  for (const span of spans) {
    node.append(text.slice(at, span.start));
    const mark = make(span.tag || "mark", span.className, text.slice(span.start, span.end));
    if (span.keys) mark.dataset.k = span.keys.join(" ");
    if (span.nums) mark.dataset.n = span.nums.join(","); // shown by style.css, not part of my text
    node.append(mark);
    if (span.n) node.append(make("sup", "n", String(span.n)));
    at = span.end;
  }
  node.append(text.slice(at));
}

// Spans for a list of quotes: sorted, and an overlapping quote is skipped.
function spansFor(text, quotes) {
  return quotes
    .map((quote) => findSpan(text, quote))
    .filter(Boolean)
    .sort((a, b) => a[0] - b[0])
    .filter((span, i, all) => i === 0 || span[0] >= all[i - 1][1])
    .map(([start, end]) => ({ start, end }));
}

// ---- Progress: where I am on the C1 ladder ----

// Under a passed skill: my correct writing for it, newest first (folded, so the list stays short).
function drawHistory(entries, open = false) {
  if (!entries || entries.length === 0) return null;
  const fold = make("details", "history-fold");
  fold.open = open;
  fold.append(make("summary", "", "Your correct writing (" + entries.length + ")"));
  const list = make("ul", "history-list");
  for (const entry of entries) {
    const item = make("li");
    const day = new Date(entry.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    item.append(make("p", "history-text", entry.text));
    item.append(make("p", "history-meta", day + " · " + entry.topic + (entry.placement ? " · from your placement check" : "")));
    // A button shows (and hides) the C1 version of that try, next to my words with the changes marked.
    if (entry.c1) {
      const show = button(lv("Show the C1 version"), "btn quiet slim");
      show.setAttribute("aria-expanded", "false");
      let c1Box = null;
      show.addEventListener("click", () => {
        if (!c1Box) {
          c1Box = drawC1(entry.c1, entry.text, "Your try on " + day, false);
          c1Box.hidden = true; // flipped to open just below
          show.after(c1Box);
        }
        c1Box.hidden = !c1Box.hidden;
        show.textContent = lv(c1Box.hidden ? "Show the C1 version" : "Hide the C1 version");
        show.setAttribute("aria-expanded", String(!c1Box.hidden));
      });
      item.append(show);
    }
    list.append(item);
  }
  fold.append(list);
  return fold;
}

let ladderOutsideTap = null; // the phone's "tap outside closes the tip" listener of the ladder drawn last
function drawLadder() {
  const box = el("ladder");
  box.textContent = "";
  const onScreen = page.skill ? page.skill.id : null;
  const all = page.ladder.flatMap((s) => s.skills);
  const passedCount = all.filter((s) => s.passed).length;

  const line = make("div", "progress-line");
  const where = make("span");
  if (page.skill) {
    where.append(make("b", "", lv("C1")), " Stage " + page.stage.stage + " of " + page.ladder.length + ": " + page.stage.name);
    // "Skill 3 of 19" with an arrow on each side to step to the skill before or after this one.
    // A step only works where a segment of the bar would open too (a passed skill, or today's).
    const at = all.findIndex((s) => s.id === onScreen);
    const steps = make("span", "skill-steps");
    steps.append(
      stepButton("prev", all[at - 1], onScreen),
      make("span", "", "Skill " + page.position + " of " + page.totalSkills),
      stepButton("next", all[at + 1], onScreen)
    );
    line.append(where, steps);
    box.setAttribute("aria-label", lv("C1 ladder: stage ") + page.stage.stage + " of " + page.ladder.length + ", skill " + page.position + " of " + page.totalSkills + ", " + passedCount + " passed" + (reviewFirst() ? ". A review today: skill " + page.current.position + " opens after it" : ""));
  } else {
    where.append(make("b", "", lv("C1")), " ladder");
    line.append(where, make("span", "", passedCount + " of " + page.totalSkills + " skills passed"));
    box.setAttribute("aria-label", lv("C1 ladder: ") + passedCount + " of " + page.totalSkills + " skills passed");
  }

  // One segment per skill, grouped by stage: done = green, the skill on screen = yellow.
  // Under each stage, its name (shown on wider screens), so I see the way from a sentence
  // to an essay. Each segment is a button: pointing at it (or focusing it, or a first tap on
  // a phone) shows the skill in a small tip; a skill I have passed opens as practice.
  const tip = make("div", "tick-tip");
  tip.id = "tick-tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  const touch = window.matchMedia("(hover: none)").matches;
  let tipFor = null;

  const showTip = (segment, skill) => {
    tipFor = skill.id;
    tip.textContent = "";
    const status = make("span", "tick-tip-status");
    status.dataset.state = tickState(skill, onScreen);
    status.append(make("i"), tickStatus(skill, onScreen));
    tip.append(make("b", "", skill.title), status);
    const writings = page.history && page.history[skill.id];
    if (writings && writings.length > 0) tip.append(make("span", "tick-tip-count", "Your correct writing: " + writings.length));
    if (skill.freeWriting > 0) {
      tip.append(make("span", "tick-tip-free", "✓ Used in free writing: " + skill.freeWriting + (skill.freeWriting === 1 ? " text" : " texts")));
    }
    if (canOpen(skill, onScreen)) {
      const verb = isNext(skill, onScreen) ? "go to it" : "practise it";
      if (touch) {
        // On a phone the blue row is a real button a thumb can hit: it looks like one, so it is the first thing I
        // tap (a plain line of text there did nothing, and the thin segment is hard to hit a second time).
        const go = make("button", "tick-tip-go", "Tap here to " + verb);
        go.type = "button";
        go.addEventListener("click", () => openSkill(skill, onScreen));
        tip.append(go);
      } else {
        tip.append(make("span", "tick-tip-go", "Click to " + verb));
      }
    }
    tip.hidden = false;
    // Centred under the segment, kept inside the card; the little arrow still points at the segment.
    const at = segment.getBoundingClientRect();
    const room = box.getBoundingClientRect();
    const half = tip.offsetWidth / 2;
    const middle = at.left + at.width / 2 - room.left;
    const left = Math.max(half, Math.min(room.width - half, middle));
    tip.style.left = left + "px";
    tip.style.top = at.bottom - room.top + "px";
    tip.style.setProperty("--arrow-x", Math.max(14, Math.min(tip.offsetWidth - 14, middle - (left - half))) + "px");
  };
  const hideTip = () => {
    tipFor = null;
    tip.hidden = true;
  };

  // A phone: a tap anywhere outside the bar and its tip closes the tip (the page is drawn again after a check, so the
  // old listener goes first).
  if (ladderOutsideTap) document.removeEventListener("pointerdown", ladderOutsideTap);
  ladderOutsideTap = null;
  if (touch) {
    ladderOutsideTap = (event) => {
      if (!tip.hidden && !box.contains(event.target)) hideTip();
    };
    document.addEventListener("pointerdown", ladderOutsideTap);
  }

  const bar = make("div", "bar");
  for (const stage of page.ladder) {
    const group = make("div", "st");
    group.style.setProperty("--n", stage.skills.length);
    const ticks = make("div", "st-ticks");
    for (const skill of stage.skills) {
      const segment = make("button", "tick");
      segment.type = "button";
      segment.dataset.skill = skill.id; // the coached session lights up the skills I passed today (session.js)
      if (skill.freeWriting > 0) segment.classList.add("free"); // a dot: the check found it in my free writing
      segment.setAttribute("aria-label", skill.title + ". " + tickStatus(skill, onScreen) + (skill.freeWriting > 0 ? ". Used in free writing in " + skill.freeWriting + (skill.freeWriting === 1 ? " text" : " texts") : "") + (canOpen(skill, onScreen) ? (isNext(skill, onScreen) ? ". Opens today's task." : ". Opens it as practice.") : ""));
      segment.setAttribute("aria-describedby", "tick-tip");
      if (skill.id === onScreen) {
        segment.classList.add("now");
        // On a review that comes before the next skill: a small "Review" tag on top of this segment,
        // so it is clear why the next skill does not open yet. Pointing at it says which skill follows.
        if (reviewFirst()) {
          const flag = make("span", "tick-flag", "Review");
          flag.title = "Pass this review and “" + page.current.title + "” (skill " + page.current.position + ") opens straight after.";
          segment.append(flag);
        }
      }
      else if (skill.passed) segment.classList.add("done");
      if (canOpen(skill, onScreen)) segment.classList.add("can-open");
      // A touch also fires pointerenter just before the click, so a phone is left to the click.
      segment.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") showTip(segment, skill); });
      segment.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") hideTip(); });
      // Only a keyboard focus shows the tip: a tap or click also focuses the button, which would
      // make the first tap on a phone open the skill at once.
      segment.addEventListener("focus", () => { if (segment.matches(":focus-visible")) showTip(segment, skill); });
      // A tap on the tip's button moves the focus off the segment before the click arrives: hiding the tip then
      // would take the button away under my thumb. On a phone the tip closes with a tap outside (below).
      segment.addEventListener("blur", () => { if (!touch) hideTip(); });
      segment.addEventListener("click", () => {
        // On a phone the first tap only shows the tip, so I see which skill it is.
        if (touch && (tip.hidden || tipFor !== skill.id)) return showTip(segment, skill);
        openSkill(skill, onScreen);
      });
      ticks.append(segment);
    }
    if (stage.skills.some((s) => s.id === onScreen)) group.classList.add("current");
    else if (stage.skills.every((s) => s.passed)) group.classList.add("done");
    group.append(ticks, make("span", "st-name", stage.name || ""));
    bar.append(group);
  }
  box.append(line, bar, tip);
  box.hidden = false;
}

// What a ladder segment says about its skill.
function tickStatus(skill, onScreen) {
  if (skill.id === onScreen) return page.kind === "practice" ? "Practising it now" : page.kind === "review" ? "Review on screen now" : "Today's skill";
  if (skill.passed) return skill.secure ? "Secure: passed on 2 different days" : "Passed once. Pass it on another day to make it secure.";
  if (isNext(skill, onScreen)) return reviewFirst() ? "Next up. It opens after today's review." : "Next up: today's skill";
  return "Not passed yet";
}

// Today starts with a review of a skill I passed on an earlier day, so the next skill waits
// until that review is passed. Clicking the next skill would only bring me back to the review.
function reviewFirst() {
  return page.kind === "review" && !practiceId && Boolean(page.current);
}

// The colour of the dot in the tip.
function tickState(skill, onScreen) {
  if (skill.id === onScreen || isNext(skill, onScreen)) return "now";
  if (skill.passed) return skill.secure ? "secure" : "passed";
  return "todo";
}

// Opens a skill the way its bar segment does: today's task, or a practice task.
function openSkill(skill, onScreen) {
  if (!canOpen(skill, onScreen)) return;
  window.location.href = isNext(skill, onScreen) ? "index.html" : "index.html?skill=" + encodeURIComponent(skill.id);
}

// The arrow before or after "Skill 3 of 19": goes to the neighbouring skill when it can open.
function stepButton(direction, skill, onScreen) {
  const button = make("button", "step-btn step-" + direction);
  button.type = "button";
  const word = direction === "prev" ? "Skill before this one" : "Skill after this one";
  if (skill && canOpen(skill, onScreen)) {
    button.setAttribute("aria-label", word + ": " + skill.title);
    button.title = skill.title;
    button.addEventListener("click", () => openSkill(skill, onScreen));
  } else {
    button.disabled = true;
    const why = skill && isNext(skill, onScreen) && reviewFirst() ? "opens after today's review" : "not passed yet";
    button.setAttribute("aria-label", skill ? word + " (" + why + ")" : word + " (there is none)");
    if (skill && why !== "not passed yet") button.title = skill.title + " opens after today's review";
  }
  return button;
}

// The skill today's task is about (the first one I have never passed), when I am looking at
// another one, for example a practice task.
function isNext(skill, onScreen) {
  return Boolean(page.current) && page.current.id === skill.id && skill.id !== onScreen;
}

// A skill I have passed (and am not already on) opens as a practice task; the next skill
// opens today's task.
function canOpen(skill, onScreen) {
  return skill.id !== onScreen && (skill.passed || (isNext(skill, onScreen) && !reviewFirst()));
}

// ---- Your focus: my main thinking habit (the server picks it from my last tries; code only) ----

// One line at the foot of the journey card ("Your focus: say the exact change, not a general
// result · 16 of your last 19 tries →"), a button. On a pilot skill (with tabs) it opens the "Your
// focus" tab (think-first.js); on any other skill it opens the same panel under the skill card.
// Not on a practice task. page.focus is null when there is nothing to say yet (under 5 tries).
// Called before thinkFirst.setup(), which shows the tab only when the panel has content.
function drawFocus() {
  const panel = el("focus-panel");
  const focus = page.focus;
  panel.hidden = true;
  panel.textContent = "";
  if (!focus || practiceId || !page.skill) return;
  drawFocusCard(panel, focus, { titleId: "focus-title", level: page.level });
  const line = focusLineButton(focus, () => {
    // In a coached session the focus panel is on the skill screen: go there first.
    if (typeof coachedSession !== "undefined" && coachedSession.isOn()) coachedSession.openFocus();
    if (thinkFirst.isOn()) {
      thinkFirst.selectFocus();
    } else {
      panel.hidden = !panel.hidden;
      line.setAttribute("aria-expanded", String(!panel.hidden));
    }
    if (!panel.hidden) showInPanel(panel, "nearest");
  });
  line.setAttribute("aria-controls", "focus-panel");
  el("ladder").append(line);
}

// ---- The skill ----

function drawSkill() {
  const skill = page.skill;
  // My passed writing for this skill, open, under the writing card (only when I have some).
  const past = el("skill-history");
  past.textContent = "";
  const history = drawHistory(page.history && page.history[skill.id], true);
  if (history) past.append(history);
  past.hidden = !history;
  const KICKERS = { review: "Review on a new topic", practice: "Practice: a skill you have passed" };
  el("kicker").textContent = KICKERS[page.kind] || "Today's skill";
  el("skill-title").textContent = skill.title;
  el("skill-cando").textContent = skill.canDo;
  el("skill-when").textContent = skill.whenToUse || "";
  drawModel(el("model"), el("model-topic"));
  el("tip").textContent = skill.tip;
  drawCheckLooks(skill);

  // Useful language: each chip saves its phrase to my word bank.
  const phrases = el("phrases");
  phrases.textContent = "";
  for (const phrase of skill.usefulLanguage) {
    const li = make("li");
    li.append(saveChip(phrase, { source: "skill", skillId: skill.id, phrase }, el("phrases-status")));
    phrases.append(li);
  }
}

// "What the check looks at" (COACHING-CHECK M1): the short names of the skill's checklist points and the
// two things every check judges, so I can read my own text against them before I press Check. No AI.
// Folded on phones, open from 560px. (A button and a list, not a second details element inside the
// skill card's own fold.)
function drawCheckLooks(skill) {
  const list = el("check-looks-list");
  list.textContent = "";
  for (const item of skill.checklist) list.append(make("li", "", item.name));
  list.append(make("li", "", "Few slips, none that blocks meaning"), make("li", "", "On the topic"));
  const open = !window.matchMedia("(max-width: 559px)").matches;
  list.hidden = !open;
  el("check-looks-toggle").setAttribute("aria-expanded", String(open));
}

el("check-looks-toggle").addEventListener("click", () => {
  const list = el("check-looks-list");
  list.hidden = !list.hidden;
  el("check-looks-toggle").setAttribute("aria-expanded", String(!list.hidden));
});

// "Try to use": up to 2 phrases from my bank that help with this skill (the server picks them).
function drawTryToUse() {
  const phrases = page.words && Array.isArray(page.words.tryToUse) ? page.words.tryToUse : [];
  const list = el("try-list");
  list.textContent = "";
  for (const phrase of phrases) {
    const li = make("li", "chip", phrase.phrase);
    if (phrase.meaning) li.title = phrase.meaning;
    list.append(li);
  }
  el("try-use").hidden = phrases.length === 0;
}

// The skill's model text with its key words highlighted (first place each one appears),
// and the line under it. Used by the skill, and again after the last try.
function drawModel(textNode, topicNode) {
  const model = page.skill.model;
  fillMarked(textNode, model.text, spansFor(model.text, model.highlight));
  topicNode.textContent = "Example on another topic: " + model.topic;
}

// ---- The task and the topic ----

function drawTask(taskText) {
  const task = el("task");
  const span = findSpan(taskText, topic);
  task.textContent = "";
  if (span) {
    task.append(taskText.slice(0, span[0]), make("em", "", taskText.slice(span[0], span[1])), taskText.slice(span[1]));
  } else {
    task.textContent = taskText;
  }
  // Once I have checked my writing, the topic is locked. "Words for this topic" stays.
  el("swap").hidden = taskId !== null;
  el("own-open").hidden = taskId !== null;
  el("topic-menu").hidden = taskId !== null;
  if (taskId !== null) closeOwnTopic();
}

function closeOwnTopic() {
  el("own").hidden = true;
  el("own-open").setAttribute("aria-expanded", "false");
}

async function changeTopic(body) {
  showMessage("");
  try {
    const data = await api("/api/today/topic", { skillId: page.skill.id, ...body });
    topic = data.topic;
    drawTask(data.taskText);
    thinkFirst.reset(); // a new topic is a new task: the old notes do not belong to it
    closeTopicWords(); // the words were for the old topic
    return true;
  } catch (error) {
    showMessage(error.message);
    return false;
  }
}

el("swap").addEventListener("click", () => changeTopic({ current: topic }));

// On phones "Change topic" shows or hides the two topic buttons (the CSS does the hiding).
el("topic-menu").addEventListener("click", () => {
  const row = el("topic-row");
  row.classList.toggle("topic-open");
  el("topic-menu").setAttribute("aria-expanded", String(row.classList.contains("topic-open")));
});

el("own-open").addEventListener("click", () => {
  const own = el("own");
  own.hidden = !own.hidden;
  el("own-open").setAttribute("aria-expanded", String(!own.hidden));
  if (!own.hidden) el("own-input").focus();
});

el("own").addEventListener("submit", async (event) => {
  event.preventDefault();
  // After an off-topic check (drawOffTopic()) my own topic is a NEW task, with my text kept.
  const fresh = offTopicNew && taskId !== null;
  const lockedTask = taskId;
  if (fresh) taskId = null;
  if (await changeTopic({ own: el("own-input").value })) {
    offTopicNew = false;
    closeOwnTopic();
    el("own-input").value = "";
    if (fresh) {
      tries = 0;
      lastChecked = null;
      coaching = false;
      coachPanel.clear();
      showWriting();
    }
    draft.focus();
  } else if (fresh) taskId = lockedTask;
});

// ---- Words for this topic: closed by default, so I try first ----
// The words come from the server when I first open the list (for my own topic, the small
// model writes them once). Each one can be saved to my word bank. "More words" shows 6 new
// words for the same topic (more-words.js).

let wordsTopic = null; // the topic the list on screen is for
const moreWords = moreWordsButton({ button: el("words-more"), list: el("word-list"), status: el("words-status"), api });

function closeTopicWords() {
  el("topic-words").hidden = true;
  el("words-open").setAttribute("aria-expanded", "false");
}

async function openTopicWords() {
  const box = el("topic-words");
  const list = el("word-list");
  const status = el("words-status");
  box.hidden = false;
  el("words-open").setAttribute("aria-expanded", "true");
  if (wordsTopic === topic && list.children.length > 0) return;

  list.textContent = "";
  moreWords.stop();
  status.textContent = "Finding words...";
  const asked = topic;
  try {
    const data = await api("/api/words/topic", { topic: asked });
    if (asked !== topic) return; // the topic changed while waiting
    status.textContent = "";
    wordsTopic = asked;
    drawTopicWordList(list, data, status);
    moreWords.start(data.topic);
  } catch (error) {
    status.textContent = error.message;
  }
}

el("words-open").addEventListener("click", () => {
  if (el("topic-words").hidden) openTopicWords();
  else closeTopicWords();
});

// ---- The composer ----

// "15 words (aim for 8 to 50)", then after the first check which try this is (the one on
// screen, or the one I am writing). No try line once the task is passed.
function updateCount() {
  // Nothing to count against before the task has loaded (an input event can come first: the live
  // log had "page is null" here 6 times, the last on a slow first start of the server).
  if (!page) return;
  const count = el("count");
  const n = countWords(draft.value);
  const [min, max] = page.stage.words;
  count.textContent = "";
  count.append(make("b", "", String(n)), (n === 1 ? " word" : " words") + " (aim for " + min + " to " + max + ")");
  if (taskId !== null && !passed && !closed && Number.isInteger(tries)) {
    // Writing a new try: the box is open, or I have started editing my checked text.
    const editing = annotated.classList.contains("can-edit") && lastChecked && draft.value !== lastChecked.text;
    const now = annotated.hidden || editing ? tries + 1 : tries;
    count.append(make("span", "count-try", "Try " + Math.max(1, Math.min(now, maxTries())) + " of " + maxTries()));
  }
}

// The writing box grows with the text, so long answers never scroll inside it.
function growDraft() {
  draft.style.height = "auto";
  draft.style.height = draft.scrollHeight + "px";
}

// ---- Blue underline: weak words I already know a stronger C1 word for (Learn words) ----
// The marks are drawn in a layer behind the box, on every key, as soon as I finish the word.
const upgradeLayer = el("upgrade-layer");
let learnedUpgrades = [];

function drawUpgrades() {
  const caret = document.activeElement === draft ? draft.selectionStart : -1;
  const spans = draft.hidden ? [] : finishedWords(findWeakWords(draft.value, learnedUpgrades), draft.value, caret);
  drawUpgradeLayer(upgradeLayer, draft.value, spans);
}

function scheduleUpgrades() {
  drawUpgrades();
}

setupUpgradeTip(draft, upgradeLayer);
loadLearnedUpgrades().then((upgrades) => {
  learnedUpgrades = upgrades;
  drawUpgrades();
});

draft.addEventListener("input", () => {
  updateCount();
  growDraft();
  scheduleUpgrades();
});

// Measure again once the fonts and the layout are final, and when the window changes size.
window.addEventListener("load", growDraft);
window.addEventListener("resize", growDraft);
document.fonts.ready.then(growDraft);

// ---- What a check said ----
// Older saved results may lack the newer fields: a missing field is treated as empty.

// The judged points, in the skill's order: each checklist item, the accuracy line, on topic.
// Each: { key, name, met, quote, why, fix, example, questions }.
function judgedPoints(result) {
  const verdicts = Array.isArray(result.verdicts) ? result.verdicts : [];
  const order = [...page.skill.checklist, { id: ACCURACY_ID, name: ACCURACY_NAME }];
  const points = [];
  for (const item of order) {
    const v = verdicts.find((verdict) => verdict.id === item.id);
    if (!v) continue;
    points.push({
      key: "c-" + item.id, name: item.name, met: v.verdict === "met", quote: v.evidence || "", why: v.reason || "",
      fix: v.how_to_fix || "", example: v.example || "", questions: Array.isArray(v.questions) ? v.questions : [],
      sameAs: v.same_as || "", vocab: Boolean(item.vocab), explained: explainedOf(result, "c-" + item.id),
      // The accuracy line on a stage 1-2 skill: its slips are "Good to fix", they do not stop the pass (the server
      // marks it, markSlips() in ladder.js).
      blocks: v.blocks !== false,
    });
  }
  if (result.on_topic) {
    const met = result.on_topic.verdict === "met";
    points.push({
      key: "topic", name: met ? "On topic" : "Stay on your topic", met, quote: "", why: result.on_topic.reason || "",
      fix: result.on_topic.how_to_fix || "", example: "",
    });
  }
  return points;
}

// The other issues, by their plain titles (never the pattern id). "correct" = the right words,
// shown only when I ask for them.
function otherItems(result) {
  return (Array.isArray(result.other_issues) ? result.other_issues : []).map((issue, i) => ({
    key: "o-" + i, name: issue.title || "Worth a second look", met: false, quote: issue.quote || "", why: issue.explanation || "",
    fix: issue.how_to_fix || "", example: issue.example || "", correct: issue.correct || "", explained: explainedOf(result, "o-" + i),
  }));
}

// The "I don't understand" replies already given for a point of the newest try (saved in its result).
function explainedOf(result, key) {
  const list = result.explained && result.explained[key];
  return Array.isArray(list) ? list.filter((e) => e && typeof e.answer === "string").map((e) => ({ answer: e.answer })) : [];
}

// One weakness, one entry (COACHING-CHECK S2): a not-yet item that failed on the same words as an earlier
// one (the check marks it same_as) is not a second entry. The first one names both, and shows the second's
// reason too when it is not just "Same problem as ...". Both verdicts stay: the pass needs both.
function entryTitle(item) {
  return [item.name, ...(item.also || [])].join(" + ");
}

function mergeSameWords(list) {
  const out = [];
  for (const point of list) {
    const first = !point.met && point.sameAs ? out.find((p) => p.key === "c-" + point.sameAs) : null;
    if (!first) {
      out.push({ ...point });
      continue;
    }
    first.also = [...(first.also || []), point.name];
    first.alsoKeys = [...(first.alsoKeys || []), point.key]; // the practice offer may belong to this item
    if (point.why && !/^same problem as/i.test(point.why) && point.why !== first.why) first.why = [first.why, point.why].filter(Boolean).join(" ");
  }
  return out;
}

function smallThings(result) {
  return Array.isArray(result.small_things) ? result.small_things : [];
}

// My text with the evidence marked: not-yet evidence gets a pink wavy underline, other issues
// a dotted blue one, each with its number in "What to fix". "Not yet" quotes are placed first,
// so they win when two quotes overlap; an overlapping quote shares the mark (and adds its number).
function drawAnnotated(text, items) {
  const spans = [];
  for (const item of items) {
    const found = findSpan(text, item.quote);
    if (!found) continue;
    const [start, end] = found;
    const overlap = spans.find((s) => start < s.end && end > s.start);
    if (overlap) {
      overlap.keys.push(item.key);
      overlap.nums.push(item.n);
    } else spans.push({ start, end, className: item.kind, keys: [item.key], nums: [item.n] });
  }
  spans.sort((a, b) => a.start - b.start);
  fillMarked(annotated, text, spans);
  // Each underline is a button: with the keyboard or a tap it opens its item in "What to fix".
  // The number is drawn by CSS, so the label says it too, for a screen reader.
  // While my text can be edited, a tap puts the caret there AND opens the item, but the caret
  // stays in my text (the keyboard is for typing, and the underline is not a separate tab stop).
  annotated.querySelectorAll("mark[data-n]").forEach((mark) => {
    const keys = mark.dataset.k.split(" ");
    const editing = annotated.classList.contains("can-edit");
    if (!editing) {
      mark.tabIndex = 0;
      mark.setAttribute("role", "button");
      mark.setAttribute("aria-label", mark.textContent + ", point " + mark.dataset.n.split(",").join(" and "));
    }
    mark.addEventListener("click", () => openItem(keys[0], editing));
    mark.addEventListener("keydown", (event) => {
      if (editing || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      openItem(keys[0]);
    });
    for (const [type, on] of [["mouseenter", true], ["mouseleave", false], ["focus", true], ["blur", false]]) {
      mark.addEventListener(type, () => keys.forEach((key) => link(key, on)));
    }
  });
}

// Lights up a feedback item and its words in my text together.
function link(key, on) {
  document.querySelectorAll('mark[data-k~="' + key + '"], .item[data-k="' + key + '"]').forEach((node) => node.classList.toggle("focus", on));
}

// From 1200px the feedback lives in a sticky panel that scrolls inside itself: scroll only the panel,
// so the page does not jump. Under 1200px the page scrolls as before.
function showInPanel(node, block) {
  if (!node) return;
  const behavior = reducedMotion() ? "auto" : "smooth";
  if (window.matchMedia("(min-width: 1200px)").matches) {
    const side = el("today-side");
    if (block === "start") side.scrollTo({ top: 0, behavior });
    else node.scrollIntoView({ block: "nearest", behavior });
  } else {
    node.scrollIntoView({ block, behavior });
  }
}

// Opens one item of "What to fix" (if it is folded), scrolls to it and moves the keyboard there
// (keepFocus: leave the caret where it is, because I am editing my text).
function openItem(key, keepFocus = false) {
  const node = document.querySelector('.item[data-k="' + key + '"]');
  if (!node) return;
  const fold = node.closest("details"); // after the last try the list is folded under the C1 version
  if (fold) fold.open = true;
  const toggle = node.querySelector(".item-toggle");
  if (toggle && toggle.getAttribute("aria-expanded") === "false") toggle.click();
  showInPanel(node, "center");
  if (!keepFocus) node.focus({ preventScroll: true });
}

// ---- Drawing the feedback ----

// The hint ladder under one item: "Get a hint", then "Next hint", one rung at a time.
// The server picks the item and words the hint; the hint is added as plain text.
function drawHints(body, item) {
  item.shownHints = [];
  const list = make("ol", "hints");
  const hintButton = button("Get a hint", "hint-btn");
  const status = make("p", "hint-status");
  status.setAttribute("role", "status");
  let rung = 1;

  hintButton.addEventListener("click", async () => {
    const label = hintButton.textContent;
    hintButton.disabled = true;
    hintButton.textContent = "Getting a hint...";
    status.textContent = "";
    try {
      const data = await api("/api/today/hint", { taskId, rung });
      applyPractice(item, data.practice); // hint 2 can make this item stuck: the offer shows at once
      const hint = make("li");
      hint.tabIndex = -1;
      // The server names the rung (an idea item has other hints than a language item).
      const rungName = "Hint " + data.rung + " of " + HINT_NAMES.length + ": " + (data.name || HINT_NAMES[data.rung - 1]);
      hint.append(make("span", "hint-label", rungName), data.hint);
      list.append(hint);
      item.shownHints.push({ label: rungName, text: data.hint });
      feedbackButtons(hint, { where: "hint", taskId, itemId: data.itemId, rung: data.rung, hintText: data.hint });
      rung = data.rung + 1;
      hintButton.textContent = "Next hint";
      if (data.lastRung) {
        hintButton.hidden = true;
        hint.focus(); // the button is gone, so keep the keyboard on the newest hint
      }
    } catch (error) {
      status.textContent = error.message;
      hintButton.textContent = label;
    } finally {
      hintButton.disabled = false;
    }
  });
  body.append(list, hintButton, status);
}

// ---- Practice in the "What to fix" list (a skill without "Fix it together") ----
// The server says which items are stuck (still not yet on the 2nd try, or after hint 2) and sends the offers as
// check.practice: [{ key, move, title, state, setId }]. A stuck item shows one quiet line and the button
// "Practise it now (5 min)"; a practice I started and did not finish has "Carry on your practice"; after a Ready
// practice the item says what to do now. The server does the thinking (move-practice.js); the page only draws it.
// The words are the manager's (test/move-practice-offer.test.js keeps them the same as move-practice.js).
const PRACTICE_LINE = "Stuck on this? Practise it for 5 minutes.";
const PRACTICE_BUTTON = "Practise it now (5 min)";
const PRACTICE_AFTER = "You practised this move. Now fix your sentence.";

// The offer of an entry of the list: its own item's, or the other item's when two items share the entry.
function practiceFor(item, offers) {
  const keys = [item.key, ...(item.alsoKeys || [])];
  return (Array.isArray(offers) ? offers : []).find((offer) => keys.includes(offer.key)) || null;
}

// A hint answer can bring a new offer (hint 2): the item shows it at once.
function applyPractice(item, offers) {
  if (!Array.isArray(offers) || !item.practiceSlot) return;
  item.practice = practiceFor(item, offers);
  drawPractice(item.practiceSlot, item);
}

function drawPractice(slot, item) {
  const offer = item.practice;
  slot.textContent = "";
  slot.hidden = !offer;
  slot.classList.toggle("is-after", Boolean(offer) && offer.state === "ready");
  if (!offer) return;
  if (offer.state === "ready") {
    slot.append(make("p", "pr-today-line", PRACTICE_AFTER));
  } else if (offer.state === "carry_on") {
    const carry = make("a", "pr-today-link", "Carry on your practice");
    carry.href = "practice.html?set=" + offer.setId;
    slot.append(carry);
  } else {
    const status = make("p", "pr-today-status");
    status.setAttribute("role", "status");
    const go = button(PRACTICE_BUTTON, "btn quiet", () => startPractice(offer, go, status));
    slot.append(make("p", "pr-today-line", PRACTICE_LINE), go, status);
  }
}

// "Practise it now": my edit of the text is kept first (it comes back with the task, like in Fix it together), the
// server makes the set for this item (one model call, about 15 to 30 seconds), then the Practice page opens on step 1.
async function startPractice(offer, go, status) {
  go.disabled = true;
  status.textContent = "Making your practice… this usually takes 15 to 30 seconds.";
  saveEditNow();
  try {
    const data = await api("/api/moves/start", { move: offer.move, taskId, key: offer.key });
    window.location.href = "practice.html?set=" + data.setId;
  } catch (error) {
    go.disabled = false;
    status.textContent = error.message;
  }
}

// One item in "What to fix", always in the same order: its number, a plain title, a tag
// ("Needed to pass" or "Good to fix"), my words it is about, what is wrong, "What to do:",
// then, only when I ask, an example on another topic and (other issues only) the right words.
// Only number 1 is open: the others are one line (title and tag) until I tap the title, so I
// fix one thing at a time. The numbers in my text still show where each one is.
function drawItem(list, item) {
  const kind = item.needed ? "bad" : "flag";
  const title = entryTitle(item); // two items on the same words are one entry
  const node = make("li", "item item-" + kind);
  node.dataset.k = item.key;
  node.tabIndex = 0;
  const mark = make("span", "dot " + kind);
  mark.setAttribute("aria-hidden", "true");
  const body = make("div");
  const head = make("div", "item-head");
  const heading = make("h3");
  const rest = make("div", "item-rest"); // everything under the title
  const needTag = make("span", "need " + kind, item.needed ? "Needed to pass" : "Good to fix");
  if (item.n > 1) {
    rest.hidden = true;
    rest.id = "item-rest-" + item.key;
    const toggle = button(title, "item-toggle", () => {
      rest.hidden = !rest.hidden;
      toggle.setAttribute("aria-expanded", String(!rest.hidden));
      if (!rest.hidden) node.loadFix(); // "What to do" is written the first time I open it
    });
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", rest.id);
    heading.append(toggle);
    toggle.append(needTag); // the tag sits inside the button, so the chevron can stay at the far right
  } else {
    heading.textContent = title;
  }
  head.append(heading);
  if (!(item.n > 1)) head.append(needTag);
  body.append(head, rest);
  if (item.quote && !item.met) rest.append(yoursLine(item.quote));
  if (item.why) rest.append(make("p", "why", item.why));
  // A slip (the accuracy line, an other issue) shows its right words as soon as the records know them; the
  // skill's own points never do (golden rule 3).
  if (!item.met && (item.key === "c-" + ACCURACY_ID || item.key.startsWith("o-"))) {
    item.rightSlot = make("div", "right-slot");
    rest.append(item.rightSlot);
    rightSlots.add(item);
    fillRightSlot(item);
  }
  // "What to do", "Ask yourself" and the example: written by the fast check's follow-up when I
  // first open the item (POST /api/today/fix), so the check itself is quick.
  const advice = make("div", "advice");
  rest.append(advice);
  fillAdvice(advice, item);
  node.loadFix = () => loadFix(advice, item);
  if (item.hints) drawHints(rest, item);
  // Practice for the thinking moves: a stuck item offers 5 minutes of it (skills without "Fix it together").
  // The item with the hints gets the place even when it has no offer yet: hint 2 can bring one.
  if (item.practice || item.hints) {
    item.practiceSlot = make("div", "pr-today");
    rest.append(item.practiceSlot);
    drawPractice(item.practiceSlot, item);
  }
  // "Helpful" / "Not helpful" (not on the small things: code wrote those, not the AI).
  // After a "Not helpful" the example opens at once (COACHING-CHECK S6): three Not helpful votes in a
  // row were followed by a Helpful vote on an example.
  if (taskId && !item.key.startsWith("s-")) {
    feedbackButtons(rest, { where: "feedback", taskId, itemId: item.key }, { onVote: (vote) => { if (vote === "not_helpful" && item.revealExample) item.revealExample(false); } });
  }
  node.append(mark, body);
  for (const [type, on] of [["mouseenter", true], ["mouseleave", false], ["focusin", true], ["focusout", false]]) {
    node.addEventListener(type, () => link(item.key, on));
  }
  list.append(node);
}

// The advice of one item: "What to do:", "Ask yourself:" (idea items only, ask-yourself.js: open at
// once, they help me think), then "See an example" and "Show the right words" (only when I ask).
function fillAdvice(advice, item) {
  advice.textContent = "";
  item.revealExample = null;
  if (item.fix) advice.append(fixLine(item.fix));
  if (!item.met && item.questions && item.questions.length > 0) {
    advice.append(askYourself(item.questions));
    // They are open at once with the point (not when it is folded): that counts as opened.
    if (!advice.closest("[hidden]")) logHelp(item, "ask_yourself");
  }
  const shows = make("div", "item-shows");
  advice.append(shows);
  // From try 2 the example is open at once (S6); on try 1 it waits until I ask.
  if (item.example) item.revealExample = drawExample(shows, advice, item.example, { open: tries >= 2, onOpen: () => logHelp(item, "example") });
  // The small model's right words, behind a button, only when the records gave none for this slip.
  if (item.correct) {
    drawRightWords(shows, advice, item.correct, () => logHelp(item, "right_words"));
    item.rightButton = shows.lastElementChild;
    if (item.rightSlot && item.rightSlot.childElementCount > 0) item.rightButton.hidden = true;
  }
  drawExplain(shows, advice, item);
  if (shows.childElementCount === 0) shows.remove();
  if (item.vocab && !item.met) drawVocabWords(advice);
}

// Which help I opened on a point, for the problem log (COACHING-CHECK S6 and S16): once per point and
// kind on this page. A log that fails is never shown.
const loggedHelp = new Set();
function logHelp(item, what) {
  if (!taskId) return;
  const key = [taskId, tries, item.key, what].join("|");
  if (loggedHelp.has(key)) return;
  loggedHelp.add(key);
  fetch("/api/log/help", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId, itemId: item.key, what }) }).catch(() => {});
}

// "I don't understand" (COACHING-CHECK M3): the coach explains this point another way, quoting my own
// words, with an example on another topic. At most MAX_EXPLAINS per point. The replies stay with the
// point (item.explained), so folding and unfolding it, or a reload, brings them back.
function drawExplain(buttons, body, item) {
  if (item.met || !taskId || !(item.key.startsWith("c-") || item.key.startsWith("o-"))) return;
  item.explained = item.explained || [];
  const replies = make("div", "explain-replies");
  const status = make("p", "explain-status");
  status.setAttribute("role", "status");
  const ask = button("I don't understand", "words-btn");
  const showReply = (reply, index) => {
    const p = make("p", "explain-reply");
    p.tabIndex = -1;
    p.append(make("span", "", "Another way"), document.createTextNode(reply.answer));
    replies.append(p);
    feedbackButtons(p, { where: "explain", taskId, itemId: item.key, explainIndex: index }, { folded: "Rate this" });
    return p;
  };
  item.explained.forEach(showReply);
  ask.hidden = item.explained.length >= MAX_EXPLAINS;
  ask.addEventListener("click", async () => {
    ask.disabled = true;
    ask.textContent = "Explaining…";
    status.textContent = "";
    try {
      const data = await api("/api/today/explain", { taskId, key: item.key });
      item.explained.push({ answer: data.answer });
      showReply({ answer: data.answer }, data.index).focus();
      ask.hidden = data.left <= 0;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      ask.disabled = false;
      ask.textContent = "I don't understand";
    }
  });
  buttons.append(ask);
  body.append(replies, status);
}

// "Words that could do this job" (COACHING-CHECK S4): up to MAX_VOCAB_CHIPS words for this task's topic under a
// vocabulary point (a precise-word or word-partner item that is not yet), each saved to my word bank on
// a tap. The words come from the topic list (no AI; an own topic only when its words were saved before).
const topicWordLists = new Map();
function topicWordsFree() {
  if (!topicWordLists.has(topic)) {
    topicWordLists.set(topic, api("/api/words/topic", { topic, free: true }).catch(() => ({ topic, words: [] })));
  }
  return topicWordLists.get(topic);
}

function drawVocabWords(advice) {
  const box = make("div", "item-words");
  box.hidden = true;
  box.append(make("p", "label", "Words that could do this job"));
  const list = make("ul", "chips");
  const status = make("p", "chip-status");
  status.setAttribute("role", "status");
  box.append(list, status);
  advice.append(box);
  topicWordsFree().then((data) => {
    const words = (data.words || []).slice().sort((a, b) => Number(a.saved) - Number(b.saved)).slice(0, MAX_VOCAB_CHIPS);
    if (words.length === 0 || !box.isConnected) return;
    for (const word of words) {
      if (word.saved) savedPhrases.add(phraseKey(word.phrase));
      const li = make("li");
      li.title = word.meaning || "";
      li.append(saveChip(word.phrase, { source: "topic", topic: data.topic, phrase: word.phrase }, status));
      list.append(li);
    }
    box.hidden = false;
  });
}

// True when an item still needs its "What to do" from the server: a not-yet checklist point or an
// other issue of the newest check (the small things and "on topic" have theirs already).
function needsFix(item) {
  return !item.met && !item.fix && (item.key.startsWith("c-") || item.key.startsWith("o-")) && Boolean(taskId);
}

// Loads "What to do" for one item, once. While it loads, a quiet line says so; a failure shows the
// message and a button to try again.
function loadFix(advice, item) {
  if (!needsFix(item) || item.loadingFix) return;
  item.loadingFix = true;
  const waiting = make("p", "fix-loading", "Writing what to do…");
  waiting.setAttribute("role", "status");
  advice.prepend(waiting);
  api("/api/today/fix", { taskId, key: item.key })
    .then((data) => {
      item.fix = data.how_to_fix;
      item.example = data.example;
      item.correct = data.correct;
      if (data.questions && data.questions.length > 0) item.questions = data.questions;
      fillAdvice(advice, item);
    })
    .catch((error) => {
      waiting.textContent = error.message + " ";
      waiting.append(button("Try again", "linkbtn", () => {
        waiting.remove();
        loadFix(advice, item);
      }));
    })
    .finally(() => {
      item.loadingFix = false;
    });
}

// "In your text: ..." and "What to do: ...", the same in "What to fix" and while I revise.
function yoursLine(quote) {
  const yours = make("p", "yours");
  yours.append(make("span", "", "In your text: "), make("q", "", quote));
  return yours;
}

function fixLine(text) {
  const fix = make("p", "fix");
  fix.append(make("b", "", "What to do:"), " " + text);
  return fix;
}

// A small button that shows one more thing at the end of the item, only when I ask (I try
// first). The button goes in the item's row of buttons.
// options.open = it is open at once (from try 2); options.onOpen runs when I open it myself.
// Returns reveal(focus), which opens it without a click (a "Not helpful" vote opens the example).
function drawShow(buttons, body, label, shown, options = {}) {
  const show = button(label, "words-btn");
  shown.hidden = true;
  shown.tabIndex = -1;
  const reveal = (focus) => {
    show.hidden = true;
    shown.hidden = false;
    if (focus) shown.focus(); // the button is gone, so keep the keyboard on what it showed
  };
  show.addEventListener("click", () => {
    reveal(true);
    if (options.onOpen) options.onOpen();
  });
  buttons.append(show);
  body.append(shown);
  if (options.open) reveal(false);
  return reveal;
}

// "See an example": one sentence on another topic that does it right.
function drawExample(buttons, body, sentence, options = {}) {
  const example = make("p", "example");
  example.append(make("span", "", "Example on another topic"), make("q", "", sentence));
  return drawShow(buttons, body, "See an example", example, options);
}

// "Show the right words": the right form of my words (the small model's, behind a button; only when the
// records gave none for this slip).
function drawRightWords(buttons, body, correct, onOpen) {
  const words = make("p", "right-words");
  words.append(make("span", "", "Right words: "), make("q", "", correct));
  return drawShow(buttons, body, "Show the right words", words, { onOpen });
}

// ---- The right words for slips (from the records call, shown at once) ----

// [{ words, fix }] from a result's mistakes: only pairs that really change something, once per wrong words.
function rightWordsFrom(mistakes) {
  if (!Array.isArray(mistakes)) return [];
  const out = [];
  for (const m of mistakes) {
    const words = m && typeof m.words === "string" ? m.words.trim() : "";
    const fix = m && typeof m.fix === "string" ? m.fix.trim() : "";
    if (words === "" || fix === "" || words.toLowerCase() === fix.toLowerCase()) continue;
    if (out.some((e) => e.words.toLowerCase() === words.toLowerCase())) continue;
    out.push({ words, fix });
  }
  return out;
}

// The right words for one slip: every pair whose wrong words sit inside the quote (or the other way round).
// all = the accuracy line, which stands for every slip: all the pairs.
function rightWordsFor(quote, all = false) {
  if (all) return rightWords;
  const q = String(quote || "").trim().toLowerCase();
  if (q === "") return [];
  return rightWords.filter((e) => {
    const w = e.words.toLowerCase();
    return q.includes(w) || w.includes(q);
  });
}

// "Right words: ‘a results’ → ‘a result’; ‘in USA’ → ‘in the USA’".
function drawRightList(entries) {
  const p = make("p", "right-words");
  p.append(make("span", "", "Right words: "));
  entries.forEach((e, i) => {
    if (i > 0) p.append("; ");
    p.append(make("s", "", e.words), " → ", make("q", "", e.fix));
  });
  return p;
}

// Fills (or empties) the right-words slot of one "What to fix" item. When the records give the words, the
// small model's "Show the right words" button for that item is not needed.
function fillRightSlot(item) {
  if (!item.rightSlot) return;
  const entries = rightWordsFor(item.quote, item.key === "c-" + ACCURACY_ID);
  item.rightSlot.replaceChildren();
  if (entries.length === 0) return;
  item.rightSlot.append(drawRightList(entries));
  if (item.rightButton) item.rightButton.hidden = true;
}

// The list arrived (with the check answer, or from the records a few seconds later): every item and coach
// row that can show the right words draws them.
function setRightWords(list) {
  rightWords = Array.isArray(list) ? list : [];
  for (const item of rightSlots) fillRightSlot(item);
  if (coachPanel.refreshRightWords) coachPanel.refreshRightWords();
}

// "What to fix": one numbered list. The points that stop the pass come first ("Needed to
// pass"), then the other issues ("Good to fix"). Quiet notes go at the bottom.
// closed = the task is over (last try): the lead says so instead of asking me to fix things now.
function drawFixList(items, quietLines = [], closed = false) {
  const group = make("div", "group group-fix");
  group.append(make("p", "label", closed ? "What to fix next time" : "What to fix"));
  if (closed) {
    group.append(make("p", "group-lead", "This task is closed. These are the points to work on in your next one."));
  } else if (items.some((item) => item.needed)) {
    group.append(make("p", "group-lead", "Start with number 1. Fix every “Needed to pass” point to pass this task."));
  }
  const list = make("ul", "items");
  items.forEach((item) => drawItem(list, item));
  group.append(list);
  // Number 1 is open: its "What to do" is loaded at once (after the last try, when the fold opens).
  const first = list.querySelector(".item");
  if (first && !closed) first.loadFix();
  for (const line of quietLines) group.append(make("p", "quiet-note", line));
  return group;
}

// "What you did well": the skill's met checklist points, open, so I see what to keep doing.
function drawDidWell(points) {
  const box = make("div", "did-well");
  box.append(make("p", "label", "What you did well"));
  const list = make("ul", "met-list");
  for (const point of points) {
    const li = make("li");
    li.append(make("b", "", point.name + "."), " " + point.why);
    if (taskId) feedbackButtons(li, { where: "feedback", taskId, itemId: point.key });
    list.append(li);
  }
  box.append(list);
  return box;
}

// "✓ 3 of 4 points met". Folded: the met points not already shown in "What you did well"
// (shownAbove), with their short reason. With none left, a plain line.
function drawMetRow(points, shownAbove = []) {
  const met = points.filter((p) => p.met);
  const rest = met.filter((p) => !shownAbove.includes(p));
  const tick = make("span", "tick-mark", "✓");
  tick.setAttribute("aria-hidden", "true");
  const countLine = met.length + " of " + points.length + " points met";
  if (rest.length === 0) {
    const row = make("div", "met-row");
    const line = make("p", "met-line");
    line.append(tick, countLine);
    row.append(line);
    return row;
  }
  const row = make("details", "met-row");
  const summary = make("summary");
  summary.append(tick, countLine, make("span", "chev", "Show"));
  const list = make("ul", "met-list");
  for (const point of rest) {
    const li = make("li");
    li.append(make("b", "", point.name + "."), " " + point.why);
    if (taskId) feedbackButtons(li, { where: "feedback", taskId, itemId: point.key });
    list.append(li);
  }
  row.append(summary, list);
  row.addEventListener("toggle", () => {
    summary.querySelector(".chev").textContent = row.open ? "Hide" : "Show";
  });
  return row;
}

// The C1 version of my writing: "Yours" with the changed parts struck through, the C1 version
// with the new parts marked, both with numbers, then the numbered list of changes.
// c1 = { text, changes: [{ from, to, why }] }; mine = the writing that was checked.
// tabs = true after a pass: the card gets two tabs, "Optional polish" (this version) and the one-step-up
// version (addStepUpTabs()). Without tabs the card is as it always was.
function drawC1(c1, mine, label, withRewrite = true, tabs = false) {
  const box = make("section", "c1-version");
  box.setAttribute("aria-label", lv("A C1 version of your writing"));
  const panel = tabs ? make("div", "c1-panel") : box;
  if (!tabs) box.append(make("p", "label", label));
  panel.append(make("h2", "", lv("How a C1 writer might write it")), ...drawComparison(c1, mine, { rightLabel: lv("C1 version"), withRewrite }));
  if (tabs) addStepUpTabs(box, panel, label, mine);
  return box;
}

// The side-by-side of my writing and a better version, the numbered list of changes, and "Rewrite it
// yourself". Returns the nodes to append: [compare, changes?, rewrite?]. Shared by the C1 version and
// the one-step-up version.
// version = { text, changes: [{ from, to, why }] }; rightLabel = the small label over the better text.
// stepUp = true for the one-step-up version: its changes get a "save to word bank" chip instead of the
// Helpful buttons, and its rewrite is judged against it (version "stepup").
function drawComparison(version, mine, { rightLabel, withRewrite = true, stepUp = false }) {
  const c1 = version;
  const nodes = [];
  // Numbered in the order the changes appear in my writing.
  const changes = (Array.isArray(c1.changes) ? c1.changes : [])
    .map((change, index) => ({ ...change, index, at: findSpan(mine, change.from) })) // index = its place in the saved C1 version
    .sort((a, b) => (a.at ? a.at[0] : Infinity) - (b.at ? b.at[0] : Infinity))
    .map((change, i) => ({ ...change, n: i + 1 }));
  // Only the words that really change are struck or marked: words that both sides share at the
  // start or the end of a change stay plain. (If one side would be left empty, the whole change is used.)
  const narrow = (change) => {
    const a = String(change.from).split(/\s+/).filter(Boolean);
    const b = String(change.to).split(/\s+/).filter(Boolean);
    const same = (x, y) => x.toLowerCase() === y.toLowerCase();
    let head = 0;
    while (head < a.length && head < b.length && same(a[head], b[head])) head++;
    let tail = 0;
    while (tail < a.length - head && tail < b.length - head && same(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail++;
    const from = a.slice(head, a.length - tail).join(" ");
    const to = b.slice(head, b.length - tail).join(" ");
    return from && to ? { from, to } : { from: change.from, to: change.to };
  };
  const numbered = (text, field, tag) => {
    const spans = [];
    for (const change of changes) {
      const at = findSpan(text, narrow(change)[field]);
      if (at && !spans.some((s) => at[0] < s.end && at[1] > s.start)) spans.push({ start: at[0], end: at[1], tag, n: change.n });
    }
    return spans.sort((a, b) => a.start - b.start);
  };

  const compare = make("div", "compare");
  const yours = make("div", "version mine");
  const yoursText = make("p", "t");
  fillMarked(yoursText, mine, numbered(mine, "from", "del"));
  yours.append(make("p", "small", "Yours"), yoursText);
  const better = make("div", "version c1");
  const betterText = make("p", "t");
  fillMarked(betterText, c1.text, numbered(c1.text, "to", "ins"));
  better.append(make("p", "small", rightLabel), betterText);
  compare.append(yours, better);
  nodes.push(compare);

  if (changes.length > 0) {
    const list = make("ol", "changes");
    for (const change of changes) {
      const li = make("li", "c1-change");
      li.append(make("span", "num", String(change.n)));
      const words = make("span", "ft");
      words.append(make("s", "", change.from), " → ", make("ins", "", change.to));
      li.append(words);
      // The change adds an idea I never wrote (COACHING-CHECK S12): it is a hint of what to think, not wording to copy.
      if (change.adds_idea === true) li.append(make("span", "new-idea", "New idea: write your own"));
      li.append(make("p", "", change.why || ""));
      // "Helpful" / "Not helpful" only for the task on screen (the server finds the change in its
      // newest try); an old try in the history has no task to point at. The one-step-up version has none.
      if (stepUp) li.append(stepUpChip(change.to));
      else if (withRewrite && taskId) feedbackButtons(li, { where: "c1_change", taskId, changeIndex: change.index });
      list.append(li);
    }
    nodes.push(list);
    // "Rewrite it yourself" belongs to the task on screen; an old try in the history has none.
    if (withRewrite) nodes.push(drawRewrite(changes, mine, list, stepUp ? "stepup" : ""));
  }
  return nodes;
}

// ---- The one-step-up version (task-stepup.js): the second tab of the C1 version card after a pass ----

// A "save to word bank" chip for the new words of a change of the one-step-up version (source "stepup":
// the server only saves a "to" of a version it wrote for a try that passed). Words that are too long to
// be a phrase get no chip.
const MAX_CHIP_WORDS = 8;
function stepUpChip(words) {
  const row = make("div", "stepup-chip");
  if (String(words).trim().split(/\s+/).length > MAX_CHIP_WORDS) return row;
  const status = make("p", "chip-status");
  status.setAttribute("role", "status");
  row.append(saveChip(words, { source: "stepup", taskId, phrase: words }, status), status);
  return row;
}

const upperFirst = (word) => word.charAt(0).toUpperCase() + word.slice(1);

// What the second tab is called: the band the version shows ("Solid C1 version"). The band is only known
// once the model has judged my text, so until the tab is opened it has a name that is always true; a first
// guess ("Solid") was wrong in both real tries, where a solid text was shown the high version.
const STEP_UP_TAB_CLOSED = "One step up";
const stepUpTabName = (band) => lv(upperFirst(band) + " C1 version");

// The content of the second tab, as nodes: where my text stands, the version and its changes.
// stepUp = { myBand, band, touches, bandReason, text, changes }.
function drawStepUp(stepUp, mine) {
  const intro = make("p", "stepup-band");
  intro.append(
    stepUp.touches
      ? lv("Your text already reads as high C1, so this version only makes one or two small touches.")
      : lv("Your text reads as " + stepUp.myBand + " C1. This version shows " + stepUp.band + " C1: one small step up."),
  );
  const nodes = [intro];
  if (stepUp.bandReason) nodes.push(make("p", "small stepup-why", stepUp.bandReason));
  nodes.push(make("h2", "", stepUp.touches ? lv("Two small touches, still high C1") : lv("One step up: how " + stepUp.band + " C1 might look")));
  nodes.push(...drawComparison(stepUp, mine, { rightLabel: stepUpTabName(stepUp.band), stepUp: true }));
  return nodes;
}

// The two tabs of the card after a pass: "Optional polish" (the C1 version, already drawn in `polish`) and
// the one-step-up version, written only when I open its tab (POST /api/today/stepup; the server saves it
// with the try, so opening it again costs nothing). The tabs use manual activation: the arrow keys move
// between them, Enter or Space opens one, so passing over the second tab never makes an AI call.
let c1TabCount = 0;
function addStepUpTabs(box, polish, label, mine) {
  const n = ++c1TabCount;
  const forTask = taskId;
  const list = make("div", "c1-tabs");
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", lv("Two versions of your writing"));
  const step = make("div", "c1-panel");
  const parts = [
    { key: "polish", name: label, panel: polish },
    { key: "step", name: STEP_UP_TAB_CLOSED, panel: step },
  ];
  for (const part of parts) {
    part.tab = button(part.name, "c1-tab");
    part.tab.id = "c1-tab-" + n + "-" + part.key;
    part.tab.setAttribute("role", "tab");
    part.tab.setAttribute("aria-controls", "c1-panel-" + n + "-" + part.key);
    part.panel.id = "c1-panel-" + n + "-" + part.key;
    part.panel.setAttribute("role", "tabpanel");
    part.panel.setAttribute("aria-labelledby", part.tab.id);
  }
  const [polishPart, stepPart] = parts;
  let state = "closed"; // closed, loading, done

  const fetchStep = () => {
    state = "loading";
    const line = make("p", "c1-loading", lv("Writing your next-step version…"));
    line.setAttribute("role", "status");
    step.replaceChildren(line);
    api("/api/today/stepup", { taskId: forTask })
      .then((data) => {
        if (!box.isConnected) return; // a newer check or "Next skill" replaced this card
        state = "done";
        stepPart.tab.textContent = stepUpTabName(data.stepUp.band);
        step.replaceChildren(...drawStepUp(data.stepUp, mine));
      })
      .catch((error) => {
        state = "closed";
        line.textContent = error.message + " ";
        line.append(button("Try again", "linkbtn", fetchStep));
      });
  };
  const open = (part) => {
    for (const p of parts) {
      const on = p === part;
      p.tab.setAttribute("aria-selected", String(on));
      p.tab.tabIndex = on ? 0 : -1;
      p.panel.hidden = !on;
    }
    if (part === stepPart && state === "closed") fetchStep();
  };
  for (const part of parts) part.tab.addEventListener("click", () => open(part));
  list.addEventListener("keydown", (event) => {
    const at = parts.findIndex((p) => p.tab === document.activeElement);
    const to = { ArrowRight: (at + 1) % parts.length, ArrowLeft: (at + parts.length - 1) % parts.length, Home: 0, End: parts.length - 1 }[event.key];
    if (at === -1 || to === undefined) return;
    event.preventDefault();
    parts[to].tab.focus();
  });
  list.append(polishPart.tab, stepPart.tab);
  open(polishPart);
  box.append(list, polish, step);
  box.classList.add("has-tabs");
}

// Does a text hold a phrase? Capitals and the spaces between words do not matter.
function hasPhrase(text, phrase) {
  if (!phrase || !phrase.trim()) return false;
  const pattern = phrase.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  return new RegExp(pattern, "i").test(text);
}

// "Rewrite it yourself": after seeing the C1 version, I write my text again with the changes.
// "Check my rewrite": code (no AI, free) ticks each numbered change that is now in my rewrite,
// then the small model gives two short lines: what works, and what still needs work.
// Practice only: nothing is saved and it never changes my progress.
// version = "" for the C1 version, "stepup" for the one-step-up version (the server judges the rewrite against it).
function drawRewrite(changes, mine, list, version = "") {
  const box = make("div", "rewrite");
  const open = button("Rewrite it yourself", "btn quiet");
  const area = make("div", "rewrite-area");
  area.hidden = true;
  const label = make("label", "small", "Write it again with the changes. This is practice: it is not saved and does not change your progress.");
  const textId = version ? "rewrite-text-" + version : "rewrite-text"; // both versions can be on the page: ids must differ
  label.htmlFor = textId;
  const text = make("textarea");
  text.id = textId;
  text.rows = 3;
  text.value = mine;
  const compare = button("Check my rewrite", "btn");
  const status = make("p", "rewrite-status");
  status.setAttribute("role", "status");
  const review = make("div", "rewrite-feedback");
  review.setAttribute("aria-live", "polite");
  const row = make("div", "btns");
  row.append(compare);
  area.append(label, text, row, status, review);
  let reviewed = null; // the text the shown feedback is about, so the same text is not sent twice

  open.addEventListener("click", () => {
    open.hidden = true;
    area.hidden = false;
    text.focus();
  });
  compare.addEventListener("click", async () => {
    const items = list.querySelectorAll(".c1-change");
    let done = 0;
    changes.forEach((change, i) => {
      const ok = hasPhrase(text.value, change.to);
      if (ok) done += 1;
      items[i].classList.toggle("done", ok);
    });
    if (done === changes.length) status.textContent = "All " + changes.length + " changes are in.";
    else status.textContent = done + " of " + changes.length + " changes are in. The ticked ones are done; look again at the others.";

    const rewrite = text.value.replace(/\s+/g, " ").trim();
    if (rewrite === reviewed) return; // the feedback on screen is already about this text
    if (rewrite === "" || rewrite === mine.replace(/\s+/g, " ").trim()) {
      review.textContent = "";
      review.append(make("p", "small", "Change something in your text first, then check it."));
      return;
    }
    compare.disabled = true;
    compare.textContent = "Reading your rewrite...";
    review.textContent = "";
    try {
      const data = await api("/api/today/rewrite", { taskId, text: text.value, ...(version ? { version } : {}) });
      const good = make("p");
      good.append(make("b", "", "What works: "), data.good);
      const fix = make("p");
      fix.append(make("b", "", "Still to fix: "), data.fix || "Nothing important. Well done.");
      review.append(good, fix);
      reviewed = rewrite;
    } catch (error) {
      review.append(make("p", "small", error.message));
    } finally {
      compare.disabled = false;
      compare.textContent = "Check my rewrite";
    }
  });
  box.append(open, area);
  return box;
}

// The word upgrade, a quiet note at the end of the verdict: the plain word from my text, a C1
// word for it, its meaning, one phrase it goes with (when the server sent some: a Learn list
// word has `partners`, word-bank.js), and "Save to word bank".
function drawUpgrade(upgrade) {
  const box = make("div", "upgrade");
  const words = make("p", "upgrade-words");
  words.append(make("span", "label-inline", "Word upgrade: "), make("s", "", upgrade.from), " → ", make("b", "", upgrade.to));
  const meaning = make("p", "small", upgrade.meaning);
  const status = make("p", "chip-status");
  status.setAttribute("role", "status");
  const save = button("Save to word bank", "btn quiet slim");
  const showSaved = () => {
    save.textContent = "In your word bank";
    save.setAttribute("aria-disabled", "true");
  };
  if (isSaved(upgrade.to)) showSaved();
  save.addEventListener("click", async () => {
    if (save.getAttribute("aria-disabled") === "true") return;
    try {
      await saveToBank({ source: "upgrade", taskId, phrase: upgrade.to });
      showSaved();
      showSaveNote(status, "Saved to your word bank.");
    } catch (error) {
      showSaveNote(status, error.message, true);
    }
  });
  box.append(words, meaning);
  const partner = Array.isArray(upgrade.partners) ? upgrade.partners.find((p) => typeof p === "string" && p !== "") : "";
  if (partner) {
    const goes = make("p", "upgrade-goes");
    goes.append(make("span", "goes-label", "Goes with: "), make("span", "goes-phrase", partner));
    box.append(goes);
  }
  box.append(save, status);
  return box;
}

// The word upgrade and the right words for the slips are written by the records call, which runs in the
// background after the check answer is sent, so a fresh answer has none yet: once the verdict is on screen
// the page asks for them, once (POST /api/today/upgrade waits for the records). The upgrade joins the end of
// that verdict box (after a pass too; not in "Fix it together"); the right words go under the slips (the
// accuracy line, the other issues, the coach's slip rows). An answer that already has the records (a saved
// result) is not asked about. It is a bonus: no upgrade, or any failure, says nothing.
async function loadRecords(check) {
  if (!check.result || Array.isArray(check.result.word_upgrade)) return; // the records are in the result already
  const verdict = feedback.querySelector(".verdict-box");
  if (!verdict) return;
  try {
    const data = await api("/api/today/upgrade", { taskId: check.taskId });
    if (!verdict.isConnected) return; // a newer check replaced this verdict
    setRightWords(data.slips);
    if (data.word_upgrade && !coaching) verdict.append(drawUpgrade(data.word_upgrade));
  } catch (error) {
    // nothing to say
  }
  // The records of the try are saved now, with the phrases I used: the to-do's word line may tick.
  document.dispatchEvent(new CustomEvent("todo:refresh"));
}

// The grammar fix offer (build step 8): one recurring mistake from my ledger, shown once
// today's task is finished (after a pass, after the last try, or on the rest card). The server
// picks it (grammar-fix.js) and sends null when there is none, or when I already did one today.
// Optional, so the button is the quiet one. Never on a practice task.
function drawFixOffer() {
  const fix = page && page.grammarFix;
  if (!fix || practiceId) return null;
  const card = make("section", "fix-offer");
  card.setAttribute("aria-labelledby", "fix-offer-title");
  const title = make("h2", "", fix.title.charAt(0).toUpperCase() + fix.title.slice(1));
  title.id = "fix-offer-title";
  const start = make("a", "btn quiet", "Start the grammar fix");
  start.href = "fix.html?pattern=" + encodeURIComponent(fix.pattern);
  const row = make("div", "btns");
  row.append(start);
  card.append(
    make("p", "label", "Optional: a grammar fix"),
    title,
    make("p", "", "This mistake has come up " + fix.errors + " times in your writing. A short lesson, then 4 quick questions."),
    row,
  );
  return card;
}

// The buttons at the end of the feedback, with an optional small line under them.
function drawNext(buttons, line) {
  const next = make("div", "next");
  const row = make("div", "btns");
  row.append(...buttons);
  next.append(row);
  if (line) next.append(make("p", "small", line));
  return next;
}

// What to do next (after a pass, or once a task is closed): the buttons go in the writing card's
// foot, where the Check button was, so they are always in view and never below the long C1
// version and model. main = [label, what it does] (the green button), second = the same shape
// for a quiet button or null, note = a small line under the foot or "". Returns the main button.
// removeRevise() takes them away again.
function showNextButtons(main, second, note) {
  const mainButton = button(main[0], "btn go closed-action", main[1]);
  const row = document.querySelector(".composer-foot .btns");
  row.append(mainButton);
  if (second) row.append(button(second[0], "btn quiet closed-action", second[1]));
  if (note) document.querySelector(".composer-foot").after(make("p", "closed-note closed-action", note));
  // Under the buttons, the next line of the day's to-do (todo-next.js); never on a practice task.
  if (!practiceId && typeof todoNext !== "undefined") {
    const next = make("div", "closed-action");
    (document.querySelector(".composer-foot ~ .closed-note") || document.querySelector(".composer-foot")).after(next);
    todoNext.show(next, { from: "task" });
  }
  return mainButton;
}

// A closed task (last try used, or the C1 version shown): the same skill on a new topic.
function showClosedButtons() {
  return showNextButtons(
    ["Try it on a new topic", () => load()],
    practiceId ? ["Back to today's task", backToToday] : null,
    "Write it again on a new topic to make it stick.",
  );
}

// Brings the green next-step button into view (and the feedback beside or under it).
// Returns false when there is none (not yet), so the caller scrolls to the verdict instead.
function viewClosedButton() {
  const main = document.querySelector(".composer-foot .closed-action.go:not(.session-hide)");
  if (!main) return false;
  const behavior = reducedMotion() ? "auto" : "smooth";
  if (window.matchMedia("(min-width: 1200px)").matches) {
    el("today-side").scrollTo({ top: 0, behavior });
    main.scrollIntoView({ block: "nearest", behavior });
  } else {
    main.scrollIntoView({ block: "center", behavior });
  }
  return true;
}

// The C1 version after a pass or my last try: written in its own call right after the check (the
// server starts it at once), so this card asks for it and shows a quiet line until it is there.
// onReady(node, c1) = optional, adds to the card once it is drawn (the coach's "You got here yourself").
// tabs = true after a pass: the card gets its second tab, the one-step-up version (drawC1()).
function c1Later(mine, label, onReady = null, tabs = false) {
  const box = make("section", "c1-version c1-waiting");
  box.setAttribute("aria-label", lv("A C1 version of your writing"));
  const line = make("p", "c1-loading", lv("Writing a C1 version of your text…"));
  line.setAttribute("role", "status");
  box.append(make("p", "label", label), line);
  const fetchIt = () => {
    line.textContent = lv("Writing a C1 version of your text…");
    api("/api/today/c1", { taskId })
      .then((data) => {
        const node = drawC1(data.c1Version, mine, label, true, tabs);
        if (onReady) onReady(node, data.c1Version);
        box.replaceWith(node);
      })
      .catch((error) => {
        line.textContent = error.message + " ";
        line.append(button("Try again", "linkbtn", fetchIt));
      });
  };
  fetchIt();
  return box;
}

// "Show me a C1 version": before my last try, I can ask for it. The task then closes (no more
// checks, it stays not passed), and the main button starts the skill again on a new topic.
async function reveal(revealButton, status) {
  revealButton.disabled = true;
  revealButton.textContent = lv("Writing a C1 version…");
  status.textContent = "";
  try {
    const data = await api("/api/today/reveal", { taskId });
    // The C1 version is about the text I checked, even if I had started to edit it since.
    const mine = lastChecked ? lastChecked.text : draft.value;
    draft.value = mine;
    closed = true;
    coaching = false;
    clearEdit(); // the task is over: no edit to keep
    coachPanel.clear();
    feedback.textContent = "";
    removeRevise();
    el("check").hidden = true; // an edit may have brought it back; the task is over
    updateCount();
    fillMarked(annotated, mine, []); // the task is over: no more marks to fix
    feedback.append(drawC1(data.c1Version, mine, "Learn from a stronger version"));
    showClosedButtons().focus({ preventScroll: true });
    viewClosedButton();
    document.dispatchEvent(new CustomEvent("todo:refresh")); // the task is closed: its to-do line ticks
  } catch (error) {
    status.textContent = error.message;
    revealButton.disabled = false;
    revealButton.textContent = lv("Show me a C1 version");
  }
}

// ---- "I think this is right": a second check of the same text, the kinder verdict counts ----
// The audit of my live tries (24 Oct) found the same text judged pass and not yet on one day: the model's own
// noise. So after a "not yet" one button runs the check once more on the very same text, and every point either
// check met is met (the server merges: mergeKinder() in today.js; the pass is still code's). No try is used, and
// it can be asked once per try. Returns the button, or null when it was already used on this try.
function recheckButton(check, status) {
  if (!check.result || check.result.recheck) return null;
  const again = button("I think this is right", "btn quiet");
  again.addEventListener("click", () => recheckNow(again, status));
  return again;
}

// What a second check found, for the line under the buttons and for the message after it ran.
function recheckLine(recheck) {
  const n = Array.isArray(recheck.flipped) ? recheck.flipped.length : 0;
  if (n === 0) return "A second check agreed: not yet. The points above stand.";
  return "A second check passed " + (n === 1 ? "one point" : n + " points") + "; the rest still stands.";
}

async function recheckNow(again, status) {
  again.disabled = true;
  again.textContent = "Checking once more…";
  status.textContent = "";
  startWait();
  try {
    const check = await api("/api/today/recheck", { taskId });
    stopWait();
    tries = check.tries; // unchanged: no try is used
    clearEdit();
    editRestored = false;
    showChecked(check, null); // the same text: nothing changed since the last try
    if (check.passed) celebrate(check);
    else showMessage(recheckLine(check.recheck || {}));
    document.dispatchEvent(new CustomEvent("todo:refresh")); // a pass ticks a line of the to-do
    loadRecords(check);
  } catch (error) {
    stopWait();
    status.textContent = error.message;
    again.disabled = false;
    again.textContent = "I think this is right";
  }
}

// ---- What I changed since my last try (code, no AI) ----

// The words of a text with where each one starts and ends. A punctuation mark counts as its
// own word, so "town." and "towns." differ only in the word.
function wordsOf(text) {
  return [...text.matchAll(/[\p{L}\p{N}'’-]+|[^\s\p{L}\p{N}'’-]/gu)].map((m) => ({ word: m[0], start: m.index, end: m.index + m[0].length }));
}

// The places where two texts differ, word by word (the longest run of shared words is kept):
// [{ a0, a1, b0, b1 }] = old words a0..a1 became new words b0..b1 (the end not included).
function changedParts(oldWords, newWords) {
  const n = oldWords.length;
  const m = newWords.length;
  const same = (i, j) => oldWords[i].word === newWords[j].word;
  // common[i][j] = how many words both texts still share from word i (old) and word j (new) on.
  const common = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      common[i][j] = same(i, j) ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  const parts = [];
  let i = 0;
  let j = 0;
  let open = null;
  while (i < n || j < m) {
    if (i < n && j < m && same(i, j)) {
      if (open) parts.push(open);
      open = null;
      i++;
      j++;
      continue;
    }
    if (!open) open = { a0: i, a1: i, b0: j, b1: j };
    if (j < m && (i === n || common[i][j + 1] >= common[i + 1][j])) open.b1 = ++j;
    else open.a1 = ++i;
  }
  if (open) parts.push(open);
  return parts;
}

// The words a quote covers in a text: [first, last + 1], or null.
function wordRange(text, words, quote) {
  const span = findSpan(text, quote);
  if (!span) return null;
  const inside = words.map((w, i) => (w.end > span[0] && w.start < span[1] ? i : -1)).filter((i) => i !== -1);
  return inside.length ? [inside[0], inside[inside.length - 1] + 1] : null;
}

// For each item of my last check that quoted my words, what I changed there: { from, to, ok }.
// ok = this check flags nothing in my new words there. Items I did not touch are left out.
function changesSinceLastTry(previous, newText, newItems) {
  const oldWords = wordsOf(previous.text);
  const newWords = wordsOf(newText);
  const parts = changedParts(oldWords, newWords);
  const flagged = newItems.map((item) => wordRange(newText, newWords, item.quote)).filter(Boolean);
  // The words from..to as they stand in the text (with their own spaces).
  const words = (text, list, from, to) => (to > from ? text.slice(list[from].start, list[to - 1].end) : "");
  const changes = [];
  for (const item of previous.items) {
    const range = item.quote && wordRange(previous.text, oldWords, item.quote);
    if (!range) continue;
    // A change touches the quote when it replaces words inside it, or adds words within it.
    const touching = parts.filter((p) => (p.a0 < range[1] && p.a1 > range[0]) || (p.a0 === p.a1 && p.a0 > range[0] && p.a0 < range[1]));
    if (touching.length === 0) continue;
    const a0 = touching[0].a0;
    const a1 = touching[touching.length - 1].a1;
    const b0 = touching[0].b0;
    const b1 = touching[touching.length - 1].b1;
    const flaggedAgain = flagged.some(([s, e]) => (b1 > b0 ? s < b1 && e > b0 : s <= b0 && e >= b0));
    const change = { from: words(previous.text, oldWords, a0, a1), to: words(newText, newWords, b0, b1), ok: !flaggedAgain };
    if (!changes.some((c) => c.from === change.from && c.to === change.to)) changes.push(change);
  }
  return changes;
}

// "What you changed since try 1": each change, with "✓ Fixed" when this check is happy with it.
function drawChanges(changes, tryNumber) {
  const box = make("div", "changed");
  box.append(make("p", "label", "What you changed since try " + tryNumber));
  const list = make("ul", "changed-list");
  for (const change of changes) {
    const li = make("li", change.ok ? "ok" : "still");
    if (change.from && change.to) li.append(make("q", "", change.from), " → ", make("q", "", change.to));
    else if (change.to) li.append("Added ", make("q", "", change.to));
    else li.append("Took out ", make("q", "", change.from));
    li.append(make("span", "changed-mark", change.ok ? "✓ Fixed" : "Not right yet"));
    list.append(li);
  }
  box.append(list);
  return box;
}

// After a "not yet" with a try left, my checked text is the place to fix it: I edit it right there,
// and its highlights stay (they are tied to the words, so they move as I type) until the next
// check draws them again. The hidden textarea (`draft`) always holds the same text, because the
// check reads it. A line in the writing card's foot says so.
function makeEditable(word) {
  // "plaintext-only" keeps pasted text plain; a browser without it falls back to a normal editable box.
  annotated.contentEditable = "plaintext-only";
  if (annotated.contentEditable !== "plaintext-only") annotated.contentEditable = "true";
  annotated.classList.add("can-edit");
  annotated.setAttribute("role", "textbox");
  annotated.setAttribute("aria-multiline", "true");
  annotated.setAttribute("aria-label", "Your " + word + ". You can edit it here. The highlights stay until you check again.");
}

// Back to a plain, read-only checked text (and the little line in the foot goes away).
function removeRevise() {
  for (const id of ["revise", "coach-note"]) {
    const old = document.getElementById(id);
    if (old) old.remove();
  }
  el("check").classList.remove("quiet");
  el("check").disabled = budgetWatch.paused; // "Fix it together" may have held it back
  document.querySelectorAll(".closed-action").forEach((node) => node.remove());
  annotated.removeAttribute("contenteditable");
  annotated.classList.remove("can-edit");
  for (const name of ["tabindex", "role", "aria-label", "aria-multiline"]) annotated.removeAttribute(name);
}

// Every edit in my checked text goes into the textarea too, and the Check button comes back.
annotated.addEventListener("input", () => {
  if (!annotated.classList.contains("can-edit")) return;
  draft.value = annotated.innerText.replace(/\n$/, "");
  el("check").hidden = false;
  updateCount();
  scheduleSaveEdit();
});

// ---- My edit while I am away (the record is described at EDIT_KEY, at the top) ----

// Keeps my edit of the checked text, or drops the record when I changed it back to what the check read.
// Does nothing when no checked text is open for editing, so a page that did not load a task never
// throws away a record that has not come back yet.
function saveEditNow() {
  clearTimeout(editTimer);
  try {
    if (taskId === null || !lastChecked || !annotated.classList.contains("can-edit")) return;
    if (draft.value !== lastChecked.text) localStorage.setItem(EDIT_KEY, JSON.stringify({ taskId, base: lastChecked.text, text: draft.value }));
    else localStorage.removeItem(EDIT_KEY);
  } catch {
    // No storage: the page still works, the edit is just not kept.
  }
}

function scheduleSaveEdit() {
  clearTimeout(editTimer);
  editTimer = setTimeout(saveEditNow, EDIT_PAUSE_MS);
}

function clearEdit() {
  clearTimeout(editTimer);
  try {
    localStorage.removeItem(EDIT_KEY);
  } catch {
    // No storage: nothing to clear.
  }
}

// Called where the checked text is drawn (lastChecked is set): when I left this task with an edit (a record
// for this task, made on THIS checked text), it goes back into the text, so the marks are drawn on it and
// the Check button shows as after any edit. A record of another task or of an older check is dropped.
function restoreEdit() {
  let record = null;
  try {
    record = JSON.parse(localStorage.getItem(EDIT_KEY));
  } catch {
    return;
  }
  if (!record) return;
  const usable = record.taskId === taskId && record.base === lastChecked.text && typeof record.text === "string" && record.text.trim() !== "" && record.text !== lastChecked.text;
  if (!usable) {
    clearEdit();
    return;
  }
  draft.value = record.text;
  editRestored = true;
}

// Leaving the page (a link, the Practice page, a closed tab) or hiding it on a phone saves the last words.
window.addEventListener("pagehide", saveEditNow);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveEditNow();
});

// The feedback under the composer.
// check = { passed, result, wordNote, secure, triesLeft, hintItem, c1Available }.
// previous = my last check of this task ({ text, items }), to show what I changed, or null.
function drawFeedback(check, previous = null) {
  // The right words for this check's slips: known at once for a saved result (its records are in it), else
  // they come with loadRecords() a few seconds later.
  rightSlots.clear();
  rightWords = rightWordsFrom(check.result && check.result.mistakes);
  // Coach mode: after a "not yet" with a try left, the feedback is "Fix it together" instead.
  coaching = Boolean(check.coach) && !check.passed && check.triesLeft > 0;
  if (coaching) {
    drawCoach(check);
    return;
  }
  coachPanel.clear();
  const result = check.result || {};
  const points = judgedPoints(result);
  for (const point of points) point.hints = point.key === "c-" + check.hintItem;
  const others = otherItems(result);
  const blocking = smallThings(result).filter((t) => t.blocking);
  const quiet = [
    ...smallThings(result).filter((t) => !t.blocking).map((t) => t.title + ": " + t.howToFix),
    ...(check.wordNote && check.wordNote.note ? [check.wordNote.note] : []),
  ];
  // A pass after the coach gave an answer: the task is closed and the pass does not count (the server
  // saved it as not passed); the skill comes back on a new topic.
  const helped = Boolean(check.helpedPass);
  const lastTry = !check.passed && check.triesLeft === 0 && !helped;
  const word = piece();
  feedback.textContent = "";
  removeRevise();

  // 1. The verdict.
  const verdict = make("div", "verdict-box " + (check.passed || helped ? "met" : "notyet"));
  // The coach's words come from coach-words.js: code picks the line from what it knows, so a cheer is true.
  verdict.append(make("span", "verdict-word", check.passed ? lv("Meets C1!") : helped ? lv("Meets C1") + ", with help" : "Not yet"));
  if (result.summary) verdict.append(make("p", "", result.summary));
  if (helped) {
    verdict.append(make("p", "small", "The coach gave you an answer on this task, so this pass does not count toward moving up. Try the skill again on a new topic to prove it on your own."));
  } else if (check.passed) {
    // In practice the skill may have been secure already, so "Secure!" would not be news.
    verdict.append(make("p", "small verdict-next", passLine({ secure: Boolean(check.secure), practice: Boolean(practiceId) })));
    const news = stageNews(check);
    if (news && news.stage) {
      const line = make("p", "verdict-news");
      line.append(make("span", "", lv(news.ladder ? LADDER_DONE_LINE : stageDoneLine(news.stage.stage, news.stage.name))));
      verdict.append(line);
    }
  } else if (lastTry) {
    // Say what did work, so the last try is not only a "no": the effort counts, and the next step is clear.
    const metCount = points.filter((p) => p.met).length;
    verdict.append(make("p", "small", lv(lastTryLine({ met: metCount, total: points.length, tries: maxTries() }))));
  }
  const upgrade = Array.isArray(result.word_upgrade) ? result.word_upgrade[0] : null;
  if (upgrade) verdict.append(drawUpgrade(upgrade));
  feedback.append(verdict);

  // "Then and now": after a pass, my old sentence next to today's, on the same point (then-now.js on the server).
  if (check.passed && !helped && check.thenNow) feedback.append(drawThenNow(check.thenNow, page.level));

  // After a pass, the C1 version comes right under the verdict (written in its own call: c1Later()).
  // In coach mode the pass says how little the C1 version changes (addGotHere()).
  if (helped) {
    feedback.append(result.c1_version ? drawC1(result.c1_version, draft.value, "Optional polish") : c1Later(draft.value, "Optional polish"));
  } else if (check.passed) {
    const gotHere = check.coachMode ? addGotHere : null;
    // Only a pass gets the card's second tab, the one-step-up version (not a pass the coach helped with).
    if (result.c1_version) {
      const c1 = drawC1(result.c1_version, draft.value, "Optional polish", true, true);
      if (gotHere) gotHere(c1, result.c1_version);
      feedback.append(c1);
    } else feedback.append(c1Later(draft.value, "Optional polish", gotHere, true));
  }

  // 2. What to fix: first the points that stop the pass, in the skill's order (so number 1 is
  // the one the hints are about), then off topic, then the small things code found; after
  // them the other issues, which do not stop the pass.
  // A not-yet accuracy line that does not stop the pass (stages 1 and 2) goes with the other issues: "Good to fix".
  const toFix = [
    ...mergeSameWords(points.filter((p) => !p.met && p.key !== "topic" && p.blocks !== false)),
    ...points.filter((p) => !p.met && p.key === "topic"),
    ...blocking.map((t) => ({ key: "s-" + t.id, name: t.title, met: false, quote: "", why: "", fix: t.howToFix, example: "" })),
  ].map((item) => ({ ...item, needed: true }));
  const slipsOnly = points.filter((p) => !p.met && p.blocks === false);
  const fixList = [...toFix, ...slipsOnly, ...others].map((item, i) => ({ ...item, needed: Boolean(item.needed), n: i + 1 }));
  for (const item of fixList) item.practice = practiceFor(item, check.practice); // a stuck item offers practice
  // Before the fix list: what I changed since my last try, and what I did well.
  if (previous) {
    const changes = changesSinceLastTry(previous, draft.value, fixList);
    if (changes.length > 0) feedback.append(drawChanges(changes, Math.max(1, tries - 1)));
  }
  const didWell = points.filter((p) => p.met && p.key.startsWith("c-") && p.key !== "c-" + ACCURACY_ID && p.why);
  // After a pass: a card with each good point. After a "not yet": one short line in the verdict
  // box instead (the points with their reasons are in the folded row), so the first thing after
  // the verdict is the one thing to fix.
  let shownAbove = [];
  if (check.passed && didWell.length > 0) {
    feedback.append(drawDidWell(didWell));
    shownAbove = didWell;
  } else if (!lastTry && points.length > 0 && fixList.length > 0) {
    // One clear sentence: how much already meets the level, how close the pass is, and the one thing to start with.
    const metCount = points.filter((p) => p.met).length;
    const line = make("p", "verdict-lead", lv(notYetLead({ met: metCount, total: points.length, needed: Math.max(1, toFix.length), first: entryTitle(fixList[0]) })));
    verdict.insertBefore(line, verdict.querySelector(".upgrade")); // before the word upgrade, if any
  }

  // After the last try the task is closed, so the list moves under the C1 version (below).
  if (!lastTry && !helped) {
    if (fixList.length > 0) feedback.append(drawFixList(fixList, quiet));
    else quiet.forEach((line) => feedback.append(make("p", "quiet-note", line)));
  }
  lastChecked = { text: draft.value, items: fixList };

  // 4. The met points in one row (the ones in "What you did well" are not repeated).
  if (points.some((p) => p.met)) feedback.append(drawMetRow(points, shownAbove));

  // 5. What comes next.
  // After a pass the buttons are in the writing card's foot (not down here, below the C1 version).
  if (helped) {
    showClosedButtons(); // "Try it on a new topic": the same skill again, to prove it on my own
  } else if (check.passed && practiceId) {
    showNextButtons(["Back to today's task", backToToday], ["Practise it again", () => load()], "");
  } else if (check.passed) {
    const nextButton = showNextButtons(
      ["Next skill", () => load()],
      ["Done for today", () => showRest("Done for today", "Your next task will be here when you come back.")],
      "",
    );
    // In a coached session the button at the bottom of the step leads on (and Day done has "Next skill"): these two go.
    nextButton.classList.add("session-hide");
    if (nextButton.nextElementSibling) nextButton.nextElementSibling.classList.add("session-hide");
    const offer = drawFixOffer();
    if (offer) feedback.append(offer);
  } else if (lastTry) {
    // Every try used: the C1 version and the model, to compare, then move on.
    feedback.append(result.c1_version ? drawC1(result.c1_version, draft.value, "Learn from a stronger version") : c1Later(draft.value, "Learn from a stronger version"));
    // The list of points, folded under the C1 version (the task is closed).
    if (fixList.length > 0) {
      const fold = make("details", "fix-fold");
      fold.append(make("summary", "", "See what to fix next time (" + fixList.length + ")"), drawFixList(fixList, quiet, true));
      fold.addEventListener("toggle", () => {
        const first = fold.querySelector(".item");
        if (fold.open && first) first.loadFix();
      });
      feedback.append(fold);
    } else quiet.forEach((line) => feedback.append(make("p", "quiet-note", line)));
    const again = make("section", "model-again");
    const text = make("p", "model");
    const topicLine = make("p", "small");
    drawModel(text, topicLine);
    again.append(make("p", "label", "Compare with the model"), text, topicLine);
    feedback.append(again);
    showClosedButtons();
    const offer = drawFixOffer();
    if (offer) feedback.append(offer);
  } else {
    // No button to start: my text is already editable, with its highlights. A quiet line in the
    // writing card's foot says so; the Check button comes back with my first edit.
    const revise = make("span", "revise-hint", "Fix your " + word + " right here. The highlights stay.");
    revise.id = "revise";
    el("check").after(revise);
    makeEditable(word);
    restoreEdit(); // an edit I made before I went away comes back; the underlines are drawn on it below
    const buttons = [];
    const status = make("p", "reveal-status");
    status.setAttribute("role", "status");
    let line = "Try " + tries + " of " + maxTries() + ".";
    // "I think this is right": the same text checked once more, the kinder verdict counts (once per try).
    const again = recheckButton(check, status);
    if (again) {
      buttons.push(again);
      line += " Not sure the check is right? A second check runs, and the kinder answer counts.";
    } else if (check.result.recheck) line += " " + recheckLine(check.result.recheck);
    if (check.c1Available) {
      const show = button(lv("Show me a C1 version"), "btn quiet");
      show.addEventListener("click", () => reveal(show, status));
      buttons.push(show);
      line += lv(" Seeing the C1 version ends this task, and you practise on a new topic instead.");
    }
    const next = drawNext(buttons, Number.isInteger(tries) && tries > 0 ? line : null);
    if (buttons.length === 0) next.querySelector(".btns").remove();
    next.append(status);
    feedback.append(next);
  }

  drawAnnotated(draft.value, fixList.map((item) => ({ ...item, kind: item.needed ? "bad" : "flag" })));

  // One short sentence for a screen reader (the feedback region itself is not live, because it
  // would read the whole list aloud).
  let spoken = check.passed ? lv("Meets C1!") + " " + passLine({ secure: Boolean(check.secure), practice: Boolean(practiceId) }) : helped ? lv("Meets C1") + ", with help. This pass does not count: try the skill again on a new topic." : "Not yet.";
  if (fixList.length > 0) {
    spoken += " " + fixList.length + (fixList.length === 1 ? " point" : " points") + " to fix.";
    spoken += lastTry ? " This task is closed." : " Start with number 1: " + entryTitle(fixList[0]) + ".";
  }
  el("announce").textContent = spoken;
}

// ---- "Fix it together" (coach mode; the dialogue itself is drawn by public/coach.js) ----

// Old words struck and new words marked, word by word: "gave him reminiscence" → "given him a sense of".
function drawDelta(from, to) {
  const a = wordsOf(from);
  const b = wordsOf(to);
  const p = make("p", "delta");
  let at = 0; // where I am in `to`
  for (const part of changedParts(a, b)) {
    const start = part.b0 < b.length ? b[part.b0].start : to.length;
    p.append(to.slice(at, start));
    at = start;
    if (part.a1 > part.a0) p.append(make("s", "", from.slice(a[part.a0].start, a[part.a1 - 1].end)), part.b1 > part.b0 ? " " : "");
    if (part.b1 > part.b0) {
      p.append(make("ins", "", to.slice(b[part.b0].start, b[part.b1 - 1].end)));
      at = b[part.b1 - 1].end;
    }
  }
  p.append(to.slice(at));
  return p;
}

// The pink marks of the points still to do, numbered like the dialogue.
function markCoach(view) {
  // A point the full check sent back is marked on that check's words (the server sends them as p.quote);
  // the small slips point marks each of its slips, all with its one number.
  const marks = [];
  for (const p of view.points.filter((x) => x.state.stage !== "done")) {
    const quotes = Array.isArray(p.slips) ? p.slips.map((s) => s.quote) : [p.quote];
    quotes.filter(Boolean).forEach((quote, i) => marks.push({ key: "k-" + p.key + (i > 0 ? "-" + i : ""), quote, n: p.n, kind: "bad" }));
  }
  drawAnnotated(draft.value, marks);
}

// "Check my sentences" waits until every point is done; a note under it says why.
function coachCheckButton(view) {
  const check = el("check");
  const left = view.points.filter((p) => p.state.stage !== "done").length;
  check.hidden = false;
  check.disabled = budgetWatch.paused || left > 0;
  check.classList.toggle("quiet", left > 0);
  const note = el("coach-note");
  if (!note) return;
  const side = window.matchMedia("(min-width: 1200px)").matches ? "on the right" : "above";
  note.textContent = left === 0 ? "" : "The full check comes back when " + (left === 1 ? "the last point is" : "the " + left + " points are") + " done. Fix point " + (view.current + 1) + " in the text; the coach is " + side + ".";
  note.hidden = left === 0;
}

const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

// Off topic in coach mode: ONE coach card, no points. What the check says the text is about, and the
// two ways on: "Use my own topic" (a new task on my own topic, with my text kept: the topic of a
// checked task is locked) or write about the task's topic in my text and check again.
function drawOffTopic(view) {
  const word = piece();
  coachPanel.clear(); // no points: the full check is open
  lastChecked = { text: draft.value, items: [] };
  const verdict = make("div", "verdict-box notyet");
  const lead = make("p", "verdict-lead");
  lead.append(make("b", "", "Not yet: "), "the topic does not match.");
  verdict.append(lead);
  const container = make("div", "coach");
  container.setAttribute("aria-label", "Fix it together");
  const card = make("div", "turn off-topic");
  card.append(make("span", "who", "Coach"));
  if (view.offTopic.reason) card.append(make("p", "", view.offTopic.reason));
  const task = make("p");
  task.append("The task is about ", make("b", "", "“" + topic + "”"), ". Either change the topic with ‘My own topic’, or write about “" + topic + "” and check again.");
  card.append(task);
  const row = make("div", "coach-row");
  row.append(button("My own topic", "btn", ownTopicAfterCheck));
  card.append(row);
  container.append(card);
  feedback.append(verdict, container);
  fillMarked(annotated, draft.value, []); // my text, editable, with no marks (the topic is the problem)
  makeEditable(word);
  el("check").hidden = false;
  el("check").disabled = budgetWatch.paused;
  el("announce").textContent = "Not yet: the topic does not match. Change the topic with My own topic, or write about " + topic + ".";
}

// "My own topic" after an off-topic check: the form opens with the field focused. Submitting it starts
// a new task on my own topic (offTopicNew), with my text kept in the box.
let offTopicNew = false;
function ownTopicAfterCheck() {
  offTopicNew = true;
  el("own-open").hidden = false;
  el("own").hidden = false;
  el("own-open").setAttribute("aria-expanded", "true");
  el("own").scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
  el("own-input").focus({ preventScroll: true });
}

function drawCoach(check) {
  const view = check.coach;
  const word = piece();
  const checkedText = draft.value; // the text the check read (the C1 version is about this one)
  feedback.textContent = "";
  removeRevise();
  if (view.offTopic) {
    drawOffTopic(view);
    return;
  }
  const verdict = make("div", "verdict-box notyet");
  const lead = make("p", "verdict-lead");
  lead.append(make("b", "", "Not yet. "), view.lead);
  verdict.append(lead);
  // "I think this is right": only while the chat is about the checked text (before any sentence check of an edit).
  if (!view.text) {
    const status = make("p", "reveal-status");
    status.setAttribute("role", "status");
    const again = recheckButton(check, status);
    if (again) {
      again.className = "btn quiet slim";
      const row = make("div", "recheck-row");
      row.append(again, make("span", "small", "Not sure the check is right? A second check runs, and the kinder answer counts."));
      verdict.append(row, status);
    } else if (check.result && check.result.recheck) verdict.append(make("p", "small", recheckLine(check.result.recheck)));
  }
  const container = make("div", "coach");
  container.setAttribute("aria-label", "Fix it together");
  feedback.append(verdict, container);
  // The points that are right stay in one folded row, as on the normal page (S10).
  const judged = judgedPoints(check.result || {});
  if (judged.some((p) => p.met)) feedback.append(drawMetRow(judged));

  // My edits so far come back after a reload (the server keeps the text of my last sentence check).
  if (view.text && view.text !== checkedText) draft.value = view.text;
  lastChecked = { text: checkedText, items: [] };
  restoreEdit(); // an edit I made before I went away (for example to practise) is newer than the server's
  makeEditable(word);
  const note = make("p", "coach-foot-note");
  note.id = "coach-note";
  document.querySelector(".composer-foot").after(note);

  const onChange = (next) => {
    markCoach(next);
    coachCheckButton(next);
    thinkFirst.showFeedback({ passed: false, coach: next });
  };
  coachPanel.draw(view, {
    container,
    api,
    taskId: () => taskId,
    // The coach sends my text to the server: what I have kept in this browser is that very text.
    text: () => {
      saveEditNow();
      return draft.value;
    },
    saveEdit: saveEditNow, // "Practise it now" keeps my edit before it leaves for the Practice page
    lv, // fixed texts that say "C1" name the level I am learning ("Show me a B2 version")
    word,
    checkLabel: () => el("check").textContent,
    habitName: page.focus && page.focus.habit ? lowerFirst(page.focus.habit.name) : "",
    c1Available: check.c1Available !== false,
    rightWords: rightWordsFor, // the right words for a slip row, from the records (" Right: ‘a results’ → ‘a result’")
    reveal,
    delta: drawDelta,
    onChange,
    announce: (text) => {
      el("announce").textContent = text;
    },
  });
  markCoach(view);
  coachCheckButton(view);
  const first = view.points[view.current];
  el("announce").textContent = "Not yet. " + view.points.length + (view.points.length === 1 ? " point" : " points") + " to fix, one at a time." + (first ? " Point 1: " + (first.state.question || first.line) : "");
}

// After a pass that followed the dialogue: "You got here yourself; the C1 version only changes N words."
// N = the words in the changes' new side, counted by code.
function addGotHere(node, c1) {
  const n = (Array.isArray(c1.changes) ? c1.changes : []).reduce((sum, c) => sum + String(c.to || "").split(/\s+/).filter(Boolean).length, 0);
  const line = make("p", "got-here", n === 0 ? "You got here yourself." : lv("You got here yourself; the C1 version only changes ") + n + (n === 1 ? " word." : " words."));
  const title = node.querySelector("h2");
  if (title) title.after(line);
}

// What this pass changed on the ladder, from the ladder as it was before the check (page.ladder): null, or
// { secure: true } when it made the skill secure, plus { stage } when every skill of its stage is now secure
// and { ladder: true } when every stage is. Code decides it (secure = passes on 2 different days), never the AI.
function stageNews(check) {
  if (!check.passed || !check.secure || !page || !Array.isArray(page.ladder) || !page.skill) return null;
  const stage = page.ladder.find((s) => s.skills.some((k) => k.id === page.skill.id));
  if (!stage) return null;
  const me = stage.skills.find((k) => k.id === page.skill.id);
  if (me.secure) return null; // secure before this pass: nothing new
  if (!stage.skills.every((k) => k.id === me.id || k.secure)) return { secure: true };
  const ladder = page.ladder.every((s) => s === stage || s.skills.every((k) => k.secure));
  return { secure: true, stage, ladder };
}

// A new pass is a moment (moments.js): "Meets C1!" draws its stroke and the highlighter strokes burst out
// (medium); a pass that made the skill secure, or finished a stage or the ladder, is a big one. A pass the
// coach helped with does not count, so it has none; "not yet" never has one.
function celebrate(check) {
  if (typeof Moments === "undefined" || !check.passed || check.helpedPass) return;
  const box = feedback.querySelector(".verdict-box");
  if (!box) return;
  const word = box.querySelector(".verdict-word");
  const news = stageNews(check);
  // The highlighter also sweeps over the new words of "Then and now", if the card is there.
  const swipe = [box.querySelector(".verdict-news span"), ...feedback.querySelectorAll(".then-now .tn-new")].filter(Boolean);
  const parts = { draw: word, burst: word, swipe };
  if (news) Moments.big(parts);
  else Moments.medium(parts);
}

// Shows the checked state: my text with highlights in the composer, the feedback under it.
function showChecked(check, previous = null) {
  passed = Boolean(check.passed);
  closed = !passed && check.triesLeft === 0;
  drawFeedback(check, previous);
  draft.hidden = true;
  upgradeLayer.replaceChildren();
  annotated.hidden = false;
  // In "Fix it together" it stays, waiting until every point is done; it also shows when my edit of the checked
  // text came back after I was away (as it does after any edit).
  el("check").hidden = !coaching && !editRestored;
  // The example and tips stay as they are (open on arrival): I can still close them myself.
  // Step 1 of the skill card: "read this" only while I can still write; after a check the card
  // is what I am practising.
  el("skill-step").textContent = "The skill you are practising";
  thinkFirst.showFeedback(check); // pilot skills: the Feedback tab opens by itself
  updateCount();
}

// Back to writing, with my text kept, to fix it myself. The last check's fixes stay in view.
function showWriting() {
  removeRevise();
  feedback.textContent = "";
  el("announce").textContent = "";
  el("skill-step").textContent = "Read this before you write";
  thinkFirst.hideFeedback();
  annotated.hidden = true;
  draft.hidden = false;
  el("check").hidden = false;
  updateCount();
  growDraft();
  scheduleUpgrades();
}

// ---- The wait while a check runs (the bar itself is in wait-bar.js) ----
const waitBar = makeWaitBar(el("wait"), {
  steps: () => [
    { from: 0, text: "Reading your " + piece() },
    { from: 4, text: "Comparing it with the skill" },
    { from: 8, text: "Choosing what to fix" },
    { from: 14, text: "Nearly there" },
  ],
  hint: "About 10 to 15 seconds",
  speed: 7,
  announce: el("announce"),
  announceText: () => "Checking your " + piece() + ". This usually takes 10 to 15 seconds.",
});
const startWait = () => waitBar.start();
const stopWait = () => waitBar.stop();

// The Think first notes go with the writing (pilot skills only; nothing is sent when there are none).
function thinkNotes() {
  const notes = thinkFirst.notes();
  return notes.some((note) => note !== "") ? { notes } : {};
}

el("check").addEventListener("click", async () => {
  const checkButton = el("check");
  const text = draft.value;
  showMessage("");
  if (coachPanel.blocksCheck()) return; // "Fix it together": every point first
  if (countWords(text) === 0) {
    showMessage("Write something first.");
    (annotated.classList.contains("can-edit") ? annotated : draft).focus();
    return;
  }
  const label = checkButton.textContent;
  checkButton.disabled = true;
  checkButton.textContent = "Checking...";
  // The check takes a while (the AI reads the whole text), so show a bar that fills.
  startWait();
  const previous = lastChecked;
  try {
    const check = await api("/api/today/check", { skillId: page.skill.id, topic, text, taskId, practice: page.kind === "practice", ...thinkNotes() });
    stopWait();
    showMessage("");
    // The server tidied the spacing of my text before it checked it (COACHING-CHECK F5): the marks
    // belong to that text, so it is the one in the box now.
    if (typeof check.text === "string" && check.text !== draft.value) {
      draft.value = check.text;
      updateCount();
      growDraft();
    }
    taskId = check.taskId;
    tries = check.tries;
    clearEdit(); // this text has been checked: an edit kept from before is no longer an edit of anything
    editRestored = false;
    drawTask(el("task").textContent);
    showChecked(check, check.reused ? null : previous);
    if (!check.reused) celebrate(check); // a new pass is a moment (the same text again is not news)
    document.dispatchEvent(new CustomEvent("todo:refresh")); // a pass, or a task that closed, ticks a line of the to-do
    loadRecords(check); // the word upgrade and the right words for the slips come a few seconds later (not waited for)
    // Same text as the last check: the server showed the saved result (no try used).
    if (check.reused) showMessage("Your text has not changed since the last check, so this is the same result. No try was used.");
    const box = feedback.querySelector(".verdict-box");
    if (!viewClosedButton()) showInPanel(box, "start");
  } catch (error) {
    // The writing stays in the box, and a failed check costs no try: say so.
    stopWait();
    showMessage(error.message + " Your writing is still here.");
  } finally {
    checkButton.disabled = budgetWatch.paused || coachPanel.blocksCheck();
    checkButton.textContent = label;
  }
});

// ---- Loading the page ----

// A calm message instead of the task (done for today, nothing left, ladder done).
function showRest(title, text) {
  el("grid").hidden = true;
  el("rest-title").textContent = title;
  el("rest-text").textContent = text;
  el("rest").hidden = false;
  el("rest-actions").hidden = !page.ladderDone; // the ladder is done: offer the C1 level check
  const offer = drawFixOffer();
  el("rest-fix").textContent = "";
  if (offer) el("rest-fix").append(offer);
}

// Leaves practice: back to the task the Today page plans for me.
function backToToday() {
  window.location.href = "index.html";
}

async function load() {
  coachPanel.clear();
  coaching = false;
  removeRevise();
  showMessage("");
  el("page-message").hidden = true;
  el("practice-back").hidden = !practiceId;
  try {
    page = await api("/api/today" + (practiceId ? "?skill=" + encodeURIComponent(practiceId) : ""));
  } catch (error) {
    el("page-message").textContent = "Could not load today's task. " + error.message;
    el("page-message").hidden = false;
    return;
  }
  applyLevel(page.level); // "Take the B2 level check" and the page title name the level I am learning
  drawLadder();
  drawFocus();
  // My own old slips, right after the journey card (daily-warmup.js). A problem in the card must never
  // stop the rest of Today from drawing.
  try {
    dailyWarmup.draw(practiceId ? null : page.warmup);
  } catch (error) {
    console.error("The daily warm-up could not be drawn:", error);
  }
  // The coached session (session.js): when it is on, it shows one step at a time and takes the place of the to-do
  // card. Off (the default), on a practice task or with no list, Today is the whole page. A problem in it must never
  // stop Today either.
  let inSession = false;
  try {
    inSession = coachedSession.draw(practiceId ? null : page.todo, {
      skillId: page.skill ? page.skill.id : null,
      skillTitle: page.skill ? page.skill.title : "",
      started: Boolean(page.open && page.open.result), // this task has been checked: it opens on my writing
    });
  } catch (error) {
    console.error("The session could not be drawn:", error);
  }
  // The day's to-do, right after the journey card (todo.js). Like the warm-up, a problem in it must never stop Today.
  try {
    todoCard.draw(practiceId || inSession ? null : page.todo);
  } catch (error) {
    console.error("The to-do could not be drawn:", error);
  }
  window.scrollTo(0, 0);

  if (page.kind === "done") {
    if (page.ladderDone) showRest(lv("The C1 ladder is done"), "Every skill is secure.");
    else if (page.resting) showRest("Nothing more for today", "You used every try on “" + page.resting.title + "” today. It comes back tomorrow on a new topic.");
    else showRest("Nothing more for today", "Every skill is passed. Passed skills come back as reviews on later days, so come back tomorrow.");
    return;
  }

  el("rest").hidden = true;
  el("rest-fix").textContent = "";
  el("grid").hidden = false;
  savedPhrases.clear();
  if (page.words) page.words.saved.forEach((key) => savedPhrases.add(key));
  topic = page.topic;
  taskId = page.open ? page.open.taskId : null;
  tries = page.open ? page.open.tries : 0;
  passed = false;
  closed = false;
  lastChecked = null;
  editRestored = false;
  // A kept edit belongs to a checked task that is still open; with no such task there is nothing to keep.
  if (!page.open || !page.open.result) clearEdit();

  const word = piece();
  const [min, max] = page.stage.words;
  el("task-meta").textContent = "Your task: " + page.stage.shape + ", " + min + " to " + max + " words";
  el("draft-label").textContent = "Your " + word;
  el("check").textContent = "Check my " + word;
  draft.placeholder = "Write your " + word + " here.";
  document.body.dataset.stage = page.stage.stage;

  drawSkill();
  thinkFirst.setup(page, () => ({ skillId: page.skill.id, topic, taskId }));
  // The session drew before Think first had its tabs, and setup() folds them on a phone: open The skill again.
  if (inSession) coachedSession.skillTab();
  // Open on arrival, on every screen: the example and tips are part of step 1. I can still close them.
  el("skill-more").open = true;
  closeTopicWords();
  wordsTopic = null;
  drawTask(page.taskText);
  drawTryToUse();
  draft.value = page.open ? page.open.text : "";
  scheduleUpgrades();

  // A task I started today comes back as I left it: checked, with its feedback and hints.
  const open = page.open;
  if (open && open.result) {
    showChecked({ passed: false, result: open.result, wordNote: null, triesLeft: open.triesLeft, hintItem: open.hintItem, c1Available: open.c1Available, coach: open.coach || null, coachMode: page.coachMode, practice: open.practice || [] });
  } else {
    showWriting();
  }
}

// The coached session asks for the next task ("Next: today's skill" after a review, "Next skill" on Day done).
document.addEventListener("session:reload", () => load());

load();
