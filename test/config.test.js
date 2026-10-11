// Every model name the code imports must really be exported, or the AI gets an empty model name.
const { test } = require("node:test");
const assert = require("node:assert");
const config = require("../config");

test("every model name is exported and has a price", () => {
  for (const name of ["MODEL", "HINT_MODEL", "TOPIC_MODEL", "TASK_MODEL"]) {
    assert.strictEqual(typeof config[name], "string", name + " is missing from config.js exports");
    assert.ok(config.PRICES[config[name]], name + " has no price in PRICES");
  }
});
