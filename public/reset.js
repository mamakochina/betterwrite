// The "Start fresh" section on the Settings page: asks once, then deletes all my learning
// data (POST /api/reset) and goes to the home page, which sends me to the setup screen.

const resetButton = document.getElementById("reset-button");
const resetMessage = document.getElementById("reset-message");

resetButton.addEventListener("click", async () => {
  const sure = confirm("Delete all your progress, writing, ledger and word bank, and start again? This cannot be undone.");
  if (!sure) return;

  resetButton.disabled = true;
  resetButton.textContent = "Resetting...";
  resetMessage.textContent = "";
  try {
    const response = await fetch("/api/reset", { method: "POST" });
    if (!response.ok) throw new Error((await response.json()).error);
    location.href = "index.html";
  } catch (error) {
    resetMessage.textContent = error.message || "Could not reset your data. Check that the server is running, then try again.";
    resetButton.disabled = false;
    resetButton.textContent = "Reset all my data";
  }
});
