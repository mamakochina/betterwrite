// Tells the server when a script on this page breaks, so the problem log (usage-log.js) can show
// where the app fails in real use. It sends only the error message, the page and the line number:
// never what I wrote. At most 5 reports per page load, and it never causes an error of its own.
(function () {
  const MAX_REPORTS = 5;
  let sent = 0;

  function send(message, line) {
    if (sent >= MAX_REPORTS) return;
    sent++;
    try {
      fetch("/api/log/error", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: String(message || "Unknown error"), page: location.pathname, line: line || 0 }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Reporting is optional: ignore any problem.
    }
  }

  window.addEventListener("error", (event) => send(event.message, event.lineno));

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    send("Unhandled rejection: " + (reason && reason.message ? reason.message : reason), 0);
  });
})();
