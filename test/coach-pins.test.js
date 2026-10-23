// What a C1 learner sees and sends on the two pilot skills (c1-cause-chain, c1-example-comment) must stay
// byte for byte as it was before Think first and Fix it together were made level-aware (COACH-SPREAD, slice 0):
// - the Think first prompt and schema (think-check.js),
// - every request the coach sends to the small model, and every line it answers, over a scripted tour of
//   all its steps (start, answers, the "I don't know" ladder, directions, the shown answer, "I don't
//   understand", a language point, the small slips, the full check),
// - the page texts that name the level: the string literals with "C1" in public/coach.js and
//   public/think-first.js (the pages swap "C1" for "B2" through levelName(), which leaves C1 alone).
// test/fixtures/c1-coach-pins.json holds all of it as it was. To make the fixture again on purpose (a prompt
// or a line was changed for C1):
//   WRITE_PROMPT_FIXTURE=1 node --test test/coach-pins.test.js
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { FRAMES, FRAME_LEADS, RUNG_NAMES } = require("../coach");
const { thinkSystem, thinkSchema } = require("../think-check");

const FIXTURE = path.join(__dirname, "fixtures", "c1-coach-pins.json");
const ROOT = path.join(__dirname, "..");
const { tour, COMMENT, CHAIN, C1_READER } = require("./helpers/coach-tour");

// The string literals that name the level on the two pages (comments and the level code "C1" itself are left out).
function levelLiterals(file) {
  const source = fs.readFileSync(path.join(ROOT, "public", file), "utf8").replace(/\/\/.*$/gm, "");
  return [...source.matchAll(/"((?:[^"\\\n]|\\.)*\bC1\b(?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1]).filter((text) => text !== "C1");
}

async function makeAll() {
  return {
    thinkSystem: Object.fromEntries([CHAIN, COMMENT].map((skill) => [skill.id, thinkSystem(skill, C1_READER)])),
    thinkSchema: Object.fromEntries([CHAIN, COMMENT].map((skill) => [skill.id, thinkSchema(skill)])),
    tables: { FRAMES, FRAME_LEADS, RUNG_NAMES },
    coach: await tour(),
    pageLiterals: { "coach.js": levelLiterals("coach.js"), "think-first.js": levelLiterals("think-first.js") },
  };
}

test("what a C1 learner sees and sends on the two pilot skills is byte for byte as it was", async () => {
  const now = JSON.parse(JSON.stringify(await makeAll()));
  if (process.env.WRITE_PROMPT_FIXTURE) {
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, JSON.stringify(now, null, 1) + "\n");
    return;
  }
  const before = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  for (const id of Object.keys(before.thinkSystem)) assert.strictEqual(now.thinkSystem[id], before.thinkSystem[id], "the Think first prompt of " + id + " changed for a C1 learner");
  assert.deepStrictEqual(now.thinkSchema, before.thinkSchema);
  assert.deepStrictEqual(now.tables, before.tables);
  assert.deepStrictEqual(now.pageLiterals, before.pageLiterals);
  assert.strictEqual(now.coach.requests.length, before.coach.requests.length, "the coach sends the same requests");
  now.coach.requests.forEach((request, i) => {
    const old = before.coach.requests[i];
    assert.strictEqual(request.purpose, old.purpose);
    assert.strictEqual(request.system, old.system, "request " + i + " (" + old.purpose + "): the system prompt changed for a C1 learner");
    assert.strictEqual(request.user, old.user, "request " + i + " (" + old.purpose + "): the message changed for a C1 learner");
    assert.deepStrictEqual(request.schema, old.schema);
    assert.strictEqual(request.model, old.model);
  });
  assert.deepStrictEqual(now.coach.runs, before.coach.runs, "the lines the coach shows a C1 learner changed");
});

test("the page helper leaves the C1 texts alone and names B2 for a B2 learner", () => {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "public", "level-name.js"), "utf8") + "\nthis.levelName = levelName;", sandbox);
  for (const text of ["Show me a C1 version", "Show me a C1 version (closes this task)", "Meets C1"]) {
    assert.strictEqual(sandbox.levelName(text, "C1"), text);
    assert.strictEqual(sandbox.levelName(text, undefined), text);
    assert.strictEqual(sandbox.levelName(text, "B2"), text.replace("C1", "B2"));
  }
});
