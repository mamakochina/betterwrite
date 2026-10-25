// Sign-in with Clerk, a managed login service: the app never sees a password (CLAUDE.md: never write my own auth).
// It is on when the two Clerk keys are set: CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY (`clerk env pull` writes
// them into .env.local, which `npm start` reads after .env; online they are Fly secrets). Then server.js asks
// gate() about every request:
//   - the landing page and the Contact us page (welcome.html, contact.html; the landing page is also shown at "/" to a visitor who is not signed in) and every file that
//     is not a page (styles, scripts, fonts, icons) are open to everyone;
//   - every other page needs a signed-in account (else: back to "/"), and every /api/ call too (else: 401 with
//     the header "X-Auth: signed-out", which public/clerk-load.js understands);
//   - a signed-in account works in its own profile (clerk-accounts.js).
// Without the keys nothing changes (my laptop, the tests): server.js does not call gate() at all. The one
// exception is a server online (NODE_ENV=production, see Dockerfile) without the keys: it turns everyone away,
// so a deploy can never leave the app open to anyone (the old site password is gone).
const path = require("node:path");
const { createClerkClient } = require("@clerk/backend");
const { profileFor } = require("./clerk-accounts");
const { profileCookie } = require("./people");

const LANDING_PAGE = "/welcome.html";
const CONTACT_PAGE = "/contact.html"; // open to everyone too (2026-10-25)

// Clerk's public key holds the address of its Frontend API, where the sign-in box comes from:
// "pk_test_" + base64("happy-cat-12.clerk.accounts.dev$"). "" when the text is not such a key.
function frontendApiOf(publishableKey) {
  const match = /^pk_(test|live)_([A-Za-z0-9+/=_-]+)$/.exec(String(publishableKey || "").trim());
  if (!match) return "";
  const decoded = Buffer.from(match[2], "base64").toString("utf8");
  return /^[a-z0-9.-]+\$$/i.test(decoded) ? decoded.slice(0, -1) : "";
}

// Clerk only accepts sign-in passes made for these addresses ("authorized parties"): APP_ORIGIN (fly.toml sets
// the live address; a comma list is fine) and this computer.
function originsOf(env) {
  const port = env.PORT || 3000;
  const listed = String(env.APP_ORIGIN || "").split(",").map((origin) => origin.trim().replace(/\/+$/, "")).filter(Boolean);
  return [...listed, "http://localhost:" + port, "http://127.0.0.1:" + port];
}

// The Clerk keys and addresses, from .env (or Fly secrets). The public key may also come under the name a
// Vite or Next.js project uses, in case `clerk env pull` writes it that way.
function readSettings(env = process.env) {
  const publishableKey = String(env.CLERK_PUBLISHABLE_KEY || env.VITE_CLERK_PUBLISHABLE_KEY || env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || "").trim();
  const secretKey = String(env.CLERK_SECRET_KEY || "").trim();
  const frontendApi = frontendApiOf(publishableKey);
  return {
    on: Boolean(secretKey && frontendApi),
    publishableKey,
    secretKey,
    frontendApi,
    origins: originsOf(env),
    online: env.NODE_ENV === "production",
  };
}

let settings = readSettings();
let client = null; // Clerk's server library, made the first time it is needed

// For the tests: other settings (an env object) and a fake Clerk client. configure() with nothing goes back to .env.
function configure({ env, clerkClient } = {}) {
  settings = readSettings(env || process.env);
  client = clerkClient || null;
}

function clerk() {
  if (!client) client = createClerkClient({ secretKey: settings.secretKey, publishableKey: settings.publishableKey });
  return client;
}

// Must server.js ask gate() first? With the keys, yes. Online without them too, to turn everyone away.
function inUse() {
  return settings.on || settings.online;
}

function isOn() {
  return settings.on;
}

// What the pages may know (public/clerk-load.js): never the secret key.
function publicConfig() {
  return settings.on ? { on: true, publishableKey: settings.publishableKey, frontendApi: settings.frontendApi } : { on: false };
}

// One line for the server window at start.
function describe() {
  if (settings.on) {
    const list = process.env.PROFILE_EMAILS ? "" : " PROFILE_EMAILS is not set, so every account gets a new, empty profile.";
    return "Sign-in: Clerk is on (" + settings.frontendApi + ")." + list;
  }
  if (settings.online) return "Sign-in: the Clerk keys are missing, so the app turns everyone away until they are set.";
  return "Sign-in: off (no Clerk keys in .env.local), so the app is open on this computer.";
}

const isApi = (urlPath) => urlPath.startsWith("/api/");

// The kinds of files a page needs: styles, scripts, fonts, icons and pictures (and the fonts' licence texts).
// (.txt is robots.txt and the font licences; .xml is sitemap.xml: search engines must be able to read both.)
const OPEN_EXTENSIONS = new Set([".css", ".js", ".woff2", ".svg", ".png", ".ico", ".txt", ".xml"]);

// Open to everyone: the landing page and those files. The address is decoded first, so a disguised
// address ("/index%2Ehtml") is judged as the page it really is; a broken one is not open.
function isOpen(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return false;
  }
  if (decoded === LANDING_PAGE || decoded === CONTACT_PAGE) return true;
  return !isApi(decoded) && OPEN_EXTENSIONS.has(path.extname(decoded).toLowerCase());
}

// Clerk reads the sign-in pass from the request (the "__session" cookie, or "Authorization: Bearer ...").
// Its library wants a web Request, so this builds one with the same address and headers (no body needed).
// The address is put together as text, so a strange path like "//other.site/x" cannot change the host.
function toWebRequest(request) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) for (const one of value) headers.append(name, one);
    else if (value !== undefined) headers.set(name, String(value));
  }
  const protocol = String(request.headers["x-forwarded-proto"] || "http").split(",")[0].trim() === "https" ? "https" : "http";
  const host = request.headers.host || "localhost";
  const target = request.url.startsWith("/") ? request.url : "/" + request.url;
  return new Request(protocol + "://" + host + target, { method: "GET", headers });
}

// The name and checked email of an account, from Clerk's server (only on an account's first visit).
async function getAccount(clerkUserId) {
  const user = await clerk().users.getUser(clerkUserId);
  const primary = (user.emailAddresses || []).find((address) => address.id === user.primaryEmailAddressId);
  const checked = Boolean(primary && primary.verification && primary.verification.status === "verified");
  const name = user.firstName || user.username || (primary ? primary.emailAddress.split("@")[0] : "");
  return { email: checked ? primary.emailAddress.toLowerCase() : null, name };
}

function sendJson(response, status, data, extra = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...extra });
  response.end(JSON.stringify(data));
}

function sendText(response, status, text) {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(text);
}

// Clerk's answer can carry headers to pass on (its status lines) and cookies with a fresh sign-in, which are
// returned so they can go out together with the profile cookie. A redirect ("location") is handled by gate().
function passOnHeaders(headers, response) {
  for (const [name, value] of headers) {
    const lower = name.toLowerCase();
    if (lower !== "set-cookie" && lower !== "location") response.setHeader(name, value);
  }
  return headers.getSetCookie();
}

const cookieUserId = (request) => Number((/(?:^|;\s*)bw_profile=(\d+)/.exec(request.headers.cookie || "") || [])[1]);

// For finding sign-in trouble on this computer: with CLERK_DEBUG=1 the server window gets one line for every
// page request that Clerk does not simply call signed in (what it decided and why, and which cookies came).
// Only cookie NAMES are written, never their values.
function debugLine(request, urlPath, state) {
  if (process.env.CLERK_DEBUG !== "1" || (state && state.status === "signed-in" && !state.headers.get("location"))) return;
  const names = String(request.headers.cookie || "").split(";").map((part) => part.trim().split("=")[0]).filter(Boolean);
  console.log(
    "Clerk debug:", request.method, urlPath,
    "| status:", state ? state.status : "no answer",
    "| reason:", state ? state.reason : "-",
    "| redirect:", state && state.headers.get("location") ? new URL(state.headers.get("location"), "http://x").origin + new URL(state.headers.get("location"), "http://x").pathname : "no",
    "| handshake in address:", /__clerk_handshake/.test(request.url),
    "| dest:", request.headers["sec-fetch-dest"] || "-",
    "| cookies:", names.join(",") || "none"
  );
}

// What a request may do: { file } (send this open file to anyone), { userId } (run it as this profile), or null
// (already answered: a redirect, "please sign in", or a refusal).
// A visit that carries no sign-in cookie, no sign-in pass in a header and no Clerk answer in the address cannot be
// a signed-in person. Such a visit (a first-time visitor, or a search crawler) gets the landing page straight away.
// Without this, Clerk's development keys would first send every first visit to Clerk's own domain to get a "dev
// browser" cookie (a 307), and a crawler would never see the landing page (found 2026-10-25). Clerk's box in the page
// makes that cookie by itself, like on any page.
const SIGN_IN_COOKIES = /(?:^|;\s*)(?:__session|__client_uat|__refresh)/;
function isAnonymousVisit(request) {
  if (request.headers.authorization) return false;
  if (SIGN_IN_COOKIES.test(request.headers.cookie || "")) return false;
  return !request.url.includes("__clerk");
}

async function gate(request, response) {
  const urlPath = request.url.split("?")[0];
  if (!settings.on) {
    if (isApi(urlPath)) sendJson(response, 503, { error: "BetterWrite is closed until sign-in is set up." });
    else sendText(response, 503, "BetterWrite is closed until sign-in is set up.");
    return null;
  }
  if (isOpen(urlPath)) return { file: urlPath };
  if (urlPath === "/" && (request.method === "GET" || request.method === "HEAD") && isAnonymousVisit(request)) return { file: LANDING_PAGE };

  let state = null;
  try {
    state = await clerk().authenticateRequest(toWebRequest(request), { authorizedParties: settings.origins });
  } catch (error) {
    console.error("Clerk could not check the sign-in:", error.message); // handled as signed out
  }
  debugLine(request, urlPath, state);
  const cookies = state ? passOnHeaders(state.headers, response) : [];

  // A handshake: Clerk refreshes an old sign-in on its own server and comes back (also the clean address after it).
  // Only a page can follow it; an /api/ call is answered as signed out, and clerk-load.js gets a fresh pass instead.
  const location = state && state.headers.get("location");
  if (location && !isApi(urlPath)) {
    if (cookies.length) response.setHeader("Set-Cookie", cookies);
    response.writeHead(307, { Location: location });
    response.end();
    return null;
  }

  if (state && state.status === "signed-in") {
    let userId;
    try {
      userId = await profileFor(state.toAuth().userId, getAccount);
    } catch (error) {
      console.error("Could not find the profile of a signed-in account:", error.message);
      if (cookies.length) response.setHeader("Set-Cookie", cookies);
      if (isApi(urlPath)) sendJson(response, 503, { error: "Sign-in could not be checked just now. Try again in a moment." });
      else sendText(response, 503, "Sign-in could not be checked just now. Reload the page in a moment.");
      return null;
    }
    // The pages keep things saved in this browser apart for each profile (profile-menu.js reads this cookie).
    if (!isApi(urlPath) && cookieUserId(request) !== userId) cookies.push(profileCookie(userId));
    if (cookies.length) response.setHeader("Set-Cookie", cookies);
    return { userId };
  }

  // Not signed in.
  if (cookies.length) response.setHeader("Set-Cookie", cookies);
  if (urlPath === "/") return { file: LANDING_PAGE };
  if (isApi(urlPath)) {
    sendJson(response, 401, { error: "Please sign in again.", signedOut: true }, { "X-Auth": "signed-out" });
    return null;
  }
  response.writeHead(302, { Location: "/" });
  response.end();
  return null;
}

module.exports = { gate, inUse, isOn, publicConfig, describe, configure, frontendApiOf, readSettings, LANDING_PAGE };
