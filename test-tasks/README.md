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

Run them all with `npm run test-tasks` from the project folder. Results are saved in `test-results/tasks_<date-time>/`, and `summary.txt` has one line per answer with OK or MISMATCH.
Each run costs real money (about a cent per answer). Re-run after every prompt or curriculum change: good answers should pass, weak answers should get the right "not yet".

File names start with the skill, so answers for the same skill run one after another. From the second one on, "cached tokens read" should be above 0: that means prompt caching works.
