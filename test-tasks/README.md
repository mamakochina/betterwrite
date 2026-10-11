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

`expect` is `"pass"`, or a list of the checklist ids (or `"accuracy"`) that should come back "not yet", for example `["hedged"]`. A weak answer may get other items "not yet" too; only the listed ones must.

Run them all with `npm run test-tasks` from the project folder. Results are saved in `test-results/tasks_<date-time>/`, and `summary.txt` has one line per answer with OK or MISMATCH.
Each run costs real money (about a cent per answer). Re-run after every prompt or curriculum change: good answers should pass, weak answers should get the right "not yet".

File names start with the skill, so answers for the same skill run one after another. From the second one on, "cached tokens read" should be above 0: that means prompt caching works.
