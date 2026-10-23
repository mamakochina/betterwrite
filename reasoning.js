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

// Faults only the Think first check names (COACH-SPREAD, slice 1): two notes of a plan for the linked-sentence skills
// that go together or against each other. The task check does not tag them (its list is FAULTS), and a skill asks for
// them by name in `think.faults`.
const THINK_FAULTS = [
  { id: "no_contrast", name: "No real contrast", move: "other_side", plain: "These two notes do not go against each other. Say what goes the other way, or what limits the first one." },
  { id: "no_link", name: "No real link", move: "other_side", plain: "The second note does not add a new point or go the other way. Say what it adds, or how it is different." },
  // The plans of paragraphs and essays (COACH-SPREAD, slices 2-4): what can go wrong between two steps of a longer plan.
  { id: "no_support", name: "Does not back it up", move: "because", plain: "This does not back up the note before it. Say why it helps your point, or how it is connected." },
  { id: "no_fit", name: "Does not fit the cause", move: "chain", plain: "This solution does not act on the cause you gave. Say what it would change about that cause." },
  { id: "no_evaluation", name: "No limit or cost", move: "limit", plain: "This does not say how well the solution would work. Say a limit, a cost, or what it needs." },
  { id: "no_difference", name: "No real difference", move: "limit", plain: "This does not say how the idea is different from the similar one. Say what is different, and why." },
  { id: "no_decision", name: "No decision", move: "weigh", plain: "This does not give a clear decision. Say which side you choose, and why." },
  { id: "no_answer", name: "Not your answer", move: "point", plain: "This is not your own answer to the question yet. Say what you think the answer is." },
  { id: "off_plan", name: "Not in your plan", move: "point", plain: "This is not one of the points you said you would make. Say which one it develops." },
  { id: "no_new_ending", name: "Nothing new at the end", move: "what_follows", plain: "Nothing new happens here. Say what follows from your plan: an effect, a recommendation or a wider view." },
  { id: "new_argument", name: "A new argument", move: "what_follows", plain: "This brings a new argument into the ending. Put it in a body paragraph, or leave it out." },
];

const moveById = (id) => MOVES.find((move) => move.id === id);
const faultById = (id) => FAULTS.find((fault) => fault.id === id) || THINK_FAULTS.find((fault) => fault.id === id);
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

// The faults a skill's moves can show (the ones the thinking check may name). A skill can list its own in
// `think.faults` (ids, in the order the check is told them): the contrast skills do, because their notes
// are meant to pull against each other.
function skillFaults(skill) {
  if (skill.think && Array.isArray(skill.think.faults)) return skill.think.faults.map(faultById).filter(Boolean);
  if (skill.think && Array.isArray(skill.think.rows) && relationOf(skill) === "plan") return planFaults(skill);
  const moves = skillMoves(skill);
  return FAULTS.filter((fault) => moves.includes(fault.move));
}

// The faults of a plan skill: those of the links of its rows, in the order they first come.
function planFaults(skill) {
  const ids = [];
  for (const row of skill.think.rows) {
    const link = PLAN_LINKS[row.link];
    if (link) for (const id of link.faults) if (!ids.includes(id)) ids.push(id);
  }
  return ids.map(faultById).filter(Boolean);
}

// The self-tests a skill shows under "Tips for a strong plan" and tells the check: the tests of its moves, or the
// tests listed in `think.tests` ({ name, ask }) when the moves' own tests are about something else.
function skillTests(skill) {
  if (skill.think && Array.isArray(skill.think.tests)) {
    const move = moveById(skillMoves(skill)[0]);
    return [{ move: move ? move.id : "", name: move ? move.name : "", tests: skill.think.tests }];
  }
  return skillMoves(skill).map(moveById).filter(Boolean).map((move) => ({ move: move.id, name: move.name, tests: move.tests }));
}

// The job of a step in the plan of a paragraph or an essay (COACH-SPREAD, slices 2-4). A skill with
// `think.relation: "plan"` gives every row after the first a `link`: what that note does for the note before it. The
// Think first check judges each arrow by its link's `job` and may name only the `faults` listed for it (the first
// fault is the most typical one). `linking` is the default list of linking words for the sentence that follows the
// note (a skill may give its own in `think.linking`).
const PLAN_LINKS = {
  supports: { job: "gives a reason or a detail that backs up the note before it (why it is true, or how it works)", faults: ["no_support", "repeat"] },
  different: { job: "gives a second, DIFFERENT reason or detail for the same main point (the first note of the plan), not the note before it again", faults: ["repeat", "no_support"] },
  causes: { job: "says why the problem in the note before it happens (a cause), not the same problem again", faults: ["no_reason", "repeat"] },
  fits: { job: "suggests a solution that acts on the cause named in the note before it", faults: ["no_fit"] },
  evaluates: { job: "says how well the solution would work: a limit, a cost, or what it needs to succeed", faults: ["no_evaluation"] },
  helps: { job: "says how the solution would help, step by step, until the problem gets smaller", faults: ["jump", "repeat", "wrong_direction"] },
  other_view: { job: "gives the OTHER side, with a reason, that goes against the note before it", faults: ["no_contrast", "repeat"] },
  answers: { job: "answers the note before it (the view of the other side) with a reason of the writer's own, not just 'this is wrong'", faults: ["unanswered", "repeat"] },
  differs: { job: "separates the idea from a similar idea and says why they are not the same", faults: ["no_difference", "repeat"] },
  case: { job: "gives ONE case or example a reader can picture (a typical person, place or moment) that shows an idea or a reason from the notes before it", faults: ["vague_example", "repeat"] },
  draws: { job: "draws the general point that the case shows, in new words", faults: ["off_point", "repeat"] },
  weighs: { job: "says which of the two sides is stronger, and why", faults: ["no_comparison"] },
  decides: { job: "gives a clear decision that follows from the comparison", faults: ["no_decision", "repeat"] },
  states: { job: "gives the writer's own answer to the question, in one clear sentence, which says more than the note before it", faults: ["no_answer", "repeat"] },
  promises: { job: "names the two or three main points the essay will make, which together support the answer in the note before it", faults: ["no_support", "repeat"] },
  delivers: { job: "develops the next main point the plan promised, a DIFFERENT one from the notes before it", faults: ["off_plan", "repeat"] },
  concludes: { job: "comes back to the view of the first note (the same view, in a few words) and says what follows from the reasons; it adds no new argument", faults: ["no_answer", "new_argument"] },
  follows: { job: "ends with something NEW that follows from the whole plan (an effect, a recommendation or a wider view): not an earlier note again and not a brand-new argument", faults: ["no_new_ending", "new_argument"] },
};
const isPlanLink = (id) => Object.prototype.hasOwnProperty.call(PLAN_LINKS, id);

// How the notes of a skill relate: "cause" (each note leads to the next: the default), "contrast" (the second note
// goes against or limits the first), "add" (the second note adds a new point or goes the other way) or "plan" (a
// longer plan: each row has its own `link`, see PLAN_LINKS).
const RELATIONS = ["cause", "contrast", "add", "plan"];
const relationOf = (skill) => (skill.think && RELATIONS.includes(skill.think.relation) ? skill.think.relation : "cause");

// The faults a checklist item may show: those of its `move`; an idea item without a move may show
// any fault. An item can list its own in `faults` (ids; an empty list = no fault tag at all): the contrast
// items of stage 2 do, because the only fault of their move ("unanswered": the other side is named but never
// answered) is not what goes wrong there, and a wrong tag would feed the wrong habit to "Your focus".
function faultsForItem(item) {
  if (Array.isArray(item.faults)) return item.faults.map(faultById).filter(Boolean);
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
  // The linking words of each arrow: the skill's own (think.linking, the last list is used for any later arrow)
  // or the ones of its moves.
  const own = Array.isArray(skill.think.linking) && skill.think.linking.length > 0 ? skill.think.linking : null;
  return {
    rows,
    arrow: skill.think.arrow || "",
    modelNotes: (skill.model && skill.model.thinking) || [],
    tests: skillTests(skill),
    linking: rows.slice(1).map((_, i) => (own ? own[Math.min(i, own.length - 1)] : linkingFor(moves, i))),
    faults: skillFaults(skill).map((fault) => ({ id: fault.id, name: fault.name, plain: fault.plain, on: fault.on || "second" })),
  };
}

module.exports = { MOVES, FAULTS, THINK_FAULTS, PLAN_LINKS, isPlanLink, RELATIONS, LINKING, moveById, faultById, isMove, isFault, skillMoves, skillFaults, skillTests, relationOf, faultsForItem, linkingFor, thinkView };
