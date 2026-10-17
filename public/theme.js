// Light or dark look. Every page loads this file first, so the saved choice is applied before
// anything is drawn (no flash of the wrong colours). style.css already has both looks: it follows
// the device until I choose, then `data-theme` on <html> decides. The choice is kept in this
// browser only (localStorage). If storage is blocked, the page still follows the device.
(function () {
  const KEY = "bw-theme";

  function saved() {
    try {
      const value = localStorage.getItem(KEY);
      return value === "dark" || value === "light" ? value : null;
    } catch {
      return null;
    }
  }

  function apply(theme) {
    if (theme) document.documentElement.setAttribute("data-theme", theme);
    else document.documentElement.removeAttribute("data-theme");
  }

  function isDark() {
    const theme = saved();
    if (theme) return theme === "dark";
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  apply(saved());

  // The switch exists on the Settings page only.
  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.getElementById("dark-toggle");
    if (!toggle) return;
    toggle.checked = isDark();
    toggle.addEventListener("change", () => {
      const theme = toggle.checked ? "dark" : "light";
      apply(theme);
      try {
        localStorage.setItem(KEY, theme);
      } catch {
        // Blocked storage: the look still changes for this visit.
      }
    });
  });
})();
