// The wait while the AI checks something: the Check button turns into a capsule of the same
// size. The step it is on is written inside it and its tint fills from left to right.
// Used by Today, Free write and Warm-up. The AI takes a while and we cannot know how far it is,
// so the fill is honest: it moves fast at first, slows down, and never reaches the end before
// the answer comes. The steps are what the check really does, in order; they only change the label.
//
// makeWaitBar(host, { steps, hint, slowHint, slowAfter, speed, announce, announceText })
//   host          an empty element (class "wait", hidden) that the capsule is built into. It sits
//                 in the same row as the Check button (a .btns row): while the wait runs, the
//                 row gets the class "is-waiting" and the button hides (style.css).
//   steps         [{ from: seconds, text }], the first has from 0 (or a function that returns them)
//   hint          the line on the right ("About 20 to 30 seconds"; hidden on phones)
//   slowHint      the line when it takes longer than `slowAfter` seconds
//   speed         seconds the fill needs to reach about 63% (a bigger number = a slower fill)
//   announce      an element with role="status": a screen reader hears announceText once
//                 (a text, or a function that returns it)
// Returns { start(), stop() }.
function makeWaitBar(host, options) {
  host.textContent = "";
  const track = document.createElement("div");
  track.className = "wait-track";
  track.setAttribute("aria-hidden", "true");
  const fill = document.createElement("div");
  fill.className = "wait-fill";
  fill.id = "wait-fill";
  track.append(fill);
  const step = document.createElement("span");
  step.className = "wait-step";
  step.id = "wait-step";
  const hint = document.createElement("span");
  hint.className = "wait-time";
  hint.id = "wait-time";
  host.append(track, step, hint);

  const slowAfter = options.slowAfter || 40;
  const speed = options.speed || 13;
  let timer = null;

  function start() {
    const started = Date.now();
    const steps = typeof options.steps === "function" ? options.steps() : options.steps;
    const said = typeof options.announceText === "function" ? options.announceText() : options.announceText;
    host.hidden = false;
    if (host.parentElement) host.parentElement.classList.add("is-waiting");
    if (options.announce) options.announce.textContent = said || "";
    const tick = () => {
      const seconds = (Date.now() - started) / 1000;
      const current = steps.filter((s) => seconds >= s.from).pop();
      step.textContent = current.text;
      // 0% to 92%: a quick start and a slow end.
      fill.style.transform = "scaleX(" + (0.92 * (1 - Math.exp(-seconds / speed))).toFixed(3) + ")";
      hint.textContent = seconds < slowAfter ? options.hint : options.slowHint || "Taking a little longer than usual";
    };
    tick();
    clearInterval(timer);
    timer = setInterval(tick, 250);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    host.hidden = true;
    if (host.parentElement) host.parentElement.classList.remove("is-waiting");
    fill.style.transform = "scaleX(0)";
    if (options.announce) options.announce.textContent = "";
  }

  return { start, stop };
}
