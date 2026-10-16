// "Before you write" on the Free write page: today's topic ("Different topic", "My own topic"),
// a question and 3 ideas for the topic (the small model, once per topic), the plan of a C1
// paragraph (6 steps, with how much to write; "Check my plan" is plan-check.js), 6 words for the
// topic (save chips, word-chips.js), and my mission for this text in the writing card (a skill
// from Today, a habit from My ledger, a phrase from my word bank; mission.js picks it).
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

  // ---- The parts that are the same for every topic ----

  // "Plan a C1 paragraph": each step's title, how much to write, tip and a sentence frame.
  // words = { min, max }: the length the steps add up to.
  function drawPlan(steps, words) {
    el("fw-plan-more").querySelector("summary").textContent = "Plan a C1 paragraph in " + steps.length + " steps";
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

  // "Your mission for this text": one row of chips, each with a coloured verb (yellow Show =
  // Today, pink Avoid = mistakes, violet Try = words). A tap on a chip shows its detail line
  // under the row; a second tap hides it. The goals go with the check
  // (window.freeWriteMission, read by script.js), so the result can report on them.
  function drawMission(mission) {
    const list = el("mission-list");
    const detail = el("mission-detail");
    list.textContent = "";
    detail.hidden = true;
    detail.textContent = "";
    let open = null;
    const chip = (kind, verb, what, more) => {
      const li = make("li", "mission-" + kind);
      const button = make("button", "mission-chip");
      button.type = "button";
      button.setAttribute("aria-expanded", "false");
      button.append(make("b", "mission-verb", verb), " ", make("span", "mission-what", what));
      button.addEventListener("click", () => {
        const closing = open === button;
        if (open) open.setAttribute("aria-expanded", "false");
        open = closing ? null : button;
        button.setAttribute("aria-expanded", String(!closing));
        detail.hidden = closing;
        detail.textContent = closing ? "" : more;
      });
      li.append(button);
      list.append(li);
    };
    if (mission.skill) chip("skill", "Show", mission.skill.title, "A skill from your ladder on Today.");
    if (mission.habit) {
      const times = mission.habit.errors === 1 ? "1 time" : mission.habit.errors + " times";
      chip("habit", "Avoid", mission.habit.title, times + " in your writing so far." + (mission.habit.lastSlip ? " Your last slip: “" + mission.habit.lastSlip + "”" : ""));
    }
    if (mission.phrase) chip("phrase", "Try", "“" + mission.phrase.phrase + "”", mission.phrase.meaning || "From your word bank.");
    el("mission").hidden = list.children.length === 0;
    window.freeWriteMission = {
      skillId: mission.skill ? mission.skill.id : null,
      pattern: mission.habit ? mission.habit.pattern : null,
      phraseId: mission.phrase ? mission.phrase.id : null,
    };
  }

  // Plan / Ideas / Words: open that fold in the side panel. On wide screens the panel is
  // beside the writing, so it only scrolls itself; under 1200px it is below the writing card,
  // so the page scrolls to the fold.
  for (const button of document.querySelectorAll(".help-btn")) {
    button.addEventListener("click", () => {
      const fold = el(button.dataset.fold);
      fold.open = true;
      const wide = window.matchMedia("(min-width: 1200px)").matches;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      fold.scrollIntoView({ block: wide ? "nearest" : "start", behavior: calm ? "auto" : "smooth" });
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
      if (data.mission) drawMission(data.mission);
      setTopic(rememberedTopic() || data.topic);
    } catch (error) {
      // Writing still works without this part.
      console.error("Before you write could not load:", error.message);
      el("fw-topic-status").textContent = "The topic could not load. You can still write about anything you like.";
    }
  }

  start();
})();
