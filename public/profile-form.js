// The target-level and goal form, used by setup.html (first launch) and settings.html.
// The form's data-mode says which one: "setup" or "settings".
const form = document.getElementById("profile-form");
const mode = form.dataset.mode;
const message = document.getElementById("message");

function showMessage(text, kind) {
  message.textContent = text;
  message.className = kind || "";
}

function choose(name, value) {
  const input = form.querySelector('input[name="' + name + '"][value="' + value + '"]');
  if (input) input.checked = true;
}

async function loadProfile() {
  try {
    const response = await fetch("/api/profile");
    const { profile } = await response.json().catch(() => ({}));
    if (mode === "setup" && profile) {
      location.replace("index.html"); // setup is done already, so skip it
      return;
    }
    if (profile) {
      choose("targetLevel", profile.targetLevel);
      choose("goal", profile.goal);
    }
  } catch {
    showMessage("Could not load your saved choices. Check that the server is running.", "warning");
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const targetLevel = data.get("targetLevel");
  const goal = data.get("goal");
  if (!targetLevel || !goal) {
    showMessage("Please choose both a target level and a goal.", "warning");
    return;
  }
  try {
    const response = await fetch("/api/profile", {
      method: "PUT",
      body: JSON.stringify({ targetLevel, goal }),
    });
    const result = await response.json().catch(() => {
      throw new Error("The server did not understand the request. Restart it (npm start) and try again.");
    });
    if (!response.ok) throw new Error(result.error || "Could not save.");
    if (mode === "setup") {
      location.href = "placement.html"; // first launch: the placement check comes next (once)
    } else {
      showMessage("Saved. Your next analysis and blueprint will use these.", "ok");
    }
  } catch (error) {
    showMessage(error.message || "Could not save. Try again.", "warning");
  }
});

loadProfile();
