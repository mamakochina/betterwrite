// TEMPORARY (not committed): the normal test config on ports 3110 and 3111, because another session may hold 3100 and 3101.
const base = require("./playwright.config.js");

module.exports = {
  ...base,
  use: { ...base.use, baseURL: "http://localhost:3110" },
  webServer: [
    { ...base.webServer[0], url: "http://localhost:3110", env: { ...base.webServer[0].env, PORT: "3110" } },
    { ...base.webServer[1], url: "http://localhost:3111", env: { ...base.webServer[1].env, PORT: "3111" } },
  ],
};
