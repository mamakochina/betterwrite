// Runs first on every page except the setup screen. If I have not done the setup yet
// (no saved target and goal), it sends me to setup.html. The page stays hidden until
// the answer is known, so the real page does not flash on first launch.
(function () {
  const root = document.documentElement;
  root.style.visibility = "hidden";
  fetch("/api/profile")
    .then((response) => response.json())
    .then((data) => {
      if (!data.profile) {
        location.replace("setup.html");
        return;
      }
      root.style.visibility = "";
    })
    .catch(() => {
      // If the server cannot answer, show the page anyway rather than a blank screen.
      root.style.visibility = "";
    });
})();
