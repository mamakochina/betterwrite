# Better Write design rules

The UI must feel premium: calm, precise and made for writing. Every page follows this file. The reference is `design/today-prototype.html` (open it in a browser). When this file and the prototype disagree, this file wins.

## The idea
A clean writing sheet, with the coach's notes in the margin, like a good teacher's annotations. A highlighter marks the exact words each note is about. The highlighter is the one bold element in the whole app. Everything else stays quiet.

## Principles
1. **Writing first.** The writing area is the biggest, calmest thing on the screen. No clutter around it while I write.
2. **Evidence, not opinions.** Every note points at my words. Hovering or focusing a note lights up its highlight in my text.
3. **One thing at a time.** One task, one main button. Hints appear one rung at a time, only when I ask.
4. **Calm feedback.** "Not yet" is plum, never alarm red. No pop-ups, no confetti, no badges, no exclamation marks.
5. **Quiet motion.** One moment only: the highlighter sweeps across the evidence when a check comes back. Everything else changes instantly. Respect `prefers-reduced-motion`.
6. **Same everywhere.** Same tokens, same buttons, same words for the same action on every page.

## Color tokens (light, dark)
| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | #eef1f4 | #12161c | page background |
| `--sheet` | #ffffff | #1a1f27 | writing sheet, raised panels |
| `--ink` | #18202c | #e7eaef | text, primary button |
| `--pencil` | #596476 | #9ba5b4 | secondary text |
| `--rule` | #d6dce4 | #2d3440 | lines, borders |
| `--marker` | #f6d84c | #f6d84c | highlighter (evidence, current step) |
| `--met` | #1d7a4c | #62c592 | "met" only |
| `--notyet` | #9c3557 | #e790ad | "not yet" only |

Soft versions (`--marker-soft`, `--notyet-soft`) are the same colors with transparency, used as highlight backgrounds. No other colors. Dark mode follows the system setting, with the same tokens.

## Type
- **Literata** for anything written: my text, tasks, model texts, headings. Writing area: 22px, line height 1.7.
- **Schibsted Grotesk** for the interface: labels, buttons, notes. Body 15px.
- **Self-host both fonts** as woff2 files in `public/fonts/`. Google Fonts is often blocked or slow in mainland China, so never load fonts from a CDN.
- Sentence case everywhere. No all-caps labels. Keep text lines under about 70 characters.

## Layout
- Desktop: the sheet on the left (flexible), the margin on the right (320px), 40px apart, max page width 1060px.
- Phone (under 880px): the skill on top, then the sheet, then the notes. 16px side gutters. Nothing scrolls sideways at 360px.
- The header holds the brand, the nav and (on Today) the ladder: one small tick per skill, grouped by stage (done = ink, current = marker).
- Spacing steps: 4, 8, 12, 16, 20, 28, 40px. Radius: 6px for panels, full round for buttons and chips.
- Only the sheet has a shadow. Other things are separated by space, not boxes.

## Components
- **Primary button:** ink background, round, one per screen. Label says exactly what happens ("Check my sentence", "Revise my sentence", "Next skill").
- **Quiet button:** outline only, for the second choice ("Done for today").
- **Margin note:** a status mark (filled green tick for met, open plum circle for not yet), a short name, one plain reason. Linked to its highlight.
- **Hint ladder:** "Get a hint", then "Next hint". Each rung is labelled "Hint 2 of 4: Name it".
- **Skill card:** title, can-do line, model text with its key words highlighted, the model's topic, tip, useful-language chips. After a check it folds to the title and a "Show the model and tips" link.
- **Topic controls:** two quiet text buttons under the task, "Different topic" and "My own topic". They disappear once the writing is checked.
- **Topic words:** a quiet "Words for this topic" disclosure under the task, closed by default. Open: a two-column list (one column on phones) of phrase in Literata and its meaning in small pencil text, each with the same save control as phrase chips.
- **Phrase chip:** round outline chip in Literata. Savable chips have a small "+" and turn into a filled chip with a tick when saved ("Saved to your word bank" appears briefly under the chips; no pop-up).
- **Word upgrade:** a quiet note at the end of the verdict: the vague word from my text, the C1 alternative, its meaning, and a "Save to word bank" button.
- - **Loading:** the button itself says "Checking..." and is disabled. No spinners covering the page.
- **Empty states and errors:** say what to do next, in one sentence. Errors never apologize and never blame me.

## Words
Plain, short, active. "Meets C1" and "Not yet" are the only verdicts. Talk to me as "you" in instructions; the can-do lines are written as "I can...". No praise words like "Amazing!" or "Great job!": the evidence is the praise.

## Quality bar (check before calling a page done)
- Works and looks right at 360px, 768px and 1280px, in light and dark.
- Every control can be reached and used with the keyboard, with a visible focus ring.
- Text contrast meets WCAG AA.
- Playwright screenshot tests for each new page at 360px and 1280px.
