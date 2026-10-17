// Tests for people.js: the profiles (AYB, Guest, friends) and which one a request is for.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { listPeople, getPerson, createPerson, getOrCreateGuest, userIdFromCookie, runAs, currentUserId, GUEST_NAME, MAX_PEOPLE } = require("../people");

test("user 1 is called AYB", () => {
  assert.strictEqual(getPerson(1).name, "AYB");
  assert.strictEqual(listPeople()[0].id, 1);
});

test("createPerson trims the name and saves it", () => {
  const sam = createPerson("  Sam  ");
  assert.strictEqual(sam.name, "Sam");
  assert.ok(sam.id > 1);
  assert.strictEqual(getPerson(sam.id).name, "Sam");
});

test("createPerson refuses empty, long, duplicate and reserved names", () => {
  assert.throws(() => createPerson("   "), /name/i);
  assert.throws(() => createPerson("x".repeat(31)), /30/);
  createPerson("Lina");
  assert.throws(() => createPerson("lina"), /already/i);
  assert.throws(() => createPerson("ayb"), /already/i);
  assert.throws(() => createPerson("Guest"), /already|reserved/i);
});

test("createPerson stops at MAX_PEOPLE", () => {
  for (let i = listPeople().length; i < MAX_PEOPLE; i++) createPerson("Friend " + i);
  assert.throws(() => createPerson("One too many"), /most/i);
});

test("getOrCreateGuest gives the same guest every time", () => {
  const first = getOrCreateGuest();
  const second = getOrCreateGuest();
  assert.strictEqual(first.name, GUEST_NAME);
  assert.strictEqual(first.id, second.id);
  assert.strictEqual(first.isGuest, true);
  assert.strictEqual(getPerson(1).isGuest, false);
});

test("userIdFromCookie reads bw_profile and falls back to AYB", () => {
  const guest = getOrCreateGuest();
  assert.strictEqual(userIdFromCookie("theme=dark; bw_profile=" + guest.id), guest.id);
  assert.strictEqual(userIdFromCookie(undefined), 1);
  assert.strictEqual(userIdFromCookie(""), 1);
  assert.strictEqual(userIdFromCookie("bw_profile=99999"), 1);
  assert.strictEqual(userIdFromCookie("bw_profile=abc"), 1);
  assert.strictEqual(userIdFromCookie("bw_profile=-3"), 1);
});

test("currentUserId is 1 outside a request and the request's user inside runAs", async () => {
  assert.strictEqual(currentUserId(), 1);
  const seen = await runAs(7, async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return currentUserId();
  });
  assert.strictEqual(seen, 7);
  assert.strictEqual(currentUserId(), 1);
});
