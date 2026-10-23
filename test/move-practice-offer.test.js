// Tests for the practice offer OUTSIDE "Fix it together" (move-practice.js): for every skill without the
// coach (all B2 skills, and the C1 skills outside the two pilots) an idea item of one of the nine moves that
// is still "not yet" on the 2nd try of the same task, or after hint 2 on that item, gets one quiet line and
// "Practise it now (5 min)" in the "What to fix" list. Pure code: no database, no AI.
const test = require("node:test");
const assert = require("node:assert");
const { loadLevels } = require("../curriculum");
const mp = require("../move-practice");

const levels = loadLevels();
const B2 = levels.B2.curriculum;
const C1 = levels.C1.curriculum;
const skillOf = (curriculum, id) => curriculum.skills.find((s) => s.id === id);
const IF_RESULT = skillOf(B2, "b2-if-result"); // follows, exact-result (chain), verb-forms (language)
const EXAMPLE = skillOf(B2, "b2-example"); // point (point), specific-example (picture), shows (so_what)

// A try of a skill with these item ids "not yet" (every other item is met). withResult = false: a try with no check.
function tryOf(skill, notYet = [], withResult = true) {
  const verdicts = [...skill.checklist.map((i) => i.id), "accuracy"].map((id) => ({ id, verdict: notYet.includes(id) ? "not_yet" : "met", evidence: "x", reason: "x" }));
  return { taskId: "t-1", skillId: skill.id, topic: "t", text: "x", passed: false, result: withResult ? { verdicts } : null, date: "2026-10-23T10:00:00.000Z" };
}
const keys = (offers) => offers.map((o) => o.key);

// ---- The words the page shows ----

test("the quiet line, the button and the line after a Ready practice are the manager's words, short", () => {
  assert.strictEqual(mp.OUTSIDE_LINE, "Stuck on this? Practise it for 5 minutes.");
  assert.strictEqual(mp.OUTSIDE_BUTTON, "Practise it now (5 min)");
  assert.strictEqual(mp.AFTER_LINE_TODAY, "You practised this move. Now fix your sentence.");
  for (const line of [mp.OUTSIDE_LINE, mp.AFTER_LINE_TODAY]) assert.ok(mp.wordsIn(line) <= mp.MAX_COACH_LINE_WORDS, line);
  assert.ok(mp.wordsIn(mp.OUTSIDE_LINE) <= 10, "one short line");
  assert.strictEqual(mp.AFTER_LINE, "You practised this move. Now fix your sentence on the left.", "the coach keeps its own line (the text is on the left there)");
});

test("the Today page draws the same words as move-practice.js (the page is plain browser code, so the words are copied there)", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const page = fs.readFileSync(path.join(__dirname, "..", "public", "today.js"), "utf8");
  for (const text of [mp.OUTSIDE_LINE, mp.OUTSIDE_BUTTON, mp.AFTER_LINE_TODAY]) assert.ok(page.includes(JSON.stringify(text)), text);
});

// ---- How long an item has been not yet ----

test("notYetRun counts the newest tries in a row in which the item is not yet", () => {
  const no = (...ids) => tryOf(EXAMPLE, ids);
  assert.strictEqual(mp.notYetRun([], "shows"), 0);
  assert.strictEqual(mp.notYetRun([no("shows")], "shows"), 1);
  assert.strictEqual(mp.notYetRun([no("shows"), no("shows")], "shows"), 2);
  assert.strictEqual(mp.notYetRun([no("shows"), no("shows"), no("shows", "point")], "shows"), 3);
  assert.strictEqual(mp.notYetRun([no("shows"), no()], "shows"), 0, "met in the newest try: the run is over");
  assert.strictEqual(mp.notYetRun([no("shows"), no(), no("shows")], "shows"), 1, "met in between: only the newest try counts");
  assert.strictEqual(mp.notYetRun([no("shows"), no("point")], "shows"), 0);
});

test("a try with no check (or a result with no verdicts) breaks the run, and an item the check did not judge is zero", () => {
  assert.strictEqual(mp.notYetRun([tryOf(EXAMPLE, ["shows"]), tryOf(EXAMPLE, [], false)], "shows"), 0);
  assert.strictEqual(mp.notYetRun([tryOf(EXAMPLE, ["shows"]), { ...tryOf(EXAMPLE), result: { summary: "x" } }], "shows"), 0);
  assert.strictEqual(mp.notYetRun([tryOf(EXAMPLE, ["shows"]), tryOf(EXAMPLE, ["shows"], false), tryOf(EXAMPLE, ["shows"])], "shows"), 1);
  assert.strictEqual(mp.notYetRun([tryOf(EXAMPLE, ["shows"])], "no-such-item"), 0);
});

// ---- Stuck: the 2nd try, or hint 2 ----

test("an item is stuck when it is not yet on 2 tries in a row, or after hint 2 on it", () => {
  assert.strictEqual(mp.stuckOutside({ run: 1, hintRung: 0 }), false, "one try, no hint");
  assert.strictEqual(mp.stuckOutside({ run: 1, hintRung: 1 }), false, "hint 1 is not enough");
  assert.strictEqual(mp.stuckOutside({ run: 2, hintRung: 0 }), true, "still not yet on the 2nd try");
  assert.strictEqual(mp.stuckOutside({ run: 4, hintRung: 0 }), true);
  assert.strictEqual(mp.stuckOutside({ run: 1, hintRung: 2 }), true, "after hint 2");
  assert.strictEqual(mp.stuckOutside({ run: 1, hintRung: 4 }), true);
  assert.strictEqual(mp.stuckOutside({ run: 0, hintRung: 4 }), false, "an item that is met has nothing to practise");
  assert.strictEqual(mp.stuckOutside({ run: 3 }), true, "no hint rung given is zero");
  assert.strictEqual(mp.OUTSIDE_STUCK_TRIES, 2);
  assert.strictEqual(mp.OUTSIDE_STUCK_HINT, 2);
});

// ---- The offers of a task ----

test("the first try: nothing is offered yet, whatever is not yet", () => {
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries: [tryOf(EXAMPLE, ["specific-example", "shows", "point"])] }), []);
  assert.deepStrictEqual(mp.outsideOffers({ skill: IF_RESULT, tries: [tryOf(IF_RESULT, ["follows", "exact-result", "verb-forms"])] }), []);
});

test("still not yet on the 2nd try: the idea items of the moves get the offer, in the skill's order", () => {
  const tries = [tryOf(EXAMPLE, ["point", "specific-example", "shows"]), tryOf(EXAMPLE, ["point", "specific-example", "shows"])];
  const offers = mp.outsideOffers({ skill: EXAMPLE, tries });
  assert.deepStrictEqual(offers, [
    { key: "c-point", itemId: "point", move: "point", title: "Make a clear point", state: "offer", setId: null },
    { key: "c-specific-example", itemId: "specific-example", move: "picture", title: "Give a specific example", state: "offer", setId: null },
    { key: "c-shows", itemId: "shows", move: "so_what", title: "Say what your example proves", state: "offer", setId: null },
  ]);
  const chain = mp.outsideOffers({ skill: IF_RESULT, tries: [tryOf(IF_RESULT, ["follows", "verb-forms"]), tryOf(IF_RESULT, ["follows", "exact-result", "verb-forms"])] });
  assert.deepStrictEqual(keys(chain), ["c-follows"], "exact-result was met on try 1, so it has been not yet once; verb-forms is a language item");
  assert.strictEqual(chain[0].move, "chain");
  assert.strictEqual(chain[0].title, "Each step leads to the next");
});

test("it has to be the same item both times: met on the 1st try and not yet on the 2nd is not stuck", () => {
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries: [tryOf(EXAMPLE, []), tryOf(EXAMPLE, ["shows"])] }), []);
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries: [tryOf(EXAMPLE, ["shows"]), tryOf(EXAMPLE, [])] }), [], "met now: the item is not in the list at all");
});

test("after hint 2 on an item the offer comes on the 1st try; hint 1, or hint 2 on another item, does not", () => {
  const first = [tryOf(EXAMPLE, ["specific-example", "shows"])];
  assert.deepStrictEqual(keys(mp.outsideOffers({ skill: EXAMPLE, tries: first, hintRungs: { shows: 2 } })), ["c-shows"]);
  assert.deepStrictEqual(keys(mp.outsideOffers({ skill: EXAMPLE, tries: first, hintRungs: { "specific-example": 3 } })), ["c-specific-example"]);
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries: first, hintRungs: { shows: 1 } }), []);
  assert.deepStrictEqual(keys(mp.outsideOffers({ skill: EXAMPLE, tries: [tryOf(EXAMPLE, ["point"])], hintRungs: { point: 4, accuracy: 4 } })), ["c-point"], "hint 4 on a `point` item offers the point practice; the accuracy line is never offered");
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries: first, hintRungs: { shows: 2 }, sets: [] }).length, 1);
  assert.deepStrictEqual(mp.outsideOffers({ skill: IF_RESULT, tries: [tryOf(IF_RESULT, ["verb-forms"])], hintRungs: { "verb-forms": 4 } }), [], "a language item is never offered practice");
});

test("hints of an earlier try do not count: only the hint rungs saved with the newest try are given", () => {
  // The caller gives the rungs of the newest try; an earlier try's rungs are simply not passed in.
  const tries = [tryOf(EXAMPLE, ["shows"]), tryOf(EXAMPLE, ["specific-example"])];
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries, hintRungs: {} }), []);
});

test("a practice started for the point shows Carry on, a Ready one shows the line after; either way only while the item is not yet", () => {
  const tries = [tryOf(EXAMPLE, ["shows"]), tryOf(EXAMPLE, ["shows"])];
  const started = mp.outsideOffers({ skill: EXAMPLE, tries, sets: [{ id: 7, pointKey: "c-shows", status: "started" }] });
  assert.deepStrictEqual(started.map((o) => [o.key, o.state, o.setId]), [["c-shows", "carry_on", 7]]);
  const ended = mp.outsideOffers({ skill: EXAMPLE, tries, sets: [{ id: 7, pointKey: "c-shows", status: "ended" }] });
  assert.deepStrictEqual(ended.map((o) => o.state), ["carry_on"], "a run that ended without Ready: the way back to it, like the coach");
  const ready = mp.outsideOffers({ skill: EXAMPLE, tries, sets: [{ id: 7, pointKey: "c-shows", status: "ready" }] });
  assert.deepStrictEqual(ready.map((o) => [o.state, o.setId]), [["ready", 7]]);
  // Another point's set, or a set of the Practice page, does not touch this one.
  const other = mp.outsideOffers({ skill: EXAMPLE, tries, sets: [{ id: 3, pointKey: "c-specific-example", status: "ready" }, { id: 4, pointKey: null, status: "started" }] });
  assert.deepStrictEqual(other.map((o) => [o.key, o.state]), [["c-shows", "offer"]]);
  // The set stays attached after a new try that is not yet again; but a met item is not in the list.
  const later = mp.outsideOffers({ skill: EXAMPLE, tries: [...tries, tryOf(EXAMPLE, ["shows"])], sets: [{ id: 7, pointKey: "c-shows", status: "ready" }] });
  assert.deepStrictEqual(later.map((o) => o.state), ["ready"]);
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries: [...tries, tryOf(EXAMPLE, [])], sets: [{ id: 7, pointKey: "c-shows", status: "ready" }] }), []);
  // A set exists although the item is not stuck by the rules (a rule change, or an older run): it still shows.
  const once = mp.outsideOffers({ skill: EXAMPLE, tries: [tryOf(EXAMPLE, ["shows"])], sets: [{ id: 7, pointKey: "c-shows", status: "started" }] });
  assert.deepStrictEqual(once.map((o) => o.state), ["carry_on"]);
});

test("the newest set of a point counts when there are several", () => {
  const tries = [tryOf(EXAMPLE, ["shows"]), tryOf(EXAMPLE, ["shows"])];
  const sets = [{ id: 5, pointKey: "c-shows", status: "ended" }, { id: 9, pointKey: "c-shows", status: "ready" }, { id: 6, pointKey: "c-shows", status: "started" }];
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries, sets }).map((o) => [o.state, o.setId]), [["ready", 9]]);
});

test("a skill with no idea item never gets an offer (a skill of language items only)", () => {
  const passive = skillOf(B2, "b2-passive"); // language items only
  const tries = [tryOf(passive, ["passive", "fits"]), tryOf(passive, ["passive", "fits"])];
  assert.deepStrictEqual(mp.outsideOffers({ skill: passive, tries, hintRungs: { passive: 4 } }), []);
});

test("the six moves added later are offered the same way, on both ladders", () => {
  const offerOf = (skill, itemId) => mp.outsideOffers({ skill, tries: [tryOf(skill, [itemId]), tryOf(skill, [itemId])] });
  const joined = skillOf(B2, "b2-joined-ideas"); // `because`
  assert.deepStrictEqual(offerOf(joined, "two-ideas").map((o) => [o.key, o.move, o.title, o.state]), [["c-two-ideas", "because", "Give a real reason", "offer"]]);
  const otherView = skillOf(B2, "b2-other-view"); // other_side (other-view, answer)
  assert.deepStrictEqual(offerOf(otherView, "answer").map((o) => [o.move, o.title]), [["other_side", "Answer the other side"]]);
  const pros = skillOf(B2, "b2-pros-cons"); // weigh (judgement)
  assert.deepStrictEqual(offerOf(pros, "judgement").map((o) => [o.move, o.title]), [["weigh", "Say which matters more"]]);
  const argue = skillOf(B2, "b2-argue-opinion"); // what_follows (close)
  assert.deepStrictEqual(offerOf(argue, "close").map((o) => [o.move, o.title]), [["what_follows", "End with what follows"]]);
  const solution = skillOf(C1, "c1-problem-solution"); // point, because, limit (evaluation)
  assert.deepStrictEqual(offerOf(solution, "evaluation").map((o) => [o.move, o.title]), [["limit", "Say when it is not true"]]);
  assert.deepStrictEqual(mp.outsideOffers({ skill: solution, tries: [tryOf(solution, ["problem", "cause"])], hintRungs: { problem: 2, cause: 2 } }).map((o) => o.move), ["point", "because"], "hint 2 on two items offers both, in the skill's order");
  const hedging = skillOf(C1, "c1-hedging"); // point (claim)
  assert.deepStrictEqual(offerOf(hedging, "claim").map((o) => o.move), ["point"]);
});

test("the C1 skills outside the pilot get the offer too", () => {
  const nounPhrase = skillOf(C1, "c1-noun-phrase"); // says-something (so_what)
  const tries = [tryOf(nounPhrase, ["says-something"]), tryOf(nounPhrase, ["says-something"])];
  const offers = mp.outsideOffers({ skill: nounPhrase, tries });
  assert.deepStrictEqual(offers.map((o) => [o.key, o.move, o.state]), [["c-says-something", "so_what", "offer"]]);
  const summary = skillOf(C1, "c1-summary-nouns"); // moves-forward (chain)
  assert.deepStrictEqual(keys(mp.outsideOffers({ skill: summary, tries: [tryOf(summary, ["moves-forward"])], hintRungs: { "moves-forward": 2 } })), ["c-moves-forward"]);
});

test("no tries and a try without verdicts give no offer", () => {
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries: [] }), []);
  assert.deepStrictEqual(mp.outsideOffers({ skill: EXAMPLE, tries: [tryOf(EXAMPLE, [], false), tryOf(EXAMPLE, [], false)] }), []);
});

// ---- The first item of a move, per level ----

test("the item a practice is about when nothing has stopped me yet is on the learner's own ladder", () => {
  assert.deepStrictEqual(mp.itemForMove(B2, [], "so_what"), { skillId: "b2-example", itemId: "shows" });
  assert.deepStrictEqual(mp.itemForMove(B2, [], "picture"), { skillId: "b2-example", itemId: "specific-example" });
  assert.deepStrictEqual(mp.itemForMove(B2, [], "chain"), { skillId: "b2-cause-result", itemId: "cause-result" });
  assert.deepStrictEqual(mp.itemForMove(C1, [], "so_what"), { skillId: "c1-example-comment", itemId: "comment" });
  for (const curriculum of [B2, C1]) {
    for (const move of mp.movesFor(curriculum)) {
      const found = mp.itemForMove(curriculum, [], move);
      const item = skillOf(curriculum, found.skillId).checklist.find((i) => i.id === found.itemId);
      assert.strictEqual(item.move, move, curriculum.level + " " + move + ": the default item trains the move");
    }
  }
  assert.deepStrictEqual(mp.itemForMove(C1, [], "limit"), { skillId: "c1-problem-solution", itemId: "evaluation" });
  assert.deepStrictEqual(mp.itemForMove(C1, [], "other_side"), { skillId: "c1-counterargument", itemId: "rebuttal" });
  assert.deepStrictEqual(mp.itemForMove(B2, [], "other_side"), { skillId: "b2-other-view", itemId: "answer" });
  assert.strictEqual(mp.itemForMove(B2, [], "limit"), null, "B2 has no limit item, so no default item");
  // The item that stopped most of my tries wins over the default, on either ladder.
  const tries = [tryOf(IF_RESULT, ["exact-result"]), tryOf(IF_RESULT, ["exact-result"])];
  assert.deepStrictEqual(mp.itemForMove(B2, tries, "chain"), { skillId: "b2-if-result", itemId: "exact-result" });
});
