# test-practice: fixtures for the real-AI check of Practice

`npm run test-practice` (it must be started with `CONFIRM_REAL_API=yes`, see `real-api-gate.js`) reads every `.json`
file here and, for each one, makes ONE tailored practice set with the real AI (`move-practice-set.js`) and judges a
few fixed answers with the real practice judge (`move-practice-judge.js`). It costs about 10 cents a run. Each run
writes a dated folder in `test-results/` (`practice_<date-time>`) with `summary.txt` and the sets as JSON.

Run it in Git Bash like this:

    env -u ANTHROPIC_BASE_URL CONFIRM_REAL_API=yes npm run test-practice

To run only some fixtures, name them (part of a file name is enough): `npm run test-practice -- so-what chain`.

## A fixture

```json
{
  "name": "so-what-owner-habit",
  "level": "C1",
  "move": "so_what",
  "item": { "skillId": "c1-example-comment", "itemId": "comment" },
  "fault": "restates_point",
  "tries": [
    { "taskId": "closed-1", "topic": "...", "closed": true,  "text": "...", "evidence": "...", "questions": ["..."] },
    { "taskId": "open-1",   "topic": "...", "closed": false, "text": "...", "evidence": "...", "hidden": "..." }
  ],
  "expect": { "source": "tailored", "minKept": 6, "pair": true },
  "judge": [
    { "name": "finish-good", "step": "finish", "given": { "point": "...", "example": "...", "frame": "This shows that" }, "answer": "...", "expect": "right" }
  ]
}
```

- `level` is the ladder the learner is on, `"C1"` (the default, you may leave it out) or `"B2"`: the set and the judge then run at
  that level, with the B2 checklist text, the lowest B2 band and A2 to B1 words. A B2 fixture's file name starts with `b2-`.
- `tries` are my earlier tries on the item. `evidence` is the quote the check marked (it must be inside one sentence of
  `text`). A `closed` task is one I am done with (the C1 version was seen); the other is the task still open, and its
  `hidden` text is the answer the check wrote for it: **no practice text may copy four words of it**, and no sentence
  of the open task may be rewritten for me. The script proves both on the real output.
- `expect.source`: "tailored" = the AI's set was used (not only the fixed content); `minKept` = how many of the 8
  tailored items (2 See it, 2 Spot it, 2 Finish it, 2 Write it) must survive the code checks; `pair: true` = the set
  must have a "You wrote / One small change" pair (`null` = no opinion).
- `judge`: the answer must be judged "right" or "not_yet". Use clear cases: a borderline answer makes noise.
- `step` is "finish" (`given` has `point`, `example`, `frame`), "fix" (`given` has `sentence` and `before`) or "write"
  (`given` has `point`, `example`).

`test/test-practice-fixtures.test.js` checks these files without any AI (every quote is in its text, the judge cases fit
their step, the hidden answer never goes to the model), so a typo here shows in `npm test`.
