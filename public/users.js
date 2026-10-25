// The private Accounts page (admin only): the list from GET /api/admin/users. Counts and dates only, never anyone's writing.
(function () {
  const status = document.getElementById("us-status");
  const body = document.getElementById("us-body");
  const list = document.getElementById("us-list");

  const DAY = 24 * 60 * 60 * 1000;

  // "today", "yesterday", "3 days ago", else "12 Sep".
  function when(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const days = Math.floor((Date.now() - date.getTime()) / DAY);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 14) return days + " days ago";
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }

  function fact(label, value) {
    const wrap = document.createElement("div");
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = value;
    wrap.append(term, detail);
    return wrap;
  }

  function draw(data) {
    const s = data.summary;
    document.getElementById("us-summary").textContent =
      s.accounts + (s.accounts === 1 ? " account" : " accounts") + " · " + s.activeThisWeek + " active this week · " + s.joinedThisWeek + " new this week";
    list.replaceChildren();
    for (const account of data.accounts) {
      const item = document.createElement("li");
      item.className = "us-item";
      const name = document.createElement("h2");
      name.textContent = account.name;
      const who = document.createElement("p");
      who.className = "us-email";
      who.textContent = account.email || (account.signedUp ? "Signed in without a checked email" : "Old profile, no sign-in yet");
      const facts = document.createElement("dl");
      facts.append(
        fact("Level", account.level || "Not set up yet"),
        fact("Last active", account.lastActive ? when(account.lastActive) : "never"),
        fact("Joined", account.joined ? when(account.joined) : ""),
        fact("Task tries", String(account.tries)),
        fact("Skills passed", String(account.skillsPassed)),
        fact("Free writes", String(account.freeWrites)),
        fact("AI checks", String(account.aiChecks)),
      );
      item.append(name, who, facts);
      list.append(item);
    }
    status.hidden = true;
    body.hidden = false;
  }

  function drawMessages(messages) {
    const box = document.getElementById("us-messages");
    box.replaceChildren();
    document.getElementById("us-msg-empty").hidden = messages.length > 0;
    for (const m of messages) {
      const item = document.createElement("li");
      item.className = "us-item";
      const head = document.createElement("h3");
      head.textContent = (m.name || "No name") + (m.email ? " · " + m.email : "");
      const date = document.createElement("p");
      date.className = "us-email";
      date.textContent = when(m.createdAt);
      const text = document.createElement("p");
      text.className = "us-msg";
      text.textContent = m.message;
      item.append(head, date, text);
      box.append(item);
    }
  }

  async function load() {
    try {
      const response = await fetch("/api/admin/users");
      if (response.status === 403) {
        status.textContent = "The list of accounts is for the owner only.";
        return;
      }
      if (!response.ok) throw new Error();
      draw(await response.json());
      const mine = await fetch("/api/admin/messages");
      if (mine.ok) drawMessages((await mine.json()).messages || []);
    } catch {
      status.textContent = "Could not load the accounts just now. Wait a moment, then reload the page.";
    }
  }

  load();
})();
