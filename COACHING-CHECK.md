# Coaching check: BetterWrite against feedback research

**Status (2026-10-22, applied by a coding session; the manager's decisions win over the text below).** Applied: M1, M2 (the code part: `verdict_flip` rows; the real-AI flip-rate run is still to do), M3 + F4, M4 + F6, M5, S1 + F5, S2, S3, S4, S5, S6 + S16, S8, S10, S11 (content only), S12, S13, N1, N2, F1, F2, F3. Skipped on purpose: S7, S9, S14, S15, N3-N7. R1 is narrowed to giving the pattern once on another topic (S13; "See an example" already does it for checklist items); "Show the right words" was NOT added to checklist items. R2 and R3 are kept as they are. SKILLS-CHECK C1-S4 and C1-S5 were reverted (see SOURCES-CHECK.md). Where the code differs from this report: S1 keeps only checklist items (never accuracy or on topic) and only when the sentence before the quote is the same too; the glued-words rule (F5) is a quiet note, not a block; S2 groups by overlapping quotes (shared run of 3 words that is at least 60% of the shorter quote) and only items of the same kind.

Date: 2026-10-22. Written by a helper session for the manager. Read-only check: no code, curriculum or test file was changed, no real-AI call was made (every AI output below was already saved in `test-results/` or `data/betterwrite.db`).

## Plain summary

1. I compared the app's coaching with six well-known research frameworks, using the code, the prompts and 56 real feedback pieces the app wrote.
2. The base is strong: feedback quotes your exact words, names the problem, covers one skill, praises the task not the person, has no scores, lets you try first and brings mistakes back later.
3. Of the 56 pieces, 39 pass, 13 are partly good and 4 fail; all 4 failures are texts the learner voted "I don't understand".
4. Biggest gaps: the app never shows what the check looks for before you write; 38 of 40 skills have no "I don't understand" button; the Fix-it-together chat has no vote buttons; optional "Good to fix" slips lock "Check my sentences".
5. Proposed: 5 must, 16 should, 7 nice changes (section 6); three more need your decision because they touch product rules (section 7).
6. Limits: for most frameworks I read summaries, not the papers (section 9), and the local database stops on 18 Oct, so I could not see the live coach answers of 21-22 Oct.

## 1. How I checked

- **Code and prompts:** `task-prompt.js`, `task-fix.js`, `task-hint.js`, `think-questions.js`, `coach.js`, `public/coach.js`, `public/today.js`, `today.js`, `guided-fix.js`, `prompt.js`, `think-check.js`, `focus.js`, `warmup.js`, `word-bank.js`, `task-rewrite.js`, `curriculum/C1.json` and `B2.json`, plus `CLAUDE.md`, `COACH-MODE.md`, `ARCHITECTURE.md`, `SKILLS-CHECK.md`.
- **Line numbers** are from the working tree at commit 8285ecf; other sessions are editing `prompt.js`, `curriculum/C1.json` and tests right now, so numbers may drift.
- **Real outputs:** the newest `test-results/tasks_2026-10-22_*` folders (99 fast checks; time per fast check: median 13.5 s, 90th percentile 20.8 s, slowest 32.6 s; about $0.04 per try), and a read-only copy of `data/betterwrite.db` (66 tries in 29 tasks, 20 Helpful / Not helpful votes, 9 hint presses; it stops on 18 Oct).
- **Rubric** (my own, from the frameworks; one rater, no second opinion). Each piece gets ✓ (yes), ~ (partly), ✗ (no) or · (does not apply) on eight questions:
  - **S** specific: does it quote my exact words?
  - **N** names the problem and the rule, or what a reader still wonders?
  - **A** actionable: do I know my next step?
  - **O** one thing at a time: no duplicate entry, no overload?
  - **H** right level of help: neither gives the answer away nor withholds what I cannot work out myself?
  - **P** plain for the reader level (B2 reader for a C1 target)?
  - **E** no empty praise, stays on the task (only for pieces that praise)?
  - **T** trustworthy: correct and consistent with earlier verdicts?
  - Ids: "try #46" is a row of `task_attempts`; "vote #53" is a row of `usage_log` (kind report). Piece ids start with F, D, H or K; change ids are M (must), S (should), N (nice) and R (rule conflicts).
  - **Overall:** Fail = a ✗ in S, N, A, H or T. Partial = no Fail, but a ✗ in O, P or E, or two or more ~. Pass = the rest.

## 2. What the six frameworks say (and how sure I am)

Confirmed means a readable page said it (I name it). "Secondary" means a university or teaching page summarising the paper, not the paper.

| Framework | Key findings I use | Confirmed by |
|---|---|---|
| Hattie and Timperley (2007), *Review of Educational Research* 77(1), 81-112 | Three questions: "Where am I going?", "How am I going?", "Where to next?" (feed up, back, forward). Four levels: task, process, self-regulation, self. Feedback aimed at the person (praise) gives no guidance and has little effect; the strongest mix balances task, process and self-regulation. | Secondary: [Karlstad University page](https://sola.kau.se/keeponteaching/about-feedback-feed-up-feed-back-och-feed-forward/?lang=en) (three questions) and [UK DfE early-career-teacher page](https://support-for-early-career-teachers.education.gov.uk/teach-first/year-1-how-can-you-use-assessment-and-feedback-to-greatest-effect/spring-week-4-ect-theory) (levels, praise). |
| Shute (2008), *Review of Educational Research* 78(1), 153-189 | Feedback should be "nonevaluative, supportive, timely, and specific"; it ends with guidelines. To do: focus on the task not the learner; elaborated feedback in manageable units; specific and clear; as simple as possible but no simpler; reduce uncertainty between performance and goals; give it after an attempt; a learning-goal orientation. To avoid: normative comparison, overall grades, more than a little praise, discouraging feedback, hints that always end in the answer (use safeguards), too much error analysis. | Abstract-level: [ETS 2007 report page](https://www.ets.org/research/policy_research_reports/publications/report/2007/hslv.html) (forms of feedback, ends with guidelines) and search summaries (the phrase list). "To do" list: a [Cornell handout](https://qatar-weill.cornell.edu/LinkClick.aspx?fileticket=AGe0ySzW0C4%3D&tabid=1094&portalid=15) adapted from Shute (I decoded its font-encoded text by hand, medium confidence). "To avoid" list: only through two secondary papers that reproduce the table ([arXiv 2312.11567](https://arxiv.org/pdf/2312.11567), [arXiv 2401.10531](https://arxiv.org/pdf/2401.10531)). I could not open the article itself. |
| Nicol and Macfarlane-Dick (2006), *Studies in Higher Education* 31(2), 199-218 | Seven principles: (1) clarify what good performance is (goals, criteria, standards); (2) support self-assessment and reflection; (3) give high-quality information about learning; (4) encourage dialogue about learning; (5) build motivation and self-esteem; (6) give chances to close the gap between current and desired performance; (7) give teachers information to shape their teaching. | Secondary: [UBC teaching blog](https://blogs.ubc.ca/chendricks/2012/10/31/seven-principles-of-effective-feedback-practice/); citation: [Strathclyde record](https://strathprints.strath.ac.uk/3235/). |
| Written corrective feedback: Ellis (2009) *ELT Journal* 63(2), 97-107; Bitchener and Knoch; Sheen; Kang and Han (2015) *Modern Language Journal* 99(1), 1-18 | Ellis lists direct, indirect, metalinguistic, focused versus unfocused, electronic feedback and reformulation. Later syntheses: unfocused feedback usually beats none, focused sometimes beats unfocused (mixed); a 2023 Bayesian meta-analysis of 52 studies found direct, indirect and metalinguistic feedback gave similar effects; learner proficiency was the strongest moderator in a 2020 meta-analysis. | Ellis categories: secondary ([Profile journal article](https://revistas.unal.edu.co/index.php/profile/article/view/79924)). Syntheses, only as relayed by search snippets: [Brown, Liu and Norouzian 2023](https://todoele.net/node/271041), Lim 2020 ([NIE record](https://repository.nie.edu.sg/handle/10497/22307)), and two focused-versus-unfocused studies ([EdUHK](https://repository.eduhk.hk/en/publications/the-relative-effects-of-focused-and-unfocused-direct-written-corr/), [JLE synthesis](https://jle.hse.ru/article/view/16516)). **Not confirmed:** Kang and Han's own numbers (I only confirmed the citation and 21 studies). |
| Aljaafreh and Lantolf (1994), *Modern Language Journal* 78(4), 465-483 | Help should be "graduated" and "contingent" in the learner's zone of proximal development: a scale from implicit to explicit, using only as much help as the learner needs. Erlam and others (2013) argue for one-size-fits-all explicit help; Lantolf and others (2016) reply. | Secondary: [Vanderbilt annotated bibliography](https://my.vanderbilt.edu/l2studies/?p=121) and search summaries. **Not confirmed:** the individual levels of the scale. |
| Lyster and Ranta (1997) *SSLA* 19, 37-66; Lyster (2004) *SSLA* 26, 399-432 | In 1997 recasts were the most common teacher move (about 55%) but the least productive for student-generated repair; elicitation, metalinguistic feedback, clarification requests and repetition led to more repair. In 2004, fifth-grade immersion learners gained more from prompts than from recasts; one summary adds that adult lab learners gained about equally from both. | Secondary: [CARLA summary](https://archive.carla.umn.edu/immersion/acie/vol1/May1998.pdf) and a [Cambridge page](https://cambridge.org/core/journals/studies-in-second-language-acquisition/article/differential-effects-of-prompts-and-recasts-in-formfocused-instruction/2C69A2DBB417D64B57EC2A7E3FA682BA) as relayed by search. |

## 3. Framework tables

### 3.1 Hattie and Timperley (2007)

| Principle | Where the app does it | Rating | Evidence |
|---|---|---|---|
| Feed up: goal and criteria | Goal "I can ..." and "When to use it", a model with highlighted phrases and a tip on the skill card (`public/today.js:385-409`). The checklist names are sent to the page (`today.js:179`) but drawn only after the check (`public/today.js:611-613`). | Partial | `public/index.html` and `public/think-first.js` contain no checklist text; only the pilot skills' Think first rows show the shape of a good answer. |
| Feed back: how am I going | Verdict per point with a quote (`task-prompt.js:72-80`), "N of M points are right" (`public/today.js:1486-1489`), "What you changed since try N" (`public/today.js:1472-1475`), ladder bar, Progress page. | Match | Local data: 17 of 22 passed tasks passed on try 2 or 3 after a not-yet. |
| Feed forward: where next | The summary names "the single most important change" (`task-prompt.js:89`); next skill; the Your focus line (`focus.js:1-30`); warm-ups at 1-3-7 days (`warmup.js:1-10`). | Match | F12, F15, F17 rated Pass. |
| Task level | Reasons quote the words and name the problem (`task-prompt.js:38-44`); What to do (`task-prompt.js:142-148`). | Match | 39 of 56 pieces Pass; S passed on 54 of 56. |
| Process level | "Ask yourself" questions (`think-questions.js:32-39`), the hint "See the move" (`task-hint.js:43`), Think first (`think-check.js:1-20`). | Partial | Only idea items get questions; a language item gets the rule, not a way of working (F30, D07). |
| Self-regulation | Think first plan, "Skip thinking", "Rewrite it yourself" (`task-rewrite.js`), the focus card. | Partial | No step where I judge my own text before the check (see Nicol 2). |
| Self level (praise) | The prompt asks for praise that says what the words do (`task-prompt.js:44`); no scores, XP or streaks (rule 4). | Match | F33, F34 specific; F32 and K01 are generic (E ~). |

### 3.2 Shute (2008)

| Guideline | Where the app does it | Rating | Evidence |
|---|---|---|---|
| Specific and clear | Quotes, exact problem, "vague then precise" pairs (`task-prompt.js:38-49`) | Match | S: 54 yes, 2 partly of 56. |
| Elaborated (why and how, not only right or wrong) | reason + What to do + example (`task-fix.js:25-38`) | Match | D06 is a model case. |
| Manageable units | Only item 1 is open (`public/today.js:779-791`); the coach takes one point at a time (`coach.js:191-204`). | Partial | O is the weakest criterion: 4 ✗ and 5 ~ of 56. Two items fail on the same words in F01, F07, F11; 4-5 entries on 2-3 sentence texts in F20 and F23. |
| Task, not learner | The prompts talk about the words. | Match | No self-level comment found in 56 pieces. |
| After an attempt | Golden rule 3; C1 version only after a pass, the last try or on request (`today.js:60-62`) | Match | |
| Reduce uncertainty between performance and goals | Binary verdict with a quote; criteria hidden until after the check. | Partial | Same gap as Hattie "feed up". |
| Avoid normative comparison and overall grades | "Meets C1" or "Not yet", no scores. | Match | |
| Praise sparingly | Precise praise only (`task-prompt.js:44`); a folded "points met" row. | Match | Templated praise in F32. |
| Hints that always end in the answer need safeguards | The idea ladder ends in "Fill the frame" (`task-hint.js:44`); the coach ends in the C1 version (`coach.js:1010-1013`) or "Show me the answer" after being stuck (`coach.js:1129-1147`); only 2 answers per task keep a pass (`today.js:28`). | Match | The cap is the safeguard Shute asks for. |
| Timing: immediate for hard tasks | Fast check, median 13.5 s; the coach's full check "up to 30 seconds" (`public/coach.js:262`). | Match | 99 runs. |
| Adapt to the learner's ability | The wording follows the reader level (`reader-level.js`); the amount of help does not change. | Gap | Nothing fades help for a secure skill; the coach always opens with the strongest scaffold (`coach.js:762`). |
| Avoid overload | See "manageable units". | Partial | |

### 3.3 Nicol and Macfarlane-Dick (2006)

| Principle | Where the app does it | Rating | Evidence |
|---|---|---|---|
| 1. Clarify good performance | `canDo`, model with highlights, tip, whenToUse; no criteria. | Partial | See Hattie feed up. |
| 2. Self-assessment | Think first (plan), "Rewrite it yourself" with a compare step, focus card. | Gap | The learner is never asked "did I do it?" before the check, so there is no calibration. |
| 3. High-quality information | Quotes validated by code (golden rule 1); precise prompts; honest rule "when in doubt not yet" (`task-prompt.js:74, 100`). | Partial | 56 pieces: T failed once (D02, same idea met in try #47 and not yet in try #48 with only "a" added), ~ on 5. Only one case, so repeatability is unmeasured. |
| 4. Dialogue | Fix it together chat (`coach.js`), "I don't understand", Free write "Ask the coach" (max 5, `guided-fix.js:293`). | Partial | Coach mode is on 2 of 40 skills (`today.js:34`); no "explain" on the other 38. |
| 5. Motivation and self-esteem | No scores or streaks; "Not yet" plus "N of M points are right"; precise praise. | Match | |
| 6. Close the gap | Up to 5 tries on the same topic (`today.js:25`), a new topic after, pass on 2 days (rule 5), "What you changed since try N", spaced warm-ups and Learn reviews (`learn-words.js:28`, 3-7-21 days). | Match | 17 of 22 passes came on try 2 or 3. |
| 7. Inform teaching | Problem log with Helpful / Not helpful votes, check summaries, `npm run usage-report`, `test-tasks/`. | Partial | The coach chat, the newest feature, has no vote buttons (see M4). |

### 3.4 Written corrective feedback (Ellis 2009 and later work)

| Type or finding | Where the app does it | Rating | Evidence |
|---|---|---|---|
| Direct correction | "Show the right words" (<= 8 words, other issues only: `task-fix.js:31`), the C1 version, "Show me the answer" (`coach.js:889-901`) | Match | All on request or late, by design. |
| Indirect (mark, do not correct) | Numbered underlines in my text; the Locate hint (`task-hint.js:33`) | Match | |
| Metalinguistic (rule or code) | Rule named in the reason; titles like "Missing 'the'" (`task-prompt.js:85`) | Match | Plain-words swap sometimes gives a gloss, not an instruction (D07). |
| Focused versus unfocused | One skill first plus at most 2 other issues (rule 2); the ledger records every mistake; a grammar fix is offered at 3+ errors (`grammar-fix.js:13`) | Match | Fits the finding that focused help is at least as good and unfocused is usually better than none. |
| Reformulation | C1 version with at most 4 numbered changes and a why each (`task-prompt.js:136-138`) | Partial | It may add ideas the learner never wrote (D14). |
| Electronic feedback | Not used | n/a | |
| Direct and indirect work about equally in meta-analyses; proficiency matters most | The ladder never gives the corrected form for checklist items | Partial | Open question for rote items, see section 7, R1. |

### 3.5 Aljaafreh and Lantolf (1994): graduated, contingent help

| Principle | Where the app does it | Rating | Evidence |
|---|---|---|---|
| Start implicit, go explicit only as needed | Idea hint ladder: Ask yourself, Name the missing step, See the move, Fill the frame (`task-hint.js:40-45`). Language ladder: Locate, Name it, Another topic, Partial frame (`task-hint.js:32-37`). | Partial | The first language hint is "Name it" almost always: `firstRung()` skips "Locate" whenever the reason quotes my words (`task-hint.js:58-66`), and the reason already named the problem. Over 44 not-yet tries, 9 hints were pressed (6 at rung 2, 3 at rung 3, none at rung 1 or 4). |
| Help follows what this learner needs | The hint button is learner-paced; the coach steps down after two misses (`coach.js:45`). | Partial | The coach's first turn already shows the ending of my sentence with the frame (`coach.js:762`) before any attempt on the point. COACH-MODE.md says this was chosen because the learner got lost with questions on a new move; that is a reasonable novice rule, but nothing relaxes it later. |
| Explicit help when implicit fails | "Show me the answer" after being stuck (`coach.js:307-310`) | Partial | Works for ideas; word-choice items (collocation, preposition) never get a model quickly (H01, H02). |

### 3.6 Lyster and Ranta (1997), Lyster (2004): prompts versus recasts

| Principle | Where the app does it | Rating | Evidence |
|---|---|---|---|
| Prompts (elicit repair) before recasts (give the form) | "Ask yourself" questions are built from a hidden model sentence, one piece each, in order (`task-prompt.js:68-69`), with a leak check (`think-questions.js:75-78`); the C1 version (the recast) comes only after a pass, the last try or on request. | Match | F12 and F03 are strong examples. |
| Prompts need the learner to already know the form | Not handled | Gap | H01 and H02 asked for a preposition or verb the learner did not have; both got "I don't understand". Prompts suit rule-governed and thinking gaps, not rote word pairings. |
| Clarification and metalinguistic moves | "I don't understand" in the coach (`public/coach.js:237`) and Free write "Ask the coach" | Partial | Missing on the legacy Today path. |
| Uptake: the learner repairs | Edit in place, Check, "What you changed" | Match | |

## 4. Ratings of real feedback pieces

56 pieces: 39 Pass, 13 Partial, 4 Fail. By group: fast check 20 Pass, 8 Partial, 0 Fail of 28; saved tries 10 Pass, 2 Partial, 1 Fail of 13; hints and explanations 3 Pass, 1 Partial, 3 Fail of 7; coach lines 6 Pass, 2 Partial, 0 Fail of 8.
By criterion (✓ / ~ / ✗, out of the pieces where it applies): S 54/2/0 of 56; N 52/4/0 of 56; A 48/5/3 of 56; O 47/5/4 of 56; H 45/9/2 of 56; P 52/4/0 of 56; E 2/2/0 of 4; T 50/5/1 of 56.
E applies to only 4 pieces because most feedback points at problems. A Fail needs a ✗ in S, N, A, H or T.


**F. Fast check, real AI, test runs of 22 Oct (test-results/tasks_2026-10-22_*)**

| # | Piece | Source | S N A O H P E T | Overall | Why |
|---|---|---|---|---|---|
| F01 | cause-result: "'it has an impact on people and on society' is not a real second step after 'very tired'." + 2 questions | b2-cause-result-1-impact | ✓ ✓ ✓ ✗ ✓ ✓ · ✓ | Partial | Good reason, but the same words fail again under exact-result and a third time as "Unclear 'it'": 3 entries for 1 phrase. |
| F02 | accuracy: "'they' is plural, but 'stays' is singular; 'they often starts' and 'This also change' break the same rule." | b2-cause-result-3-three-times | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Names the rule and all three places. |
| F03 | sums-up: "'people should use their cars less' copies your introduction, and the conclusion never mentions pollution or traffic jams." + 3 questions | b2-essay-conclusion-1-new-reason | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Questions send the learner back to their own two body paragraphs. |
| F04 | shows: "'sleep is important for students' only repeats your first point. It does not say what his forgetting proves." + 2 questions | b2-example-1-repeats | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F05 | no-informal / full-forms: "'kids' is a chatty word for young people ..." and the four short forms listed | b2-formal-style-1-chatty | ✓ ✓ ✓ ✓ ~ ✓ · ✓ | Pass | The reason names the neutral word ('young people'), so the replacement is given. |
| F06 | less-common-words: "'important' is used four times and 'good' four times, so the vocabulary stays very basic." | b2-formal-style-2-basic-words | ✓ ✓ ~ ✓ ~ ✓ · ✓ | Partial | Says what is wrong, gives no way to find other words (a word-knowledge gap, not a thinking gap). |
| F07 | follows + exact-result both fail on 'it would be better' (fault jump); 3 + 0 questions | b2-if-result-1-better | ✓ ✓ ✓ ✗ ✓ ✓ · ✓ | Partial | Two items, one weakness. |
| F08 | complete: "'I enjoy it' and 'it helps me relax after work' are two full sentences joined only by a comma." | b2-joined-ideas-1-comma-splice | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F09 | opener: "The sentence starts with 'I think', which the task says not to use as an opener." + summary "Remove 'I think' ... state 'people should eat less meat' directly" | b2-opinion-reason-1-i-think | ✓ ✓ ✓ ✓ ~ ✓ · ✓ | Pass | The summary is the corrected sentence in all but name. |
| F10 | judgement: "'So there are advantages and disadvantages' only repeats that both sides exist and does not say which matters more." + 2 questions | b2-pros-cons-1-no-judgement | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F11 | chain + logical both fail on "So shops want to get good reviews" (jump); varied also not yet | cause-chain-2-weak | ✓ ✓ ✓ ✗ ✓ ✓ · ✓ | Partial | Three not-yet items on a 2-sentence text; two are one missing step. |
| F12 | logical: "A reader cannot tell why 'make more mistakes at work' makes 'many companies cut jobs'; a step is missing." + 3 ordered questions | cause-chain-3-jump | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Best case: the three questions walk through the missing steps without stating them. |
| F13 | accuracy: "'When city plants' and 'of city' both leave out an article before the singular noun 'city'." | cause-chain-4-twice | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F14 | natural: "'solutions to affordable housing' treats affordable housing as the problem, but buyers want it; the problem is its lack." | collocation-1-wrong-partners | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | A real insight, not a rule quote. |
| F15 | counters: "A reader still wonders why owners find access difficult and why this matters more than 'lowered traffic congestion'." + 3 questions | concession-1-spelling | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F16 | accuracy: "'nusiness' is misspelled, and 'the city centres' has an extra 'the' ..." | concession-1-spelling | ✓ ✓ ✓ ~ ✓ ✓ · ~ | Partial | The second slip is arguable English; counting it turns one allowed slip into two (not yet). |
| F17 | topic-sentence: "'In this paragraph I will write about big cities' announces the topic but does not say why people move there." + 3 questions | controlling-idea-2-weak | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F18 | unity: "'Habits are also tied to places and times of day' is a different reason from the point that habits 'solve a small problem'." + 2 questions | controlling-idea-4-no-round-off | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F20 | specific-example "'not in the right place' does not say where the player was or what went wrong." (+ comment, accuracy and one other issue: 4 entries) | example-comment-2-restates | ✓ ✓ ✓ ~ ✓ ✓ · ✓ | Pass | Reason and 3 questions are good; 4 entries on 3 sentences. |
| F22 | specific-example: "'some people fail at something' does not say who failed, at what, or where, so a reader cannot picture it." + 3 questions | example-comment-4-vague | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F23 | specific-example: "This is a general result for the whole city; no person, place or moment is described." (3 not-yet + 2 other issues = 5 entries) | example-comment-5-no-example | ✓ ✓ ✓ ✗ ✓ ✓ · ✓ | Partial | Each reason is fine; 5 entries on a 2-sentence text. |
| F24 | comment: "Nothing follows the example, so a reader cannot tell what 'better breathing' proves or why." + 2 questions | example-comment-6-dad | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F25 | precise-words: "'good things' and 'bad things' are general words; they do not say which effects you mean." (3 not-yet + 2 other = 5 entries) | formal-register-1-general-words | ✓ ✓ ✓ ~ ✓ ✓ · ✓ | Pass | 5 entries on a 179-word paragraph: heavy, but the skill has 5 points. |
| F30 | noun-phrase: "The sentence starts with 'People' and then uses 'it', so no action is turned into one idea." | noun-phrase-2-weak | ✓ ✓ ~ ✓ ✓ ~ · ✓ | Partial | Abstract: the learner cannot tell what to change from this sentence alone. |
| F31 | complete: "'companies cutting office space' has no main verb; 'cutting' alone cannot be the verb of the sentence." | participle-1-missing-be | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| F32 | accuracy met: "Verb forms and agreement are right, for example 'fail', 'try' and 'builds'." | example-comment-4-vague | ~ ✓ ✓ ✓ ✓ ✓ ~ ✓ | Partial | Templated: the quoted verbs prove nothing. This sentence shape ends almost every accuracy-met reason. |
| F33 | development met: "Names jobs as a reason for moving and explains why: higher salaries." | controlling-idea-2-weak | ✓ ✓ ✓ ✓ ✓ ✓ ✓ ✓ | Pass | Precise praise: says what the words do. |
| F34 | specific-example met: "Shows a student, midnight bedtime and forgetting before an exam." | b2-example-1-repeats | ✓ ✓ ✓ ✓ ✓ ✓ ✓ ✓ | Pass |  |

**D. Saved tries, real AI, 17-18 Oct (data/betterwrite.db, the old one-call format with what-to-do and example)**

| # | Piece | Source | S N A O H P E T | Overall | Why |
|---|---|---|---|---|---|
| D01 | moves-forward not yet + what to do: "'the number of people going to the cinemas' never says if it rose or fell, so it adds no fact." / "Add a word or short phrase before ... that tells the reader how the number changed." | try #46 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Names the kind of word, not the word. |
| D02 | moves-forward not yet: "... only repeats 'replacing the cinema'; it adds nothing new." on 'a decrease in the number of people going to the cinemas' | try #48 (about 1 min after try #47) | ✓ ✓ ~ ✓ ✓ ✓ · ✗ | Fail | Try 2 (#47) judged the same idea "adds new evidence"; only the article 'a' changed. One case, but it got a Not helpful vote. |
| D03 | what to do + example for D02: "... a new one, such as a result for cinemas or a reason viewers prefer streaming." / "Remote work has become common; this trend has pushed many firms to rent smaller offices." | try #48 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Kind of thought, not the thought; the example shows the move. |
| D04 | accuracy: "... is a double negative, so it does not say customers use machines badly." / "Replace 'no customer' with a word that refers to all customers" | try #51 | ✓ ✓ ✓ ✓ ~ ✓ · ✓ | Pass | Near enough to 'every customer'. |
| D05 | accuracy: "... the noun 'dropouts' ..." / "Replace ... with the phrasal verb for leaving school, in the -ing form that follows 'avoid'." | try #54 | ✓ ✓ ✓ ✓ ~ ✓ · ✓ | Pass | Describes 'dropping out' so closely that it works as a direct correction. |
| D06 | accuracy: "'rise' goes with an amount, but 'of people' says the people themselves go up, not their number." + example "The fall in the number of visitors surprised the museum staff." | try #56 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Rule, action and a pattern to copy. |
| D07 | noun-phrase: "... Replace 'people who shop online' with a group of words built around a thing that names the activity ..." | try #57 | ✓ ✓ ~ ✓ ✓ ~ · ✓ | Partial | "A group of words built around a thing" is a gloss of 'noun phrase', not a plain instruction. |
| D09 | other issue 'rise of the use': "When 'rise' means an increase ... it takes a different preposition from 'of'." + example "a sharp rise in unemployment" | try #60 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| D10 | other issue "Education 'for' places": "... education is for people; places are where they live." / "... add a word for those people before it." | try #53 (vote #113 Helpful) | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| D11 | logical: "Add a step between ... that shows what companies do when output falls." | try #62 | ✓ ✓ ✓ ✓ ~ ✓ · ✓ | Pass | Points at one answer ('cut staff'); the new Ask-yourself questions are better. |
| D12 | accuracy: "'This' and 'the rate of unemployement' are both subjects, but 'increases' is the only verb ..." / "cut 'This', or keep 'This' and give it its own verb" | try #62 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| D13 | C1-version whys: "'Customers' is the usual word for people who buy from shops; 'clients' usually means people who use a professional service." | tries #59, #58, #46 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Each why says what the change does. |
| D14 | C1 version adds ideas the learner never wrote: "... has forced many high-street stores to close"; "... lessons that would otherwise mean a long journey" | tries #64, #56, #53 | ✓ ✓ ✓ ✓ ~ ✓ · ~ | Partial | Reformulation changes the meaning, so a learner cannot just compare the language. |

**H. Hints and explanations the learner voted on (data/betterwrite.db, usage_log kind report)**

| # | Piece | Source | S N A O H P E T | Overall | Why |
|---|---|---|---|---|---|
| H01 | Free write hint 1 (Locate): "... What verb do English speakers use to say that something stops boredom?" | vote #53, Not helpful: I don't understand | ✓ ~ ✗ ✓ ✗ ✓ · ✓ | Fail | Rung 1 should only locate; this asks for a form the learner does not have. |
| H02 | Free write explanation: "... 'Convenience' takes a different fixed preposition here." | vote #54, Not helpful: I don't understand | ✓ ~ ✗ ✓ ✗ ✓ · ✓ | Fail | True and useless: the learner must guess which preposition. |
| H03 | Free write hint 1: "Look at 'The most convincing reason is that' ... What comes before 'reason'?" | vote #57, Not helpful: I don't understand | ✓ ~ ✗ ✓ ~ ✓ · ~ | Fail | Nothing comes before 'reason' in that clause, so the question confuses. |
| H04 | Free write hint 2: "You need to add the claim or change before you give the reason. Write 'The most convincing reason for [what?] is that...'" | vote #58, Helpful | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | The explicit follow-up cleared what hint 1 did not. |
| H05 | Today hint 2 for moves-forward: "... you need to say what result or consequence comes from this decrease, not just restate it" | vote #96, Helpful | ✓ ✓ ✓ ✓ ✓ ~ · ✓ | Pass | "At C1, ..." opener and a dash are filler. |
| H06 | Today hint 2 for moves-forward: "You repeat 'remote learning' ... and 'accessible education' just restates 'convenient' ..." | vote #110, Not helpful: I don't understand | ✓ ~ ~ ~ ✓ ~ · ✓ | Partial | Two problems in one hint and no concrete action. |
| H07 | Today hint 3 (example): "Many companies are adopting flexible work policies. This approach benefits employees, since ..." + what to notice | vote #112, Helpful | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Three of three Not helpful votes with a later rung were followed by a Helpful vote on an example or an explicit rung. |

**K. Coach lines (code templates in coach.js, exact strings from test/coach.test.js; not live model output)**

| # | Piece | Source | S N A O H P E T | Overall | Why |
|---|---|---|---|---|---|
| K01 | lead line: "Your point and your example are good. One idea to add, then three small slips. You write every word; I only ask." | test/coach.test.js:116 | ~ ✓ ✓ ✓ ✓ ✓ ~ ✓ | Partial | Praise names the parts but quotes none of the learner's words; the count includes optional slips. |
| K02 | "Not yet: that says 'he got a phone' again. What were the years without calls like for him?" | test/coach.test.js:547 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| K03 | "'enhances the urban environment' does not say what exactly changes yet." | test/coach.test.js:926 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| K04 | "Not yet: 'citizens who live in places with trees' is a group, not one person a reader can picture. Who is one person living there?" | test/coach.test.js:816 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| K05 | "Not yet: 'enhances the urban environment' does not say what trees do, so a reader cannot see why 'the air is fresher'. What is in the city air before the trees?" | test/coach.test.js:975 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass |  |
| K06 | "Not yet after all: 'a sense of closeness' says what changed, but not why the calls matter. Why do the calls matter to him?" | test/coach.test.js:1002 | ✓ ✓ ✓ ✓ ✓ ✓ · ~ | Pass | Clear, but it reverses an earlier "That works". |
| K07 | slips bubble: "Three small slips. Fix them all in your text, then check once." + list | test/coach.test.js:115 | ✓ ✓ ✓ ~ ✓ ✓ · ~ | Partial | The list includes slips that never block a pass, and "fix them all" over-asks under the softer accuracy line. |
| K08 | "Here is one way to say it:" + the answer sentence (Show me the answer) | coach.js:1145 | ✓ ✓ ✓ ✓ ~ ✓ · ✓ | Pass | Gives a whole sentence by design, after being stuck. |

**What the ratings say**

- The fast check is solid: 20 of 28 Pass and none Fail. Its weak spots are overload (O) and vocabulary items where the reason cannot make me find a better word (F06).
- Every Fail is a text that tries to make the learner produce a form or a rule they do not have: hint 1 and an explanation on Free write (H01, H02, H03) and one verdict that contradicted the try before it (D02).
- The best pieces ask 2-3 short questions made from a hidden answer (F03, F12, F15) or show the pattern on another topic (D06).
- The coach lines I could rate (code templates built from live tries) are good (6 of 8 Pass); the two Partials are about the lead line and the slips list.

## 5. What the learner voted (Not helpful, by reason)

The local copy holds 20 votes: 15 Helpful, 5 Not helpful, from 15-18 Oct. COACH-MODE.md (written from the live app on 21 Oct) says 8 of 9 Not helpful votes there said "I don't understand".

| Reason | Local copy | Where |
|---|---|---|
| I don't understand it | 5 of 5 | Free write hint 1 (two), Free write explanation of a preposition error (one), Today fix text for "moves forward" (one), Today hint 2 (one) |
| Wrong or unclear, too hard, too easy, other | 0 | |

How to read it: in the three cases where the learner also rated a later step, that next step was voted Helpful: Free write hint 1 then hint 2 (votes #57, #58), Today fix text then hint 2 (votes #92, #96), Today hint 2 then hint 3 (votes #110, #112). In each case the Helpful step was an example or an explicit instruction. The abstract steps failed. The votes are few (5), so treat this as a pointer, not a measurement.
Not covered by any vote: the Fix-it-together chat (it has no vote buttons) and the C1 version as a whole (only its numbered changes can be voted).

Other numbers from the local copy: 44 not-yet tries; 38 involved the accuracy line and 23 were stopped by it alone (older, stricter accuracy line, see section 8); 3 C1-version reveals.

## 6. Proposed changes

Areas: A task check and fix list; B hints, Ask yourself and What to do; C Fix it together (coach); D C1 version and rewrite; E Free write; F self-regulation; G spaced practice; H measurement.
Counts: A 2 must, 5 should, 1 nice; B 1, 3, 1; C 2, 3, 1; D 0, 1, 1; E 0, 1, 0; F 0, 1, 1; G 0, 1, 1; H 0, 1, 1. Total 5 must (M1-M5), 16 should (S1-S16), 7 nice (N1-N7).

### Must

**M1. Show what the check looks for before the learner writes** (area A)
- Change: in `drawSkill()` (`public/today.js:385-409`) add a short list "What the check looks at" from `page.skill.checklist[].name` (already sent: `today.js:179`) plus two fixed lines, "Few slips, none that blocks meaning" and "On the topic". Folded on phones. No AI call.
- Why: Hattie "Where am I going?"; Nicol 1; Shute "reduce uncertainty between performance and goals". The names are already written in plain words. Nothing before the check shows them today.
- Effect: the learner can check their own text before pressing Check; fewer "why not yet?" surprises; needed for S14.

**M2. Measure how repeatable a verdict is** (area A)
- Change: (1) log a `quality` row `verdict_flip` when, on consecutive tries of one task, a checklist item changes verdict while its quoted sentence is word for word the same (code, after the try is saved in `POST /api/today/check`). (2) With the owner's OK, run 10 existing `test-tasks` three times each (about 30 x $0.04 = $1.2) to get a flip rate.
- Why: Nicol 3, Shute "credible". The one case in the local data is D02 (try #47 met, try #48 not yet, same idea, only "a" added), and the owner's notes from 22 Oct record the coach saying "That works" and the next full check disagreeing twice. I could not measure repeatability from the saved data because the learner changes the sentence on every try, and the `test-tasks` texts were edited between runs.
- Effect: a number instead of an anecdote. If more than about 1 item in 10 flips, do S1.

**M3. "I don't understand" on every What-to-fix item** (area B)
- Change: next to "See an example" in `drawItem()` (`public/today.js:801-805`) add a quiet button that calls a new `POST /api/today/explain { taskId, key }`. The server reuses `askCoach()` (`guided-fix.js`, the Free write "Ask the coach" function) with `EXPLAIN_QUESTION` (`coach.js:51`) and `issue = { quote, sentence, explanation: reason + checklist text }`; at most 3 per item; the reply goes through the same `containsFullSentence` guard and `plainWords`; it gives another-way wording plus one example on another topic. Log purpose `explain_item`; add Helpful / Not helpful. About $0.002 per use.
- Why: "I don't understand" is the only Not helpful reason (5 of 5 local, 8 of 9 live). Nicol 4 (dialogue); Lyster "clarification request"; Shute "elaborated". Today the button exists only for the 2 pilot skills' coach chat and on Free write.
- Effect: removes the dead end after a Not helpful; each use shows which item text needs rewriting.

**M4. Vote buttons in the Fix-it-together chat** (area C)
- Change: in `coachBubble()` (`public/coach.js:79-152`) add the folded "Rate this note" from `feedbackButtons()` (`public/report-wrong.js`) with `{ where: "coach", taskId, itemId: point.key, turn: index }`; in `report-routes.js` accept `where: "coach"` and read the turn text from `result.coach.points[key].turns[index]` (server-side, like the other Today votes).
- Why: Nicol 7 (inform teaching). `grep feedbackButtons` finds it in `today.js`, `script.js`, `guided-fix.js`, `learn.js` and nowhere in `public/coach.js`. The owner called the coach "terrible" on 22 Oct, and none of that reached the Problem log.
- Effect: every bad turn becomes a row with its text; the next trial can be read in the report.

**M5. Required slips versus "Good to fix"** (area C)
- Change: in `coachPoints()` (`coach.js:191-204`) build the slips point from `slipsLeft(result)` only (accuracy not yet, blocking capital or full stop); keep non-blocking other issues as a quiet optional list ("Good to fix, not needed to pass") that never keeps "Check my sentences" disabled (`public/today.js:1608-1619`); `leadLine()` (`coach.js:364-380`) counts only the required ones.
- Why: the Today list already separates "Needed to pass" from "Good to fix" (`public/today.js:778`), and the code comment at `coach.js:225-226` says an other issue alone never stops a pass; yet `slipsOf()` (`coach.js:216-223`) puts all of them in one required point, and `checkSlips()` (`coach.js:1417-1431`) refuses an unchanged text. Shute (avoid overload); Nicol 5, 6.
- Effect: a task with only optional slips saves one full check (about $0.04 and 15-30 s); the lead line stops overstating the work.

### Should

**S1. Remember verdicts on unchanged sentences** (A). Only if M2 shows flips. In the user message of tries 2+, add: "Earlier try: item X was met for '...'. Keep it unless those words or the sentence before them changed." and let code copy the earlier verdict when the quote and its neighbours are unchanged. The AI still judges anything new; code still decides the pass (rule 1). Nicol 3.

**S2. One weakness, one entry** (A). In `task-prompt.js` after line 53 add: "If two checklist items fail on the SAME words for the SAME reason, give the full reason to the first. For the second write 'Same problem as <name of the first item>.' and leave its questions empty." In `public/today.js:611` (`judgedPoints`) and `coach.js:191` group not-yet items with overlapping quotes into one entry that lists both names; keep both verdicts for `isTaskPass()`. Why: Shute (manageable units); F01, F07, F11, and 4-5 entries on 2-3 sentences in F20 and F23.

**S3. Say that allowed slips still go to "Good to fix"** (A). In `task-prompt.js:83` (other_issues) add: "A slip the accuracy line allows, so that accuracy is 'met', still goes here." Today it worked in 2 of 2 one-slip tests (`hedging-7-one-slip`, `b2-cause-result-2-one-slip`) only because the model chose to; the prompt never asks for it.

**S4. Words for vocabulary items** (A). When `precise-words`, `less-common-words`, `no-vague`, `exact-words` or `precise` is not yet, show up to 3 chips from the topic words of this task (`vocab/topics-<level>.json`, already served by `/api/words/topic`), "Words that could do this job", saved to the bank on tap. No AI call. Why: you cannot ask a learner to find a word they do not know (Lyster, Aljaafreh: explicit help when implicit fails); F06.

**S5. Count the slips in the accuracy reason** (A). In `task-prompt.js` add to the accuracy item: "For not_yet, say how many slips you found and what the level line allows ('2 slips in one sentence; 1 is allowed')." Why: Nicol 1/3 (clear standard); F16 shows the model failing a one-sentence text on one real slip plus one arguable slip, and the learner cannot see that.

**S6. Open "See an example" earlier, and log help use** (B). From try 2, or after a Not helpful vote on an item, open the example by default (`drawShow()`, `public/today.js:877-888`). Log which help the learner opens (example, right words, Ask yourself, hint) as `action help_opened`. Why: all three Not helpful steps were followed by a Helpful example or explicit step; and nothing records whether learners click the example today (Nicol 7).

**S7. Language hints start too explicit** (B). `firstRung()` (`task-hint.js:58-66`) returns "Name it" whenever the reason quotes my words, which is nearly always, so hint 1 repeats the reason (the real hint log shows no rung 1 press). Change the language ladder to: "Look again" (one question about the quoted words) → Name the rule → Another topic → Partial frame. The matching change to hide "What to do" on try 1 is in section 7 (R2).

**S8. Hint 1 must only locate** (B). In `guided-fix.js:92` (`RUNG_TASKS[0]`) and `task-hint.js:33` add: "Never ask for the right word or form. If the problem is a word choice or a preposition, say that the word pairing is the problem and stop." Why: H01, H03.

**S9. Let the coach open less explicitly for a learner who knows the move** (C). In `startPoint()` (`coach.js:709-763`), when the skill already has a pass or the learner finished 2 coach points on the same `move`, open with the question (rung 1) and keep the frame behind "I don't know". Keep show-first for first meetings. Why: Aljaafreh/Lyster (only as much help as needed); Shute (ability). Data: `ladder` pass days and `page.focus` already exist.

**S10. Quote the good words in the coach lead line, and keep the met row** (C). `leadLine()` (`coach.js:364-380`): "Your example works: 'my grandfather now can call his son'." from `verdicts[].evidence` of met idea items (<= 8 words, code-checked). `drawCoach()` (`public/today.js:1666-1718`) omits `drawDidWell` and `drawMetRow`; add the folded met row. Why: Hattie (what is right, specifically); K01 and F32 are generic.

**S11. Fill the move tables before widening coach mode** (C). Before `COACH_SKILLS = "all"`: add the five moves with no table (`because`, `what_follows`, `other_side`, `weigh`, `limit`) to `FRAME_KINDS_BY_MOVE` (`coach.js:87`), `DIRECTIONS` (`coach.js:127`), `FALLBACK_QUESTIONS` (`coach.js:149`), `MODEL_LINE` (`coach.js:171`) and `MOVE_WORDS` (`coach.js:174`), and give a `move` to the idea items that have none: 36 of 46 in C1, 11 of 40 in B2. Another 12 B2 items and 2 C1 items use a move with no table. Without it those points fall back to "What is the one thing your reader still wants to know here?" (`coach.js:155`). This also decides how soon "Nicol 4: dialogue" reaches the other 38 skills.

**S12. Mark ideas the C1 version adds** (D). In `task-prompt.js:136-137` add: "If the check says a thought is missing and the learner never wrote it, you may write it, but set adds_idea to true on that change and say in 'why' that the idea is new." Schema field `adds_idea`; the page labels it "New idea: write your own". Why: Ellis (reformulation keeps the meaning so the learner can notice form); D14 (tries #53, #56, #64 add closures and journeys the learner never wrote).

**S13. Give the pattern for rote forms on Free write** (E). In `prompt.js` "Be precise" (line ~15) add: "For a wrong preposition, word pairing or word form the rule cannot be worked out: after naming the problem, give the pattern once on another topic in single quotes ('a ban on cars')." Why: H02 ("takes a different fixed preposition") was voted "I don't understand"; Lyster (prompts fail on forms the learner lacks).

**S14. Let me say what I expect before the check** (F). An optional row above Check on Today: the checklist names as three taps (yes, not sure, no) and, after the result, "You expected 3 of 4; the check found 2." Code only; never affects a pass; stored in the try. Nicol 2; Hattie self-regulation.

**S15. Build the "Make it exact" drill** (G). COACH-MODE.md slice 4. Thinking habits have no spaced retrieval: warm-ups cover only tagged grammar patterns (`warmup.js:1-10`; "other" is never drilled). Data in COACH-MODE.md: 16 of 19 blocked tries were idea points. Hattie feed forward; Nicol 6.

**S16. Log what the learner opens** (H). Same rows as S6; also the time between a not-yet and the next try. Nicol 7.

### Nice

- **N1 (A).** Accuracy "met" reasons: "name the hardest structure handled right, or one short clause; do not list basic verb forms" (F32 and many others end in "Verb forms ... are right, for example ...").
- **N2 (B).** Idea hint 2: "Name ONE gap only" (`task-hint.js:42`); H06 mixed two problems.
- **N3 (C).** "Show me the answer" after two "I don't know" but no rewrite (`coach.js:307-310`): Shute prefers "after an attempt". The owner's rule 3 allows it; keep unless the owner wants it stricter.
- **N4 (D).** "Rewrite it yourself": first hide the `to` words and let me rewrite from the `why` clues (`task-rewrite.js:24` now accepts copying), then reveal.
- **N5 (F).** After S14, show the learner's self-check accuracy on the Progress page.
- **N6 (G).** Fade scaffolds on a secure skill: do not open Ask yourself and the example by default (Shute: learner ability).
- **N7 (H).** In `test-tasks`, fail a run when two not-yet items share a quote or a reason has no quote: a cheap regression for S2 and for rubric S and O.

## 7. Conflicts with the product rules (owner's decision)

Nothing in section 6 breaks a golden rule. These three follow from the frameworks but touch a rule or a spec choice:

- **R1. Direct correction for rote items.** Direct, indirect and metalinguistic feedback gave similar effects in the meta-analysis I could reach, and prompts fail on forms the learner does not have (H01, H02). `task-prompt.js:96` ("NEVER write the corrected version of the learner's words") and rule 3 say otherwise. Option: allow "Show the right words" (at most 8 words, as other issues already have: `task-fix.js:31`) on language checklist items and Free write notes after the first retry. Trade-off: faster repair for prepositions, collocations and spellings, against less retrieval effort and a step toward the C1 version before the rule allows it.
- **R2. Withhold "What to do" on try 1 for language items.** Aljaafreh and Lyster say start implicit; the reason already names the rule. Spec step 7 (CLAUDE.md "Each task, step by step") lists "What to do" as always shown, not a golden rule. Option: show it open from try 2 or on tap. Trade-off: more graduated help against more "I don't understand" on try 1 (the votes show plain explicit text is what helps).
- **R3. The penalty on shown answers.** After 2 free answers per task a pass no longer counts (`today.js:28`, rule 3, changed 22 Oct). Shute asks for a safeguard against hints that always end in the answer, which this is. Nicol 4 and Aljaafreh treat help-seeking as how learning happens, so a penalty may discourage it. Keep it; use S16 to see whether learners avoid "Show me the answer".

## 8. Does the coaching fit today's changes?

**The softer accuracy line** (`curriculum/C1.json:4`, `B2.json:4`; `SKILLS-CHECK.md`).
- Good: in both one-slip tests the allowed slip still shows as "Good to fix" and is fixed in the C1 version ("famly" to "family"; "on type of job" to "on the type of job"). After a pass `drawFixList()` still shows the other issues (`public/today.js:1493-1496`).
- Gaps: the prompt does not require it (S3); the model can defeat the allowance by counting an arguable second slip (F16, "the city centres"), and the reason does not say how many were found or allowed (S5); the coach says "Fix them all" for a list that may hold only optional slips (M5, piece K07).
- The local pass statistics (23 of 44 not-yet tries stopped by accuracy alone) come from the older stricter line, so they say nothing yet about the new one.

**The slips point locking "Check my sentences".** Confirmed in code: `coachPoints()` adds the slips point whenever `slipsOf()` is not empty (`coach.js:200-201`); `slipsOf()` includes every other issue (`coach.js:220`); `coachCheckButton()` disables Check while any point is open (`public/today.js:1608-1619`); `checkSlips()` replies "Nothing in your text has changed yet" to an unchanged text (`coach.js:1418`). So a learner whose only extra is an optional spelling slip must edit the text and pay for a full check first. Fix: M5.

**The new checklist items** (C1 now has 21 skills, B2 has 19; `CLAUDE.md` still says 19 for C1).
- Idea items such as `round-off` (what_follows), `abstract-idea` `limit`: the fast check wrote good reasons and questions (F17, F18), but these moves have no coach tables (S11).
- Vocabulary-range items (`precise-words`, `less-common-words`): language items about word knowledge; the reasons are fine (F25) but offer no way to find words (S4, F06).
- The skills are on the legacy path: no "explain" button (M3), no coach.
- Docs: the skill count in `CLAUDE.md` is stale; not part of this check.

## 9. Limits and sources I could not confirm

- **Papers not opened.** I did not read any of the six primary papers. The journal pages answered 403, and the two PDFs the fetch tool returned (Shute at FSU and at andymatuschak.org) came back as unreadable binary. Everything in section 2 is from summaries; the "Confirmed by" column says which.
- **Not confirmed at all:** Kang and Han's own effect sizes and moderators (only the citation and "21 studies"); the individual levels of the Aljaafreh and Lantolf regulatory scale; Bitchener and Knoch's and Sheen's own results (only a later synthesis, as relayed by a search snippet); Shute's full "to avoid" table (second-hand through two arXiv papers).
- **Data.** The local database stops on 18 Oct (66 tries, 20 votes). I could not see live coach answers of 21-22 Oct, the live votes, or any hint or coach text from the model beyond the 7 hint texts saved in votes. The coach lines I rated are code templates quoted in `test/coach.test.js`, not live model output. Five Not helpful votes is too few for a rate.
- **Ratings.** One rater, my own rubric; borderline cases (H05 or D05) could go either way. The pieces were picked to cover many skills and both levels, not at random.
- **Test texts were edited between runs on 22 Oct** (`controlling-idea-3-answered`, `hedging-6-phrase-wrong`), so apparent changes of verdict between those runs are not evidence of instability, and I did not use them.


---

## 10. Full texts and live data (added later on 2026-10-22)

Added by a second helper session. Sections 1 to 9 above are unchanged. Two limits named in section 9 were lifted: most of the papers could be read in full, and I read a read-only copy of the live database. The full-text check is in `SOURCES-CHECK.md`; this section keeps only what changes this report. Still not read: Ellis 2009, Kang and Han's results, Bitchener and Knoch, the full Sheen paper.

### 10.1 What the full texts change in sections 2, 3, 6 and 7

Corrections to the earlier text:

- **Shute (section 2).** The "to avoid" list is now confirmed from the paper's own Table 3 (RER pp. 178-179), no longer second-hand, and the "to do" list from Table 2. Missing from section 2 and useful: **Table 5**, which matches help to the learner: a learner new to a task needs immediate, directive help and scaffolding; one who is not new does better with hints, cues and plain verification. That is the evidence for S9 and N6, and the reason R2 should not be a default.
- **Hattie and Timperley (section 3.1).** "The strongest mix balances task, process and self-regulation" is not what the paper says: feedback that moves from task to process to regulation works best, and too much feedback inside one level can hurt (p. 91). New and relevant: when the learner lacks the knowledge, more instruction beats more feedback (p. 91); simpler feedback beat richer feedback in a study the paper cites (p. 92); praise tied to process or effort is not the praise the paper warns against (pp. 96-97).
- **Timing (section 3.2).** The "Match" for "immediate for hard tasks" rests on Shute alone. Hattie p. 98 reports delayed feedback working better on difficult items. The evidence is mixed.
- **Aljaafreh and Lantolf (sections 2 and 3.5).** The levels are no longer unconfirmed: 13 levels, 0 to 12 (list in SOURCES-CHECK 3.5; Figure I, p. 471). In the scale an example of the correct pattern is the last resort (12) and clues come first (9); the app's language ladder shows an example (Another topic) before a clue (Partial frame).
- **Lyster (sections 2, 3.6, M3).** In Lyster and Ranta a "clarification request" is a teacher move, not a learner's "I don't understand", so it is not support for M3 (Nicol principle 4 is). The "adult lab learners gained about equally" line is from Lyster's 2004 review of other studies (pp. 403-404), not his data. His 2004 prompts beat recasts on top of nine hours of teaching the rule, which fits "prompts need the form to be known".
- **Written corrective feedback (sections 2, 3.4).** Kang and Han: only the abstract and the figures relayed by Lim and Renandya 2020 (g about 0.54; larger effects at higher proficiency). Direct versus indirect: no significant difference in Lim and Renandya, with the direct point estimate higher overall. Their finding that proficiency is the strongest moderator is confirmed. Sheen 2007 (abstract): direct correction plus a rule explanation beat direct correction alone at the delayed test.

Effect on each proposal (details in SOURCES-CHECK section 4):

- **Strengthened:** M1 (keep the list short), M2, M4, M5, S1, S2, S4, S8, S9, S13, S16, N6, R3.
- **Changed:** M3 (keep it, but as a short lesson, and drop the Lyster reason); S7 (the example-before-clue order); S14 (add a "which point first?" step after the result, because self-assessment with the feedback in hand found more errors than before it); R1 (narrowed to supplying the missing pattern, not the corrected sentence); R2 (weakened as a default, fine as an adaptive rule).
- **Neutral or consistent:** S3, S5, S6, S10, S11, S12, S15, N1 to N5, N7.

### 10.2 How the live data was read

- A copy of `/data/betterwrite.db` was fetched with `fly ssh sftp get` (file last written 2026-10-22 08:58 UTC; no WAL file) and opened read-only with `node:sqlite`. **Every query had `user_id = 1`** (AYB, the owner); no other profile's writing was read. The copy was deleted when I finished.
- Rows used from 2026-10-19 to 2026-10-22: 54 task tries (`task_attempts`, 7 of them passed), 15 Think first checks, 63 `check` log rows, 806 `coach` action rows, 29 hint presses, 50 `quality` rows, 11 `error` rows and 4 votes. Votes before 19 Oct were used only for the all-time vote count.
- What the database does not hold: hint texts (only the ones attached to a vote), the dialogue of a coach point that was restarted (6 `coach_state_reset` rows), and the dialogue of the 21 Oct tries before the chat format (#114, #116 have point data but no turns).
- I cannot tell from the database which release was running at each time. CLAUDE.md records coach fixes made and deployed on 22 Oct; the newest saved dialogues (#119 at 04:15, #122 at 07:13 UTC) may or may not have run under all of them.

### 10.3 Ratings of 41 live pieces

Same rubric as section 4 (S N A O H P E T; Fail = a ✗ in S, N, A, H or T; Partial = no Fail but a ✗ in O, P or E or two or more ~; Pass = the rest). One rater. The pieces are not a random sample: LC01 to LC27 are most turns of tries #117 to #119 and the key turns of #118, #120, #121 and #122 (the trial the owner called terrible); LF01 to LF10 are the four voted pieces plus six fast-check reasons from the tries where verdicts flipped or that were clean; LT01 to LT04 are the Think first checks that were followed by a task check within five minutes. Ids are live ids (`task_attempts.id`, `usage_log.id`, `think_checks.id`) and do not match the local ids of section 4. E (empty praise) applies to none of them.

| # | Piece | Source | S N A O H P E T | Overall | Why |
|---|---|---|---|---|---|
| LC01 | Coach opening line: 'enhances the urban environment' does not say what exactly changes yet. + tail '..., so now ___' | try #117 | ✓ ✓ ✓ ✓ ~ ✓ · ✓ | Pass | Quotes the words and names the gap; shows the frame on turn one (show-first by design). |
| LC02 | Question after two 'I don't know': 'How do trees change the air that people breathe in the city?' | try #117 | ✓ ~ ✓ ✓ ✓ ✓ · ✓ | Pass | Hands over the word 'air', which the learner had twice said they could not find; fair at that rung. |
| LC03 | 'Not yet: 'The air quality is much better' gives the result, but not what the trees do to the air.' + '..., which means ___' | try #117 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Quotes, names the missing part, gives the next move. |
| LC04 | 'That works.' for '...enhances the urban environment, so now the air is fresher.' | try #117, then #119 | ✓ ✓ ✓ ✓ ✓ ✓ · ✗ | Fail | The next full check (#119, same words) marked this item not yet: 'a reader cannot see why the air is fresher'. |
| LC05 | 'Not yet: 'few respiratory ilnesses' is not right. Use 'fewer' because you can count illnesses.' | try #117 | ✓ ✓ ✓ ✓ ~ ✓ · ✓ | Pass | Gives the right word (direct correction of a language slip). |
| LC06 | 'Your text has no example a reader can picture yet. Add one new sentence:' + 'For example, ___' | try #118 | ~ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Nothing to quote (the example is missing). |
| LC07 | 'Not yet: 'citizens who live in places with trees' names no one and no place... Who is one typical person living near trees?' | try #118 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Quote, reason, one small question. |
| LC08 | 'Not yet: that is not who exactly it happens to yet. What is one typical situation you can imagine?' (after 'my dad who lives in London...') | try #118 | ✗ ✗ ~ ✓ ✓ ✓ · ✗ | Fail | The learner had just named a person; the line quotes nothing and denies it. |
| LC09 | 'What exactly do they notice or feel when they breathe?' (after 'I don't know') | try #118 | ~ ✓ ✓ ✓ ✓ ~ · ✓ | Partial | 'They' points back to 'citizens', which the learner had already replaced by 'my dad'. |
| LC10 | 'Not yet: 'reports better breathing' does not show what he does or feels, or when... What does your dad do outside among the trees?' | try #118 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Quote, reason, question in the learner's own story; the next check agreed. |
| LC11 | 'That works.' for '...reports better breathing while walking in the streets' | try #118 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | The in-try full check also marked the example met. |
| LC12 | 'Your sentence does not say what exactly changes yet.' (no frame, no quote) | try #119 | ✗ ~ ✗ ✓ ✓ ✓ · ✓ | Fail | The learner cannot tell which sentence, and has to press 'I don't know' to get any help. |
| LC13 | 'How do trees help the air become fresher?' (after 'I don't know' to the question before) | try #119 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Smaller question, in the learner's own word 'fresher'. |
| LC14 | 'Yes: that is what exactly changes. Put it in the gap.' for 'by sucking polution' | try #119 | ~ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Right on the idea; the next lines then reject the sentence made from it (see LC15). |
| LC15 | 'Not yet: in 'the air is fresher by sucking pollution', it sounds like the air sucks the pollution, not the trees.' | try #119 | ✓ ✓ ✓ ✓ ✓ ✓ · ~ | Pass | True point, but it rejects the shape the coach's own question invited; the learner ended on a joined 'fresherbecause'. |
| LC16 | 'That works.' for '...the air is fresherbecause trees suck pollution.' | try #119 | ✓ ✓ ✓ ✓ ✓ ✓ · ~ | Pass | Accepts a missing space and an informal verb; the full check (#120) accepted the logic but called the verb informal. |
| LC17 | 'the city will have better air quality' does not say a new result yet. + '..., which means ___' | try #120 | ✓ ✓ ✓ ✓ ~ ✓ · ~ | Partial | Matches check #120, but the same two sentences passed this item in #119 and #121. |
| LC18 | 'Your sentence says how that leads to the next step (...) but not what exactly changes.' | try #121 | ✓ ✗ ~ ✓ ✓ ✓ · ✗ | Fail | The text does say what changes ('because trees suck pollution'); the check's real complaint was repetition. |
| LC19 | 'Your sentence says who exactly it happens to but not what exactly happens to them.' | try #122 | ✗ ✓ ~ ✓ ✓ ✓ · ✓ | Fail | Template with no quote; the learner must guess which sentence. |
| LC20 | 'After the example there is no sentence saying what 'he breathes better' proves about your point or why.' | try #122 | ✓ ✓ ~ ✓ ✓ ✓ · ✓ | Pass | Quote and reason; no frame yet. |
| LC21 | 'Yes: that is the why. Write it into your text.' for 'that they provide fresher air' | try #122 | ~ ✓ ✓ ✓ ✓ ✓ · ✗ | Fail | The next turn rejects the sentence made from that very answer. |
| LC22 | 'Not yet: 'because the trees provide fresher air' repeats 'the air is cleaner'... What does your dad's experience show about trees in the city?' | try #122 | ✓ ✓ ✗ ✓ ✗ ✓ · ✗ | Fail | Asks again the question the learner had just answered (and got a 'Yes' for); third time in the chat. |
| LC23 | 'Not yet: that says 'his lungs will be clearer' again. How does breathing better air help prevent allergies?' | try #122 | ~ ✗ ✗ ✓ ✗ ✓ · ✗ | Fail | The quote is the coach's paraphrase, not the learner's words; the new question goes back to the first sentence. |
| LC24 | 'Not yet: that says 'less pollution causes fewer allergies' again. Which part is missing? Pick one:' | try #122 | ✗ ✗ ~ ✓ ~ ✓ · ✗ | Fail | The quoted sentence is invented; the learner wrote 'less polution?'. |
| LC25 | Reply to 'I don't understand': 'When you repeat the same idea... 'The book is interesting because...'' | try #122 | ✗ ✗ ✗ ✓ ✗ ~ · ✗ | Fail | Explains nothing about the learner's sentence; the example does not show the fault it names. |
| LC26 | Model on another topic ('Public libraries'... 'anyone can walk in and ask for help') + the same question again | try #122 | ✓ ~ ~ ✓ ✓ ✓ · ~ | Partial | Showing the move is the right rung, but it is glued to the same question for a fourth time. |
| LC27 | 'This one is hard to find alone. You can see the C1 version now: it closes this task...' | try #122 | · · ✓ ✓ ✓ ✓ · ✓ | Pass | Honest and ends the loop; consistent with the final full check (comment not yet). |
| LF01 | accuracy: ''household budget' is a singular countable noun with no 'a' or 'the'...' / 'add an article or make it plural' | vote #173 | ✓ ~ ✓ ✓ ✓ ✓ · ~ | Partial | Learner voted 'got it wrong'. A bare 'household budget' is arguable, so the rule is stated too absolutely. |
| LF02 | other issue 'Wrong verb tense': ''put' is past simple...' / 'Change 'put' to the present simple form that goes with the singular subject' | vote #174 | ✓ ✓ ~ ✓ ~ ~ · ~ | Partial | 'put' looks the same in past and present and the note does not say so or name the form; voted 'I don't understand'. |
| LF03 | hint, rung 1: 'How do rural people get food if fewer shops are open?' | vote #244 | ~ ~ ~ ✓ ✓ ✓ · ✓ | Partial | Points at a different gap from the reason ('why fewer shops hurt rural areas most'); voted 'I don't understand'. |
| LF04 | logical not yet: reason + 'Stop treating 'buying more' and 'leaving more reviews' as two results of confidence; add a step...' | vote #344 | ✓ ✓ ~ ✓ ~ ✓ · ✓ | Partial | Correct but abstract; voted 'I don't understand'. |
| LF05 | summary: 'Write about small shops competing online, not older people, and make your last sentence explain...' | try #115 | ✓ ✓ ✓ ~ ✓ ✓ · ✓ | Pass | Correct for the topic the task had (the learner had switched topic). |
| LF06 | accuracy: ''now' is placed before 'can', but an adverb like 'now' takes a different position with 'can'.' | try #116 | ✓ ~ ✗ ✓ ✗ ✓ · ✗ | Fail | Same text, 2 minutes earlier (#115): accuracy met and 'now can call' only a Good-to-fix note; the rule is vague. |
| LF07 | specific-example: ''better breathing' does not show what your dad feels...' + 3 questions | try #122 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | The learner's rewrite was marked met by the in-try check. |
| LF08 | accuracy: ''a better air quality' is wrong: 'air quality' is uncountable, so it cannot take 'a'.' | try #122 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Rule, place and action. |
| LF09 | chain: ''better air quality' says the same as 'the air is fresher', so it is not a new result.' | try #120 | ✓ ✓ ✓ ✓ ✓ ✓ · ✗ | Fail | The same second sentence was a new result in #119 and in #121. |
| LF10 | logical: ''As a result' presents 'better air quality' as a new result, but it repeats 'the air is fresher'.' | try #121 | ✓ ✓ ~ ✓ ✓ ✓ · ~ | Partial | The same objection was filed under 'chain' in #120; a repeat is a chain problem, not a skipped step. |
| LT01 | Think first said Ready for the trees plan ('enhances the urban environment' > 'better air quality' > 'less respiratory ilnesses') | think check #15 | · · · · · · · ✗ | Fail | Task check #117, 3 minutes later: the first step is too general to show a change. |
| LT02 | Think first said Ready for the reviews plan ('buyers learn more...' > 'buyers buy the product') | think check #7 | · · · · · · · ✗ | Fail | Task check #102, 3 minutes later: 'learning more could also stop a purchase'. |
| LT03 | Not ready: ''Help buyers make rational decisions' is too general; it does not say what happens or changes first.' | think check #8 | ✓ ✓ ✓ ✓ ✓ ✓ · ✓ | Pass | Quote, reason, what to change. |
| LT04 | Think first said Ready for '...they buy more and leave more reviews' | think check #9 | · · · · · · · ✗ | Fail | Task check #107, 2 minutes later: confidence explains buying, not reviewing (logical not yet). |

**Totals.** 41 pieces: **18 Pass, 8 Partial, 15 Fail.** By group: coach lines 14 / 3 / 10 (of 27); fast check, hints and voted pieces 3 / 5 / 2 (of 10); Think first 1 / 0 / 3 (of 4). By criterion (✓ / ~ / ✗, pieces where it applies): S 26/6/5 of 37; N 26/6/5 of 37; A 23/10/5 of 38; O 37/1/0 of 38; H 28/6/4 of 38; P 35/3/0 of 38; E none; T 21/7/13 of 41.

**What the ratings say.**

- The weak criterion moved. In section 4 the failure was T once in 56 pieces; here **T fails in 13 of 41**, and it is the cause of 13 of the 15 Fails (the other two are S, LC12 and LC19). Nine of the 13 are an answer that contradicts another answer about the same words: a coach "That works" or "Yes" that the next judge rejects (LC04, LC21, LC22), a coach line that disagrees with the check it follows (LC18), a fast check that gives opposite verdicts on the same sentence (LF06, LF09), and a Think first "Ready" that the task check rejects minutes later (LT01, LT02, LT04). Four are statements that are false about the learner's text: a denial that the learner named a person (LC08), two quoted sentences the learner never wrote (LC23, LC24), and an explanation with the wrong example (LC25).
- What still works: the first line of a coach point (LC01, LC03, LC07, LC10, LC20) and the small questions asked in the learner's own story (LC13) are as good as the best pieces in section 4. The fast-check reasons that name the words and the rule are good when they are consistent (LF07, LF08).
- Where it breaks is the loop. In try #122 the same question ("what does your dad's experience show about trees in the city?") is asked four times in one chat (LC21 to LC26) while three different judges disagree; the coach quotes sentences the learner never wrote (LC23, LC24); and the "I don't understand" reply explains a made-up book example, not the learner's sentence (LC25). Tries #117 and #119 ended with "That works" on every point they opened; #122 ended after 20 calls with "this one is hard to find alone".
- All four voted pieces (LF01 to LF04) are Partial: two are abstract explanations (LF02, LF04), one is a hint that points at a different gap from the reason (LF03), one is a rule stated more absolutely than the English allows (LF01). This repeats section 4: the abstract steps fail, the concrete ones help.

### 10.4 Votes, by reason and where

The owner's profile has 15 votes in total on the live server: **6 Helpful, 9 Not helpful (8 "I don't understand", 1 "I think it got it wrong")**. That matches the "8 of 9" in COACH-MODE.md. Section 5 of this report counted 15 Helpful and 5 Not helpful in a local copy; the 5 Not helpful are the same votes, but the live Helpful count is 6, so the local Helpful count cannot be right for the owner's profile (I cannot tell whether it held other profiles or test rows). The Not helpful share is therefore higher than section 5 suggested: 9 of 15, not 5 of 20.

| Where | Helpful | Not helpful: don't understand | Not helpful: got it wrong |
|---|---|---|---|
| Today, a "What to fix" item | 2 | 3 | 1 |
| Today, a hint | 2 | 2 | 0 |
| Free write, a note | 1 | 1 | 0 |
| Free write, a hint | 1 | 2 | 0 |
| Fix it together (coach chat), Think first, Learn | no vote buttons or none cast | | |

Since 19 Oct there are only four votes, **all Not helpful**: #173 accuracy on "household budget" (got it wrong), #174 "Wrong verb tense" on "put" (don't understand), #244 a rung-1 idea hint (don't understand), #344 a "link is missing" reason (don't understand). Not one is on the coach chat, where the 22 Oct trial happened. Hint presses in the same days: 29 (rung 1: 10, rung 2: 10, rung 3: 6, rung 4: 2, rung 5: 1), 16 of them inside the coach chat.

### 10.5 Where the coach and the next full check disagreed

| Try | The coach said | The next full check said | Agree? |
|---|---|---|---|
| #114 (21 Oct 14:03) | comment point done: "helped him out of his loneliness but also given him a sense of belonging" now explains why | #115 (14:25): comment not yet; those words "repeat your first point's benefit without saying why a phone call causes it" | No. Then the coach at #116 told him to delete the same words ("delete these words and keep only the reason why"). |
| #117 (22 Oct 01:11) | c-logical done: "...enhances the urban environment, so now the air is fresher." | #119: logical not yet: "'enhances the urban environment' does not say what trees do" | No |
| #118 | specific-example done ("while walking in the streets") | the in-try full check: specific-example met | Yes |
| #119 (04:15) | c-logical done: "...the air is fresherbecause trees suck pollution." | #120: logical met; #121 (the same words with the space put back): logical not yet | Once yes, once no |
| #122 (07:13) | specific-example done ("says he breathes better") | the in-try full check: specific-example met | Yes |
| #122 | comment: "Yes: that is the why. Write it into your text." twice (for "that they provide fresher air" and "which, in turns make him healthier") | the coach's own sentence judge said "Not yet" to both sentences, and the in-try full check said comment not yet | No, twice |
| #117 | slips (article, "fewer") done | #119: accuracy met | Yes |

Of the five idea points the coach called done, three were confirmed by the next full check, two were not, and one confirmed result flipped one try later.

### 10.6 Other findings from the live rows

- **Verdicts that flip on the same words.** In 29 pairs of consecutive tries (116 item comparisons) 28 verdicts changed, mostly because the learner changed the text. In five the sentence holding the earlier quote did not change at all. Two cleaner cases: **#115 and #116 are the same text** (two minutes apart, different task ids because the topic changed back): accuracy was met in #115, with "now can call" only a Good-to-fix note, and not yet in #116 on "now can call". **#120 and #121 differ by one space** ("fresherbecause" and "fresher because"): "chain" went from not yet to met and "logical" from met to not yet. This is the evidence M2 and S1 asked for; the same-text shortcut did not apply because the task ids differ.
- **Think first versus the task check.** Five plans were marked Ready (checks #7, #9, #11, #14, #15). The first task check after them found an idea item not yet in four (#102, #107, #112, #117); the fifth (#109) agreed on the idea items. The Think first changes of 21 and 22 Oct (CLAUDE.md) aim at exactly this; I cannot tell from the database which of these checks ran under which release.
- **Passes.** Before the chat format 45 tries gave 7 passes. Since #114, 9 tries on the two pilot skills gave none. That is too few tries to say the chat is worse; it does show no gain yet.
- **Coach action log.** 743 of 806 rows are the `start` loop of 21 Oct (already fixed). The other 63: 14 "I don't know", 29 sentence checks (9 correct, 13 not right yet, 4 unchanged, 3 almost), 15 answers (5 yes, 8 no, 2 unclear), 3 explain, 2 direction.
- **Errors the learner saw.** Four coach calls on 21 Oct 14:28 to 14:30 and one hint on 20 Oct failed with "Could not make a safe hint. Try again."; 14 hint questions were rejected, all for being more than 12 words, and one fast check was rejected for a quote that was not in the text (20 Oct). The 21 Oct "nothing ends in an error" change targets the first group.

### 10.7 What this adds to sections 6 and 7

Nothing in section 6 is reversed by the live data. It adds numbers to M2 (verdict flips, 10.6), M4 (no votes on the coach chat, 10.4) and M3 (the one live "explain" reply was off the point, LC25, so the new button needs a quality check first). Six findings are not in sections 6 and 7; they are for the manager to accept or not.

- **F1. One standard for "Yes".** The coach's answer judge says "Yes: that is the why" to short answers that its own sentence judge and the full check then reject (LC21, and the second "Yes" in #122). Make the "Yes" say only "Good idea, now write it" until the sentence passes, or run the answer through the sentence standard.
- **F2. Quotes must be the learner's words.** The 21 Oct note says every word shown as the learner's is really in the sentence. LC23 and LC24 show the coach's rewording inside quotation marks ("that says 'less pollution causes fewer allergies' again"). Check quotes with code before showing them.
- **F3. Stop repeating a question.** The same question was asked four times in #122. After the second "Not yet" on the same point, ask a different kind of question or offer the model; a code check on repeated question text is enough.
- **F4. The explain reply must be about the learner's sentence.** Require it to quote at least one of the learner's words and to carry no example that does not show the named fault (LC25).
- **F5. Spaces and verdict repeatability.** Normalise spacing before the check and before the same-text shortcut, and flag two lower-case words glued together ("fresherbecause") as a small thing instead of accepting it. Then do S1 on the verdicts: an item whose quoted sentence has not changed keeps its verdict.
- **F6. A light-weight vote on coach turns and on Think first.** M4 covers the chat; Think first has no vote buttons either, and 3 of its 4 rated pieces here were Fails.

### 10.8 Limits of this section

One rater, my own rubric; borderline pieces (LC14 to LC16, LF01) could go either way. The sample is the trial, not a random draw, so the Fail share (15 of 41) describes that trial, not the app in general. The database holds only the last saved version of each dialogue; restarted points lost their turns. Four votes since 19 Oct are too few for a rate. The copy `live.db` was deleted from the scratchpad after the analysis.
