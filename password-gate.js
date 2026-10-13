// A simple password gate for when the app is hosted on the internet.
// If APP_PASSWORD is set, every request must carry it (the browser shows a small
// sign-in box once and then remembers it). If it is not set, nothing changes, so
// your laptop and the tests work as before.
// This is a stopgap for one person. The paid version will use a managed login.
const crypto = require("node:crypto");

// True when the request is allowed to continue.
function isAllowed(request, password) {
  if (!password) return true;
  const header = request.headers.authorization || "";
  if (!header.startsWith("Basic ")) return false;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const given = decoded.slice(decoded.indexOf(":") + 1); // the part after "name:"
  // Hash both so the comparison always has the same length and the same speed.
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(password).digest();
  return crypto.timingSafeEqual(a, b);
}

// Sends the "please sign in" answer.
function askForPassword(response) {
  response.writeHead(401, {
    "WWW-Authenticate": 'Basic realm="Better Write", charset="UTF-8"',
    "Content-Type": "text/plain; charset=utf-8",
  });
  response.end("Please sign in.");
}

module.exports = { isAllowed, askForPassword };
