// Numbers for the progress page. Pure code: no database, no AI.
const { BANDS } = require("./config");

// Turns saved analyses ({ date, band }) into a list, oldest first.
// "level" is the band's place in the BANDS list (0 = low A1 ... 17 = high C2).
function bandHistory(analyses) {
  return [...analyses]
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map((analysis) => ({ date: analysis.date, band: analysis.band, level: BANDS.indexOf(analysis.band) }));
}

// Counts patterns by status, from the ledger rows (output of summarize() in ledger.js).
function patternCounts(rows) {
  const counts = { learning: 0, improving: 0, retired: 0, retiredPatterns: [] };
  for (const row of rows) {
    if (row.status === "Retired") {
      counts.retired++;
      counts.retiredPatterns.push(row.pattern);
    } else if (row.status === "Improving") {
      counts.improving++;
    } else {
      counts.learning++;
    }
  }
  return counts;
}

// levels = my placement and C1 level check bands over time (levelHistory() in level-check.js).
function makeProgress(analyses, rows, levels = []) {
  return { bands: bandHistory(analyses), levels, maxLevel: BANDS.length - 1, patterns: patternCounts(rows) };
}

module.exports = { bandHistory, patternCounts, makeProgress };
