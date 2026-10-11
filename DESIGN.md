# Better Write design rules

The UI must feel premium: calm, precise and made for writing. Every page follows this file. The reference is `design/today-v2.html` (open it in a browser; the dark bar at its top only switches the prototype's states and is not part of the app). `design/today-prototype.html` is the older two-column version, kept for history. When this file and the prototype disagree, this file wins: for example, the prototype draws every block as a white card, but in the app only the composer is a white card.

## The idea
One calm column, read from top to bottom: the skill, the task, my writing, then the coach's feedback directly under my writing, like a good teacher's notes under my work. The writing card (the "composer") is the centre of attention. A highlighter marks the exact words each note is about. The highlighter is the one bold element in the whole app. Everything else stays quiet.

## Principles
1. **Writing first.** The composer is the only white card on the page, so it is always the clearest thing on the screen. No clutter around it while I write.
2. **Evidence, not opinions.** Every note points at my words. Hovering or focusing a note lights up its highlight in my text.
3. **One thing at a time.** One task, one main button. Hints appear one rung at a time, only when I ask.
4. **Calm feedback.** "Not yet" is plum, never alarm red. No pop-ups, no confetti, no badges, no exclamation marks.
5. **Quiet motion.** One moment only: the highlighter sweeps across the evidence when a check comes back. Everything else changes instantly. Respect `prefers-reduced-motion`.
6. **Same everywhere.** Same tokens, same buttons, same words for the same action on every page.

## Color tokens (light, dark)
| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | #eef1f4 | #12161c | page background |
| `--sheet` | #ffffff | #1a1f27 | the composer, the header |
| `--ink` | #18202c | #e7eaef | text, primary button |
| `--pencil` | #596476 | #9ba5b4 | secondary text |
| `--rule` | #d6dce4 | #2d3440 | lines, borders |
| `--marker` | #f6d84c | #f6d84c | highlighter (evidence, current step) |
| `--met` | #1d7a4c | #62c592 | "met" only |
| `--notyet` | #9c3557 | #e790ad | "not yet" only |

Soft versions (`--marker-soft`, `--notyet-soft`, `--met-soft`) are the same colors with transparency, used as highlight backgrounds. No other colors. Dark mode follows the system setting, with the same tokens.

## Type
- **Literata** for anything written: my text, tasks, model texts, examples, headings. Composer: 21px (19px under 560px) on a 36px line height.
- **Schibsted Grotesk** for the interface: labels, buttons, notes. Body 15px.
- **Self-host both fonts** as woff2 files in `public/fonts/`. Google Fonts is often blocked or slow in mainland China, so never load fonts from a CDN.
- Sentence case everywhere. No all-caps labels. Keep text lines under about 70 characters.

## Layout
- **One centred column** on every page: max width 720px, 16px side gutters, the same order on phone and desktop. No side margins, no two-column grids.
- **Header:** a white bar with one row: the brand on the left, the nav on the right (current page underlined in marker). Under 560px the nav moves to its own row that scrolls sideways, with a fade at the right edge. Nothing is cut off at the top.
- **Progress (Today):** "C1  Stage 1 of 5: Sentence" on the left, "Skill 1 of 19" on the right, and a full-width bar underneath: one segment per skill, grouped by stage (done = ink, current = marker, the rest = rule). Once a skill is passed, the whole progress block is a disclosure (a small ▾ after "Skill 1 of 19"): tapping it opens "Practise a skill you have passed", a rule-separated list of passed skill titles (links) with "Secure" or "Passed once" on the right. A practice task says "Practice: a skill you have passed" and has a quiet "← Back to today's task" link under the progress.
- **Today, top to bottom, 20px apart:** the skill, the task, the composer, the feedback.
- Only the composer is a white card with a shadow. Everything else sits on the page background, separated by thin rules (1px `--rule`) and space, not boxes. The verdict box is tinted and example panels are outlined, never white.
- Spacing steps: 4, 8, 12, 16, 20, 28, 40px. Radius: 12px for the composer, 10px for the verdict box, 8px for panels, full round for buttons and chips.
- Buttons are full width under 560px.

## Components
- **Primary button:** ink background, round, one per screen. Label says exactly what happens and uses the stage's piece ("Check my sentence", "Revise my paragraph", "Next skill").
- **Quiet button:** outline only, for the second choice ("Done for today").
- **Composer (the writing card):** the only white card. 12px radius, a soft shadow and a 1px rule border; while I type in it, a 2px ink frame. A small label at the top ("Your sentence", "Your paragraph", "Your essay"), ruled lines behind the text (one every 36px, matching the 36px line height), at least 4 lines tall and growing with the text, the placeholder "Write your sentence here.", and a foot inside the card with the word count ("15 words (aim for 8 to 50)", plus "Try 1 of 3" after the first check) and the main button. After a check my text stays in the composer, with highlights: not-yet evidence = plum wavy underline, other issues = dotted grey underline; hovering or focusing a feedback item fills its highlight with marker yellow. Pages with a writing area (Free write, Warm-up) use the same composer style.
- **Verdict box:** tinted background (`--notyet-soft` or `--met-soft`) with a 4px stripe on the left. "Not yet" in plum or "Meets C1" in green (Literata, 24px), then the summary sentence. After a pass, a pencil line: "One more pass on another day makes this skill secure."
- **Fix these first:** a pencil label, then the items that stop the pass: not-yet checklist items, off topic, blocking small things (capital letter, final punctuation). Each item: an open plum circle, a plain title, the reason, "How to fix:" and an example panel. "Get a hint" sits under the first item. Non-blocking small things (double spaces) are a quiet line at the end.
- **Also check:** the other issues, with a small grey dot instead of the circle, same item layout. Shows the plain title, never a pattern id.
- **Example panel:** an outlined panel (1px rule border, 8px radius, no fill) with the small label "Example on another topic" and the sentence in Literata.
- **Points met row:** one folded row, "✓ 3 of 4 points met" with "Show" on the right. Open: the met points, each with its short name in bold and its short reason.
- **C1 version:** label "Learn from a stronger version" (after a pass: "An even stronger version"), title "How a C1 writer might write it". "Yours" (changed parts struck through in pencil) and "C1 version" (new parts in marker yellow), side by side above 640px and stacked below, with small numbered marks. Then the numbered list of changes ("from → to", then the "why" line). When it ended the task: "Now write one on a new topic to make it stick." and the main button "Try it on a new topic".
- **Try line:** under the buttons after a not yet: "Try 1 of 3. Seeing the C1 version ends this task, and you practise on a new topic instead." Never shown after a pass.
- **Hint ladder:** "Get a hint", then "Next hint". Each rung is labelled "Hint 2 of 4: Name it".
- **Skill:** "Today's skill" (or "Review on a new topic"), the title, the can-do line, and a folded "Example and tips" (model text with its key words highlighted, its topic, the tip and the useful-language chips). It starts open on screens 900px and wider and closed on phones, and closes after a check.
- **Task:** "Your task: one sentence, 8 to 50 words", the task text with the topic highlighted, and the quiet links "Different topic", "My own topic" (and "Words for this topic" once build step 7 adds it). The links disappear once the writing is checked.
- **Topic words:** a quiet "Words for this topic" disclosure under the task, closed by default. Open: a two-column list (one column on phones) of phrase in Literata and its meaning in small pencil text, each with the same save control as phrase chips.
- **Phrase chip:** round outline chip in Literata. Savable chips have a small "+" and turn into a filled chip with a tick when saved ("Saved to your word bank" appears briefly under the chips; no pop-up).
- **Word upgrade:** a quiet note at the end of the verdict: the vague word from my text, the C1 alternative, its meaning, and a "Save to word bank" button.
- **Loading:** the button itself says "Checking..." and is disabled. No spinners covering the page.
- **Empty states and errors:** say what to do next, in one sentence. Errors never apologize and never blame me.

## Words
Plain, short, active. "Meets C1" and "Not yet" are the only verdicts. Talk to me as "you" in instructions; the can-do lines are written as "I can...". No praise words like "Amazing!" or "Great job!": the evidence is the praise.

## Quality bar (check before calling a page done)
- Works and looks right at 360px, 768px and 1280px, in light and dark.
- Every control can be reached and used with the keyboard, with a visible focus ring.
- Text contrast meets WCAG AA.
- Playwright screenshot tests for each new page at 360px and 1280px.
