# Coach mode: the upgrade that turns the checker into a tutor

Written 2026-10-21 from the real data of the live app (user 1, 107 task tries since 11 Oct).

## What the data says

- 19 of the last 22 tries were "not yet". In 16 of them the blocking point was an **idea** point,
  not grammar: a general result ("has an impact on health", "helps the environment", "improved his
  life", "buyers learn more") where C1 names the exact thing that changes, for whom and why.
- 8 of 9 "Not helpful" votes say "I don't understand".
- 55 topic changes on one day (20 Oct): finding something to say is harder than the English.
- "Show me a C1 version" was opened 10 times. "Example and comment": 4 tasks, 0 passes; each
  ended at the C1 version and the next task started from zero.
- Top grammar slip: missing article (21), then subject-verb (20), collocation (20), preposition (15).
- The learner had the idea and not the words: asked "What does hearing his son's voice give him?",
  he knew ("he feels close to his son again") and wrote "reminiscence".

So the app does what ChatGPT does (judge the whole text, give a list, show a better version) and
misses what a tutor does: talk one step at a time, give words for an idea the learner already has,
remember the main habit, and drill it.

## Golden rules that still hold

- The coach never writes my sentence. It may give a **frame with a gap** ("a sense of ___",
  "which leaves them ___", "far more likely to ___"); the content word is always mine.
- The AI never decides a pass. The same task check and `isTaskPass()` decide, on my whole text.
- No scores, XP or streaks.

## Slice 1: Fix it together (the big one)

After "not yet" on Today, the list "What to fix" is replaced by a short dialogue in the Feedback
panel, one point at a time, in this order: idea points, then accuracy, then other issues.

For an **idea point** (`kind: idea`):

1. The coach quotes my words and asks ONE plain question (the first of the item's `questions`).
   "'gave him reminiscence': 'reminiscence' means thinking about the past. In plain words, what
   changed for your grandfather?"
2. I answer in a few words, any English (a one-line box, like Think first notes).
3. The coach says whether that is the missing thought. Yes: "That is your real point, and it is
   stronger than 'improved his life'." No: one more question (at most 2 rounds, then the existing
   "Fill the frame" hint).
4. The coach gives a **frame**, never the words: "Keep 'not only ... but also', that part is good.
   C1 writers often name a feeling with 'a sense of ___'." The frame comes from a small table in
   code by the kind of idea (feeling, change, reason, result, contrast, example), so the model
   picks a frame, it does not invent the sentence.
5. I rewrite that sentence in my text (the text is already editable in place).
6. "Check this sentence": one small-model call judges only that sentence against that item
   (`judgeAttempt()` in `guided-fix.js` already does this for Free write). Right: next point.
   Not yet: one more hint from the ladder.
   **Changed 2026-10-22:** a judge of one sentence held a different bar from the full check, so
   "That works" was followed by "not yet" in the live tries. An idea point is now judged by the
   full check of the whole text, and the coach's list follows it (ARCHITECTURE.md, "One judge for
   the coach").

For a **language slip** (accuracy, other issues): one line naming the place and the rule, no
rewrite by the coach ("'in USA': this country name takes 'the'."). I fix it, code checks the
words changed, the small model confirms if needed.

Always on screen: **"I don't understand"** (the coach explains the same point another way, with
an example on another topic; `askCoach()` in `guided-fix.js` does this on Free write) and
**"Show me a C1 version"** (closes the task as today).

When every point is done: "Check my sentences" runs the full check as now. Pass: the C1 version
next to mine, with the line "You got here yourself; the C1 version only changes N words."

Cost: each step is a small-model call (about $0.002-0.005); a hard task costs about $0.05-0.08
in total, close to the current check plus hints.

Reuse: `task-hint.js` (rungs), `guided-fix.js` (`judgeAttempt`, `askCoach`), the editable
checked text in `public/today.js`, the questions already in every not-yet idea item.

## Slice 2: Your focus (code only, free)

A card at the top of Today: "Your main habit: a general result instead of the exact change. It
stopped 16 of your last 19 tries." Under it, 3 of my own sentences next to their C1 versions
(from saved tries: the item's quote and the C1 version's `changes`). The habit is chosen by
code from `reasoning_events` and the not-yet idea items of the last 20 tries; a grammar pattern
with 3+ errors is shown as a second line ("Also: 'a' and 'the', 21 times").

The one-line test on the card: "If the sentence would fit any topic, it is not C1 yet."

## Slice 3: Frames go into the word bank

A frame I used right in slice 1 is saved to the word bank as a template ("a sense of ..."), the
shape the bank already finds in my text. The next task offers it under "Try to use", and the
normal Saved, Tried, Owned rules apply (Owned = used right on 2 different days).

## Slice 4: Drill "Make it exact" (2 minutes)

Offered on Today when the habit is still my focus: 5 of my own general sentences from past
tries, one question each, I make each one exact, the small model judges each. No score; the
card says which ones became exact.

## Speed: a fast call and a lazy call

Measured on the live app (60 task checks): median 36 s, worst 80 s, for 25-60-word texts. The
check writes about 1,800 tokens of JSON on average (up to 3,400): reasons for every point, fixes,
examples and questions, other issues, every tagged mistake, correct uses, phrase uses, a word
upgrade, a summary and the whole C1 version with changes. At 40-50 tokens a second that is the
whole wait. The 14k-token prompt is read in full each time (the provider reports no cache reads).

Split it:

1. **Fast call (target 8-12 s):** verdicts with a quote and one reason, accuracy, on topic, and
   the first question of the first not-yet idea point. The page shows this at once.
2. **On demand:** how-to-fix and the example for a point when the dialogue reaches it (small
   model). The C1 version only on a pass or "Show me a C1 version", in its own call (today it is
   written on every try and held back: about 70 of 107 tries paid for a C1 version never shown).
3. **Background:** the mistakes, correct uses and phrase uses for the ledger, in a call the page
   never waits for; the result is saved when it arrives.

Expected: about 10 s to the first result, about a third off the cost of a try. The pass rule does
not change: it is decided by code from the fast call's verdicts.

## Bug seen on 21 Oct

After "Show me a C1 version" the page still shows "Check my sentences" and "Try 3 of 5"
(screenshot). Both must go when the task is closed.

## Build order

1. Slice 2 (one day, no AI, proves the data to the learner at once).
2. The reveal bug.
3. The speed split (the fast call is the base the dialogue is built on).
4. Slice 1 behind a switch (`COACH_MODE_ON` in `today.js`), pilot on the stage 2 skills first,
   tested with the fake API and `test-tasks` texts; then real-AI tries on my grandfather and
   online-reviews texts.
5. Slices 3 and 4.

## Step 3 brief (for a fresh session)

Step 3, the speed split, is DONE and committed (65f1e0a), nothing is stashed: the fast check, the C1
version in its own call (only once the learner may see it), the ledger records in a background call
on the small model, and "What to do" written when a point is opened (`task-fix.js`, `POST /api/today/fix`).
979 unit tests and the Today Playwright spec pass (screenshot comparisons skipped). Only left:

- Measure it with the real AI, ONLY after the user says yes: `npm run test-tasks` (about $1.50 for
  the 28 answers; it now runs the fast check, the records and, on a pass, the C1 version, and prints
  each fast check's seconds and output tokens). Compare with the last full run (26 of 26 as expected on 19 Oct) and
  put the real wait and cost per try into CLAUDE.md "Current state" (the step 3 bullet says "expected
  about 10 to 15 seconds", not measured). Watch the tags of the records call on the small model
  (`RECORDS_MODEL` in `config.js`; set it to `TASK_MODEL` if the tag answers in test-tasks get worse).
- Remake the Today screenshot baselines on Windows (`npx playwright test --update-snapshots`): the
  wait capsule now says "About 10 to 15 seconds" and the journey card has the focus line.

## Step 4 brief (for a fresh session)

Written 2026-10-21 at the end of the session that built steps 1-3 (commits ebfbf3c "Your focus",
8fa0ee8 reveal bug, 65f1e0a speed split, ef0412c focus as a tab). Read CLAUDE.md "Current state"
(the Coach mode bullets), ARCHITECTURE.md ("The split task check", `focus.js`) and DESIGN.md first.
Build behind a switch, commit after each working step, tests with a fake AI only, and ask the user
before any real-AI run.

### What to build: "Fix it together"

Follow the approved sketch `design/coach-mode-sketch.html` (open it in a browser; the buttons A, B,
C at the top show the three moments: the question, the frame, the fixed sentence). It uses the real
`public/style.css`; reuse its class names and keep its spacing and colours (it already follows
DESIGN.md): `.coach`; `.steps` (numbered dots, `.now` pink, `.ok` green, "Point 1 of 3" on the
right); `.turn` (the coach: white card, label COACH, the learner's words on pink tint, ONE plain
question in bold `.q`, a small grey `.small` line); `.turn.me` (YOU: blue tint, a one-line box with
the placeholder "A few words, any English. Only the idea counts here.", a Send button, the hint
"Then I give you a frame, not the words."); `.turn.good` (green border: "That is your real point,
and it is stronger than ..."); `.frame` (yellow chip; the gap `.gap` is an underline: "a sense of
___"); `.delta` (YOU WROTE: old words `<s>` pink, new words `<ins>` green); `.quiet-links` ("I don't
understand", and "Show me a C1 version (closes this task)" in grey).

- The Feedback side tab reads "Fix it together", status "Not yet · 3 points" (`think-first.js`
  `showFeedback()` sets the tab's title and status; on skills without tabs the Feedback section
  itself holds the dialogue).
- A short pink verdict line: "Your point and your example are good. Three things to fix, one at a
  time. You write every word; I only ask." (built by code from the met idea items and the count).
- One point at a time, in this order: not-yet idea items (checklist order), then accuracy, then
  other issues, then blocking small things (they already have their fix from code).
- When a point is the learner's main habit, a small grey line: "This is your main habit again:
  <habit, lower case>." Rule (code): `page.focus` exists, and either `HABITS[verdict.fault]` (in
  `focus.js`) has the same `name` as `page.focus.habit.name`, or `page.focus.habit.kind === "idea"`
  and the point is an idea item. Send `HABITS` names to the page with the focus, or compute the
  flag on the server.
- The learner's text stays on the left, editable in place with the pink marks (`makeEditable()` in
  `public/today.js`). "Check my sentences" is disabled until every point is done, with the note
  "The full check comes back when the N points are done. Fix point 1 in the text; the coach is on
  the right." When all are done it runs the normal fast check (`POST /api/today/check`); a pass
  shows the C1 version (`c1Later()`) with the line "You got here yourself; the C1 version only
  changes N words." (N = words in the changes' `to`, counted by code).
- Always at the bottom: "I don't understand" and "Show me a C1 version (closes this task)" (the
  existing `reveal()`, which now writes the C1 version on demand and closes the task).

### An idea point, turn by turn

1. Coach: the learner's quote (`verdict.evidence`) and ONE question, `verdict.questions[0]`. The
   fast check writes questions only for the FIRST not-yet idea item; for a later idea point get them
   from `POST /api/today/fix { taskId, key: "c-<item id>" }` (`task-fix.js` writes 2-3 questions
   when the item has none, small model, saved into the try's result).
2. The learner answers in the one-line box, or presses "I don't know" (below).
3. A small-model call says whether the answer is the missing thought for THAT item
   (`answered: "yes" | "unclear" | "no"`, plus one plain line). Two unclear or wrong answers in a
   row go one rung down the "I don't know" ladder. Yes: the `.turn.good` card and the frame.
4. The frame comes from a code table by kind of idea; the model only PICKS the kind and never
   writes words into the frame. Start with:
   `FRAMES = { feeling: ["a sense of ___", "feel ___ again"], result: ["which leaves them ___",
   "far more likely to ___"], reason: ["because ___"], contrast: ["whereas ___"], example:
   ["for instance, at ___"], change: ["now ___ where before ___"] }`.
5. The learner rewrites that sentence in the editable text. "Check this sentence" ("Checks only this
   sentence, about 3 seconds.") judges ONLY that sentence against that item with
   `judgeAttempt(askModel, { pattern, sentence, attempt, quote, explanation, level, userId })` in
   `guided-fix.js`: `pattern: "other"`, `quote` = the verdict's evidence, `explanation` = the
   checklist item's text plus the reason, `sentence` = the old sentence (`findSentence(text,
   quote)`), `attempt` = the same sentence in the edited text (find it with the word diff below).
   Right: the `.delta` card, "That works. ..." and the next point. Not yet: one more rung.
6. A frame used right is saved to the word bank as a template ("a sense of ..."), source `coach`
   (COACH-MODE.md slice 3; fine as a later commit). The sketch says "Saved to your word bank: a
   sense of … Use it on another day and it becomes yours."

### "I don't know" (the user's question: "what if the student doesn't know what changed for his grandpa?")

"I don't know" is a normal answer: a quiet button next to the answer box. Each press, or two unclear
answers in a row, goes one rung down. No rung ever gives the thought. Map rungs 2-4 onto the idea
hint ladder in `task-hint.js` (`IDEA_RUNG_TASKS`, `IDEA_RUNG_NAMES`) instead of a second ladder.
1. The item's open question ("In plain words, what changed for your grandfather?").
2. "Ask yourself": a smaller question inside the learner's own text, comparing two moments they
   wrote ("Think about those years without calls. What was that like for him? And now, after a
   call?").
3. "Name the missing step": a choice of directions, never answers, as three chips from a code table
   by the item's `move`: `DIRECTIONS = { chain: ["what people do", "what they have", "how they
   feel"], picture: ["who", "where", "what exactly"], so_what: ["what it proves", "why it
   happens"] }`; after the pick, one narrower question in that direction (small model, the question
   rule of `think-questions.js`: "How does he feel now that he could not before?").
4. "See the move": the move from the skill's model text on its other topic ("In the example, the
   writer said what the change was for the woman: 'she had to be patient'. What is the change for
   your grandfather?"), built by code from `skill.model.thinking`.
5. The C1 version: closes the task like "Show me a C1 version".
Every rung is checked by code against the C1 version when one exists (`leakRuns()` in
`think-questions.js`: no 4 shared words in a row; usually there is none yet, see below) and against
the learner's sentence (`containsFullSentence()` in `guided-fix.js`: never the fixed sentence). An
unclear or wrong answer ("he got a phone") gets one plain line on why it is not yet a change for
him, then the next rung's question. Log each rung: `logUsage(userId, "action", "hint", { skillId,
taskId, itemId, rung, where: "coach" })`, so the problem log shows where learners get stuck.

### A language point (accuracy, other issues)

One line naming the place and the rule, no rewrite ("'in USA': this country name takes 'the'. Fix
it in your text, then check."): the fast check's `reason` (accuracy) or `explanation` (other issue)
is that line. Code checks that the quoted words changed (`changedParts()` / `wordRange()` in
`public/today.js` already compare two texts word by word); the small model confirms with
`judgeAttempt()` (pattern = the issue's `pattern`, or "other" for accuracy).

### "I don't understand"

Reuse `askCoach(askModel, { issue, question, earlier, revealed }, userId)` in `guided-fix.js`, with
`issue = { pattern: "other", quote, sentence, explanation, level }` and the question "Explain this
point another way, with an example on another topic." (at most `MAX_COACH_QUESTIONS` per point).

### Server, switch, files, tests

- `COACH_MODE_ON` in `today.js` (pure code), and `COACH_PILOT_SKILLS = ["c1-cause-chain",
  "c1-example-comment"]`; send `coachMode: true/false` with `GET /api/today` and with the check
  answer. Pilot first, then all skills (one constant).
- Constants for the user's open decisions, with the simple default: `COACH_SAYS_I = true` (the coach
  says "I"), `FRAME_AFTER_ANSWER = true` (the frame shows right after a confirmed answer),
  `SHOW_POINT_COUNT = true` ("Point 1 of 3").
- New `coach.js` (prompts, schemas, the code tables `FRAMES` and `DIRECTIONS`, validation; the small
  model via `ai.askModel`, like `task-fix.js`). One route, `POST /api/today/coach { taskId, key,
  action, answer?, sentence?, rung?, direction? }` with `action` = `answer` | `dont_know` |
  `check_sentence` | `explain`, in `today-routes.js`; it always works on the NEWEST try of the task
  (like `fix()`), refuses a closed or passed task (409), and never changes a pass (only the full
  check and `isTaskPass()` decide). Every call is in `ai_calls` (purpose `coach_*`) and `usage_log`.
- Page: a new `public/coach.js` that draws the dialogue into `#verdict` when `check.coachMode`
  (keep `drawFeedback()` as it is for the switch off); the sketch's CSS into `public/style.css`;
  DESIGN.md gets a "Fix it together" part; CLAUDE.md "Current state" one bullet.
- Tests: `test/coach.test.js` (fake small model: yes / unclear / no answers, the ladder order, the
  frame table, the leak and give-away checks), `test/today-e2e.test.js` (the route, the 409s, the
  logging), `e2e/today.spec.js` (the three sketch moments on a pilot skill, phone and desktop;
  screenshot comparisons skipped).

### What steps 1-3 changed that step 4 must know

- **The fast check** (`checkTask()` in `task-check.js`, purpose `task_check`) returns verdicts with
  `id, verdict, evidence, reason, fault, questions` only (no `how_to_fix`, no `example`);
  `questions` only on the FIRST not-yet idea item; `other_issues` have `pattern, title, quote,
  explanation` only; plus `on_topic`, `word_upgrade`, `summary`, `small_things`. "What to do", the
  example and the right words come from `POST /api/today/fix` (`task-fix.js`, small model) and are
  saved into the try's result with `updateAttemptResult()` (`task-store.js`; `getAttempts()` rows now
  have `id`). The page loads them in `loadFix()` / `fillAdvice()` when an item opens.
- **The C1 version** is written only once the learner may see it: `ensureC1()` in
  `today-routes.js` (after a pass or the last try it starts in the background; `POST /api/today/c1`
  waits for it; `POST /api/today/reveal` writes it, then closes the task, and leaves the task open
  if writing fails). So during the dialogue there is normally NO C1 version yet, and the coach must
  never write one early.
- **The records** (mistakes, correct uses, phrase uses) come from a background call
  (`saveRecords()`, small model, `settleBackground()` in tests), so the dialogue cannot rely on
  `result.mistakes` at check time.
- **Expected wait** of the fast check: about 10-15 s, not yet measured with the real AI
  (`npm run test-tasks` prints each fast check's seconds and output tokens; ask the user first).
- **Your focus**: `page.focus` from `GET /api/today` = `{ habit: { kind, fault?, name, short, plain
  }, stopped, of, pairs, grammar, test }` (`focus.js`, `HABITS`). On Today the journey card ends
  with `button.focus-line`; on a skill with tabs it selects the tab `#tab-focus` (panel
  `#focus-panel`, `thinkFirst.selectFocus()`); otherwise `#focus-panel` opens under the skill card.
  The tab list is now `["skill", "think", "focus", "feedback"]` in `think-first.js`; keep it when
  renaming Feedback to "Fix it together". Progress shows the full copy in `#where-focus`
  (`public/focus-card.js` `drawFocusCard()`).
- **A closed task** (last try or C1 version shown) has no Check button and no try line (`closed` in
  `public/today.js`).
- Shell tip for this Windows checkout: some files have CRLF line endings, and the Bash tool mangles
  heredocs with backslashes or many quotes. Edit with the Edit tool, or write a small Node script to
  the scratchpad and run it.

### Then

Ask the user to try it on the live app on their grandfather text (`c1-example-comment`, topic
"technology helping older people") and their online-reviews cause chain, before any real-AI test run.
