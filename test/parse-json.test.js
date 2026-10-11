// Tests for parseJsonAnswer() in analyze.js: AI answers with or without a ```json fence.
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const { parseJsonAnswer } = require("../analyze");

test("plain JSON is read as it is", () => {
  assert.deepStrictEqual(parseJsonAnswer('{"word":"able"}'), { word: "able" });
});

test("JSON inside a ```json fence is read", () => {
  assert.deepStrictEqual(parseJsonAnswer('```json\n{"word":"able"}\n```'), { word: "able" });
});

test("JSON inside a plain ``` fence is read", () => {
  assert.deepStrictEqual(parseJsonAnswer('```\n{"word":"able"}\n```\n'), { word: "able" });
});

test("text that is not JSON still throws", () => {
  assert.throws(() => parseJsonAnswer("Here is a word: able"));
});
