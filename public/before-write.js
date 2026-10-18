// "Start here: get ready to write" on the Free write page: today's topic ("Different topic",
// "My own topic"), a question and 3 ideas for the topic (the small model, once per topic), the
// plan of a C1 paragraph (6 steps, with how much to write; "Check my plan" is plan-check.js),
// 6 words for the topic (save chips, word-chips.js). The help is three numbered rows: 1 Get
// ideas, 2 Plan your paragraph, 3 Pick words to use. Row 1 starts open (write.html).
// Everything from the server is added as plain text, never as HTML.
// Wrapped in one function, so its names never clash with script.js on the same page.
(() => {
  const el = (id) => document.getElementById(id);
  // The topic I picked today stays after a reload (this browser only). A new day starts
  // with the new topic of the day.
  const TOPIC_KEY = "betterwrite-freewrite-topic" + (window.profileKeySuffix ? window.profileKeySuffix() : "");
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
    } catch (error) {
      console.error("Before you write: no answer from the server for " + path + ". Is it running (npm start)?", error);
      throw new Error("The app could not be reached. Check your connection, then try again.");
    }
    const data = await response.json().catch(() => null);
    if (!data) {
      console.error("Before you write: an unreadable answer for " + path + " (status " + response.status + ").");
      throw new Error("That did not work. Try again in a moment.");
    }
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

  // Row 1 and its small "1 Ideas" button (under 1200px) show together. A hidden row does not
  // count, so the others are numbered again by CSS.
  function showIdeasRow(show) {
    el("fw-help").hidden = !show;
    document.querySelector('.help-btn[data-fold="fw-help"]').hidden = !show;
  }

  // The plain line under "Get ideas": what is inside.
  function ideasSubtitle(ideas, skills) {
    if (ideas && skills) return ideas + (ideas === 1 ? " idea" : " ideas") + ", plus skills from Today";
    return ideas ? ideas + (ideas === 1 ? " idea" : " ideas") : "Skills from Today for this topic";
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
    el("fw-ideas-part").hidden = false;
    showIdeasRow(true);
    el("fw-help-sub").textContent = "Finding ideas…";
    status.textContent = "Finding a question and ideas…";
    try {
      const data = await api("/api/freewrite/ideas", { topic: asked });
      if (asked !== topic) return; // the topic changed while waiting
      status.textContent = "";
      question.textContent = data.question;
      const angles = Array.isArray(data.angles) ? data.angles : [];
      for (const angle of angles) list.append(make("li", "", angle));
      el("fw-ideas-part").hidden = angles.length === 0; // no empty "Ideas to get you thinking"
      // Skills from Today: the skill's title, then where it fits on this topic.
      const tips = Array.isArray(data.skills) ? data.skills : [];
      for (const skill of tips) {
        const li = make("li");
        li.append(make("b", "", skill.title), make("p", "", skill.how));
        skills.append(li);
      }
      el("fw-skills-part").hidden = tips.length === 0;
      // Nothing to show: no empty row 1 (the other rows are numbered again).
      el("fw-help-sub").textContent = ideasSubtitle(angles.length, tips.length);
      showIdeasRow(angles.length > 0 || tips.length > 0);
    } catch (error) {
      if (asked !== topic) return;
      // No question and no ideas: one calm line in the question's place, and the empty
      // "Ideas to get you thinking" part is hidden. The server's words go to the console only.
      // Under a used-up budget the banner already explains why.
      console.error("Before you write: no question for this topic:", error.message);
      await budgetWatch.ready;
      if (asked !== topic) return;
      status.textContent = "";
      el("fw-ideas-part").hidden = true;
      showIdeasRow(false);
      question.classList.add("none");
      question.textContent = budgetWatch.paused ? "The question comes back when checks are on again." : "No question for this topic today. Write about it in your own way: any angle is fine.";
    }
  }

  async function loadWords(asked) {
    const list = el("fw-words");
    const status = el("fw-words-status");
    list.textContent = "";
    status.textContent = "Finding words…";
    try {
      const data = await api("/api/words/topic", { topic: asked });
      if (asked !== topic) return;
      status.textContent = "";
      el("fw-words-sub").textContent = data.words.length + " strong words for this topic";
      for (const word of data.words) {
        if (word.saved) savedPhrases.add(phraseKey(word.phrase));
        const li = make("li");
        li.append(saveChip(word.phrase, { source: "topic", topic: data.topic, phrase: word.phrase }, status), make("span", "meaning", word.meaning));
        list.append(li);
      }
    } catch (error) {
      console.error("Before you write: no words for this topic:", error.message);
      if (asked === topic) status.textContent = "No words for this topic just now. Write without them, or try a different topic.";
    }
  }

  // The words I learned in Learn words and do not own yet (up to 3, oldest first), to try in
  // this text. They are in my word bank, so a check sees if I use them right.
  async function loadLearnedWords() {
    try {
      const response = await fetch("/api/words");
      if (!response.ok) return;
      const bank = await response.json();
      const picks = bank.mine.filter((entry) => entry.source === "learn" && entry.status !== "owned").slice(0, 3);
      const list = el("fw-learned");
      list.textContent = "";
      for (const entry of picks) {
        const li = make("li");
        li.append(make("strong", "", entry.phrase), make("span", "meaning", entry.meaning));
        list.append(li);
      }
      el("fw-learned-part").hidden = picks.length === 0;
    } catch (error) {
      console.error("Before you write: no learned words:", error.message);
    }
  }

  // ---- The parts that are the same for every topic ----

  // "Plan your paragraph": each step's title, how much to write, tip and a sentence frame.
  // words = { min, max }: the length the steps add up to.
  function drawPlan(steps, words) {
    el("fw-plan-sub").textContent = steps.length + " steps" + (words ? ", " + words.min + " to " + words.max + " words" : "");
    el("fw-plan-words").textContent = words ? "Together the steps make one paragraph of " + words.min + "-" + words.max + " words." : "";
    const list = el("fw-plan");
    list.textContent = "";
    for (const step of steps) {
      const li = make("li");
      const head = make("p", "plan-head");
      head.append(make("b", "", step.title), make("span", "plan-size", step.size));
      li.append(head, make("p", "", step.tip), make("p", "frame", step.frame));
      list.append(li);
    }
  }

  // "1 Ideas", "2 Plan", "3 Words" (only under 1200px, where the card is below the writing):
  // open that row and scroll the page to it.
  for (const button of document.querySelectorAll(".help-btn")) {
    button.addEventListener("click", () => {
      const fold = el(button.dataset.fold);
      fold.open = true;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      fold.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
    });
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
      drawPlan(data.plan, data.planWords);
      setTopic(rememberedTopic() || data.topic);
      loadLearnedWords();
    } catch (error) {
      // Writing still works without this part.
      console.error("Before you write could not load:", error.message);
      el("fw-topic-status").textContent = "The topic could not load. You can still write about anything you like.";
    }
  }

  start();
})();
