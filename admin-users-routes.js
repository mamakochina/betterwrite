// GET /api/admin/users: the admin's list of accounts (admin-users.js). Everyone else gets a 403 and no data.
const { isAdmin } = require("./people");
const { listAccounts } = require("./admin-users");

function handleAdminUsersRoute(request, response, urlPath) {
  if (request.method !== "GET" || urlPath !== "/api/admin/users") return false;
  const send = (status, body) => {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify(body));
  };
  if (!isAdmin()) {
    send(403, { error: "The list of accounts is for the owner only." });
    return true;
  }
  try {
    send(200, listAccounts());
  } catch (error) {
    console.error("Could not list the accounts:", error);
    send(500, { error: "Could not load the accounts. Check the server window." });
  }
  return true;
}

module.exports = { handleAdminUsersRoute };
