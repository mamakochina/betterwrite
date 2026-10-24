// Links each Clerk account (a person who signs in) to one profile in "users", so every table keeps its user_id.
// PROFILE_EMAILS (in .env, and a Fly secret online) says which old profile an email opens:
//   PROFILE_EMAILS=you@example.com=AYB, friend@example.com=Sara
// That is how my data and my friends' data carry over to their accounts. Any other account gets a new, empty
// profile named after the person, which starts at Setup.
// The list wins: if an account opened the wrong profile (the list was missing or had a typo when it first
// signed in), fixing the list and restarting the server moves it to the listed profile on its next visit, as
// long as no other account has that profile. Nothing here calls the AI.
const db = require("./db");
const { findPersonByName, createAccountPerson } = require("./people");

// "a@x.com=AYB; b@y.com = Sara" -> Map { "a@x.com" => "AYB", "b@y.com" => "Sara" }. Pairs are split by commas,
// semicolons or new lines; a pair without "=", an email or a name is skipped. Emails ignore capitals.
function parseProfileEmails(text) {
  const map = new Map();
  for (const pair of String(text || "").split(/[,;\n]/)) {
    const at = pair.indexOf("=");
    if (at < 0) continue;
    const email = pair.slice(0, at).trim().toLowerCase();
    const name = pair.slice(at + 1).trim();
    if (email.includes("@") && name) map.set(email, name);
  }
  return map;
}

// The list from .env, read again only when the text changes.
let listCache = { text: null, map: new Map() };
function listFromEnv() {
  const text = process.env.PROFILE_EMAILS || "";
  if (listCache.text !== text) listCache = { text, map: parseProfileEmails(text) };
  return listCache.map;
}

// The same warning is written to the server window once, not on every request.
const warned = new Set();
function warnOnce(message) {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

function linkOf(clerkUserId) {
  return db.prepare("SELECT user_id, email FROM clerk_accounts WHERE clerk_user_id = ?").get(clerkUserId);
}

// The email an account had when its link was made (null when Clerk had not checked it). For the profile menu.
function emailOfProfile(userId) {
  const row = db.prepare("SELECT email FROM clerk_accounts WHERE user_id = ?").get(userId);
  return row ? row.email : null;
}

// The profile the list gives this email, when it exists and no OTHER account has it; else null.
function listedProfile(email, clerkUserId, listed) {
  if (!email || !listed.has(email)) return null;
  const person = findPersonByName(listed.get(email));
  if (!person) {
    warnOnce('PROFILE_EMAILS: there is no profile called "' + listed.get(email) + '", so ' + email + " gets a new profile.");
    return null;
  }
  const other = db.prepare("SELECT clerk_user_id FROM clerk_accounts WHERE user_id = ?").get(person.id);
  if (other && other.clerk_user_id !== clerkUserId) {
    warnOnce('PROFILE_EMAILS: the profile "' + person.name + '" already belongs to another account, so ' + email + " keeps its own.");
    return null;
  }
  return person.id;
}

// The first visit of an account: the listed profile, or a new one named after the person.
function linkNew(clerkUserId, account, listed) {
  const userId = listedProfile(account.email, clerkUserId, listed) ?? createAccountPerson(account.name).id;
  db.prepare("INSERT INTO clerk_accounts (clerk_user_id, user_id, email, created_at) VALUES (?, ?, ?, ?)")
    .run(clerkUserId, userId, account.email || null, new Date().toISOString());
  return userId;
}

// A later visit: the stored profile, unless the list now names another one this account may have.
function relinkIfListed(clerkUserId, link, listed) {
  const wanted = listedProfile(link.email, clerkUserId, listed);
  if (wanted === null || wanted === link.user_id) return link.user_id;
  db.prepare("UPDATE clerk_accounts SET user_id = ? WHERE clerk_user_id = ?").run(wanted, clerkUserId);
  console.log("PROFILE_EMAILS: " + link.email + " now opens profile " + wanted + " (it opened " + link.user_id + ").");
  return wanted;
}

// Several requests of a new account can arrive together (a page asks for a few things at once): they all
// wait for the same first visit, so the account gets one profile, not one per request.
const firstVisits = new Map();

// The profile (user_id) a signed-in Clerk account works in. getAccount(clerkUserId) -> { email, name } (email
// only when Clerk has checked it, else null) asks Clerk's server, so it is called only on an account's first visit.
async function profileFor(clerkUserId, getAccount, listed = listFromEnv()) {
  const link = linkOf(clerkUserId);
  if (link) return relinkIfListed(clerkUserId, link, listed);
  if (!firstVisits.has(clerkUserId)) {
    const visit = (async () => {
      try {
        const account = await getAccount(clerkUserId);
        return linkOf(clerkUserId)?.user_id ?? linkNew(clerkUserId, account, listed);
      } finally {
        firstVisits.delete(clerkUserId);
      }
    })();
    firstVisits.set(clerkUserId, visit);
  }
  return firstVisits.get(clerkUserId);
}

module.exports = { parseProfileEmails, profileFor, emailOfProfile };
