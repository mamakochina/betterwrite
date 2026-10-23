# Test tasks

Each `.json` file here is one answer to a task, for checking the task check prompt:

```json
{
  "skill": "c1-hedging",
  "topic": "a four-day working week",
  "expect": "pass",
  "why": "What makes this answer good or weak, for the person reading the results.",
  "text": "The answer itself."
}
```

`expect` is `"pass"`, or a list of what should come back "not yet", for example `["hedged"]`. It can hold checklist ids, `"accuracy"`, `"on_topic"` (the writing is not about the task's topic), and small things that code finds and that block the pass, written as `"small:capital"` (no capital letter at the start) or `"small:final_punctuation"` (no . ! or ? at the end). A weak answer may get other items "not yet" too; only the listed ones must.

`tags` (optional) checks how mistakes are tagged: `[{ "words": "nusiness", "oneOf": ["spelling"] }, { "words": "demanding solutions to", "not": ["other"] }]`. "words" is a piece of the wrong words (or of the sentence); `oneOf` lists the tags allowed, `not` the tags that must not be used. See `tag-check.js`. The mistake tags are also listed in each saved result under `result.mistakes`.

`c1MaxChanges` (optional) is the most changes the C1 version may make, for strong answers: a strong text should come back with very few changes. Every result line says how many changes the C1 version made, or "no C1 version (dropped)" when code found it broken (a change that was not really in the text).

`phrases` (optional) are word bank phrases sent with the text, as if I had saved them, with how each should be judged: `{ "in many cases": "correct" }` (`"correct"`, `"wrong"` or `"not_used"`). Every result line also says which word upgrade the check gave, if any.

Under the result line of every answer with a "not yet" idea item (an item whose `kind` is `idea` in `curriculum/C1.json`), the summary lists its thinking questions (`questions for comment: "Which player did they see?" ...`), or "none" when the check gave none that survived code's rules (see `tidyQuestions()` in `task-validate.js`). Read them: each should be short (at most 12 words), one thing, an open question, and none should give the answer. `example-comment-2-restates.json` is the answer that started this: a comment that only repeats the point.

`followsFrom` (optional) names the weak answer (a file in this folder) that this answer rewrites by answering the questions the check asked about it, in plain words, with the slip fixed and no words copied from the C1 version. It is a **follow-through**: it should pass (`expect: "pass"`). If one does not pass, that is a real finding: either the questions missed a piece the item needs (fix the question rule in `task-prompt.js`), or the checklist asks for something no question asked about (fix the checklist or the prompt). The follow-throughs are `example-comment-3-answered` (from `example-comment-2-restates`), `noun-phrase-5-answered` (from `noun-phrase-2-weak`), `controlling-idea-3-answered` (from `controlling-idea-2-weak`) and `developed-argument-2-answered` (from `developed-argument-1-thin`, a thin stage 4 paragraph added for this). The result line shows `(follows ...)`.

The B2 answers (`b2-*.json`, 2026-10-22) use a skill id of `curriculum/B2.json` and are checked with the B2 curriculum. `b2-<skill>-0-model.json` is that skill's own `model.text` on its `model.topic` and must pass (19 files); `b2-<skill>-1-*.json` are 8 weak answers with the exact "not yet" items (opener, exact-result, complete, shows, judgement, no-informal + full-forms, no-new). Run only them with `CONFIRM_REAL_API=yes npm run test-tasks -- b2-` (about $1.10 for the 27). The result line says "C1 version" for a B2 answer too: it is the B2 version.

Added with the new accuracy lines and checklist items (2026-10-22): `controlling-idea-0-model` and `formal-register-0-model` (their own model texts, must pass), `formal-register-1-general-words` (expects `precise-words`), `b2-formal-style-2-basic-words` (expects `less-common-words`), `hedging-7-one-slip` and `b2-cause-result-2-one-slip` (one isolated slip must pass), `cause-chain-4-twice` (the same kind of slip twice: expects `accuracy`) and `b2-cause-result-3-three-times` (the same basic error three times: expects `accuracy`; none of the three may sit inside the cause-and-result links, because a mistake inside the structure the skill asks for is judged by that skill's own item, not by the accuracy line). `hedging-6-phrase-wrong` now has a wrong verb pattern inside the hedge and expects `hedged`: one isolated verb-ending slip in a one-sentence task may pass under the new accuracy line.

Added with the second batch of the skills check (2026-10-22): the models of the changed or new skills, which must pass (`summary-nouns-0-model`, `cause-chain-0-model`, `hedging-0-model`, `concession-0-model`, `punctuation-0-model`, `abstract-idea-0-model`) and one weak answer per new item or raised bar: `summary-nouns-1-this-noun-only` (expects `refer-two-ways`: every link back is "this + a noun"), `cause-chain-5-no-strength` (expects `strength`: every step stated as certain), `hedging-8-bare-may` (must pass again since 2026-10-22, C1-S5 reverted: a bare "may" is a hedge, because the CEFR names modality as the C1 way to signal how strong a claim is), `concession-2-plain-although` (expects `linked`: a plain "Although ..., ..." is no longer enough), `punctuation-1-comma-splice` (expects `joins`: two comma splices, no semicolon or colon) and `abstract-idea-1-no-distinction` (expects `distinguish`: a definition and a case, but no similar idea separated). `cause-chain-1-good` and `cause-chain-4-twice` got "is likely to" in their last link (the smallest change that meets the new `strength` item).

Real-AI run of 2026-10-22 (second batch): the 24 answers of the changed or new skills (summary nouns, cause chain, hedging, concession, punctuation, abstract idea) were as expected after one fix (the concession model now says its own point is the stronger one). `hedging-7-one-slip` (one missing article, expected pass) failed with "accuracy" in 2 of its 6 runs and passed 4 of 4 in a direct check, with the old and the new curriculum alike: model noise. The other 54 answers (older C1 ones and the B2 ones) were not run in that batch, because the AI provider's prepaid balance ran out.

Final real-AI run of 2026-10-22 (all 77 answers): 73 as expected at first. `concession-1-spelling` now expects a pass (one isolated spelling slip is allowed in a one-sentence task since the kinder accuracy line; the slip must still show as an other issue and be tagged `spelling`; its text lost 'the' before 'city centres', which the check sometimes called a second slip). `b2-example-0-model` (the B2 example skill's own model) was judged `shows` not yet in 3 of 4 runs because its comment only said 'feel secure' for 'feels safer'; its comment now says what the greeting leads to ('help older people stay in their own homes'). `example-comment-5-no-example` (comment fault empty) failed once in 4 runs with `restates_point`: model noise, kept as it is. `b2-joined-ideas-1-comma-splice` failed once on a broken AI answer and passed 4 of 4 after.

Added with stage 3 of the coach (2026-10-23): `counterargument-0-model` and `problem-solution-0-model` (the models of the two C1 stage 3 skills that had no answers, must pass) and five weak answers that each fail exactly the item named, with the fault tag the check should give (`faults`): `counterargument-1-no-answer` (rebuttal, unanswered), `problem-solution-1-no-limit` (evaluation, no_limit), `controlling-idea-4-drift` (unity, no tag: a sentence about something else), `b2-main-idea-2-drift` (on-topic) and `b2-problem-solution-1-no-cause` (cause). Real-AI run of the 17 answers of stage 3: 17 of 17 as expected, $0.75.

Added with stage 4 of the coach (2026-10-23): `developed-argument-0-model` and `weigh-and-judge-0-model` (must pass) and four weak answers: `weigh-and-judge-1-no-decision` (judgement, 'it depends on the person'), `developed-argument-3-no-answer` (concession, tagged unanswered), `b2-argue-opinion-1-no-example` (example) and `b2-other-view-1-no-answer` (answer, unanswered). Real-AI run of the 15 answers of stage 4: 15 of 15 as expected (one broken-JSON answer passed on its re-run), $0.74.

To run only some answers (and pay for only those), name them: `CONFIRM_REAL_API=yes npm run test-tasks -- example-comment-3 noun-phrase-5` (part of a file name is enough).

Run them all with `npm run test-tasks` from the project folder. Results are saved in `test-results/tasks_<date-time>/`, and `summary.txt` has one line per answer with OK or MISMATCH.
Each run costs real money (about a cent per answer). Re-run after every prompt or curriculum change: good answers should pass, weak answers should get the right "not yet".

File names start with the skill, so answers for the same skill run one after another. From the second one on, "cached tokens read" should be above 0: that means prompt caching works.
