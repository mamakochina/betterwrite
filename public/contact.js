// The Contact us page: builds the email link from its parts (see contact.html).
(function () {
  const address = ["benajiba.ayoub", "gmail.com"].join("@");
  const link = document.getElementById("contact-mail");
  link.href = "mailto:" + address + "?subject=" + encodeURIComponent("BetterWrite");
  link.hidden = false;
  const note = document.getElementById("contact-address");
  note.textContent = "Or write to " + address + ".";
  note.hidden = false;
})();
