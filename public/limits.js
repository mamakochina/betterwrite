// The "AI limits for other people" section on the Settings page, for the admin only (AYB). It shows what other people
// have spent and lets me pause the AI, change the two dollar caps and give one person their own daily cap
// (GET and POST /api/admin/limits). For anyone else the server answers 403 and the section stays hidden.
(function () {
  const section = document.getElementById("limits-section");
  if (!section) return;
  const message = document.getElementById("limit-message");
  const paused = document.getElementById("limit-paused");
  const daily = document.getElementById("limit-daily");
  const monthly = document.getElementById("limit-monthly");
  const list = document.getElementById("limit-people");

  // Dollars for people: "$0.00", "under $0.01", "$0.61".
  function usd(value) {
    if (value === 0) return "$0.00";
    if (value < 0.01) return "under $0.01";
    return "$" + value.toFixed(2);
  }

  // "0,5" and "$0.50" both mean 0.5. Returns NaN for anything else.
  function parseMoney(text) {
    const cleaned = String(text).trim().replace(/^\$/, "").replace(",", ".");
    return cleaned === "" ? NaN : Number(cleaned);
  }

  function say(text, bad) {
    message.textContent = text;
    message.classList.toggle("limit-ok", !bad && text !== "");
  }

  async function send(body) {
    const response = await fetch("/api/admin/limits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not save that. Try again.");
    return data;
  }

  function drawPerson(person) {
    const item = document.createElement("li");
    item.className = "limit-person";
    const who = document.createElement("div");
    who.className = "limit-who";
    const name = document.createElement("strong");
    name.textContent = person.name || "Profile " + person.id;
    who.append(name);
    if (person.email) {
      const email = document.createElement("span");
      email.className = "limit-email";
      email.textContent = person.email;
      who.append(email);
    }
    const spent = document.createElement("p");
    spent.className = "cost-note limit-spent";
    spent.textContent = "Today " + usd(person.spentTodayUsd) + " of " + usd(person.capUsd) + (person.customCap ? " (your cap for them)" : "") + " · this month " + usd(person.spentMonthUsd);

    const form = document.createElement("div");
    form.className = "limit-row";
    const label = document.createElement("label");
    label.className = "limit-label";
    const labelText = document.createElement("span");
    labelText.textContent = "Daily cap for " + (person.name || "this person") + " ($)";
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.className = "limit-input";
    input.value = String(person.capUsd);
    label.append(labelText, input);
    const set = document.createElement("button");
    set.type = "button";
    set.className = "btn quiet";
    set.textContent = "Set cap";
    set.addEventListener("click", () => {
      const amount = parseMoney(input.value);
      if (!Number.isFinite(amount) || amount < 0) return say("Type an amount in dollars, like 1.50.", true);
      run(() => send({ userId: person.id, dailyUsd: amount }), "Saved. " + (person.name || "They") + " can now use up to " + usd(amount) + " of AI a day.");
    });
    form.append(label, set);
    if (person.customCap) {
      const back = document.createElement("button");
      back.type = "button";
      back.className = "linkbtn";
      back.textContent = "Use the general cap";
      back.addEventListener("click", () => run(() => send({ userId: person.id, dailyUsd: null }), "Saved. " + (person.name || "They") + " follow the general cap again."));
      form.append(back);
    }
    item.append(who, spent, form);
    return item;
  }

  function draw(data) {
    document.getElementById("limit-today").textContent = usd(data.spentTodayUsd);
    document.getElementById("limit-month").textContent = usd(data.spentMonthUsd) + " of " + usd(data.monthlyUsd);
    document.getElementById("limit-people-today").textContent = String(data.peopleToday);
    // The switch shows the admin's own choice; the server setting AI_PAUSED has its own note.
    paused.checked = Boolean(data.paused) && !data.serverPaused;
    document.getElementById("limit-server-paused").hidden = !data.serverPaused;
    daily.value = String(data.dailyUsd);
    monthly.value = String(data.monthlyUsd);
    document.getElementById("limit-resumes").textContent = data.resumes;
    list.replaceChildren(...data.people.map(drawPerson));
    document.getElementById("limit-no-people").hidden = data.people.length > 0;
  }

  async function run(action, done) {
    say("Saving…");
    try {
      draw(await action());
      say(done);
    } catch (error) {
      say(error.message, true);
    }
  }

  paused.addEventListener("change", () => {
    const on = paused.checked;
    run(() => send({ paused: on }), on ? "The AI is paused for everyone except you." : "The AI is on again for everyone.");
  });

  document.getElementById("limit-save").addEventListener("click", () => {
    const dailyUsd = parseMoney(daily.value);
    const monthlyUsd = parseMoney(monthly.value);
    if (!Number.isFinite(dailyUsd) || !Number.isFinite(monthlyUsd)) return say("Type both amounts in dollars, like 0.40 and 40.", true);
    run(() => send({ dailyUsd, monthlyUsd }), "Saved. The new limits work from the next AI call.");
  });

  async function load() {
    try {
      const response = await fetch("/api/admin/limits");
      if (!response.ok) return; // not the admin: the section stays hidden
      draw(await response.json());
      section.hidden = false;
    } catch {
      // not sure who this is: stay hidden
    }
  }
  load();
})();
