// Checks the AI's answer against our rules. Never trusts the AI.
// validateAnalysis returns a list of problems. An empty list means the answer is valid.
const { BANDS } = require("./config");
const { PATTERN_IDS, CORRECT_USE_IDS } = require("./patterns");
const { plainWords } = require("./plain-words");
const { tidyQuestionList } = require("./think-questions");
const { MOVES, FAULTS, moveById } = require("./reasoning");

// Treat any run of spaces/new lines as one space, so line breaks don't cause false alarms.
function squash(text) {
  return text.replace(/\s+/g, " ").trim();
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "";
}

function validateAnalysis(result, essay) {
  const problems = [];

  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    return ["The answer is not a JSON object."];
  }

  const essayText = squash(essay);

  if (!BANDS.includes(result.band)) {
    problems.push("band is not an allowed value: " + JSON.stringify(result.band));
  }

  if (!isNonEmptyString(result.band_evidence)) {
    problems.push("band_evidence is missing.");
  }

  // Optional, so older saved results still pass. Shown on the page when present.
  if (result.target_feedback !== undefined && !isNonEmptyString(result.target_feedback)) {
    problems.push("target_feedback must be a non-empty string when present.");
  }

  if (!Array.isArray(result.strengths) || result.strengths.length < 1 || result.strengths.length > 3) {
    problems.push("strengths must be a list of 1 to 3 items.");
  } else if (!result.strengths.every(isNonEmptyString)) {
    problems.push("every strength must be a non-empty string.");
  }

  if (!Array.isArray(result.issues) || result.issues.length > 3) {
    problems.push("issues must be a list of at most 3 items.");
  } else {
    result.issues.forEach((issue, i) => {
      const label = "issues[" + i + "]";
      if (!issue || !PATTERN_IDS.includes(issue.pattern)) {
        problems.push(label + ": unknown pattern tag.");
      }
      if (!issue || !isNonEmptyString(issue.explanation)) {
        problems.push(label + ": explanation is missing.");
      }
      if (!issue || !isNonEmptyString(issue.quote)) {
        problems.push(label + ": quote is missing.");
      } else if (!essayText.includes(squash(issue.quote))) {
        problems.push(label + ": quote is not in the essay: " + JSON.stringify(issue.quote));
      }
    });
  }

  if (!Array.isArray(result.mistakes)) {
    problems.push("mistakes must be a list.");
  } else {
    result.mistakes.forEach((mistake, i) => {
      const label = "mistakes[" + i + "]";
      if (!mistake || !PATTERN_IDS.includes(mistake.pattern)) {
        problems.push(label + ": unknown pattern tag.");
      }
      if (!mistake || !isNonEmptyString(mistake.sentence)) {
        problems.push(label + ": sentence is missing.");
      } else if (!essayText.includes(squash(mistake.sentence))) {
        problems.push(label + ": sentence is not in the essay: " + JSON.stringify(mistake.sentence));
      }
    });
  }

  // Optional, so older saved results still pass. Same checks as mistakes, and only
  // patterns that have a clear "correct use" are allowed.
  if (result.correct_uses !== undefined) {
    if (!Array.isArray(result.correct_uses)) {
      problems.push("correct_uses must be a list.");
    } else {
      result.correct_uses.forEach((use, i) => {
        const label = "correct_uses[" + i + "]";
        if (!use || !CORRECT_USE_IDS.includes(use.pattern)) {
          problems.push(label + ": pattern cannot be tagged as a correct use.");
        }
        if (!use || !isNonEmptyString(use.sentence)) {
          problems.push(label + ": sentence is missing.");
        } else if (!essayText.includes(squash(use.sentence))) {
          problems.push(label + ": sentence is not in the essay: " + JSON.stringify(use.sentence));
        }
      });
    }
  }

  return problems;
}

// The thinking questions of a Free write analysis, tidied in place. An issue about an idea is
// tagged "other" (it is not a grammar or word mistake), and only that kind of issue keeps
// questions; target_questions are kept only when there is a target_feedback they belong to.
// Each list follows the question rule (think-questions.js), and a grammar word is swapped for
// plain words like in any other text I read. A missing or broken field becomes an empty list and
// never rejects the analysis (older saved results have none). Every drop adds a note to `notes`.
// level = my target level (plain-words.js).
function tidyAnalysisQuestions(analysis, text, level, notes) {
  const plain = (questions, label) =>
    questions.map((question, i) => {
      const { text: swappedText, swapped } = plainWords(question, text, level);
      if (swapped.length > 0) notes.push(label + "." + i + ": grammar words swapped for plain words: " + swapped.join(", "));
      return swappedText;
    });
  (Array.isArray(analysis.issues) ? analysis.issues : []).forEach((issue, i) => {
    const asked = Array.isArray(issue.questions) ? issue.questions : [];
    const label = "issues[" + i + "].questions";
    issue.questions = [];
    if (asked.length === 0) return;
    if (issue.pattern !== "other") {
      notes.push(label + ": removed, only an idea issue (tag other) has questions: " + JSON.stringify(asked));
      return;
    }
    issue.questions = plain(tidyQuestionList(asked, { label, notes }), label);
  });
  const asked = Array.isArray(analysis.target_questions) ? analysis.target_questions : [];
  analysis.target_questions = [];
  if (asked.length === 0) return;
  if (!isNonEmptyString(analysis.target_feedback)) {
    notes.push("target_questions: removed, there is no target feedback: " + JSON.stringify(asked));
    return;
  }
  analysis.target_questions = plain(tidyQuestionList(asked, { label: "target_questions", notes }), "target_questions");
}

// The thinking tags of a Free write analysis, tidied in place: `move` and `fault` (ids of reasoning.js) on every
// note about an idea, and target_move, target_fault and target_quote when the target feedback is about ideas.
// A note about an idea is the page's own rule (public/script.js isIdeaIssue): tagged "other" and it kept questions,
// so call this AFTER tidyAnalysisQuestions(). Rules, all quiet (never a rejected check, older saved results have
// none; every change adds a note to `notes`):
//   - a note that is not about an idea has no tags, and the target has none when it kept no questions;
//   - an unknown move or fault becomes "" (a fault from the Think first list only is unknown here too);
//   - a fault with no move gets its own move; a fault that belongs to another move than the one given is dropped
//     (the move stays: it is what the Practice offer reads);
//   - target_quote must be found in the text, else all three target tags are dropped (a tag with no words to point
//     at cannot be told apart from the same text checked again).
function tidyThinking(analysis, text, notes) {
  const essay = squash(text);
  const faultOf = (id) => FAULTS.find((fault) => fault.id === id);
  const tidyPair = (move, fault, label) => {
    let m = typeof move === "string" ? move : "";
    let f = typeof fault === "string" ? fault : "";
    if (m !== "" && !moveById(m)) {
      notes.push(label + ".move: dropped unknown " + JSON.stringify(m));
      m = "";
    }
    if (f !== "" && !faultOf(f)) {
      notes.push(label + ".fault: dropped unknown " + JSON.stringify(f));
      f = "";
    }
    if (f !== "" && m === "") m = faultOf(f).move;
    else if (f !== "" && faultOf(f).move !== m) {
      notes.push(label + ".fault: dropped " + JSON.stringify(f) + ", it belongs to move " + faultOf(f).move + ", not " + m);
      f = "";
    }
    return { move: m, fault: f };
  };
  const noTags = (label, move, fault) => {
    if ((typeof move === "string" && move !== "") || (typeof fault === "string" && fault !== "")) notes.push(label + ": tags dropped, it is not an idea note");
    return { move: "", fault: "" };
  };

  (Array.isArray(analysis.issues) ? analysis.issues : []).forEach((issue, i) => {
    if (!issue || typeof issue !== "object") return;
    const label = "issues[" + i + "]";
    const aboutIdea = issue.pattern === "other" && Array.isArray(issue.questions) && issue.questions.length > 0;
    Object.assign(issue, aboutIdea ? tidyPair(issue.move, issue.fault, label) : noTags(label, issue.move, issue.fault));
  });

  const aboutIdea = isNonEmptyString(analysis.target_feedback) && Array.isArray(analysis.target_questions) && analysis.target_questions.length > 0;
  const pair = aboutIdea ? tidyPair(analysis.target_move, analysis.target_fault, "target") : noTags("target", analysis.target_move, analysis.target_fault);
  const quote = typeof analysis.target_quote === "string" ? squash(analysis.target_quote) : "";
  const found = quote !== "" && essay.includes(quote);
  if (pair.move !== "" && !found) notes.push("target: tags dropped, target_quote is not in the text: " + JSON.stringify(quote));
  else if (pair.move === "" && quote !== "") notes.push("target_quote: dropped, there is no target move");
  const keep = pair.move !== "" && found;
  analysis.target_move = keep ? pair.move : "";
  analysis.target_fault = keep ? pair.fault : "";
  analysis.target_quote = keep ? quote : "";
}

module.exports = { validateAnalysis, tidyAnalysisQuestions, tidyThinking, squash, isNonEmptyString };
