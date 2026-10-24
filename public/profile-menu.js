// The profile block in the left sidebar (the top bar on phones, and on Setup and Placement): it shows the name of the
// profile I am in, and opens a small menu to switch profile, open the kept Guest profile, or
// add a profile for a friend. The server keeps the choice in the cookie "bw_profile".
// With Clerk sign-in on (the server says signedIn), each person has their own account: the block says "Signed in"
// and the menu becomes the account menu (the email, "Manage your account" and "Sign out", from clerk-load.js).
// It also gives the page scripts profileKeySuffix(), so things saved in this browser (the Free
// write draft and topic) are kept apart for each profile. AYB (profile 1) has no suffix, so
// what was saved before profiles existed still belongs to AYB.
(function () {
  function currentId() {
    const match = document.cookie.match(/(?:^|;\s*)bw_profile=(\d+)/);
    return match ? match[1] : "1";
  }
  window.profileKeySuffix = function () {
    const id = currentId();
    return id === "1" ? "" : "-p" + id;
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  async function send(path, body) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "That did not work. Try again.");
    return data;
  }

  function kindOf(person) {
    if (person.id === 1) return "ayb";
    return person.isGuest ? "guest" : "friend";
  }

  function start() {
    const column = document.querySelector(".site-header .col");
    if (!column) return;

    // The button: a round initial, the word "Profile" and the name in bold, a chevron.
    const button = el("button", "profile-btn");
    button.type = "button";
    button.setAttribute("popovertarget", "profile-menu");
    const avatar = el("span", "profile-avatar", "");
    avatar.setAttribute("aria-hidden", "true");
    const words = el("span", "profile-words");
    const label = el("span", "profile-label", "Profile");
    const name = el("span", "profile-name", "");
    words.append(label, name);
    button.append(avatar, words);
    const brand = column.querySelector(".brand");
    if (brand) brand.after(button);
    else column.prepend(button);

    // The menu: a native popover, centred on the screen.
    const menu = el("section", "profile-menu");
    menu.id = "profile-menu";
    menu.setAttribute("popover", "");
    menu.setAttribute("aria-labelledby", "profile-menu-title");
    const title = el("h2", "profile-menu-title", "Who is writing?");
    title.id = "profile-menu-title";
    const list = el("ul", "profile-list");
    const guestButton = el("button", "secondary profile-guest", "Guest profile");
    guestButton.type = "button";
    const guestNote = el("p", "profile-note", "A kept profile with no data, to try the app as a new person.");
    const form = el("form", "profile-add");
    const field = el("label", "profile-add-label", "Add a profile for a friend");
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 30;
    input.autocomplete = "off";
    input.placeholder = "Name";
    field.append(input);
    const addButton = el("button", "", "Add");
    addButton.type = "button"; // not "submit": the page's own form keeps the only submit button
    form.append(field, addButton);
    const message = el("p", "form-message profile-message", "");
    message.setAttribute("role", "status");
    // The account menu (Clerk sign-in on): who is signed in, and what they can do.
    const account = el("div", "profile-account");
    account.hidden = true;
    const accountEmail = el("p", "profile-note profile-email", "");
    const accountButtons = el("div", "profile-account-buttons");
    const manageButton = el("button", "secondary", "Manage your account");
    manageButton.type = "button";
    const signOutButton = el("button", "", "Sign out");
    signOutButton.type = "button";
    accountButtons.append(manageButton, signOutButton);
    account.append(accountEmail, accountButtons);
    manageButton.addEventListener("click", () => {
      menu.hidePopover();
      if (window.bwAuth) window.bwAuth.openAccount();
    });
    signOutButton.addEventListener("click", () => {
      signOutButton.disabled = true;
      if (window.bwAuth) window.bwAuth.signOut();
    });
    menu.append(title, list, guestButton, guestNote, form, account, message);
    document.body.append(menu);

    let state = null;

    function drawAccount() {
      const { current, email } = state;
      label.textContent = "Signed in";
      button.setAttribute("aria-label", "Your account: " + current.name + ". Open the account menu.");
      title.textContent = "Your account";
      list.hidden = guestButton.hidden = guestNote.hidden = form.hidden = true;
      accountEmail.textContent = email ? current.name + " · " + email : current.name;
      account.hidden = false;
    }

    function draw() {
      const { current, people } = state;
      name.textContent = current.name;
      avatar.textContent = current.name.trim().charAt(0).toUpperCase();
      button.dataset.kind = kindOf(current);
      if (state.signedIn) return drawAccount();
      button.setAttribute("aria-label", "Profile: " + current.name + ". Open the profile menu.");
      list.textContent = "";
      for (const person of people) {
        if (person.isGuest) continue; // the Guest has its own button
        const item = el("li");
        const choose = el("button", "profile-item");
        choose.type = "button";
        choose.dataset.kind = kindOf(person);
        const initial = el("span", "profile-avatar", person.name.trim().charAt(0).toUpperCase());
        initial.setAttribute("aria-hidden", "true");
        const text = el("span", "profile-item-name", person.name);
        choose.append(initial, text);
        if (person.id === current.id) {
          choose.append(el("span", "profile-active", "Active"));
          choose.setAttribute("aria-current", "true");
        }
        choose.addEventListener("click", () => switchTo(() => send("/api/profiles/switch", { id: person.id }), person.id === current.id));
        item.append(choose);
        list.append(item);
      }
      guestButton.textContent = current.isGuest ? "Guest profile (active)" : "Guest profile";
    }

    // Runs one profile change; when it works, go to Today (a profile with no level yet is sent
    // to setup by profile-guard.js).
    async function switchTo(action, alreadyHere) {
      if (alreadyHere) {
        menu.hidePopover();
        return;
      }
      message.textContent = "";
      try {
        await action();
        location.href = "index.html";
      } catch (error) {
        message.textContent = error.message;
      }
    }

    guestButton.addEventListener("click", () => switchTo(() => send("/api/profiles/guest"), state?.current.isGuest));
    const addProfile = () => switchTo(() => send("/api/profiles", { name: input.value }), false);
    addButton.addEventListener("click", addProfile);
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      addProfile();
    });

    fetch("/api/profiles")
      .then((response) => response.json())
      .then((data) => {
        state = data;
        draw();
      })
      .catch(() => {
        // If the server cannot answer, leave the block empty; the rest of the page still works.
        button.hidden = true;
      });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
