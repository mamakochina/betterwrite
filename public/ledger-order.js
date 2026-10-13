// Shared by My ledger (ledger.js) and the "Where you are" strip on Progress (progress.js):
// the order of the mistake patterns (what to work on first) and their plain names.
// Pure code, also loaded by the unit tests (test/ledger-order.test.js).

// Work on first: Learning, then Improving, then Retired.
const STATUS_ORDER = ["Learning", "Improving", "Retired"];
// "other" is every mistake that fits no group, so it has no lesson and always goes last.
const OTHER = "other";

// The pattern to work on first comes first: by status, then the most mistakes, then the most
// recent. "Other" always goes last.
function workOnFirst(a, b) {
  if ((a.pattern === OTHER) !== (b.pattern === OTHER)) return a.pattern === OTHER ? 1 : -1;
  const status = STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status);
  if (status !== 0) return status;
  if (a.errors !== b.errors) return b.errors - a.errors;
  return a.lastSeen < b.lastSeen ? 1 : a.lastSeen > b.lastSeen ? -1 : 0;
}

// The one row marked "Work on this first": the top row after sorting, unless it is "other"
// or already Retired. null when there is none.
function firstToWorkOn(rows) {
  const top = [...rows].sort(workOnFirst)[0];
  return top && top.pattern !== OTHER && top.status !== "Retired" ? top : null;
}

// The card's title: the plain lesson title ("fixed prepositions" -> "Fixed prepositions"),
// or the tag in words when there is no lesson.
function patternTitle(pattern, lessons) {
  if (pattern === OTHER) return "Other mistakes";
  const title = (lessons && lessons[pattern] && lessons[pattern].title) || pattern.replaceAll("_", " ");
  return title.charAt(0).toUpperCase() + title.slice(1);
}

if (typeof module !== "undefined") {
  module.exports = { STATUS_ORDER, OTHER, workOnFirst, firstToWorkOn, patternTitle };
}
