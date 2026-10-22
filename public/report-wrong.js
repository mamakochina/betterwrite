// "Helpful" / "Not helpful": two small quiet buttons under a piece of feedback. They tell the
// problem log (POST /api/report) which feedback helped and which did not, so the prompts and the
// curriculum can be improved later. A vote never changes my result, my pass or my progress.
//
//   feedbackButtons(target, context, options)
//
// target = the element the buttons are added to (at its end). context = what the server needs to
// know which feedback this is, sent as it is with the vote:
//   Today:      { where: "feedback", taskId, itemId }          a "What to fix" item or a met point
//               { where: "c1_change", taskId, changeIndex }    a numbered change in the C1 version
//               { where: "hint", taskId, itemId, rung, hintText }
//               { where: "explain", taskId, itemId, explainIndex }   an "I don't understand" reply
//               { where: "coach", taskId, itemId (the point's key), turn }   a line of the coach in Fix it together
//               { where: "think", skillId, topic, taskId? }          a Think first result
//   Free write: { where: "free_write_issue", issue, text }     issue = { pattern, quote, explanation, sentence }
//               { where: "free_write_hint", issue, rung, hintText }
//   Learn:      { where: "learn_game", gameId, words }          a whole game (rated on its last screen)
//               { where: "learn_page", words }                   the Learn page
// options.folded = a label ("Rate this note"): the two buttons start hidden behind one quiet link
// with that label, so a note shows one real action (Free write notes). Returns the buttons' element.
// options.onVote(vote) runs after a vote is saved ("helpful" or "not_helpful"): Today opens the example
// of a point after a "Not helpful".
//
// "Helpful" saves at once. "Not helpful" opens a small box in the page (no pop-up): why, an
// optional note, "Send" and "Cancel". One vote per point: the other button changes it, and the
// server keeps the newest. If saving fails, a calm line says so and my choice stays in the box.
// All text is added as plain text, never as HTML.

const FEEDBACK_REASONS = [
  ["got_it_wrong", "The coach got this wrong"],
  ["dont_understand", "I don't understand it"],
  ["something_else", "Something else"],
];
const HINT_REASON = ["gives_away_answer", "It gives away the answer"];
const LEARN_REASONS = [
  ["unclear_or_wrong", "Something was wrong or unclear"],
  ["too_hard", "Too hard"],
  ["too_easy", "Too easy"],
  ["something_else", "Something else"],
];
const FEEDBACK_NOTE_MAX = 300; // the server cuts the note to the same size
const FEEDBACK_THANKS = "Thanks, saved. It does not change your result.";
let feedbackCount = 0; // gives each box its own radio group

function feedbackNode(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function feedbackButtons(target, context, options = {}) {
  const root = feedbackNode("div", "fb");
  const row = feedbackNode("div", "fb-row");
  // Folded: one link opens the buttons, and the keyboard moves to "Helpful".
  let opener = null;
  if (options.folded) {
    opener = feedbackNode("button", "fb-open", options.folded);
    opener.type = "button";
    opener.setAttribute("aria-expanded", "false");
    row.hidden = true;
  }
  const helpful = feedbackNode("button", "fb-btn", "Helpful");
  const notHelpful = feedbackNode("button", "fb-btn", "Not helpful");
  const status = feedbackNode("span", "fb-status");
  for (const button of [helpful, notHelpful]) {
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
  }
  notHelpful.setAttribute("aria-expanded", "false");
  status.setAttribute("role", "status");
  row.append(helpful, notHelpful, status);

  // The box that opens under "Not helpful".
  const box = feedbackNode("div", "fb-box");
  box.hidden = true;
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Why was this not helpful?");
  const group = "fb-reason-" + ++feedbackCount;
  const reasons = feedbackNode("fieldset", "choices fb-reasons");
  const isHint = context.where === "hint" || context.where === "free_write_hint";
  const isLearn = context.where === "learn_game" || context.where === "learn_page";
  reasons.append(feedbackNode("legend", "", isLearn ? "What was the problem?" : "What was wrong with it?"));
  const list = isLearn ? LEARN_REASONS : isHint ? [...FEEDBACK_REASONS, HINT_REASON] : FEEDBACK_REASONS;
  for (const [value, label] of list) {
    const choice = feedbackNode("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = group;
    radio.value = value;
    choice.append(radio, label);
    reasons.append(choice);
  }
  const noteLabel = feedbackNode("label", "fb-note-label", "Anything to add? (optional)");
  const note = document.createElement("textarea");
  note.rows = 2;
  note.maxLength = FEEDBACK_NOTE_MAX;
  note.className = "fb-note";
  noteLabel.append(note);
  const actions = feedbackNode("div", "fb-actions");
  const send = feedbackNode("button", "btn slim", "Send");
  const cancel = feedbackNode("button", "btn quiet slim", "Cancel");
  send.type = "button";
  cancel.type = "button";
  actions.append(send, cancel);
  const problem = feedbackNode("p", "fb-problem");
  problem.setAttribute("role", "status");
  box.append(reasons, noteLabel, actions, problem);
  if (opener) {
    root.append(opener);
    opener.addEventListener("click", () => {
      opener.hidden = true;
      row.hidden = false;
      opener.setAttribute("aria-expanded", "true");
      helpful.focus();
    });
  }
  root.append(row, box);

  let vote = null; // the vote that is saved: "helpful", "not_helpful", or null

  function showVote() {
    helpful.setAttribute("aria-pressed", String(vote === "helpful"));
    notHelpful.setAttribute("aria-pressed", String(vote === "not_helpful"));
    helpful.textContent = vote === "helpful" ? "✓ Helpful" : "Helpful";
    notHelpful.textContent = vote === "not_helpful" ? "✓ Not helpful" : "Not helpful";
  }

  function setBox(open) {
    box.hidden = !open;
    notHelpful.setAttribute("aria-expanded", String(open));
    problem.textContent = "";
  }

  // Sends one vote. Returns true when it was saved; otherwise shows a calm line in `where`.
  async function post(body, where) {
    let data = null;
    try {
      const response = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...context, ...body }),
      });
      data = await response.json().catch(() => null);
      if (response.ok && data && data.saved) return true;
    } catch {
      data = null;
    }
    where.textContent = data && data.error ? data.error : "That did not save. Check your connection, then try again.";
    return false;
  }

  helpful.addEventListener("click", async () => {
    if (vote === "helpful") return;
    helpful.disabled = true;
    status.textContent = "";
    const saved = await post({ vote: "helpful" }, status);
    helpful.disabled = false;
    if (!saved) return;
    vote = "helpful";
    setBox(false);
    showVote();
    status.textContent = FEEDBACK_THANKS;
    if (options.onVote) options.onVote(vote);
  });

  notHelpful.addEventListener("click", () => {
    const open = box.hidden;
    setBox(open);
    if (open) {
      status.textContent = "";
      const first = reasons.querySelector("input:checked") || reasons.querySelector("input");
      first.focus();
    }
  });

  cancel.addEventListener("click", () => {
    setBox(false);
    notHelpful.focus();
  });

  send.addEventListener("click", async () => {
    const chosen = reasons.querySelector("input:checked");
    if (!chosen) {
      problem.textContent = "Choose what was wrong with it, then press Send.";
      return;
    }
    send.disabled = true;
    problem.textContent = "";
    const saved = await post({ vote: "not_helpful", reason: chosen.value, note: note.value.trim() }, problem);
    send.disabled = false;
    if (!saved) return;
    vote = "not_helpful";
    setBox(false);
    showVote();
    status.textContent = FEEDBACK_THANKS;
    notHelpful.focus();
    if (options.onVote) options.onVote(vote);
  });

  target.append(root);
  return root;
}
