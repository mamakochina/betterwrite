// The web routes for profiles (AYB, Guest, friends). server.js hands requests to handleProfilesRoute().
//   GET  /api/profiles         -> { current, people: [{ id, name, isGuest }] }
//   POST /api/profiles         { name }  makes a new profile and switches to it
//   POST /api/profiles/switch  { id }    switches to a profile
//   POST /api/profiles/guest             switches to the kept Guest (made the first time)
// Switching means sending the cookie "bw_profile" (people.js reads it on every request).
// With Clerk sign-in on (clerk-auth.js) each account has its own profile: GET answers only that profile
// (with signedIn and the account's email, for the account menu), and the three POST routes are refused.
// Nothing here calls the AI.
const { AnalysisError } = require("./analyze");
const { currentUserId, listPeople, getPerson, createPerson, getOrCreateGuest, profileCookie, isAdmin } = require("./people");
const clerkAuth = require("./clerk-auth");
const { emailOfProfile } = require("./clerk-accounts");

function sendJson(response, status, data, cookieFor = null) {
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  if (cookieFor !== null) headers["Set-Cookie"] = profileCookie(cookieFor);
  response.writeHead(status, headers);
  response.end(JSON.stringify(data));
}

// What the page needs: who is active and everybody.
function profilesView(activeId) {
  return { current: getPerson(activeId), people: listPeople(), admin: isAdmin(activeId) };
}

async function readJson(request, readBody) {
  try {
    const body = JSON.parse(await readBody(request));
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new SyntaxError("not an object");
    return body;
  } catch (error) {
    if (error instanceof SyntaxError) throw new AnalysisError("That request was not valid JSON.", 400);
    throw error;
  }
}

// Returns true if the request was for this route (and has been answered).
function handleProfilesRoute(request, response, urlPath, readBody) {
  if (!urlPath.startsWith("/api/profiles")) return false;
  const post = request.method === "POST";

  if (request.method === "GET" && urlPath === "/api/profiles") {
    if (clerkAuth.isOn()) {
      // Never the other people's names: everyone who signs in only sees their own profile.
      const current = getPerson(currentUserId());
      sendJson(response, 200, { current, people: [current], signedIn: true, email: emailOfProfile(current.id), admin: isAdmin(current.id) });
    } else {
      sendJson(response, 200, profilesView(currentUserId()));
    }
    return true;
  }
  if (!post || !["/api/profiles", "/api/profiles/switch", "/api/profiles/guest"].includes(urlPath)) return false;
  if (clerkAuth.isOn()) {
    sendJson(response, 403, { error: "Each person has their own account now, so profiles cannot be switched." });
    return true;
  }

  (async () => {
    try {
      let person;
      if (urlPath === "/api/profiles/guest") {
        person = getOrCreateGuest();
      } else if (urlPath === "/api/profiles/switch") {
        const body = await readJson(request, readBody);
        person = Number.isInteger(body.id) ? getPerson(body.id) : null;
        if (!person) throw new AnalysisError("There is no such profile.", 404);
      } else {
        const body = await readJson(request, readBody);
        person = createPerson(body.name);
      }
      sendJson(response, 200, profilesView(person.id), person.id);
    } catch (error) {
      const status = typeof error.status === "number" ? error.status : 400;
      sendJson(response, status, { error: error.message });
    }
  })();
  return true;
}

module.exports = { handleProfilesRoute };
