// Tests for Clerk sign-in (clerk-auth.js) on the real server: in-memory database, and a FAKE Clerk, so no network
// and no real account. The fake decides who is signed in from the request's "Authorization: Bearer <clerk user id>"
// header (a real browser sends Clerk's sign-in pass there or in a cookie; clerk-load.js handles that part).
process.env.BETTERWRITE_DB = ":memory:";

const test = require("node:test");
const assert = require("node:assert");
const db = require("../db");
const clerkAuth = require("../clerk-auth");
const { server } = require("../server");

const FRONTEND_API = "happy-cat-12.clerk.accounts.dev";
const PUBLIC_KEY = "pk_test_" + Buffer.from(FRONTEND_API + "$").toString("base64");
const ENV = { CLERK_PUBLISHABLE_KEY: PUBLIC_KEY, CLERK_SECRET_KEY: "sk_test_not_a_real_key", PORT: "3000", APP_ORIGIN: "https://betterwrite.fly.dev" };

const USERS = {
  user_me: clerkUser("user_me", "Ayoub", "Me@Example.com"),
  user_stranger: clerkUser("user_stranger", "Lina", "lina@example.com"),
};
function clerkUser(id, firstName, email) {
  return { id, firstName, primaryEmailAddressId: "e1", emailAddresses: [{ id: "e1", emailAddress: email, verification: { status: "verified" } }] };
}

const seen = []; // what the fake Clerk was asked
function fakeClerk({ fail = false } = {}) {
  return {
    async authenticateRequest(request, options) {
      seen.push({ url: request.url, authorizedParties: options.authorizedParties });
      if (fail) throw new Error("Clerk is not answering");
      const headers = new Headers();
      if (new URL(request.url).pathname === "/write.html" && request.headers.get("x-test-handshake")) {
        headers.set("location", "https://" + FRONTEND_API + "/v1/client/handshake?redirect_url=back");
        return { status: "handshake", headers, toAuth: () => ({ userId: null }) };
      }
      const pass = request.headers.get("authorization") || "";
      if (pass.startsWith("Bearer user_")) return { status: "signed-in", headers, toAuth: () => ({ userId: pass.slice(7) }) };
      return { status: "signed-out", headers, toAuth: () => ({ userId: null }) };
    },
    users: { getUser: async (id) => USERS[id] },
  };
}

let baseUrl;
test.before(async () => {
  process.env.PROFILE_EMAILS = "me@example.com=AYB";
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = "http://localhost:" + server.address().port;
});
test.after(() => {
  clerkAuth.configure(); // back to the real .env settings (no keys in the tests)
  delete process.env.PROFILE_EMAILS;
  server.close();
});
test.beforeEach(() => clerkAuth.configure({ env: ENV, clerkClient: fakeClerk() }));

async function get(path, who, headers = {}) {
  const response = await fetch(baseUrl + path, { redirect: "manual", headers: { ...(who ? { Authorization: "Bearer " + who } : {}), ...headers } });
  return { status: response.status, headers: response.headers, text: await response.text() };
}

test("the public key gives the address of Clerk's sign-in box; anything else gives nothing", () => {
  assert.strictEqual(clerkAuth.frontendApiOf(PUBLIC_KEY), FRONTEND_API);
  assert.strictEqual(clerkAuth.frontendApiOf("pk_live_" + Buffer.from("clerk.example.com$").toString("base64")), "clerk.example.com");
  assert.strictEqual(clerkAuth.frontendApiOf("sk_test_abc"), "");
  assert.strictEqual(clerkAuth.frontendApiOf("pk_test_" + Buffer.from("no dollar").toString("base64")), "");
  assert.strictEqual(clerkAuth.frontendApiOf(undefined), "");
});

test("sign-in is on only with both keys", () => {
  assert.strictEqual(clerkAuth.readSettings(ENV).on, true);
  assert.strictEqual(clerkAuth.readSettings({ ...ENV, CLERK_SECRET_KEY: "" }).on, false);
  assert.strictEqual(clerkAuth.readSettings({ CLERK_SECRET_KEY: "sk", VITE_CLERK_PUBLISHABLE_KEY: PUBLIC_KEY }).on, true, "the Vite name works too");
});

test("/api/auth/config gives the pages the public key and never the secret one", async () => {
  const on = await get("/api/auth/config");
  assert.deepStrictEqual(JSON.parse(on.text), { on: true, publishableKey: PUBLIC_KEY, frontendApi: FRONTEND_API });
  assert.ok(!on.text.includes("sk_"));
  clerkAuth.configure({ env: {} });
  assert.deepStrictEqual(JSON.parse((await get("/api/auth/config")).text), { on: false });
});

test("signed out: '/' is the landing page, other pages go back to '/', /api/ calls say signed out, files stay open", async () => {
  const home = await get("/");
  assert.strictEqual(home.status, 200);
  assert.match(home.text, /Write English at <span class="lp-hl">your next level,<\/span>/);
  assert.match((await get("/welcome.html")).text, /Write English at <span class="lp-hl">your next level,<\/span>/);
  for (const page of ["/index.html", "/write.html", "/settings.html", "/today", "/index%2Ehtml"]) {
    const answer = await get(page);
    assert.strictEqual(answer.status, 302, page);
    assert.strictEqual(answer.headers.get("location"), "/", page);
  }
  const api = await get("/api/today");
  assert.strictEqual(api.status, 401);
  assert.strictEqual(api.headers.get("x-auth"), "signed-out");
  assert.deepStrictEqual(JSON.parse(api.text), { error: "Please sign in again.", signedOut: true });
  for (const file of ["/style.css", "/clerk-load.js", "/welcome.js", "/analytics.js", "/moments.js", "/logo.svg", "/fonts/literata.woff2"]) {
    assert.strictEqual((await get(file)).status, 200, file);
  }
});

test("the Contact us page is open to a visitor who is not signed in", async () => {
  const page = await get("/contact.html");
  assert.strictEqual(page.status, 200);
  assert.match(page.text, /Contact <span class="lp-hl">us<\/span>/);
  assert.ok(!page.text.includes("@"), "no email address in the page");
  assert.strictEqual((await get("/contact.js")).status, 200);
  const posted = await fetch(baseUrl + "/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "A message from a visitor." }) });
  assert.strictEqual(posted.status, 200, "the form works without signing in");
  assert.strictEqual((await get("/api/admin/messages")).status, 401, "reading the messages needs a sign-in");
});

test("the analytics ID is open to a visitor who is not signed in, and empty when none is set", async () => {
  const answer = await get("/api/analytics/config");
  assert.strictEqual(answer.status, 200);
  assert.deepStrictEqual(JSON.parse(answer.text), { id: "" });
});

test("a visit with no sign-in cookie (a first-time visitor or a search crawler) gets the landing page at once, without asking Clerk", async () => {
  seen.length = 0;
  const crawler = await get("/", null, {
    "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    Accept: "text/html,application/xhtml+xml",
    "Sec-Fetch-Dest": "document",
  });
  assert.strictEqual(crawler.status, 200);
  assert.match(crawler.text, /<title>BetterWrite: English Writing Coach for B2 and C1<\/title>/);
  assert.strictEqual(seen.length, 0, "Clerk was not asked, so no redirect to Clerk's own domain");
  // Clerk's own box leaves a dev-browser cookie on a visitor, and the app a profile cookie: still anonymous.
  seen.length = 0;
  assert.strictEqual((await get("/", null, { Cookie: "__clerk_db_jwt=dvb_x; bw_profile=1" })).status, 200);
  assert.strictEqual(seen.length, 0);
  // A sign-in cookie, a pass in a header, or a Clerk answer in the address goes through the normal check.
  for (const headers of [{ Cookie: "__client_uat_abc=1700000000" }, { Cookie: "__session=x" }, { Authorization: "Bearer user_me" }]) {
    seen.length = 0;
    await get("/", null, headers);
    assert.strictEqual(seen.length, 1, JSON.stringify(headers));
  }
  seen.length = 0;
  await get("/?__clerk_handshake=abc");
  assert.strictEqual(seen.length, 1);
});

test("search engines can read robots.txt and sitemap.xml, which point at the landing page", async () => {
  const robots = await get("/robots.txt");
  assert.strictEqual(robots.status, 200);
  assert.match(robots.headers.get("content-type"), /^text\/plain/);
  assert.match(robots.text, /Allow: \//);
  assert.match(robots.text, /Disallow: \/api\//);
  assert.match(robots.text, /Sitemap: https:\/\/betterwrite\.fly\.dev\/sitemap\.xml/);
  const sitemap = await get("/sitemap.xml");
  assert.strictEqual(sitemap.status, 200);
  assert.match(sitemap.headers.get("content-type"), /^application\/xml/);
  assert.match(sitemap.text, /<loc>https:\/\/betterwrite\.fly\.dev\/<\/loc>/);
});

test("a page whose sign-in Clerk must refresh follows Clerk's redirect (the handshake)", async () => {
  const answer = await get("/write.html", null, { "X-Test-Handshake": "1" });
  assert.strictEqual(answer.status, 307);
  assert.match(answer.headers.get("location"), /^https:\/\/happy-cat-12\.clerk\.accounts\.dev\/v1\/client\/handshake/);
});

test("Clerk only accepts sign-in passes made for the app's own addresses", async () => {
  seen.length = 0;
  await get("/api/today");
  assert.deepStrictEqual(seen[0].authorizedParties, ["https://betterwrite.fly.dev", "http://localhost:3000", "http://127.0.0.1:3000"]);
});

test("signed in: my account opens AYB, the pages get the profile cookie, and I only see my own profile", async () => {
  const page = await get("/", "user_me");
  assert.strictEqual(page.status, 200);
  assert.match(page.text, /BetterWrite: Today/);
  assert.match(page.headers.get("set-cookie"), /bw_profile=1;/);
  const profiles = JSON.parse((await get("/api/profiles", "user_me")).text);
  assert.strictEqual(profiles.current.name, "AYB");
  assert.deepStrictEqual(profiles.people.map((person) => person.name), ["AYB"]);
  assert.strictEqual(profiles.signedIn, true);
  assert.strictEqual(profiles.email, "me@example.com");
  assert.strictEqual(profiles.admin, true, "my account is the admin");
  assert.strictEqual((await get("/api/usage-report?days=7", "user_me")).status, 200, "the admin reads the problem log");
  assert.ok("monthUsd" in JSON.parse((await get("/api/costs", "user_me")).text), "the admin sees the cost in dollars");
  assert.strictEqual(JSON.parse((await get("/api/costs", "user_me")).text).dailyLimit, null, "my own checks have no daily limit");
});

test("a new account gets its own new profile, never sees other names, cannot switch, and has the daily limit", async () => {
  const profiles = JSON.parse((await get("/api/profiles", "user_stranger")).text);
  assert.strictEqual(profiles.current.name, "Lina");
  assert.notStrictEqual(profiles.current.id, 1);
  assert.deepStrictEqual(profiles.people.map((person) => person.name), ["Lina"]);
  assert.strictEqual(profiles.admin, false, "another account is not the admin");
  assert.strictEqual((await get("/api/usage-report?days=7", "user_stranger")).status, 403, "no problem log for another account");
  assert.ok(!("monthUsd" in JSON.parse((await get("/api/costs", "user_stranger")).text)), "no dollars for another account");
  for (const path of ["/api/profiles/switch", "/api/profiles/guest", "/api/profiles"]) {
    const response = await fetch(baseUrl + path, { method: "POST", headers: { Authorization: "Bearer user_stranger", "Content-Type": "application/json" }, body: JSON.stringify({ id: 1, name: "X" }) });
    assert.strictEqual(response.status, 403, path);
  }
  assert.strictEqual(JSON.parse((await get("/api/costs", "user_stranger")).text).dailyLimit, 20);
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM clerk_accounts").get().n, 2);
});

test("when Clerk cannot answer, the visitor counts as signed out, never as signed in", async () => {
  clerkAuth.configure({ env: ENV, clerkClient: fakeClerk({ fail: true }) });
  assert.strictEqual((await get("/api/today", "user_me")).status, 401);
  assert.strictEqual((await get("/progress.html", "user_me")).status, 302);
});

test("online without the Clerk keys, the app turns everyone away instead of opening up", async () => {
  clerkAuth.configure({ env: { NODE_ENV: "production" } });
  assert.strictEqual(clerkAuth.inUse(), true);
  assert.strictEqual((await get("/")).status, 503);
  assert.strictEqual((await get("/api/today")).status, 503);
  clerkAuth.configure({ env: {} });
  assert.strictEqual(clerkAuth.inUse(), false, "on my laptop without keys nothing changes");
});
