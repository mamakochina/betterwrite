// Settings for the browser tests (npm run test:e2e).
// It starts its own copy of the server on port 3100 with an empty in-memory
// database and NO API key, so these tests can never touch your real data or
// call the real AI.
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
  use: { baseURL: "http://localhost:3100", channel: BROWSER },
  // The phone tab bar is fixed to the screen; screenshot tests pin it to the page so the
  // pictures do not move by a pixel from run to run (see e2e/screenshot.css).
  expect: { toHaveScreenshot: { stylePath: "./e2e/screenshot.css" } },
  projects: [
    { name: "phone", use: { viewport: SIZES.phone } },
    { name: "desktop", use: { viewport: SIZES.desktop } },
  ],
  webServer: {
    command: "node server.js",
    url: "http://localhost:3100",
    reuseExistingServer: false,
    env: { PORT: "3100", BETTERWRITE_DB: ":memory:", ANTHROPIC_API_KEY: "" },
  },
});
