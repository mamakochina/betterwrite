// A small web server using only Node's built-in tools.
// It sends the files from the "public" folder to the browser.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

require("./db"); // opens the database and creates the tables

const PORT = 3000;
const PUBLIC_FOLDER = path.join(__dirname, "public");

// Tells the browser what kind of file it is getting.
const FILE_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

const server = http.createServer((request, response) => {
  // "/" means the home page.
  const urlPath = request.url.split("?")[0];
  const requested = urlPath === "/" ? "/index.html" : decodeURIComponent(urlPath);

  // Build the full path, then make sure it is still INSIDE the public folder.
  // This blocks tricks like "/../server.js" or "/../.env".
  const filePath = path.join(PUBLIC_FOLDER, requested);
  if (!filePath.startsWith(PUBLIC_FOLDER + path.sep)) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    const type = FILE_TYPES[path.extname(filePath)] || "application/octet-stream";
    response.writeHead(200, { "Content-Type": type });
    response.end(content);
  });
});

server.listen(PORT, () => {
  console.log("BetterWrite is running at http://localhost:" + PORT);
});
