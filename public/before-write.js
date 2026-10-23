// "Start here: get ready to write" on the Free write page: today's topic ("Different topic",
// "My own topic"), a question and 3 ideas for the topic (the small model, once per topic), the
// plan of a C1 paragraph (6 steps, with how much to write; "Check my plan" is plan-check.js),
// 6 words for the topic (save chips, word-chips.js; "More words" for new ones, more-words.js).
// The help is three numbered tabs: 1 Ideas, 2 Plan, 3 Words. Only the selected one shows, so all
// three are in view on arrival. Ideas is selected first (write.html).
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

  // ---- The three tabs: 1 Ideas, 2 Plan, 3 Words ----

  const STEPS = ["fw-help", "fw-plan-more", "fw-words-more"]; // the panels' ids, in order
  const tabOf = (id) => el("tab-" + id);
  const shownSteps = () => STEPS.filter((id) => !tabOf(id).hidden);

  // Selects one tab and shows only its panel (a tab that is hidden cannot be selected).
  function selectStep(id) {
    if (tabOf(id).hidden) return;
    for (const step of STEPS) {
      const on = step === id;
      tabOf(step).setAttribute("aria-selected", String(on));
      tabOf(step).tabIndex = on ? 0 : -1;
      el(step).hidden = !on;
    }
  }

  // Brings the tab bar into view. Wide screens: the side panel scrolls so the bar is at its
  // top. Under 1200px the panel is below the writing, so the page scrolls to the card.
  function showTabBar() {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = calm ? "auto" : "smooth";
    const side = document.querySelector(".write-side");
    if (window.matchMedia("(min-width: 1200px)").matches) {
      const bar = el("before").querySelector(".start-tabs").getBoundingClientRect();
      const top = side.getBoundingClientRect().top;
      side.scrollBy({ top: bar.top - top - 8, behavior });
    } else {
      el("before").scrollIntoView({ block: "start", behavior });
    }
  }

  for (const id of STEPS) {
    const tab = tabOf(id);
    tab.addEventListener("click", () => selectStep(id));
    // Arrow keys, Home and End move between the tabs that are shown.
    tab.addEventListener("keydown", (event) => {
      const list = shownSteps();
      const at = list.indexOf(id);
      const to = event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 : -1;
      if (to < 0 || to >= list.length) return;
      event.preventDefault();
      tabOf(list[to]).focus();
      selectStep(list[to]);
    });
  }

  // "Next: ..." at the end of a panel: the next tab, with the tab bar kept in view.
  for (const button of document.querySelectorAll(".start-next")) {
    button.addEventListener("click", () => {
      selectStep(button.dataset.next);
      tabOf(button.dataset.next).focus({ preventScroll: true });
      showTabBar();
    });
  }

  // The Ideas tab and its small "1 Ideas" button (under 1200px) show together. A hidden tab
  // does not count, so the others are numbered again by CSS. If Ideas was selected, Plan is.
  function showIdeasTab(show) {
    tabOf("fw-help").hidden = !show;
    document.querySelector('.help-btn[data-fold="fw-help"]').hidden = !show;
    if (!show && !el("fw-help").hidden) selectStep("fw-plan-more");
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
    showIdeasTab(true);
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
      // Nothing to show: no empty Ideas tab (the other tabs are numbered again).
      showIdeasTab(angles.length > 0 || tips.length > 0);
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
      showIdeasTab(false);
      question.classList.add("none");
      question.textContent = budgetWatch.paused ? "The question comes back when checks are on again." : "No question for this topic today. Write about it in your own way: any angle is fine.";
    }
  }

  // "More words" under the list: 6 new words for the same topic (more-words.js).
  const moreWords = moreWordsButton({ button: el("fw-more-words"), list: el("fw-words"), status: el("fw-words-status"), api });

  async function loadWords(asked) {
    const list = el("fw-words");
    const status = el("fw-words-status");
    list.textContent = "";
    moreWords.stop();
    status.textContent = "Finding words…";
    try {
      const data = await api("/api/words/topic", { topic: asked });
      if (asked !== topic) return;
      status.textContent = "";
      drawTopicWordList(list, data, status);
      moreWords.start(data.topic);
    } catch (error) {
      console.error("Before you write: no words for this topic:", error.message);
      if (asked === topic) status.textContent = "No words for this topic just now. Write without them, or try a different topic.";
    }
  }

  // The words from Learn (practising or learned) that I do not own yet (up to 3, oldest first), to
  // try in this text. They are in my word bank, so a check sees if I use them right.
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
  // select that tab and scroll the page to the card.
  for (const button of document.querySelectorAll(".help-btn")) {
    button.addEventListener("click", () => {
      selectStep(button.dataset.fold);
      showTabBar();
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
      setPageLevel(data.level); // "against B2" and the other fixed texts name the level
      drawPlan(data.plan, data.planWords);
      document.dispatchEvent(new CustomEvent("freewrite-loaded", { detail: data }));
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
