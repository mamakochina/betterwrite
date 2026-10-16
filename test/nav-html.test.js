// Every page with a nav has the same header, copied as plain HTML (no script builds it).
// Only aria-current may differ. setup.html and placement.html keep a plain top bar.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const PAGES = ["index", "warmup", "write", "learn", "words", "ledger", "progress", "settings", "fix", "level", "problems"];

function headerOf(name) {
  const html = fs.readFileSync(path.join(__dirname, "..", "public", name + ".html"), "utf8");
  const match = html.match(/<header class="site-header sidebar">[\s\S]*?<\/header>/);
  assert.ok(match, name + ".html has the sidebar header");
  return match[0].split("\r\n").join("\n").replace(/ aria-current="page"/g, "");
}

test("the 11 nav pages share one header (apart from aria-current)", () => {
  const first = headerOf(PAGES[0]);
  for (const name of PAGES) assert.strictEqual(headerOf(name), first, name + ".html header differs");
});

test("each page marks at most one nav item as current (fix, level and problems mark none)", () => {
  for (const name of PAGES) {
    const html = fs.readFileSync(path.join(__dirname, "..", "public", name + ".html"), "utf8");
    const header = html.match(/<header class="site-header sidebar">[\s\S]*?<\/header>/)[0];
    assert.ok((header.match(/aria-current="page"/g) || []).length <= 1, name + ".html");
  }
});

test("the header has the two group labels and no old nav-gap", () => {
  const header = headerOf("index");
  assert.ok(header.includes('<span class="nav-group">Practise</span>'));
  assert.ok(header.includes('<span class="nav-group">Review</span>'));
  assert.ok(!header.includes("nav-gap"));
});
