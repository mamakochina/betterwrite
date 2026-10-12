// The backup on the Settings page: download all my mistakes and bands as one file
// (GET /api/export), or add them back from such a file (POST /api/import).
// Importing the same file twice adds nothing twice (the server skips what is already there).
const importFile = document.getElementById("import-file");
const backupMessage = document.getElementById("backup-message");

function showBackupMessage(text, kind) {
  backupMessage.textContent = text;
  backupMessage.className = "form-message " + (kind || "");
}

importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  if (!file) return;
  try {
    const response = await fetch("/api/import", { method: "POST", body: await file.text() });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      showBackupMessage("Import failed: " + (data.error || "the server rejected the file."), "warning");
    } else {
      showBackupMessage("Imported " + data.added + " events (" + data.skipped + " already there).", "ok");
    }
  } catch (error) {
    showBackupMessage("Could not import that file.", "warning");
  }
  importFile.value = ""; // lets you pick the same file again
});
