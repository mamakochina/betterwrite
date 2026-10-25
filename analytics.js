// Google Analytics (2026-10-25). It is on only when GA_MEASUREMENT_ID is set (fly.toml online; empty on my laptop and in
// the tests, so nothing is ever tracked there). The ID is public (it is in the page of every site that uses it), so it
// is not a secret. Only the landing page loads the script (public/analytics.js), and only after the visitor says yes.
const ID_SHAPE = /^G-[A-Z0-9]{4,20}$/;

// What the landing page may know: { id } when the ID looks like a GA4 Measurement ID, else { id: "" }.
function publicConfig(env = process.env) {
  const id = String(env.GA_MEASUREMENT_ID || "").trim();
  return { id: ID_SHAPE.test(id) ? id : "" };
}

module.exports = { publicConfig };
