// The landing page's bit of motion (welcome.html). It only adds life: without it, or when the device asks for
// "reduce motion", the page is fully static and complete (all three demo sheets are there, every stroke is drawn).
// It never makes a sound.
//   - At once: <html> gets the class "lp-motion". style.css then hides the demo's coach and "Meets" sheets until
//     the demo plays, and keeps a few strokes undrawn until their moment.
//   - The title's highlighter stroke draws itself once, just after the page has loaded.
//   - The example plays once, the first time half of it is on screen, then again when the level is switched and on
//     "Watch it again". The timeline (about 5 seconds, all in CSS except the last moment): the pink mark, the "1",
//     the coach's question, the fixed sentence, a green sweep over its new words, then a "Meets" moment
//     (moments.js, with quiet: true, so no sound).
//   - The ladder lights up: the first time it is 40% on screen, its skills turn green one after another (CSS does
//     it; this only numbers the skills and adds the class that starts it). The first skill stays yellow.
// The level switch itself is pure CSS (:has() in style.css), so it works even if this file does not.
(function () {
  const html = document.documentElement;
  const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (calm || !("IntersectionObserver" in window)) return; // the page stays static
  html.classList.add("lp-motion");

  // The timers of the example, so a replay never overlaps the play before it.
  let timers = [];
  function later(ms, fn) {
    timers.push(setTimeout(fn, ms));
  }

  function chosenLevel() {
    const checked = document.querySelector('input[name="lp-level"]:checked');
    return checked ? checked.value : "b2";
  }

  // The title's stroke: undrawn (CSS) until now, then it draws itself like the verdict word in the app.
  function drawTitle() {
    const stroke = document.querySelector(".lp-hero h1 .lp-hl");
    if (!stroke) return;
    stroke.classList.add("is-drawn", "moment-draw");
    stroke.addEventListener("animationend", () => stroke.classList.remove("moment-draw"), { once: true });
  }

  // The example: three sheets that play like a short film, once, and again when asked.
  function setUpDemo() {
    const figure = document.querySelector(".lp-demo");
    const again = document.querySelector(".lp-again");
    if (!figure || !again) return;
    let started = false; // true once a play has been asked for (the first view, or a level switch)

    function play() {
      started = true;
      timers.forEach(clearTimeout);
      timers = [];
      again.hidden = true;
      figure.classList.remove("lp-stroke");
      figure.dataset.state = "idle";
      void figure.offsetWidth; // so the CSS animations start again from the beginning
      figure.dataset.state = "playing";
      const word = figure.querySelector('[data-for="' + chosenLevel() + '"] .lp-word');
      later(3500, () => {
        figure.classList.add("lp-stroke"); // the "Meets" word's stroke is drawn by the moment below
        if (window.Moments) window.Moments.medium({ draw: word, burst: word, quiet: true });
      });
      later(4800, () => {
        figure.dataset.state = "done";
        again.hidden = false;
      });
    }

    const watcher = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const half = entry.intersectionRatio >= 0.5 || entry.intersectionRect.height >= window.innerHeight * 0.5;
          if (!entry.isIntersecting || !half || started) continue;
          watcher.disconnect();
          started = true;
          later(600, play);
        }
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] }
    );
    watcher.observe(figure);

    document.querySelectorAll('input[name="lp-level"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        watcher.disconnect();
        play();
      });
    });
    again.addEventListener("click", play);
  }

  // The ladder: number the skills (CSS delays each one by its number), and start when the ladder is on screen.
  function setUpLadder() {
    const sheet = document.querySelector(".lp-journey");
    if (!sheet) return;
    sheet.querySelectorAll(".lp-stages").forEach((stages) => {
      stages.querySelectorAll(".lp-segs i").forEach((skill, n) => skill.style.setProperty("--i", n));
    });
    const watcher = new IntersectionObserver(
      (entries) => {
        const seen = entries.some((entry) => entry.isIntersecting && (entry.intersectionRatio >= 0.4 || entry.intersectionRect.height >= window.innerHeight * 0.4));
        if (!seen) return;
        sheet.classList.add("is-climbing");
        watcher.disconnect();
      },
      { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] }
    );
    watcher.observe(sheet);
  }

  function start() {
    try {
      setTimeout(drawTitle, 150);
      setUpDemo();
      setUpLadder();
    } catch (error) {
      // Whatever goes wrong, the page must stay complete: take the motion away.
      html.classList.remove("lp-motion");
      console.warn("The landing page's motion could not start:", error.message);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
