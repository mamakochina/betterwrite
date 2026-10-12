# Better Write design rules

The UI must feel premium, colourful and easy to come back to: one clear thing to do, never a wall of grey text. Every page follows this file. The prototypes in `design/` (`today-v2.html`, `today-prototype.html`) are the older grey look, kept for history: when they and this file disagree, this file wins. The look was redone on 2026-10-12 because the grey version felt dull and like a chore.

## The idea: a set of highlighters
A writer's desk with a set of highlighter pens. Every part of the app has its own highlighter colour, and that colour is used the same way everywhere: in the nav, in the page header and inside the page. So the colour tells me where I am and what kind of thing I am looking at.

| Colour | What it means | Where |
|---|---|---|
| Yellow | Today, the skill I am learning, the evidence in my text | Today, the skill card, highlights, hints |
| Blue | Writing | Free write, my task, the main buttons (the "pen") |
| Violet | Words | Word bank, phrase chips, "Words for this topic", the word upgrade |
| Pink | Not yet, my mistakes | "Not yet", "What to fix", My ledger, grammar fixes |
| Green | Met, progress | "Meets C1", "How to fix", the C1 version, Progress |
| Orange | Warm-up | Warm-up |

Each part is a different "material", not the same card repeated: the skill is a yellow index card, my writing is white lined paper, the feedback is a coloured banner with teacher's notes in white cards under it.

## Principles
1. **Writing first.** My writing is always on white lined paper, the clearest thing on the screen. While I type in it, the card gets a pen-blue frame.
2. **Colour means something.** Never use a colour only to decorate. If something is violet, it is about words; if it is pink, it is about what is not yet right.
3. **Evidence, not opinions.** Every note points at my words. Hovering or focusing a note lights up its highlight in my text.
4. **One thing at a time.** One task, one main button. Reference material (tips, the paragraph plan, met points) starts folded or short. Hints appear one rung at a time, only when I ask.
5. **Calm feedback.** "Not yet" is pink, never alarm red. No pop-ups, no confetti, no badges for streaks, no exclamation marks.
6. **Quiet motion.** One moment only: the highlighter sweeps across the evidence when a check comes back. Everything else changes instantly. Respect `prefers-reduced-motion`.
7. **Same everywhere.** Same tokens, same buttons, same words for the same action on every page.

## Colour tokens (light, dark)
Base:

| Token | Light | Dark | Use |
|---|---|---|---|
| `--paper` | #f3f5fa | #11141d | page background |
| `--sheet` | #ffffff | #1a1e2a | cards, the header, the writing paper |
| `--ink` | #1d2442 | #e9ecf5 | text |
| `--pencil` | #586180 | #a0a8c0 | secondary text |
| `--rule` | #dfe3ed | #2c3243 | lines, borders |
| `--pen` | #3249d6 | #8ea0ff | the main button, links, focus ring |

Highlighters: each has `-hl` (the pen itself: marks, bars, tiles), `-tint` (a soft card background) and `-strong` (text and icons in that colour). Prefixes: `--y-` yellow, `--b-` blue, `--v-` violet, `--p-` pink, `--g-` green, `--o-` orange. The values are at the top of `public/style.css`. Every `-strong` colour passes WCAG AA on white, on `--paper` and on its own `-tint`, in light and dark. `--y-under`, `--b-under`, `--v-under` are the strokes drawn under words (full colour in light, see-through in dark so light text stays readable). `--met`, `--notyet`, `--marker`, `--marker-soft` remain as names for green, pink and the yellow highlighter.

Dark mode follows the system setting, with the same token names.

## Icons
Simple line icons (2px strokes, round ends), stored as `--i-<name>` custom properties at the top of `style.css` and drawn as CSS masks, so they take any colour. No icon fonts and no CDN. Each nav item and page has one: Today = sun, Warm-up = flame, Free write = pen, Word bank = open book, My ledger = clipboard, Progress = rising line, Settings = sliders. Inside pages: bulb (skill, tips, hints), target (can-do), shuffle (Different topic), pencil (My own topic), T (Words for this topic), check (met), arrow round (not yet), info (quiet notes), eye (Show the right words).

## Type
- **Literata** for anything written: my text, tasks, model texts, examples, headings. Page titles 30px (25px under 560px). Composer: 21px (19px under 560px) on a 36px line height.
- **Schibsted Grotesk** for the interface: labels, buttons, notes. Body 15px. Labels are bold and short.
- **Self-host both fonts** as woff2 files in `public/fonts/`. Google Fonts is often blocked or slow in mainland China, so never load fonts from a CDN.
- Sentence case everywhere. No all-caps labels. Keep text lines under about 70 characters.

## Layout
- **One centred column** for the content on every page: max width 720px, 16px side gutters, the same order on phone and desktop. Two exceptions, so the writing box is on the first screen: from 1100px wide, **Today** and **Free write** become two columns (up to 1120px): the help on the left (the skill card on Today, "Before you write" on Free write; it stays in view while I scroll and scrolls inside itself when it is tall), my writing and its feedback on the right. Under 1100px they are one column again.
- **Header:** a white bar. On screens wider than 900px, one row: the logo on the left (a "B" on a stroke of yellow highlighter, on a pen-blue tile, then "Better Write"), the nav, and Settings as a sliders icon on the far right. The nav is in two groups with a thin line between them: practise (Today, Warm-up, Free write) and review (Word bank, My ledger, Progress). Each item is its icon in its colour plus its name; the current page is a pill of its highlighter tint with its name in its strong colour.
- **Phones and tablets (900px and under):** the logo and the Settings icon stay at the top; the nav becomes a tab bar fixed at the bottom of the screen (icon above the name; the current tab's icon sits on a pill of its tint). On a touch screen the tab bar hides while I type, so the keyboard does not push it over my text.
- **Page header (pages other than Today):** the page's icon on a 44px rounded tile of its tint, the title next to it, the lead under the title.
- **Pages other than Today:** a column of white cards (16px radius, 1px rule border, soft shadow) 20px apart. Ledger and warm-up patterns are one card each; the Word bank's phrases are one card each.
- **My ledger:** one card per mistake pattern, the one to work on first at the top (Still learning, then Improving, then Retired; then the most mistakes; then the newest). The first card has a small pink "Work on this first". Each card: the plain lesson title ("Fixed prepositions", never the tag), the status pill, one plain sentence ("You made this mistake 3 times, last on 12 Oct. You also got it right once."), then my sentences as slips with a pink edge under "Where it happened", and a sentence where I got it right apart, with a green edge, under "Where you got it right" (a correct sentence is never shown as a mistake), then "Lesson and practice" as a pink pill. "Other mistakes" (no lesson) is always last, its title quieter, with a note instead of the lesson. Dates are "12 Oct" (the year only when it is not this year). No "Errors | Opportunities" numbers.
- **Backup** (export and import) is a card on Settings, with two quiet buttons: "Download a backup" and "Add from a backup file" (the file input is hidden inside the button).
- **Word bank sentences:** a mark is about the phrase only, never the whole sentence: "✓ Phrase used well" (green) or "Phrase not right yet" (pink), then my sentence in quieter grey with only the phrase highlighted (violet tint and underline), because the rest of the sentence may still have mistakes.
- **Today, top to bottom, 20px apart:**
  1. **My journey** (white card): "C1 Stage 1 of 5: Sentence" on the left (C1 in a small pen-blue tag), "Skill 1 of 19" on the right, then the bar: one rounded segment per skill, grouped by stage (done = green, the skill on screen = yellow with a ring, the rest = rule), with the stage names under the groups from 641px up (current stage bold, done stages green). Once a skill is passed, the whole card is a disclosure (a small ▾ after "Skill 1 of 19"): tapping it opens "Practise a skill you have passed", a list of passed skill titles (links) with a green "Secure" or "Passed once" pill. A practice task says "Practice: a skill you have passed" and has a "← Back to today's task" pill under the journey.
  2. **The skill** (the yellow card).
  3. **The task and my writing** (one white card: the task on a blue band at the top, then the lined paper).
  4. **The feedback**, directly under my writing.
- Spacing steps: 4, 8, 12, 16, 20, 28, 40px. Radius: 18px for the big Today cards, 16px for cards, 12-14px for panels inside cards, full round for buttons, pills and chips.
- Buttons are full width under 560px.

## Components
- **Primary button:** pen blue, white text, round, a soft blue shadow; one per screen. Label says exactly what happens and uses the stage's piece ("Check my sentence", "Revise my paragraph", "Next skill").
- **Quiet button:** white with a 1.5px rule outline, for the second choice ("Done for today", "Show me a C1 version").
- **Small pill button** (`.linkbtn`): white, 1px rule outline, an icon in its colour, 13px text. Used for "Different topic", "My own topic", "Words for this topic". When it has opened something, it takes that thing's tint.
- **Step heading** (Today's skill, Your task): a 30px rounded tile with the step's icon (yellow tile with a bulb, pen-blue tile with a pen), then the label in bold in the step's strong colour.
- **Skill card:** yellow tint, yellow edge, 18px radius. "Today's skill" (or "Review on a new topic"), the title, the can-do line with a target icon, and a folded "When to use it, example and tips" (a pill with a yellow +). Inside: "When to use it", the model on a white slip with its key words highlighted, its topic, the tip with a bulb icon, and the useful-language chips. It starts open from 1100px wide (where the card sits beside my writing) and closed on narrower screens, and closes after a check.
- **Task band:** blue tint at the top of the write card. "Your task: one sentence, 8 to 50 words", the task text in Literata with the topic in bold on a yellow highlighter stroke, and the small pill buttons. "Different topic" and "My own topic" disappear once the writing is checked; "Words for this topic" stays.
- **Composer (the writing paper):** white, ruled lines behind the text (one every 36px, matching the 36px line height), at least 4 lines tall and growing with the text. A small bold label at the top ("Your sentence", "Your paragraph", "Your essay"), the placeholder "Write your sentence here.", and a foot with the word count ("15 words (aim for 8 to 50)") and the main button. After the first check, "Try 1 of 3" is a small pink pill next to the count. After a check my text stays on the paper, with highlights: not-yet evidence = pink wavy underline on a pink wash, other issues = dotted blue underline; hovering or focusing a feedback item fills its highlight with yellow highlighter. On Free write the composer is its own card; on Warm-up an answer box is a small rounded field.
- **Verdict banner:** a tinted banner (pink for "Not yet", green for "Meets C1"), 18px radius, with a 50px round icon on the left (arrow round on pink, tick on green, white icon). The verdict in Literata 28px bold in the strong colour, then the summary sentence. After a pass, a line: "One more pass on another day makes this skill secure."
- **What to fix:** one white card with a 4px pink top edge, the bold label "What to fix" and a grey lead line ("Start with number 1...") when something stops the pass. One numbered list: first the items that stop the pass (pink numbered circle, a pink "Needed to pass" pill next to the title), then the other issues (blue numbered circle, a blue "Good to fix" pill). Every item has the same order: a bold plain title, my words ("In your text:" with the words on yellow), what is wrong, "What to do:" on a green panel, then white pills that show more only when tapped: "See an example" (the example panel) and "Show the right words" (eye icon; the right words on green). "Get a hint" (a yellow pill with a bulb) sits under item 1. Non-blocking small things (double spaces) are a quiet line with an info icon at the bottom of the card.
- **When to use it:** first inside "When to use it, example and tips", a white strip with a small bold yellow label "When to use it" (sentence case, like every label).
- **Example panel:** outlined (1px rule, 10px radius, no fill), the small bold label "Example on another topic" and the sentence in Literata.
- **Hint ladder:** "Get a hint", then "Next hint". Each rung is a yellow-tint panel labelled "Hint 2 of 4: Name it".
- **Numbers on the underlines:** each wavy or dotted underline in my text ends in a small number pill matching its item in "What to fix" (pink pill with white number = needed to pass, blue tint = good to fix; two items on the same words show "1,3"). Drawn by CSS (`mark[data-n]::after`), so it is not part of the text.
- **What you changed since try N:** from try 2, a white card with a 4px blue top edge above "What you did well": each change as "old words → new words" (my words in the text font), with a green "✓ Fixed" pill, or a pink "Not right yet" pill when the new check flags those words again. Only shown when I changed words a "What to fix" item quoted.
- **What you did well:** a white card with a 4px green top edge, open, above "What to fix": the met checklist points of the skill (not "Correct English" or "On topic"), each with a green dot, its short name in bold and its reason.
- **Points met row:** a white card row: a green tick circle, "3 of 4 points met", and a green "Show" pill on the right. Open: the met points not already in "What you did well", with green dots, each with its short name in bold and its short reason. When every met point is already shown above, it is a plain line with no "Show".
- **C1 version:** a white card with a 4px green top edge. Label "Learn from a stronger version" (after a pass: "An even stronger version") in green, title "How a C1 writer might write it". "Yours" (on the page background; changed parts struck through in pink) and "C1 version" (on green tint; new parts on yellow highlighter), side by side above 640px and stacked below, with small numbered marks. Then the numbered list of changes (blue number circles; "from → to", then the "why" line); a change I have put into my rewrite gets a green tick. When it ended the task: "Now write one on a new topic to make it stick." and the main button "Try it on a new topic".
- **Model again** (after the last try): a yellow card like the skill card.
- **Try line:** under the buttons after a not yet: "Try 1 of 3. Seeing the C1 version ends this task, and you practise on a new topic instead." Never shown after a pass.
- **Done for today / nothing left:** a white card, centred, with a big green tick on a green circle, the title and one line.
- **Phrase chip:** a round violet-tint chip in Literata with a violet "+"; saved chips are solid violet with a tick ("Saved to your word bank" appears briefly under the chips; no pop-up).
- **Topic words:** "Words for this topic" opens a white slip in the task band: a two-column list (one column on phones) of chips with their meanings in small pencil text.
- **Word upgrade:** a white slip with a violet edge at the end of the verdict banner: "Word upgrade:", the plain word struck through, the C1 word in violet, its meaning, and a violet "Save to word bank" button.
- **Status pills:** Learning = pink, Improving = yellow, Retired = green (ledger); Saved = grey, Tried = yellow, Owned = green (word bank); Secure / Passed once = green (journey).
- **Choices (Setup, Settings):** each option is a round pill with its radio button; the chosen one is blue tint with a blue outline.
- **Free write "Before you write":** one card; the title, the topic (yellow highlighter stroke) and the question (a white slip with a blue edge) sit on a blue band at the top. Everything else is inside one fold, "Ideas, skills and words for this topic": open from 1100px wide (where the card is the left column), folded on narrower screens so the writing box is near the top. Inside it, in order: the ideas; "Skills from Today to use on this topic" (one yellow strip per skill, yellow = the skill, the title in bold yellow-brown, the tip under it); the folded "Plan a C1 paragraph in 5 steps" (folded on every screen; blue numbered circles, the frames on yellow); the words for the topic; "Try to use"; and "Watch out for" (a pink panel).
- **Grammar fix offer** (Today, once today's task is finished: under the buttons after a pass or the last try, and under the rest card): a white card with a 4px pink top edge, "Optional: a grammar fix" in small bold pink, the lesson title as a heading, one line ("This mistake has come up 4 times in your writing. A short lesson, then 4 quick questions.") and a quiet button "Start the grammar fix". Never on a practice task.
- **Grammar fix page:** pink page header with the clipboard icon. The lesson card ("The lesson", the title, when to use it, "The pattern" on a yellow-tint panel, the examples in Literata with green dots, "Watch out" on a pink-tint panel, then "Start the questions"), then the quiz card: the step in small bold pink ("Step 1 of 4: pick the correct sentence"), the prompt in Literata, the choices as rounded rows with their radio button (the chosen one blue, like the Setup choices), the answer box, "Check", the result on green ("Correct.") or pink ("Not quite. A correct version: ..."), then "Next step". The last button goes "Back to Today". A "Back to Today" pill sits under the cards.
- **Placement page** (right after setup, once; no nav, like Setup): yellow page header with the target icon ("Find your starting point"). A card "Choose a question" with the 3 questions as one-per-row choices in Literata (the chosen one blue, like the Setup choices), then the write card (the task on a blue band, the lined paper, "Check my paragraph" and a quiet "Skip: start at skill 1"). The result: a green banner "Your starting band" with the band as the big word, "Skills you already show (n)" (a white card with a green top edge: green ticks, the skill title, my words on yellow, the reason, and a small line saying each counts as one pass), then "You start at" (a white card with a green top edge, the skill title as a heading, "Go to today's task"). Skipped or already started: the calm rest card with "Go to today's task".
- **C1 level check page:** green page header with the progress icon. "You have finished the C1 ladder" on a green tint when the ladder is done, the write card ("Your task: a short essay, 220 to 300 words", the question on yellow highlighter, "Check my essay"), and a small "Your last level check" line. The result: a green banner "Your band", "Evidence from your text" (green top edge; green tick = shows the level, blue info = holds it back), "Still missing for C1" (pink top edge, pink numbers), then a "Saved" card with "See my band over time" and a quiet "Start a new level check". After a check the essay is read-only.
- **Ways into the level check:** the Today rest card ("Take the C1 level check", primary, only when the whole ladder is done), Free write ("Band check" small pill under the lead), Progress ("C1 level checks" card with the bands labelled Placement / Level check, and a quiet "Take a C1 level check").
- **Loading:** the button itself says "Checking..." and is disabled. No spinners covering the page.
- **Empty states and errors:** say what to do next, in one sentence, in a soft tinted panel. Errors never apologize and never blame me.

## Words
Plain, short, active. "Meets C1" and "Not yet" are the only verdicts. Talk to me as "you" in instructions; the can-do lines are written as "I can...". No praise words like "Amazing!" or "Great job!": the evidence is the praise.

## Quality bar (check before calling a page done)
- Works and looks right at 360px, 768px and 1280px, in light and dark.
- Every control can be reached and used with the keyboard, with a visible focus ring (2px pen blue).
- Text contrast meets WCAG AA (check new colours against `--sheet`, `--paper` and their tint).
- Playwright screenshot tests for each new page at 360px and 1280px.
