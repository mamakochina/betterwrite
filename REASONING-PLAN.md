# Reasoning plan: think first, then write

Date: 2026-10-20. Status: **plan, waiting for your OK.** Nothing is built yet.

Your choices (20 Oct): Think first = notes + one check; on, but skippable; Learn gets all four
kinds of reasoning exercise; build a stage 2 pilot first (cause chain, example + comment), then
roll out to every skill.

---

## 1. What the data says

Real use on Fly.io, profile AYB, 11-20 Oct:

| Skill | Tries | Passes | Tries per pass |
|---|---|---|---|
| Stage 1 skills (6) | 4-19 each | 2-5 each | about 2-4 |
| Explain a chain of causes and effects | 31 | 7 | about 4.4 |
| Give an example, then comment on it | 5 | 0 | none yet |

Almost every "not yet" on these two skills is about **thinking, not English**. Counted by hand
from the checks:

| Thinking fault | About how often | Your words |
|---|---|---|
| **Jump**: a step is missing in the middle | 12 | "work efficiency decreases → the rate of unemployment increases" |
| **Repeat**: the "next step" is the same idea in other words | 4 | "earth will be cooler → an ease in global warming" |
| **Wrong direction**: A does not make B more likely | 2 | "families take on multiple jobs → families cut back on spending" |
| **Too general**: an example nobody can picture | 5 | "NBA players", "employees" |
| **Repeats your point**: the comment says the first sentence again | 5 | "This illustrates how failures can be a tool to be better." |

### Your burger example, side by side

| | Yours | The coach's C1 version | The thinking move |
|---|---|---|---|
| Example | "employees in fast food shops who sleep after 11 pm" | "staff at one burger chain … a third of their burgers" | **Picture it**: who, where, when, how much |
| Comment | "their brains did not have enough rest time" (the cause again) | "cannot keep even a simple recipe in mind" (how exactly) | **So what**: say how the example proves the point |
| Link back | none | "which is how impaired judgement turns into poor-quality work" | **So what**: join it to your point |
| How sure | "This proves" | "This suggests" | **Careful claim**: one example suggests, it never proves |

But the C1 version also **made up facts** (Leeds, last March, "a third"). See section 7.

### Why the app does not help here yet

- Before you write, the app shows a tip and a finished model: the *result* of good thinking,
  never the *thinking itself*.
- The reasoning help (the "Ask yourself" questions) only comes **after** a "not yet".
- So you fight two battles at once, the idea and the English, and win by trial and error.
- Your sentences often start from linking words ("does not only … but also", "As a result, …
  leading to …"), and the ideas are squeezed in to fit. The linkers drive the thinking, but the
  thinking should choose the linkers.
- Some questions after a "not yet" lead you to a **new** chain the coach likes ("What do people do
  differently at home after that?"), not to the gap inside **your** chain.

---

## 2. The idea: think first, then write

Three rules:

1. **Thinking and English are two steps.** First short notes (any words, grammar is not judged),
   then the C1 English.
2. **Linking words come last.** The notes use arrows. Once the thinking is right, the app shows
   which linking words fit each arrow.
3. **The coach never gives the idea.** It finds the weak link and asks simple questions (the
   shared rule in `think-questions.js`). Your answers are your ideas (golden rule 3).

---

## 3. Nine thinking moves: the backbone for all 19 skills

Each move has a short **self-test** in plain words that you can use alone, in any writing, even
outside the app.

| # | Move | What it does | Self-test |
|---|---|---|---|
| 1 | **Point** | Say something a person could disagree with | "Could someone say: no, that is wrong?" |
| 2 | **Because** | Give the reason | "Does it answer *why?*" |
| 3 | **Chain** | One step leads to the next | **Gap test:** "Could someone ask *how exactly?* between two steps?" **Repeat test:** "Is each step a NEW result?" **Direction test:** "Does A really make B more likely, or would B happen anyway?" |
| 4 | **Picture it** | A specific example | "Could you film it? Who, where, when, what exactly?" |
| 5 | **So what** | Say what the example or fact proves, and how | "Does it tell the reader something your point did not already say?" |
| 6 | **Other side** | The best point of the other side, said fairly, then answered with a reason | "Would they agree you said it fairly? Did you answer with a reason, not just *no*?" |
| 7 | **Limit** | When it is not true, or what goes the other way | "When would this not be true?" |
| 8 | **Weigh** | Compare which matters more, and why, then decide | "Did you say WHICH is stronger and WHY?" |
| 9 | **What follows** | End with a result or meaning, not a copy of the start | "Is it new, not your first sentence again?" |

### Which skills use which move

| Stage | Skill | Moves |
|---|---|---|
| 1 | Turn an action into one idea | Chain (what it causes) |
| 1 | Make a careful claim | Point, Limit |
| 1 | Admit a point, then make yours | Other side, Weigh |
| 1 | -ing or -ed phrase, word pairs, emphasis | language only: no Think first |
| 2 | Link back with this + a noun | Chain (what follows), So what |
| 2 | **Chain of causes and effects** (pilot) | **Chain** |
| 2 | **Example, then comment** (pilot) | **Point, Picture it, So what** |
| 2 | Contrast ideas across sentences | Limit |
| 3 | Open a paragraph with a clear point | Point, Because, Picture it |
| 3 | The other side, then answer it | Other side |
| 3 | Problem, cause and solution | Chain, Limit |
| 4 | A fully developed argument | Point, Because, Picture it, Other side, What follows |
| 4 | Formal style | Point, Because |
| 4 | Compare two views and decide | Other side, Weigh |
| 5 | Introduction | Point, What follows (why it matters now) |
| 5 | Body paragraphs | Point, Picture it, Chain (link back) |
| 5 | Conclusion | What follows |

16 of the 19 skills have idea points, so 16 get Think first in the end.

**In code:** `reasoning.js` lists the moves (id, name, self-tests) and the thinking faults. Every
`idea` checklist item in `curriculum/C1.json` gets a `move`, and the loader rejects an unknown
one.

---

## 4. Think first on Today

```
THINK FIRST  (short notes, any words)

Start:  people sleep less
   ↓  how exactly?
Then:   tired brain, more mistakes at work
   ↓  how exactly?
Then:   companies cut jobs

[ Check my thinking ]

✓ Start → Then: clear
✗ Jump: "more mistakes" → "cut jobs"
  Ask yourself: What do the mistakes cost the company?

→ Now write it in C1 English
```

- **Where:** between the skill card (step 1) and the writing box, on every skill with idea
  points. The pilot covers only the 2 pilot skills.
- **The frame comes from the curriculum** (a new `think` field per skill): rows, each with a label
  and a small question.
  - Cause chain: Start (what changes first) → Then (what that causes) → Then (what that causes
    next). A 4th row is optional.
  - Example + comment: Your point → Your example (who, where, when, what exactly?) → What it
    shows (how exactly does it prove your point?) → Link back (which part of your point?).
- **Notes are only notes:** short, any words, even half English. Grammar is not judged, and they
  never go into the ledger.
- **"Check my thinking":** one small-model call (Haiku, about $0.001). For each row and each
  arrow it gives ✓, or a fault name (Jump, Repeat, Wrong direction, Too general, Repeats your
  point, No reason) and 1-2 questions. **The questions aim inside your own chain** (between your
  two steps), never at a new chain.
- The same notes get the saved result back, with no call. At most 5 thinking checks per task.
- **When every row is clear:** "Your thinking is ready. Now write it in C1 English." Then
  **"Linking words that fit your arrows"** (code, no AI): a cause arrow → *As a result*, *which
  means that*, *This, in turn, …*; an example → *For instance*, *A case in point is …*; a "so
  what" → *This suggests that …*, *which is how …*.
- **"Skip, I know what to say":** Think first is never needed for a pass, and skipping it is
  never a "not yet".
- **Your notes go with your writing to the task check** (same call, no extra cost), so the
  feedback can say: "Your notes had *mistakes cost clients*, but your writing lost that step."
- **After a "not yet" on an idea point**, the notes open again with the weak row marked: fix the
  thinking first, then the sentence.

---

## 5. The skill card shows the thinking

- Every model text gets `model.thinking`: the writer's notes in the same frame, with one
  "how exactly?" answered, so you see the process and not only the result.
- Under the tip: **"Test your thinking"**, with the 2-3 self-tests of the skill's move.
- All model texts are checked again against the new self-tests (slice 1). This already finds
  something: the cause chain model jumps from "far more visitors" to "pushes up rents" without
  the step between them (flats become holiday rentals). It will be fixed.

---

## 6. After writing: a reasoning ledger

- Every "not yet" idea point also gets a **fault** tag from a short list: `jump`, `repeat`,
  `wrong_direction`, `vague_example`, `restates_point`, `off_point` (added 21 Oct: the comment is true but does not prove the point), `no_reason`, `unanswered`, `no_limit`,
  `no_comparison`, `topic_only`. It comes from the same call, at no extra cost.
- Code saves them (new table `reasoning_events`, with `user_id`) and counts them per move. The AI
  tags; code counts and decides (golden rule 1).
- When a fault shows 3 or more times in real writing, Today offers an optional **thinking fix**
  (like the grammar fix): a short Learn round for that move.
- **A move's journey** (code, the same idea as words): **Practising** → **Steady** (right in a
  Learn write game on 2 different days) → **Shown in your writing** (its idea points met in your
  tasks or Free write on 2 different days).
- My ledger and Progress get a small "Your thinking" part: each move, its journey and your most
  common fault.

---

## 7. Honest examples and steps (agreed 20 Oct)

The C1 version invented facts (Leeds, last March, "a third"). The checklist asks for "a named
group, place, moment or figure", and that pushes you and the coach to make up numbers.

An example must be easy to picture but **honest**:
- a real case you know ("my brother's café in Rabat"), or
- a typical case, said as typical ("a cook at the end of a late shift"), or
- a well-known public fact.

A number only when it is true, or said carefully ("around", "many", "often"). The C1 version
follows the same rule.

**Skill 8 (chain of causes and effects) too** (your request, 20 Oct): every step must be
something that really happens in life, said in plain words. No made-up study, number, place or
date to make a step sound stronger ("a 2023 study showed that 40% of tired workers …"). When the
C1 version makes a step more exact, it says *how* it happens ("tired staff make more mistakes
with orders"), never an invented fact. This fits the Direction test: a step is only good if it
really makes the next one more likely.

What changes: the checklist texts that ask for named or exact details (skills 8, 9, 11, 12, 14,
17, 18), one rule in the task check prompt for the C1 version, the `test-tasks` answers, and a
test that the model texts follow the rule.

---

## 8. Learn: a new "Think" section

The content is new and written by Claude: `reasoning/C1.json`, checked by the loader. For each
move it has items on topics that are **not** task topics, so a game never writes your task for
you. The pilot covers Chain, Picture it and So what (about 30 items each).

**Choose games** (free, code checks them):
1. **Spot the missing step:** a chain with a gap. Pick the step that fills it (3 options).
2. **New step or same idea?** Two sentences: is the second a new result, or the first said again?
3. **Put the chain in order:** 3-4 steps, shuffled.
4. **Which example can you picture?** Pick the one you could film.
5. **Which comment proves it?** Pick the comment that says *how*, not the one that repeats the
   point.
6. **Fair or unfair?** Pick the fairest version of the other side (after the pilot).

**Write games** (small model, about $0.002 each):
7. **Fill the missing step:** type it in a few words.
8. **Because / but / so:** finish one sentence three ways: a reason, a limit, a result. This comes
   from a well-known school method for teaching thinking in writing (*The Writing Revolution*).
9. **Make it picturable:** turn a vague example into one you could film.
10. **Say what it proves:** write the comment for a given point and example.

**Fix my own thinking:** your real "not yet" texts (your chain with a jump, your vague
example), shown as notes. You fix the weak link in a few words. The server finds the text again,
like "Upgrade your own writing".

**Daily thinking practice:** one button, 5 items, about 5 minutes. The move with the most faults
comes first, as a mix of 2 choose, 2 write and 1 of your own. No XP, no streaks.

**What counts:** only write games and "Fix my own thinking" count toward Steady (you have to
produce the thinking, not only recognise it, the same rule as Learn words).

---

## 9. Pilot: build order

Each slice: tests first where it is pure code, mocked AI in tests, commit, update "Current state"
in CLAUDE.md. Deploy to Fly only when you say.

1. **Moves and faults** (pure code, tests first): `reasoning.js`; for the 2 pilot skills, the
   `move` on every idea item, the `think` frames and `model.thinking`; the honest-example rule
   (skills 8, 9, 11, 12, 14, 17, 18); fix the cause chain model's jump. Loader tests.
2. **Sketch first:** an HTML prototype of Think first on Today (DESIGN.md colours, 360px and
   desktop), for your OK before any real UI.
3. **Think first on Today:** `POST /api/today/think` (small model, schema and validator, the
   shared question rule), table `think_checks` (with `user_id`), the notes passed to the task
   check, the linking words, "Skip". Tests with a fake AI; browser tests at 360px and 1280px,
   light and dark.
4. **Fault tags and the reasoning ledger:** a `fault` on not-yet idea points, `reasoning_events`,
   the "aim inside your own chain" question fix. New `test-tasks` with the expected fault; one
   real-AI `npm run test-tasks`.
5. **Learn "Think", choose games:** the content for Chain, Picture it and So what, and games 1-5.
6. **Write games, Fix my own thinking, Daily thinking practice,** and the thinking fix offer on
   Today.
7. **Measure for a week on Fly:** tries per pass on the 2 pilot skills (now about 4.4, and 5 with
   no pass), Think first used or skipped, faults per move. A new "Thinking" section in
   `npm run usage-report`. Then decide the roll-out: the other 14 skills with idea points, and
   Free write ("Check my plan" learns the same moves and self-tests).

---

## 10. Cost

| What | About |
|---|---|
| Check my thinking | $0.001 each, about 2 per task |
| Write games | $0.002 each |
| Daily thinking practice | $0.005 a day |
| **Extra per month, one daily session** | **about $0.30** |

---

## 11. Rules this plan keeps

- **Golden rule 1:** the AI judges the thinking; code counts faults, decides a move's journey,
  and picks the daily practice and the fix offer.
- **Golden rule 2:** feedback stays on the skill first; the fault tag is saved quietly.
- **Golden rule 3:** the coach never writes your idea, only questions; the C1 version works as
  now.
- **Golden rule 4:** no scores, XP or streaks.
- Think first is never needed for a pass, and a pass is still decided only by your writing.

## 12. Not in this plan

Thinking help for the placement and level checks, other levels, voice, and frames made by the AI
at runtime (every frame is in the curriculum file).
