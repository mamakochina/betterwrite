// The Contact us form: sends the message to POST /api/contact (the admin reads it on the Accounts page).
(function () {
  const form = document.getElementById("contact-form");
  const send = document.getElementById("c-send");
  const status = document.getElementById("c-status");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = {
      name: form.name.value,
      email: form.email.value,
      message: form.message.value,
      website: form.website.value,
    };
    if (body.message.trim().length < 5) {
      status.textContent = "Write your message first.";
      form.message.focus();
      return;
    }
    send.disabled = true;
    status.textContent = "Sending…";
    try {
      const response = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const answer = await response.json().catch(() => ({}));
      if (response.ok) {
        form.reset();
        status.textContent = "Thank you! Your message was sent.";
      } else {
        status.textContent = answer.error || "Your message could not be sent just now. Please try again later.";
      }
    } catch {
      status.textContent = "Your message could not be sent. Check your internet connection, then try again. Your text is still here.";
    }
    send.disabled = false;
  });
})();
