// The band guide in the Free write prompt (band-guide.js): every band it names is a real band,
// every sample is marked with a real band, and the prompt carries the whole guide.
const test = require("node:test");
const assert = require("node:assert");
const { BAND_GUIDE, BAND_DESCRIPTIONS, SAMPLES } = require("../band-guide");
const { SYSTEM_PROMPT } = require("../prompt");
const { BANDS } = require("../config");
const { countWords } = require("../analyze");

test("every described band is a real band or a whole level", () => {
  for (const [band] of BAND_DESCRIPTIONS) {
    const ok = BANDS.includes(band) || /^(A1 and A2|C2) \(all strengths\)$/.test(band);
    assert.ok(ok, band);
  }
});

test("the B1 to C1 bands each have their own line", () => {
  const named = BAND_DESCRIPTIONS.map(([band]) => band);
  for (const level of ["B1", "B2", "C1"]) {
    for (const strength of ["low", "solid", "high"]) assert.ok(named.includes(strength + " " + level), strength + " " + level);
  }
});

test("the samples are marked with real bands, in order, with a reason", () => {
  assert.deepStrictEqual(SAMPLES.map((s) => s.band), ["low B2", "solid B2", "high B2", "low C1"]);
  for (const sample of SAMPLES) {
    assert.ok(BANDS.includes(sample.band));
    assert.ok(sample.why.length > 40, sample.band);
    const words = countWords(sample.text);
    assert.ok(words >= 120 && words <= 220, sample.band + ": " + words + " words");
  }
});

test("each quoted slip in a sample's reason is really in its text", () => {
  for (const sample of SAMPLES) {
    for (const [, quote] of sample.why.matchAll(/'([^']+)'/g)) {
      if (quote.includes("...")) continue; // a pattern like 'What ... is', not a quote
      assert.ok(sample.text.includes(quote), sample.band + ": " + quote);
    }
  }
});

test("the Free write prompt carries the band guide", () => {
  assert.ok(SYSTEM_PROMPT.includes(BAND_GUIDE));
  for (const sample of SAMPLES) assert.ok(SYSTEM_PROMPT.includes('<sample band="' + sample.band + '">'));
});
