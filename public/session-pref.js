// The "Coached session" switch (SESSION-PLAN.md, slice 3). Kept in this browser only (localStorage), like dark mode
// and the sounds. It is off until I turn it on in Settings; slice 3d changes the default (DEFAULT_ON). If storage
// is blocked, the switch cannot be kept and Today stays the whole page.
// "index.html?page=1" shows the whole page for one visit without changing the switch.
(function () {
  const KEY = "bw-session"; // "on" or "off"; nothing saved yet means DEFAULT_ON
  const DEFAULT_ON = false;

  function saved() {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  }

  function on() {
    const value = saved();
    return value === "on" ? true : value === "off" ? false : DEFAULT_ON;
  }

  function set(value) {
    try {
      localStorage.setItem(KEY, value ? "on" : "off");
    } catch {
      // Blocked storage: the choice only lasts for this visit.
    }
  }

  window.sessionPref = { on, set };

  // The switch exists on the Settings page only.
  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.getElementById("session-toggle");
    if (!toggle) return;
    toggle.checked = on();
    toggle.addEventListener("change", () => set(toggle.checked));
  });
})();
