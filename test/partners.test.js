// Tests for "Goes with": the partner phrases of a Learn list word (word-bank.js). Run with: npm test
// The Learn lists (vocab/upgrades-<level>.json) may give each stronger word `partners`: whole phrases
// that hold it. These tests use small fixture lists, and check that a list without partners changes nothing.
const test = require("node:test");
const assert = require("node:assert");
const { partnerLookup, upgradeWithPartners, bankPage, MAX_PARTNERS } = require("../word-bank");
const { loadCurriculum } = require("../curriculum");

const LIST = [
  { id: "up-substantial", c1: "substantial", weak: ["big"], partners: ["a substantial increase", "a substantial amount"] },
  { id: "up-numerous", c1: "Numerous", weak: ["many"], partners: ["on numerous occasions", "numerous studies", "numerous reasons", "a fourth phrase"] },
  { id: "up-bare", c1: "considerable", weak: ["a lot of"] }, // no `partners` at all
  { id: "up-empty", c1: "notable", weak: ["big"], partners: [] },
  { id: "up-odd", c1: "pivotal", weak: ["key"], partners: ["a pivotal role", "", "   ", 7, null, "  a pivotal moment  "] },
  { id: "up-text", c1: "adjacent", weak: ["next to"], partners: "adjacent to the station" }, // not a list
];

// ---- partnerLookup ----

test("partnerLookup: gives the partner phrases of a list word, matched the way the word bank matches phrases", () => {
  const partnersOf = partnerLookup(LIST);
  assert.deepStrictEqual(partnersOf("substantial"), ["a substantial increase", "a substantial amount"]);
  assert.deepStrictEqual(partnersOf("Substantial"), ["a substantial increase", "a substantial amount"], "capitals do not matter");
  assert.deepStrictEqual(partnersOf("  substantial "), ["a substantial increase", "a substantial amount"], "spaces do not matter");
  assert.deepStrictEqual(partnersOf("numerous").slice(0, 1), ["on numerous occasions"], "the list's own capitals do not matter either");
});

test("partnerLookup: a word without partners, an unknown word or a bad value gives an empty list", () => {
  const partnersOf = partnerLookup(LIST);
  assert.deepStrictEqual(partnersOf("considerable"), [], "no `partners`");
  assert.deepStrictEqual(partnersOf("notable"), [], "an empty `partners`");
  assert.deepStrictEqual(partnersOf("adjacent"), [], "`partners` that is not a list");
  assert.deepStrictEqual(partnersOf("a word the list does not have"), []);
  for (const bad of [undefined, null, 5, {}, ["substantial"]]) assert.deepStrictEqual(partnersOf(bad), [], String(bad));
});

test("partnerLookup: at most 3 phrases, empty and odd values dropped, phrases trimmed", () => {
  const partnersOf = partnerLookup(LIST);
  assert.strictEqual(MAX_PARTNERS, 3);
  assert.deepStrictEqual(partnersOf("numerous"), ["on numerous occasions", "numerous studies", "numerous reasons"]);
  assert.deepStrictEqual(partnersOf("pivotal"), ["a pivotal role", "a pivotal moment"]);
});

test("partnerLookup: gives a copy, so a caller cannot change the list", () => {
  const partnersOf = partnerLookup(LIST);
  partnersOf("substantial").push("changed");
  partnersOf("substantial")[0] = "changed";
  assert.deepStrictEqual(partnersOf("substantial"), ["a substantial increase", "a substantial amount"]);
  assert.deepStrictEqual(LIST[0].partners, ["a substantial increase", "a substantial amount"]);
});

test("partnerLookup: a missing or odd list is a lookup that finds nothing", () => {
  for (const list of [undefined, null, {}, "list", [null, 5, {}, { c1: 5, partners: ["x"] }, { c1: "word" }]]) {
    assert.deepStrictEqual(partnerLookup(list)("word"), [], JSON.stringify(list));
  }
});

// ---- upgradeWithPartners ----

test("upgradeWithPartners: adds the partners of the stronger word, and leaves the rest exactly as it is", () => {
  const partnersOf = partnerLookup(LIST);
  const upgrade = { from: "big", to: "substantial", meaning: "large in size, amount or importance" };
  const withPartners = upgradeWithPartners(upgrade, partnersOf);
  assert.deepStrictEqual(withPartners, { ...upgrade, partners: ["a substantial increase", "a substantial amount"] });
  assert.ok(!("partners" in upgrade), "the upgrade that came in is not changed");

  // No partners for this word (or it is not a list word): the very same object comes back.
  const bare = { from: "a lot of", to: "considerable", meaning: "large" };
  assert.strictEqual(upgradeWithPartners(bare, partnersOf), bare);
  const unknown = { from: "good", to: "a word the list does not have", meaning: "x" };
  assert.strictEqual(upgradeWithPartners(unknown, partnersOf), unknown);
});

test("upgradeWithPartners: an odd upgrade is returned as it is", () => {
  const partnersOf = partnerLookup(LIST);
  assert.strictEqual(upgradeWithPartners(null, partnersOf), null);
  assert.strictEqual(upgradeWithPartners("substantial", partnersOf), "substantial");
  const noTo = { from: "big", meaning: "x" };
  assert.strictEqual(upgradeWithPartners(noTo, partnersOf), noTo);
});

// ---- bankPage ----

const row = (id, phrase, extra = {}) => ({ id, phrase, meaning: "m", example: "", source: "core", savedAt: "2026-10-01T10:00:00Z", uses: [], ...extra });

test("bankPage: `partners` for a Learn list word, whatever its source, and for nothing else", () => {
  const curriculum = { skills: [] };
  const coreWords = { groups: [], items: [] };
  const bank = [
    row(1, "substantial", { source: "learn", upgradeFrom: "big" }), // a word saved from Learn
    row(2, "Numerous", { source: "upgrade", upgradeFrom: "many" }), // a word upgrade from a check
    row(3, "considerable", { source: "upgrade", upgradeFrom: "a lot of" }), // a list word that has no partners
    row(4, "tend to", { source: "core" }), // not a list word
  ];
  const page = bankPage(bank, curriculum, coreWords, () => null, partnerLookup(LIST));
  const byId = (id) => page.mine.find((e) => e.id === id);
  assert.deepStrictEqual(byId(1).partners, ["a substantial increase", "a substantial amount"]);
  assert.deepStrictEqual(byId(2).partners, ["on numerous occasions", "numerous studies", "numerous reasons"]);
  assert.ok(!("partners" in byId(3)), "no partners: the key is not there at all");
  assert.ok(!("partners" in byId(4)));
});

test("bankPage: without a partner lookup (or with a list that has no partners) the page is as it was", () => {
  const curriculum = { skills: [] };
  const coreWords = { groups: [], items: [] };
  const bank = [row(1, "substantial", { source: "learn", upgradeFrom: "big" }), row(2, "tend to")];
  const plain = bankPage(bank, curriculum, coreWords);
  assert.ok(plain.mine.every((e) => !("partners" in e)));
  const noPartners = bankPage(bank, curriculum, coreWords, () => null, partnerLookup([{ id: "up-substantial", c1: "substantial", weak: ["big"] }]));
  assert.deepStrictEqual(noPartners, plain);
});

// ---- The real lists ----

for (const level of ["C1", "B2"]) {
  test("the real " + level + " Learn list works with the lookup (partners, where it has them, are at most 3 phrases)", () => {
    const { upgradeWords } = loadCurriculum(undefined, level);
    const partnersOf = partnerLookup(upgradeWords.items);
    for (const item of upgradeWords.items) {
      const found = partnersOf(item.c1);
      assert.ok(Array.isArray(found) && found.length <= MAX_PARTNERS, item.c1);
      assert.ok(found.every((p) => typeof p === "string" && p.trim() === p && p !== ""), item.c1);
      if (!Array.isArray(item.partners)) assert.deepStrictEqual(found, [], item.c1 + " has no partners yet");
    }
    // Partners given to a real item are found by its stronger word, with the item's real shape.
    const first = { ...upgradeWords.items[0], partners: ["one partner phrase", "another partner phrase"] };
    assert.deepStrictEqual(partnerLookup([first, ...upgradeWords.items.slice(1)])(first.c1), ["one partner phrase", "another partner phrase"]);
  });
}
