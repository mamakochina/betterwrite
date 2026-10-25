// GET /api/admin/users and GET /api/admin/messages (the Contact us form's messages): the admin's list of accounts (admin-users.js). Everyone else gets a 403 and no data.
const { isAdmin } = require("./people");
const { listAccounts } = require("./admin-users");
const { listMessages } = require("./contact-messages");

function handleAdminUsersRoute(request, response, urlPath) {
  const messages = urlPath === "/api/admin/messages";
  if (request.method !== "GET" || (urlPath !== "/api/admin/users" && !messages)) return false;
  const send = (status, body) => {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify(body));
  };
  if (!isAdmin()) {
    send(403, { error: messages ? "The messages are for the owner only." : "The list of accounts is for the owner only." });
    return true;
  }
  try {
    send(200, messages ? { messages: listMessages() } : listAccounts());
  } catch (error) {
    console.error("Could not list the accounts:", error);
    send(500, { error: "Could not load the accounts. Check the server window." });
  }
  return true;
}

module.exports = { handleAdminUsersRoute };
