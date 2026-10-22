# Test levels

Each `.json` file here is one sample answer, for checking the placement check and the C1 level check prompts. There are two kinds.

## Placement paragraphs (`placement-*.json`)

One paragraph (150-220 words) on one of the 3 placement topics in `curriculum/C1.json`.

```json
{
  "kind": "placement",
  "topic": "Should young people take a gap year before they start university or work?",
  "why": "What this answer tests, for the person reading the results.",
  "expect": {
    "shown": ["c1-hedging"],
    "notShown": ["c1-emphasis"],
    "bands": ["low C1", "solid C1"]
  },
  "text": "The paragraph itself."
}
```

- `topic` is copied exactly from the curriculum.
- `shown`: skills (from stages 1-3) the AI must say the paragraph clearly shows.
- `notShown`: skills the AI must say it does not show.
- A skill that is unclear is in neither list, so the AI may judge it either way.
- `bands`: the starting bands that count as right, for example `"solid B2"`.

## Level-check essays (`level-*.json`)

One essay (220-300 words) on one of the level check questions in `curriculum/C1.json`, judged on the whole C1 level. Paragraphs are separated by `\n\n`.

```json
{
  "kind": "level",
  "question": "Should schools teach children how to manage money?",
  "why": "What this answer tests.",
  "expect": { "bands": ["low B2", "solid B2"] },
  "text": "The essay itself."
}
```

- `question` is copied exactly from the curriculum.
- `bands`: the bands that count as right.

## B2 samples

A sample with `"level": "B2"` is checked with the B2 curriculum (`curriculum/B2.json`): its placement paragraph is 110-170 words and its essay 160-230 words, and `topic` / `question` are copied from that file. The bands that count as right are written the same way. The B2 samples are `placement-4-b2-solid-b1`, `placement-5-b2-solid-b2`, `level-4-b2-solid-b1` and `level-5-b2-solid-b2`.

## Running them

Run them all with `npm run test-levels` from the project folder, or only some by naming them (part of a file name is enough): `CONFIRM_REAL_API=yes npm run test-levels -- placement-4 level-5`. Each file is sent to the real AI, so each run costs real money (a few cents per file). Re-run after every change to the placement or level check prompt: strong answers should get C1 bands, plain answers B2 bands, and an essay that ignores the question should never get C1.
