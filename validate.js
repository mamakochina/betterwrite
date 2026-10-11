// Checks the AI's answer against our rules. Never trusts the AI.
// validateAnalysis returns a list of problems. An empty list means the answer is valid.
const { BANDS } = require("./config");
const { PATTERN_IDS, CORRECT_USE_IDS } = require("./patterns");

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

module.exports = { validateAnalysis, squash, isNonEmptyString };
