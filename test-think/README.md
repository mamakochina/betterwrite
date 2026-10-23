# Test plans for Think first

Each `.json` file here is one plan in the Think first notes of a pilot skill, for checking the think check prompt (`think-check.js`):

```json
{
  "skill": "c1-cause-chain",
  "topic": "online reviews",
  "notes": ["online reviews as a good metrics", "buyers learn more about the product in real life", "buyers buy the product", ""],
  "expect": "not_ready",
  "flag": [3],
  "why": "What makes this plan ready or not, for the person reading the results."
}
```

`notes` has one string per row of the skill's `think` field in `curriculum/C1.json` (or `curriculum/B2.json` for a plan with `"level": "B2"`: the plan is then checked for a B2 learner, with the B2 curriculum) (`""` for an empty row). `expect` is `"ready"` or `"not_ready"`.

"Ready" must mean that the plan would pass the skill's idea points at C1. So the plans come from real use: a plan whose writing the task check failed must be `"not_ready"`, and the steps of writing that passed (and the skill card's own model and examples) must be `"ready"`.

`flag` (optional) lists the notes (1 = the first row) that must each be marked: a fault under the note, or the note marked unclear. A result line shows every mark with its questions, so you can read whether they lead to the missing step.

Run them with `CONFIRM_REAL_API=yes npm run test-think` (in PowerShell: `$env:CONFIRM_REAL_API="yes"; npm run test-think`). To run only some, name them: `npm run test-think -- cause-chain-1 example-comment`. Results are saved in `test-results/think_<date-time>/`, and `summary.txt` has one line per plan with OK or MISMATCH. A run of the first 18 plans costs about $0.35 (the mid model); the 17 plans of stage 2 (`contrast-linkers-*`, `b2-add-contrast-*`, `b2-example-*`, `b2-cause-result-*`, added 2026-10-23) about $0.21. The 14 plans of stage 3 (`controlling-idea-*`, `counterargument-*`, `problem-solution-*`, `abstract-idea-*`, `b2-main-idea-*`, `b2-pros-cons-*`, `b2-problem-solution-*`, added 2026-10-23: a good plan and a weak plan with the fault it must show for each skill) cost about $0.2; these skills use `think.relation: "plan"`, so each arrow is judged by the job of its step. The 8 plans of stage 4 (`developed-argument-*`, `weigh-and-judge-*`, `b2-argue-opinion-*`, `b2-other-view-*`, a good and a weak plan each) cost about $0.15. The 12 plans of stage 5 (`essay-introduction-*`, `essay-paragraphing-*`, `essay-conclusion-*`, `b2-essay-intro-*`, `b2-essay-body-*`, `b2-essay-conclusion-*`, a good and a weak plan each) cost about $0.22. Re-run after every change to the think check prompt, the faults in `reasoning.js` or a skill's checklist or `think` rows.
