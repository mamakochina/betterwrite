// Moments: what you see and hear when you really move forward (DESIGN.md, "Moments"). Five sizes, so a big
// step still feels big on day 100:
//   tiny    a right answer (warm-up, Learn, Practice): the answer pops a little, one soft note
//   small   a point fixed, a practice step done, the warm-up finished: a green highlighter sweeps over the
//           words, a marker stroke and two rising notes ("word": a word used right, three quick high notes)
//   medium  Meets C1, a word learned, a practice Ready: the highlighter stroke draws itself, short strokes in
//           the app's six colours burst out, four rising bell notes
//   big     a skill secure, a stage done, a mistake retired, the day done: a bigger burst and a short tune
//   none    while I write or read feedback, and at "not yet": nothing (a mistake is a step, not a failure)
// Only code starts a moment: a page calls these after a code decision (a pass, a secure skill, a right
// answer), never on the AI's word. Sounds are made here with the Web Audio API (no sound files, no library),
// short and soft. They are on unless I turn them off with the switch in Settings (no question first: the
// owner's choice, 2026-10-24); the choice is kept in this browser (localStorage), like the dark mode. "Reduce
// motion" (the device setting) leaves out the flying strokes and the drawing; the words always say what happened.
(function () {
  const SOUND_KEY = "bw-sound"; // "off" = no sounds; anything else (nothing saved yet too) = sounds on
  const DAY_KEY = "bw-day-done"; // the last day the "Day done" moment ran: once a day
  const COLOURS = ["--y-hl", "--b-hl", "--v-hl", "--p-hl", "--g-hl", "--o-hl"];
  const SOUNDS = { tiny: "tick", small: "fix", word: "word", medium: "chime", big: "fanfare" };
  const BURST = { medium: 28, big: 40 };
  const played = []; // every moment of this page: { size, sound }, for the browser tests

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function write(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Blocked storage: the choice lasts until the page closes.
    }
  }

  let soundOn = read(SOUND_KEY) !== "off";

  const reduced = () => Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // ---- Sound: soft bells and a marker stroke ----
  // MASTER = how loud everything is. The first version was too quiet (2026-10-25: a right answer peaked at -15 dB
  // and a word at -18 dB, which a phone speaker at a normal volume hides), so every note is about 9 dB louder now.
  // A soft clipper (tanh) at the end lifts the quiet notes a little more and can never go past full scale, so the
  // biggest tune does not crackle. (A DynamicsCompressor was tried first: its built-in make-up gain made the
  // notes quieter again.) They are still bells, never a buzzer.
  const MASTER = 0.9;
  function softClip(c) {
    const shaper = c.createWaveShaper();
    const n = 2048;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 1.5) / Math.tanh(1.5);
    }
    shaper.curve = curve;
    shaper.oversample = "2x";
    return shaper;
  }
  let ctx = null;
  let out = null;
  function audio() {
    try {
      if (!ctx || ctx.state === "closed") {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        out = ctx.createGain();
        out.gain.value = MASTER;
        const clip = softClip(ctx);
        out.connect(clip);
        clip.connect(ctx.destination);
      }
      // "suspended" (the browser holds it until a tap) or "interrupted" (iOS, after a call or the screen locking)
      if (ctx.state !== "running") ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  }
  // Wake the sound up inside a real tap or key press. A moment plays later, after a check comes back, and
  // Firefox and Safari only let a page start its sound inside a tap: a sound started later stays silent.
  // So every tap or key makes sure the sound is ready (a silent note the first time), and nothing else.
  function unlock() {
    if (!soundOn) return;
    const c = audio();
    if (!c || unlocked) return;
    unlocked = true;
    try {
      const src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, c.sampleRate);
      src.connect(c.destination);
      src.start(0);
    } catch {
      // A sound never breaks the page.
    }
  }
  let unlocked = false;
  for (const type of ["pointerdown", "keydown", "touchend"]) {
    window.addEventListener(type, unlock, { capture: true, passive: true });
  }
  // A soft bell: a sine with two quiet overtones that die away sooner.
  function bell(freq, at, len, vol) {
    const c = audio();
    if (!c) return;
    const t = c.currentTime + 0.02 + at;
    for (const [mult, amp, type] of [[1, 1, "sine"], [2, 0.22, "sine"], [3.01, 0.06, "triangle"]]) {
      const o = c.createOscillator();
      const g = c.createGain();
      const d = mult === 1 ? len : len / (mult * 0.8);
      o.type = type;
      o.frequency.value = freq * mult;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol * amp, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + d + 0.05);
    }
  }
  // The highlighter: a short burst of noise through a filter that sweeps up.
  function swish(at, len, vol) {
    const c = audio();
    if (!c) return;
    const t = c.currentTime + 0.02 + at;
    const n = Math.floor(c.sampleRate * len);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(5200, t + len);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + len * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(t);
    src.stop(t + len + 0.05);
  }
  // Notes of the major pentatonic scale: any of them sound good together.
  const N = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.51 };
  const TUNES = {
    tick: () => bell(N.C6, 0, 0.34, 0.28),
    fix: () => {
      swish(0, 0.26, 0.09);
      bell(N.E5, 0.16, 0.3, 0.22);
      bell(N.A5, 0.25, 0.45, 0.24);
    },
    word: () => {
      bell(N.G5, 0, 0.26, 0.17);
      bell(N.C6, 0.07, 0.26, 0.17);
      bell(N.E6, 0.14, 0.55, 0.19);
    },
    chime: () => {
      swish(0, 0.3, 0.07);
      [N.C5, N.E5, N.G5, N.C6].forEach((f, i) => bell(f, 0.12 + i * 0.09, 0.85, 0.25));
    },
    fanfare: () => {
      [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6].forEach((f, i) => bell(f, i * 0.085, 0.5, 0.21));
      [N.C5, N.E5, N.G5, N.C6, N.E6].forEach((f) => bell(f, 0.6, 1.7, 0.12));
    },
  };
  function tune(name) {
    // No tap or key on this page yet (the to-do's "Day done!" when Today opens): no sound. The browser would
    // hold the notes and play them later, at my next tap, as a surprise.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try {
      if (TUNES[name]) TUNES[name]();
    } catch {
      // A sound never breaks the page.
    }
  }

  // ---- What you see ----
  // "moment-draw": the element's own highlighter stroke draws itself from left to right (a verdict word, a
  // title); the class goes when it is drawn. "moment-swipe": a green highlighter sweeps over words that had
  // none, and stays (with reduced motion it is simply there).
  function draw(el, className) {
    if (!el || !el.isConnected) return;
    const keep = className === "moment-swipe";
    if (reduced()) {
      if (keep) el.classList.add(className);
      return;
    }
    el.classList.remove(className);
    void el.offsetWidth;
    el.classList.add(className);
    if (!keep) el.addEventListener("animationend", () => el.classList.remove(className), { once: true });
  }
  function pop(el) {
    if (!el || reduced() || !el.animate) return;
    el.animate([{ transform: "scale(0.97)" }, { transform: "scale(1.015)", offset: 0.6 }, { transform: "scale(1)" }], { duration: 360, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  }
  // Short highlighter strokes in the six colours burst out of an element, then fall and fade.
  function burst(from, count) {
    if (!from || reduced() || document.hidden || !from.isConnected || !Element.prototype.animate) return;
    const r = from.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    let layer = document.querySelector(".moment-fx");
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "moment-fx";
      layer.setAttribute("aria-hidden", "true");
      document.body.append(layer);
    }
    const x = r.left + Math.min(r.width, 240) / 2;
    const y = r.top + r.height / 2;
    const style = getComputedStyle(document.documentElement);
    const colours = COLOURS.map((name) => style.getPropertyValue(name).trim() || "#ffd84d");
    for (let i = 0; i < count; i++) {
      const s = document.createElement("i");
      s.style.width = 14 + Math.random() * 20 + "px";
      s.style.height = 6 + Math.random() * 4 + "px";
      s.style.left = x + "px";
      s.style.top = y + "px";
      s.style.background = colours[i % colours.length];
      layer.append(s);
      const angle = ((-165 + Math.random() * 150) * Math.PI) / 180;
      const dist = 60 + Math.random() * 150;
      const px = Math.cos(angle) * dist;
      const py = Math.sin(angle) * dist * 0.85;
      const fall = 110 + Math.random() * 170;
      const drift = (Math.random() - 0.5) * 80;
      const r0 = Math.random() * 360;
      const spin = (Math.random() < 0.5 ? -1 : 1) * (160 + Math.random() * 260);
      const run = s.animate(
        [
          { transform: `translate(-50%, -50%) rotate(${r0}deg) scale(0.5)`, opacity: 0, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
          { transform: `translate(-50%, -50%) translate(${px}px, ${py}px) rotate(${r0 + spin * 0.4}deg) scale(1)`, opacity: 1, offset: 0.36, easing: "cubic-bezier(0.45, 0, 0.85, 0.6)" },
          { transform: `translate(-50%, -50%) translate(${px + drift}px, ${py + fall}px) rotate(${r0 + spin}deg) scale(0.9)`, opacity: 0 },
        ],
        { duration: 1250 + Math.random() * 600, delay: Math.random() * 90, fill: "both" },
      );
      run.onfinish = () => s.remove();
    }
  }

  // ---- A moment ----
  // size = "tiny" | "small" | "word" | "medium" | "big". parts = { pop, swipe, draw, burst, quiet }: the elements to
  // pop, to sweep with a green highlighter, whose stroke draws itself, and to burst from. Each may be left out.
  // quiet: true plays the moment without its sound (the landing page's demo is always silent).
  // Two moments never overlap (a pass, then "Day done!" a moment later): the second waits its turn.
  const GAP = { tiny: 350, small: 900, word: 900, medium: 1100, big: 1400 };
  let nextFree = 0;
  function play(size, parts = {}) {
    played.push({ size, sound: soundOn && !parts.quiet });
    const now = Date.now();
    const wait = Math.max(0, nextFree - now);
    nextFree = Math.max(now, nextFree) + (GAP[size] || 900);
    if (wait === 0) run(size, parts);
    else setTimeout(() => run(size, parts), wait);
  }
  function run(size, parts) {
    const sound = SOUNDS[size];
    pop(parts.pop);
    [].concat(parts.swipe || []).forEach((el) => draw(el, "moment-swipe"));
    [].concat(parts.draw || []).forEach((el) => draw(el, "moment-draw"));
    if (BURST[size]) burst(parts.burst, BURST[size]);
    if (soundOn && !parts.quiet) tune(sound);
  }

  // The "Day done" moment runs once a day, however many pages show that the to-do is done.
  function today() {
    const now = new Date();
    return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
  }
  function dayDone(parts) {
    if (read(DAY_KEY) === today()) return false;
    write(DAY_KEY, today());
    play("big", parts);
    return true;
  }

  function setSound(on) {
    soundOn = on;
    write(SOUND_KEY, on ? "on" : "off");
  }

  // Settings: the "Soft sounds" switch (the page has it; theme.js does the same for dark mode).
  function wireSwitch() {
    const toggle = document.getElementById("sound-toggle");
    if (!toggle) return;
    toggle.checked = soundOn;
    toggle.addEventListener("change", () => window.Moments.sound.set(toggle.checked));
    const test = document.getElementById("sound-test");
    const status = document.getElementById("sound-status");
    if (test && status) {
      test.addEventListener("click", async () => {
        status.textContent = "";
        const result = await window.Moments.sound.test();
        status.textContent = result.message;
        status.dataset.ok = result.ok ? "yes" : "no";
      });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wireSwitch);
  else wireSwitch();

  // Settings: "Play a test sound". Runs inside the tap, so the browser lets it start; the answer says what is
  // true, so someone who hears nothing knows where to look (the volume, or the site being muted).
  async function testSound() {
    if (!soundOn) return { ok: false, message: "Sounds are turned off. Turn on “Soft sounds” above, then try again." };
    const c = audio();
    if (!c) return { ok: false, message: "This browser cannot play the app’s sounds." };
    try {
      await c.resume();
    } catch {
      // The state below says what happened.
    }
    if (c.state !== "running") return { ok: false, message: "Your browser is holding the sound back. Tap the button once more." };
    try {
      TUNES.word();
    } catch {
      return { ok: false, message: "The sound could not start. Reload the page and try again." };
    }
    return { ok: true, message: "A soft bell is playing. Hear nothing? Turn up the media volume (on a phone, press a volume button while this page is open) and check that this site is not muted in your browser." };
  }

  window.Moments = {
    play,
    tiny: (parts) => play("tiny", parts),
    small: (parts) => play("small", parts),
    word: (parts) => play("word", parts),
    medium: (parts) => play("medium", parts),
    big: (parts) => play("big", parts),
    dayDone,
    played,
    sound: {
      on: () => soundOn,
      set(on) {
        setSound(on);
        if (on) tune("tick"); // a sample, so I hear the volume
      },
      test: testSound,
    },
  };
})();
