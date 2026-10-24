// Settings for the browser tests (npm run test:e2e).
// It starts its own copies of the server with an empty in-memory database,
// NO API key and BETTERWRITE_FAKE_AI=1 (the AI client has no way to the internet),
// so these tests can never touch your real data or call the real AI.
// Port 3100 is the normal test server. Port 3101 has a monthly budget of $0, so the
// "budget is used" message can be tested without spending anything (e2e/budget.spec.js).
// Both leave out the day's to-do on Today (BETTERWRITE_TODO=off): on a shared server its list would change with the
// order the tests run in. e2e/todo.spec.js gives the page fixed lists instead.
const { defineConfig } = require("@playwright/test");

// Uses Microsoft Edge, which Windows already has, so nothing extra to download.
// Change to "chrome", or remove the line after running "npx playwright install chromium".
const BROWSER = "msedge";

const SIZES = {
  phone: { width: 360, height: 740 },
  desktop: { width: 1280, height: 800 },
};

module.exports = defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e-output", // NOT test-results: that folder holds your essay results
  workers: 1, // the tests share one server and one database
  // Every test starts with the sounds turned off in Settings (moments.js), so a test never plays a sound by chance.
  // e2e/moments.spec.js starts with nothing saved to test the sounds themselves.
  use: {
    baseURL: "http://localhost:3100",
    channel: BROWSER,
    storageState: {
      cookies: [],
      origins: ["http://localhost:3100", "http://localhost:3101"].map((origin) => ({ origin, localStorage: [{ name: "bw-sound", value: "off" }] })),
    },
  },
  // The phone tab bar is fixed to the screen; screenshot tests pin it to the page so the
  // pictures do not move by a pixel from run to run (see e2e/screenshot.css).
  expect: { toHaveScreenshot: { stylePath: "./e2e/screenshot.css" } },
  projects: [
    { name: "phone", use: { viewport: SIZES.phone } },
    { name: "desktop", use: { viewport: SIZES.desktop } },
  ],
  webServer: [
    {
      command: "node server.js",
      url: "http://localhost:3100",
      reuseExistingServer: false,
      env: { PORT: "3100", BETTERWRITE_DB: ":memory:", ANTHROPIC_API_KEY: "", BETTERWRITE_FAKE_AI: "1", BETTERWRITE_TODO: "off" },
    },
    {
      command: "node server.js",
      url: "http://localhost:3101",
      reuseExistingServer: false,
      env: { PORT: "3101", BETTERWRITE_DB: ":memory:", ANTHROPIC_API_KEY: "", BETTERWRITE_FAKE_AI: "1", BETTERWRITE_BUDGET_USD: "0", BETTERWRITE_TODO: "off" },
    },
  ],
});
