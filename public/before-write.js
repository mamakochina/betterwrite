// "Before you write" on the Free write page: today's topic ("Different topic", "My own topic"),
// a question and 3 ideas for the topic (the small model, once per topic), the plan of a C1
// paragraph, 6 words for the topic (save chips, word-chips.js), up to 2 "try to use" phrases
// from my word bank, and the mistake my ledger says to watch out for.
// Everything from the server is added as plain text, never as HTML.
// Wrapped in one function, so its names never clash with script.js on the same page.
(() => {
  const el = (id) => document.getElementById(id);
  // The topic I picked today stays after a reload (this browser only). A new day starts
  // with the new topic of the day.
  const TOPIC_KEY = "betterwrite-freewrite-topic";
  let topic = null;

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  async function api(path, body) {
    let response;
    try {
      response = await fetch(path, body === undefined ? {} : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error("Could not reach the server. Check that it is running (npm start), then try again.");
    }
    const data = await response.json().catch(() => null);
    if (!data) throw new Error("The server sent an answer the page could not read. Restart it (npm start) and try again.");
    if (!response.ok) throw new Error(data.error || "That did not work. Try again.");
    return data;
  }

  const today = () => new Date().toDateString();

  function rememberTopic(name) {
    try {
      localStorage.setItem(TOPIC_KEY, JSON.stringify({ topic: name, day: today() }));
    } catch {
      // no storage (private window): the topic of the day comes back after a reload
    }
  }

  function rememberedTopic() {
    try {
      const saved = JSON.parse(localStorage.getItem(TOPIC_KEY));
      return saved && saved.day === today() && typeof saved.topic === "string" ? saved.topic : null;
    } catch {
      return null;
    }
  }

  // ---- The topic, then everything that depends on it ----

  function setTopic(name) {
    topic = name;
    el("fw-topic").textContent = name;
    rememberTopic(name);
    loadIdeas(name);
    loadWords(name);
  }

  async function loadIdeas(asked) {
    const question = el("fw-question");
    const list = el("fw-ideas");
    const status = el("fw-ideas-status");
    const skills = el("fw-skills");
    question.textContent = "";
    question.classList.remove("none");
    list.textContent = "";
    skills.textContent = "";
    el("fw-skills-part").hidden = true;
    status.textContent = "Finding ideas...";
    try {
      const data = await api("/api/freewrite/ideas", { topic: asked });
      if (asked !== topic) return; // the topic changed while waiting
      status.textContent = "";
      question.textContent = data.question;
      for (const angle of data.angles) list.append(make("li", "", angle));
      // Skills from Today: the skill's title, then where it fits on this topic.
      const tips = Array.isArray(data.skills) ? data.skills : [];
      for (const skill of tips) {
        const li = make("li");
        li.append(make("b", "", skill.title), make("p", "", skill.how));
        skills.append(li);
      }
      el("fw-skills-part").hidden = tips.length === 0;
    } catch (error) {
      if (asked !== topic) return;
      // An error is never shown as the question. Under a used-up budget the banner already
      // explains it, so the status stays empty; any other error is told under the question.
      await budgetWatch.ready;
      if (asked !== topic) return;
      status.textContent = budgetWatch.paused ? "" : error.message;
      question.classList.add("none");
      question.textContent = budgetWatch.paused ? "The question comes back when checks are on again." : "The question could not load just now.";
    }
  }

  async function loadWords(asked) {
    const list = el("fw-words");
    const status = el("fw-words-status");
    list.textContent = "";
    status.textContent = "Finding words...";
    try {
      const data = await api("/api/words/topic", { topic: asked });
      if (asked !== topic) return;
      status.textContent = "";
      for (const word of data.words) {
        if (word.saved) savedPhrases.add(phraseKey(word.phrase));
        const li = make("li");
        li.append(saveChip(word.phrase, { source: "topic", topic: data.topic, phrase: word.phrase }, status), make("span", "meaning", word.meaning));
        list.append(li);
      }
    } catch (error) {
      if (asked === topic) status.textContent = error.message;
    }
  }

  // ---- The parts that are the same for every topic ----

  // "Plan a C1 paragraph in N steps": each step's title, tip and a sentence frame.
  function drawPlan(steps) {
    el("fw-plan-more").querySelector("summary").textContent = "Plan a C1 paragraph in " + steps.length + " steps";
    const list = el("fw-plan");
    list.textContent = "";
    for (const step of steps) {
      const li = make("li");
      li.append(make("b", "", step.title), make("p", "", step.tip), make("p", "frame", step.frame));
      list.append(li);
    }
  }

  function drawTryToUse(phrases) {
    const list = el("fw-try-list");
    list.textContent = "";
    for (const phrase of phrases) {
      const li = make("li", "chip", phrase.phrase);
      if (phrase.meaning) li.title = phrase.meaning;
      list.append(li);
    }
    el("fw-try").hidden = phrases.length === 0;
  }

  function drawWatchOut(watch) {
    el("fw-watch").hidden = !watch;
    if (!watch) return;
    const what = el("fw-watch-what");
    what.textContent = "";
    what.append(make("b", "", watch.label + ". "), watch.what);
    el("fw-watch-slip").textContent = watch.lastSlip ? "Your last slip: “" + watch.lastSlip + "”" : "";
  }

  // ---- Different topic, My own topic ----

  function closeOwnTopic() {
    el("fw-own").hidden = true;
    el("fw-own-open").setAttribute("aria-expanded", "false");
  }

  el("fw-swap").addEventListener("click", async () => {
    el("fw-topic-status").textContent = "";
    try {
      const data = await api("/api/freewrite/topic", { current: topic });
      closeOwnTopic();
      setTopic(data.topic);
    } catch (error) {
      el("fw-topic-status").textContent = error.message;
    }
  });

  el("fw-own-open").addEventListener("click", () => {
    const opening = el("fw-own").hidden;
    el("fw-own").hidden = !opening;
    el("fw-own-open").setAttribute("aria-expanded", String(opening));
    if (opening) el("fw-own-input").focus();
  });

  el("fw-own").addEventListener("submit", async (event) => {
    event.preventDefault();
    el("fw-topic-status").textContent = "";
    try {
      const data = await api("/api/freewrite/topic", { own: el("fw-own-input").value });
      el("fw-own-input").value = "";
      closeOwnTopic();
      setTopic(data.topic);
    } catch (error) {
      el("fw-topic-status").textContent = error.message;
    }
  });

  // ---- Start ----

  async function start() {
    try {
      const data = await api("/api/freewrite");
      for (const key of data.saved) savedPhrases.add(key);
      drawPlan(data.plan);
      el("fw-plan-more").open = false; // folded on every screen, so the page starts short; one tap opens it
      // The help is open where this card sits beside my writing (1100px and up, style.css),
      // and folded on phones, so the writing box is near the top of the page.
      el("fw-help").open = window.matchMedia("(min-width: 1100px)").matches;
      drawTryToUse(data.tryToUse);
      drawWatchOut(data.watchOut);
      setTopic(rememberedTopic() || data.topic);
    } catch (error) {
      // Writing still works without this part.
      el("fw-topic-status").textContent = error.message;
    }
  }

  start();
})();
