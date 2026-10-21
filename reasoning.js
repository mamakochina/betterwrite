// The nine thinking moves and the eleven thinking faults (see REASONING-PLAN.md, sections 3 and 6).
// A move is one thing a good writer does with an idea; a fault is how a "not yet" idea goes wrong.
// Pure data and small helpers. The wording is plain B1 English because the learner reads it.

const MOVES = [
  { id: "point", name: "Point", tests: [{ name: "Disagree test", ask: "Could someone say: no, that is wrong?" }] },
  { id: "because", name: "Because", tests: [{ name: "Why test", ask: "Does it answer why?" }] },
  {
    id: "chain",
    name: "Chain",
    tests: [
      { name: "Gap test", ask: "Could someone ask how exactly? between two steps?" },
      { name: "Repeat test", ask: "Is each step a new result?" },
      { name: "Direction test", ask: "Does A really make B more likely, or would B happen anyway?" },
    ],
  },
  { id: "picture", name: "Picture it", tests: [{ name: "Film test", ask: "Could you film it? Who, where, when, what exactly?" }] },
  { id: "so_what", name: "So what", tests: [{ name: "New thing test", ask: "Does it tell the reader something your point did not already say?" }] },
  {
    id: "other_side",
    name: "Other side",
    tests: [
      { name: "Fair test", ask: "Would they agree you said it fairly?" },
      { name: "Answer test", ask: "Did you answer with a reason, not just no?" },
    ],
  },
  { id: "limit", name: "Limit", tests: [{ name: "When-not test", ask: "When would this not be true?" }] },
  { id: "weigh", name: "Weigh", tests: [{ name: "Which-and-why test", ask: "Did you say which is stronger and why?" }] },
  { id: "what_follows", name: "What follows", tests: [{ name: "New ending test", ask: "Is it new, not your first sentence again?" }] },
];

// `plain`: one sentence the learner reads under the note that must change (plain B1 words).
// `on`: which of the two notes the fault is about ("second" unless the first note is the problem).
const FAULTS = [
  { id: "jump", name: "Jump", move: "chain", plain: "A step is missing: a reader cannot see how the note before leads to this one." },
  { id: "repeat", name: "Same idea again", move: "chain", plain: "This says the note before again in other words, so nothing new happens." },
  { id: "wrong_direction", name: "Wrong direction", move: "chain", plain: "The note before does not lead to this one, or it leads to the opposite." },
  { id: "vague_example", name: "Too general", move: "picture", plain: "A reader cannot picture this yet: say who, where and what exactly happened." },
  { id: "restates_point", name: "Repeats your point", move: "so_what", plain: "This only says your point again. Say what your example shows, and why." },
  { id: "off_point", name: "Not tied to your point", move: "so_what", plain: "This does not yet show how your example proves your point. Say which part it proves, and why." },
  { id: "no_reason", name: "No reason", move: "because", plain: "This does not say why your point is true." },
  { id: "unanswered", name: "Not answered", move: "other_side", plain: "You name the other side but never answer it." },
  { id: "no_limit", name: "No limit", move: "limit", plain: "This does not say when your idea stops being true." },
  { id: "no_comparison", name: "No comparison", move: "weigh", plain: "This does not say which side matters more, and why." },
  { id: "topic_only", name: "Topic, not a point", move: "point", on: "first", plain: "This is only a topic. Say what you think about it, so someone could disagree." },
];

const moveById = (id) => MOVES.find((move) => move.id === id);
const faultById = (id) => FAULTS.find((fault) => fault.id === id);
const isMove = (id) => moveById(id) !== undefined;
const isFault = (id) => faultById(id) !== undefined;

// Linking words that fit an arrow between two steps. The thinking decides the arrow first; these only
// show which words say it. Each move has a list for each arrow (the last list is used for any later
// arrow). Plain code, no AI.
const LINKING = {
  chain: [
    ["As a result, ...", "..., which means that ..."],
    ["This, in turn, ...", "..., leading to ..."],
  ],
  picture: [["For instance, ...", "A case in point is ..."]],
  so_what: [["This suggests that ...", "..., which is how ..."]],
};

// The moves a skill trains: the `move` of its checklist items, each once, in checklist order.
function skillMoves(skill) {
  const moves = [];
  for (const item of skill.checklist || []) if (item.move && !moves.includes(item.move)) moves.push(item.move);
  return moves;
}

// The faults a skill's moves can show (the ones the thinking check may name).
function skillFaults(skill) {
  const moves = skillMoves(skill);
  return FAULTS.filter((fault) => moves.includes(fault.move));
}

// The faults a checklist item may show: those of its `move`; an idea item without a move may show
// any fault.
function faultsForItem(item) {
  return item.move ? FAULTS.filter((fault) => fault.move === item.move) : FAULTS;
}

// The linking words for arrow number `index` (0 = between the first two steps). One move with
// several lists (chain): its lists in turn. Several moves with lists (picture, so_what): the arrow
// uses the next move's list, and the last move's list for any later arrow.
function linkingFor(moves, index) {
  const withLists = moves.filter((move) => LINKING[move]);
  if (withLists.length === 0) return [];
  if (withLists.length === 1) {
    const lists = LINKING[withLists[0]];
    return lists[Math.min(index, lists.length - 1)];
  }
  return LINKING[withLists[Math.min(index, withLists.length - 1)]][0];
}

// What the Today page needs to show Think first for a skill (null when the skill has no `think`):
// the rows, the model's thinking notes, the self-tests of the skill's moves, and the linking words
// for each arrow between two rows, and the names of the faults the check may show.
function thinkView(skill) {
  if (!skill.think || !Array.isArray(skill.think.rows)) return null;
  const moves = skillMoves(skill);
  const rows = skill.think.rows.map((row) => ({ id: row.id, label: row.label, ask: row.ask, example: row.example, optional: Boolean(row.optional) }));
  return {
    rows,
    arrow: skill.think.arrow || "",
    modelNotes: (skill.model && skill.model.thinking) || [],
    tests: moves.map(moveById).filter(Boolean).map((move) => ({ move: move.id, name: move.name, tests: move.tests })),
    linking: rows.slice(1).map((_, i) => linkingFor(moves, i)),
    faults: skillFaults(skill).map((fault) => ({ id: fault.id, name: fault.name, plain: fault.plain, on: fault.on || "second" })),
  };
}

module.exports = { MOVES, FAULTS, LINKING, moveById, faultById, isMove, isFault, skillMoves, skillFaults, faultsForItem, linkingFor, thinkView };
