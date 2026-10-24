// Tests for clerk-accounts.js: each Clerk account opens one profile. PROFILE_EMAILS carries my data and my
// friends' data over; anyone else gets a new, empty profile. In-memory database; Clerk's server is faked
// (getAccount), so no network and no real account.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const { parseProfileEmails, profileFor, emailOfProfile } = require("../clerk-accounts");
const { createPerson, getPerson, createAccountPerson } = require("../people");

const sara = createPerson("Sara"); // a friend's old profile, made with the profile switcher
const LIST = parseProfileEmails("me@example.com=AYB, sara@example.com=sara");
const account = (email, name) => async () => ({ email, name });

test("the list is read from pairs split by commas, semicolons or new lines; capitals in an email do not matter", () => {
  const list = parseProfileEmails(" Me@Example.com = AYB ;sara@example.com=Sara\nbroken, nobody=X, =Y, a@b.c= ");
  assert.deepStrictEqual([...list], [["me@example.com", "AYB"], ["sara@example.com", "Sara"]]);
  assert.strictEqual(parseProfileEmails(undefined).size, 0);
});

test("my account opens AYB (user 1) through the list, and the menu knows my email", async () => {
  assert.strictEqual(await profileFor("user_me", account("me@example.com", "Ayoub"), LIST), 1);
  assert.strictEqual(emailOfProfile(1), "me@example.com");
});

test("a friend's account opens their old profile (the name in the list ignores capitals)", async () => {
  assert.strictEqual(await profileFor("user_sara", account("sara@example.com", "Sara"), LIST), sara.id);
});

test("an account that is not on the list gets a new profile named after the person, and keeps it", async () => {
  let asked = 0;
  const get = async () => {
    asked += 1;
    return { email: "lina@example.com", name: "Lina" };
  };
  const id = await profileFor("user_lina", get, LIST);
  assert.strictEqual(getPerson(id).name, "Lina");
  assert.strictEqual(await profileFor("user_lina", get, LIST), id);
  assert.strictEqual(asked, 1, "Clerk's server is asked only on the first visit");
});

test("several requests on a first visit make one profile, not one per request", async () => {
  const get = async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { email: null, name: "Twin" };
  };
  const ids = await Promise.all([profileFor("user_twin", get, LIST), profileFor("user_twin", get, LIST), profileFor("user_twin", get, LIST)]);
  assert.strictEqual(new Set(ids).size, 1);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM users WHERE name LIKE 'Twin%'").get().n, 1);
});

test("an email Clerk has not checked never opens a listed profile", async () => {
  const id = await profileFor("user_unchecked", account(null, "Ayoub"), LIST);
  assert.notStrictEqual(id, 1);
  assert.notStrictEqual(id, sara.id);
});

test("a listed profile that already has an account is not given to a second account", async () => {
  // The list names AYB for this email too, but my account already has AYB.
  const list = parseProfileEmails("me@example.com=AYB, other@example.com=AYB");
  const id = await profileFor("user_other", account("other@example.com", "Other"), list);
  assert.notStrictEqual(id, 1);
  assert.strictEqual(await profileFor("user_me", account("me@example.com", "Ayoub"), list), 1);
});

test("the list wins: an account that opened a new profile moves to its listed profile once the list names it", async () => {
  const old = createPerson("Omar");
  const first = await profileFor("user_omar", account("omar@example.com", "Omar"), LIST); // not on the list yet
  assert.notStrictEqual(first, old.id);
  const fixed = parseProfileEmails("omar@example.com=Omar");
  assert.strictEqual(await profileFor("user_omar", account("omar@example.com", "Omar"), fixed), old.id);
  assert.strictEqual(await profileFor("user_omar", account("omar@example.com", "Omar"), fixed), old.id);
});

test("a listed profile name that does not exist gives a new profile instead", async () => {
  const id = await profileFor("user_typo", account("typo@example.com", "Typo"), parseProfileEmails("typo@example.com=Nobody"));
  assert.strictEqual(getPerson(id).name, "Typo");
});

test("a new account's profile name is never Guest, never empty and never taken", () => {
  assert.strictEqual(createAccountPerson("Guest").name, "Learner");
  assert.strictEqual(createAccountPerson("").name, "Learner 2");
  assert.strictEqual(createAccountPerson("  sara  ").name, "sara 2");
  assert.ok(createAccountPerson("A".repeat(60)).name.length <= 30);
});
