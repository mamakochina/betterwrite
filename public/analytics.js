// Google Analytics on the landing page only (2026-10-25; the server side is analytics.js).
// 1. It asks the server for the Measurement ID (/api/analytics/config). No ID (my laptop, the tests): nothing happens,
//    no banner, no request to Google.
// 2. Nothing from Google loads until the visitor says yes. The choice is kept in this browser (localStorage); "No thanks"
//    is remembered too, so the banner does not come back every visit. Blocked storage: the banner shows each visit.
// 3. The footer button "Analytics choice" (data-analytics-choice) lets the visitor change their mind. Saying no after
//    yes stops tracking from the next page load on (Google's script cannot be taken out of a page already open).
(function () {
  const KEY = "bw-analytics";

  function saved() {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  }

  function save(choice) {
    try {
      localStorage.setItem(KEY, choice);
    } catch {
      /* blocked storage: the banner comes back next visit */
    }
  }

  function load(id) {
    if (window.bwAnalyticsLoaded) return;
    window.bwAnalyticsLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () {
      window.dataLayer.push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("config", id);
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
    document.head.append(script);
  }

  function showBanner(id) {
    const old = document.getElementById("analytics-banner");
    if (old) old.remove();
    const banner = document.createElement("section");
    banner.id = "analytics-banner";
    banner.className = "analytics-banner";
    banner.setAttribute("aria-labelledby", "analytics-title");
    banner.innerHTML =
      '<p id="analytics-title"><b>Help us count visitors?</b> We would like to use Google Analytics on this page to see how many people visit and sign up. It uses cookies. Your writing is never part of it.</p>' +
      '<div class="analytics-btns"><button type="button" class="btn" data-choice="yes">Allow analytics</button>' +
      '<button type="button" class="btn quiet" data-choice="no">No thanks</button></div>';
    banner.addEventListener("click", (event) => {
      const button = event.target.closest("[data-choice]");
      if (!button) return;
      save(button.dataset.choice);
      banner.remove();
      if (button.dataset.choice === "yes") load(id);
    });
    document.body.append(banner);
    banner.querySelector("button").focus({ preventScroll: true });
  }

  async function start() {
    let id = "";
    try {
      id = (await (await fetch("/api/analytics/config")).json()).id || "";
    } catch {
      return;
    }
    if (!id) return;
    document.querySelectorAll("[data-analytics-choice]").forEach((button) => {
      button.hidden = false;
      button.addEventListener("click", () => showBanner(id));
    });
    const choice = saved();
    if (choice === "yes") load(id);
    else if (choice !== "no") showBanner(id);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
