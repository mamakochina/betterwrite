// Google Analytics settings (analytics.js): the landing page only gets an ID that looks like a GA4 Measurement ID.
const test = require("node:test");
const assert = require("node:assert");
const analytics = require("../analytics");

test("a GA4 Measurement ID is passed to the landing page", () => {
  assert.deepStrictEqual(analytics.publicConfig({ GA_MEASUREMENT_ID: "G-4BBD21G6FE" }), { id: "G-4BBD21G6FE" });
  assert.deepStrictEqual(analytics.publicConfig({ GA_MEASUREMENT_ID: "  G-4BBD21G6FE " }), { id: "G-4BBD21G6FE" });
});

test("no ID, or something that is not an ID, means analytics is off", () => {
  for (const value of [undefined, "", "UA-12345-1", "g-4bbd21g6fe", "G-4BBD21G6FE\"><script>", "G-"]) {
    assert.deepStrictEqual(analytics.publicConfig({ GA_MEASUREMENT_ID: value }), { id: "" }, String(value));
  }
});
