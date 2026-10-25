// POST /api/contact: the public Contact us form (contact-messages.js). Answered before the sign-in gate (server.js).
const { saveMessage } = require("./contact-messages");

const MAX_FORM_BYTES = 8000;

// Returns true when the request was for this route (and is being answered).
function handleContactRoute(request, response, readBody, sendJson) {
  if (request.method !== "POST" || request.url.split("?")[0] !== "/api/contact") return false;
  readBody(request, MAX_FORM_BYTES)
    .then((body) => {
      let input;
      try {
        input = JSON.parse(body);
      } catch {
        return sendJson(response, 400, { error: "Write your message first." });
      }
      const visitor = String(request.headers["fly-client-ip"] || request.socket.remoteAddress || "unknown");
      const result = saveMessage(input, visitor);
      if (result.ok) return sendJson(response, 200, { ok: true });
      sendJson(response, result.status, { error: result.error });
    })
    .catch((error) => {
      const tooBig = error && error.status === 413;
      if (!tooBig) console.error("Could not save a contact message:", error);
      sendJson(response, tooBig ? 413 : 500, { error: tooBig ? "That message is too long." : "Your message could not be sent just now. Please try again later." });
    });
  return true;
}

module.exports = { handleContactRoute };
