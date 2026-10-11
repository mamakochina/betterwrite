# QA notes (2026-10-11)

## Results
- `npm test`: 145 unit tests pass, exit 0.
- `npm run test:e2e`: 94 browser tests pass (Edge, at 360px phone and 1280px desktop), exit 0.
  The browser tests use their own server on port 3100 with an empty in-memory database and no API key, so they never touch your data or the real AI.

## Fixed
- Friendly messages for: missing API key, no connection to the AI, other AI failures, a reply that is not JSON, a failed ledger load, a bad import file.
- Long text wraps (no sideways scroll). Buttons are full width on phones.
- `npm test` now uses `node --test test/*.test.js` (the plain `test/` form fails on this Node).

## Still not working or not covered
- Real AI calls are never tested (by design, tests use fakes). The friendly messages for "key rejected" and "rate limited" are written but not exercised by a browser test.
- Browser tests need Microsoft Edge (set in `playwright.config.js`).
- Playwright output goes to `e2e-output/`, NOT `test-results/` (that folder holds your essay results; Playwright wiped it once and it was restored from git). Do not change `outputDir` back.
- The ledger tests fake `/api/ledger`, because all browser tests share one database.
- Several sessions edited this folder at the same time, so runs were occasionally unstable while another session was mid-edit. Re-run both commands after merging everything.
