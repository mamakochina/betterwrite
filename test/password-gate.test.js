const test = require("node:test");
const assert = require("node:assert");
const { isAllowed } = require("../password-gate");

function request(user, pass) {
  const token = Buffer.from(user + ":" + pass).toString("base64");
  return { headers: { authorization: "Basic " + token } };
}

test("no password set: everything is allowed", () => {
  assert.equal(isAllowed({ headers: {} }, ""), true);
  assert.equal(isAllowed({ headers: {} }, undefined), true);
});

test("password set: no header is refused", () => {
  assert.equal(isAllowed({ headers: {} }, "secret"), false);
});

test("password set: wrong password is refused, right one is allowed", () => {
  assert.equal(isAllowed(request("me", "nope"), "secret"), false);
  assert.equal(isAllowed(request("me", "secret"), "secret"), true);
  assert.equal(isAllowed(request("", "secret"), "secret"), true);
});

test("password set: a password that contains a colon works", () => {
  assert.equal(isAllowed(request("me", "a:b"), "a:b"), true);
});

test("password set: other kinds of header are refused", () => {
  assert.equal(isAllowed({ headers: { authorization: "Bearer secret" } }, "secret"), false);
});
