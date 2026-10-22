# Skills check: B2 and C1 against the CEFR and Cambridge marked essays

**Status (2026-10-22):** the manager approved part of this report and a session applied it. Applied: C1-M1 and B2-M1 (new accuracy lines), C1-M2 / B2-M2 (level check and placement prompt: band guide and examiner rule; band check re-run on the 8 official essays after two prompt rounds: 4 of 8 within one step instead of 1 of 8, the average 1.6 steps low instead of 3.0, the order still right; the target of 6 of 8 was not reached, and the Free write analysis, measured only, is 1 of 8), C1-S3 (contrast linkers), C1-S4 (round-off item), C1-S6 and B2-S1 as a vocabulary-range item on the formal-style skills (`c1-formal-register` precise words, `b2-formal-style` less common words, because the argue skills already have 5 items), C1-S7 and B2-S2 (reader in the tasks, B2 argue and stage 5 only), C1-S8 (formal register list), C1-S9 (C1 core phrases 65 to 95, two new groups), B2-S3 applied without removing phrases (60 to 85, the missing linkers added), B2-N1 (`b2-if-result` accepts unless, provided that, as long as and the third conditional), B2-N4 (B2 stage 5 and level check 140-220 words). Skipped by the manager: C1-S1, C1-S2, C1-S5, C1-N1, C1-N3, C1-N4, C1-N5, B2-N2, B2-N3, B2-N5 (B2-S4 and C1-N2 need no change). **Second batch (2026-10-22, approved by the owner):** applied C1-S1 (summary nouns: "Refer back in two ways"), C1-S2 (cause chain: "Say how strong the cause is", as a language item so Think first and the coach are not affected), C1-S5 (hedging: a hedge that names a degree or scope), C1-N1 (concession: a fair point in a C1 form), C1-N3 (two new skills: punctuation in long sentences, last of stage 2, and explaining an abstract idea, last of stage 3; C1 now has 21 skills), C1-N4 (stage 5 is 220-280 words; the level check stays 220-300), C1-N5 (all 285 Learn words checked: 120 more with no underline, 4 pairs fixed), B2-N2 (a mild judging word is fine in an essay, in the `b2-formal-style` tip), and the Free write band prompt (C1-M2, Free write part: it uses the same band anchors and band rule as the level check; measured on the 8 official essays: before 1 of 8 within one step, average -3.25; after three prompt rounds all five B2 essays are within one step, C1-1 is -2 and C1-2 and C1-3 could not be measured in the last round because the provider balance ran out, so the target of 6 of 8 is not shown). The skill cards of the changed skills teach what is now judged. Not applied: B2-N5 (it needs exam-style questions). B2-N3 and the rest of the skipped notes need no change; there is no further level-check round, by the owner's choice. The text below is the original report and is not edited.

Date: 2026-10-22. Written by a helper session for the manager. No curriculum, vocab, code or test file was changed.
The temporary Cambridge sample files were deleted after the run (they were never committed).

## Plain summary

1. Both ladders teach the right things for their level. No skill is clearly at the wrong level, and the main official ideas (argue with reasons, link ideas, organise, use complex grammar) all have a skill. Eight C1 skills repeat a B2 skill with almost the same bar (section 5).
2. The biggest problem is not the skills. It is how strict the checks are. In your own data, 19 of 42 "not yet" tries were blocked only by the accuracy line, and 16 of those 19 named one single slip. Cambridge and the CEFR both allow slips at B2 and C1.
3. The level check ("band check") gives bands about one full level too low. On 8 official Cambridge essays, 7 came out 3 or 4 steps below the examiners (a top-mark B2 essay got "high B1"; two essays that passed at C1 got "solid B2"). The order of the essays is right; the labels are too low.
4. Must fix: the C1 accuracy line, the B2 accuracy line, and the level check prompt (shared by both levels). That is 2 must-fix changes per level, one of them the same.
5. Should fix: vocabulary range is never checked after stage 2 (and the B2 word list is thin and basic); no skill covers reader and purpose; the 8 C1 skills that copy B2 need a higher bar.
6. Exam genres (report, proposal, review, letter, article): information only, nothing to change now.
7. Limit of this check: I could not open the official CEFR Companion Volume (blocked). The Cambridge scales and marked essays are official and fully read. Real-AI cost: $0.52 of $1.50.

## 1. How the check was done

Sources actually read:

| Source | What I used | Official? |
|---|---|---|
| Cambridge, "Assessing writing for Cambridge English Qualifications: a guide for teachers", B2 First for Schools (2020) | scale B2, 5 marked scripts with examiner comments (2 essays used) | yes |
| Cambridge, same guide for C1 Advanced (2024 print) | scale C1, 7 marked scripts (3 essays used) | yes |
| Cambridge, B2 First Handbook for teachers, writing section | sample answers and comments (3 essays used, paper-based test) | yes |
| Cambridge, "writing assessment scales" sheet (one table C2 to A2) | the scales side by side, B1 / B2 / C1 / C2 | yes |
| CEFR Companion Volume 2020 | NOT reached: rm.coe.int and coe.int answer HTTP 403 (curl and WebFetch) | yes, but blocked |
| cefrlevels.com (mirror, cites no source) | Overall written production, Reports and essays, Vocabulary control and range, Grammatical accuracy | no, treat as unverified |
| LanguageCert B2 writing guide, search snippets | B2 grammar descriptor, B2 linking-words descriptor | no |

CEFR rows marked [U] below are from my own knowledge of the Companion Volume and are not checked against the text. The Cambridge rows are the strong evidence, because Cambridge links its scale to the CEFR and publishes the marks.

Real-AI run (step C): 8 official essays through the app's level check. One first attempt failed with HTTP 403 and cost nothing (the shell had `ANTHROPIC_BASE_URL` set; `env -u ANTHROPIC_BASE_URL` fixed it). Run 1: 8 essays, $0.381. Run 2 (the one allowed re-run): 3 essays again with paragraph breaks put back, $0.136. Total $0.517. These calls are in the local `ai_calls` table (purpose `test_run`); the local database is git-ignored.

How I turned examiner marks into the app's bands (my own rule, Cambridge does not publish one): average the marks for Communicative Achievement, Organisation and Language (Content is left out because it is about answering every point, not about the English). Cambridge says a mark of 3 or more means the exam level (B2 or C1), and marks 1 and 2 mean the level below. Rule used:

- B2 First scale: average up to 2.0 = high B1; 2.3 to 3.2 = low B2; 3.3 to 4.0 = solid B2; 4.1 to 4.7 = high B2; 4.8 or more = low C1.
- C1 Advanced scale: average up to 2.3 = high B2; 2.4 to 3.2 = low C1; 3.3 to 4.2 = solid C1; 4.3 or more = high C1.
- A band counts as "right" if it is within one step of that centre. A "step" is one place on the list low B1, solid B1, high B1, low B2, ... high C1.

## 2. Band comparison

Marks are Content / Communicative Achievement / Organisation / Language.

| Essay (source) | Examiner marks | Converted centre | App band | Steps off | In window? |
|---|---|---|---|---|---|
| C1-1 journalists (C1 guide, sample 1) | 5 / 3 / 4 / 4 | solid C1 | solid B2 | -3 | no |
| C1-2 journalists (C1 guide, sample 2) | 5 / 3 / 3 / 4 | solid C1 | solid B2 | -3 | no |
| C1-3 journalists (C1 guide, sample 3) | 5 / 2 / 2 / 2 | high B2 | solid B1 | -4 | no |
| B2-1 languages (Schools guide, sample 1) | 5 / 5 / 4 / 4 | high B2 | high B1 | -3 | no |
| B2-2 languages (Schools guide, sample 2) | 3 / 4 / 3 / 4 | solid B2 | solid B1 | -3 | no |
| B2-3 fashion (Handbook, paper, candidate A) | 5 / 2 / 2 / 2 | high B1 | solid B1 | -1 | yes |
| B2-4 fashion (Handbook, paper, candidate B) | 5 / 3 / 4 / 3 | solid B2 | solid B1 | -3 | no |
| B2-5 fashion (Handbook, paper, candidate C) | 5 / 5 / 5 / 5 | low C1 | high B1 | -4 | no |

What this says:

- Seven of eight are 3 or 4 steps low (average -3.0). Even with the most careful reading of the marks (the lowest band that still fits "pass"), seven of eight are at least 2 steps low.
- The ranking is right: inside each level the app's order never contradicts the examiners' order (ties aside). Weakest to strongest at B2 by examiner average: B2-3, B2-4, B2-2, B2-1, B2-5; the app gives solid B1 to the first three and high B1 to the last two. At C1: C1-3, then C1-2 and C1-1; the app gives solid B1, then solid B2 twice. So the check separates good from weak writing; it is the labels that are about one level too low, and the range is squeezed.
- It does recognise clear B1 writing (B2-3 is in the window).
- Putting paragraph breaks back (C1-1 from the guide's own paragraphed copy; B2-3 and B2-5 where I had to guess the breaks) changed no band. The low labels are not a layout accident.
- Why, in the AI's own words (saved results): for B2-5 it says "the same kind of mistake twice keeps you below B2"; for B2-4 "the same mistakes come back"; for C1-1 "spelling and article errors appear often", and that the writer never explains which role is more important (the examiner gave Content 5). That is the accuracy line from the curriculum, copied into the level check prompt, plus the whole ladder used as the definition of the level.
- Limits: 8 essays, one run each (earlier notes in CLAUDE.md saw bands move one step between runs, so treat +/-1 as noise). I typed the essays from PDF text, and removed crossed-out words where the layout showed them. Placement was not tested with official data (Cambridge has no paragraph samples); it shares the same accuracy line, and CLAUDE.md already records that earlier B2 samples came back "high B1".
- Not tested: whether changing the accuracy line alone fixes the labels. I used my one re-run on the paragraph question. A second experiment (the same 8 files with a changed prompt, about $0.40) should come before the change is adopted.

## 3. The accuracy lines (question D1 and D2)

### 3.1 Evidence from the official sources

- Cambridge C1 scale, Language: mark 3 (the C1 pass) says occasional errors may be present but do not impede communication. Mark 5 says errors are only slips or in less common words and structures.
- Cambridge defines the difference itself (C1 guide, Language): an error is a repeated mistake; a slip is an occasional mistake in something the writer has learned. Slips are compatible with the top marks.
- Real C1 marks: sample 1 (slips with articles, spelling such as "twentyeth", punctuation) got Language 4. Sample 2 ("singular opinion", "adept") got Language 4. Sample 7 (minimal slips with articles, one spelling slip) got Language 4. All three are above the pass mark.
- CEFR C1 grammatical accuracy: errors are rare and difficult to spot (cefrlevels mirror, [U] for the exact wording). CEFR B2: good control, occasional slips or non-systematic errors, no mistakes that lead to misunderstanding (mirror and LanguageCert).
- Cambridge B2 scale, Language: mark 3 is "errors do not impede communication" with a good degree of control. The B2 handbook gives Language 3 to an essay with "repeated errors with prepositions and third person verbs".
- Both Cambridge guides tell examiners to give credit when learners try complex language, even if they make mistakes, and note that three of the four subscales are not about accuracy.

### 3.2 Evidence from your own data

I read a copy of the local database (66 tries, up to 18 Oct; your profile has 62). Of your 42 tries that did not pass:

- 36 (86%) had the accuracy line as one of the "not yet" verdicts.
- 19 (45%) were blocked by the accuracy line alone (every skill item met, on topic, no small thing).
- In 16 of those 19 the saved reason names one single slip: "wide spread" written as two words, "reducesl", one wrong preposition after "leaving", a missing article before "decrease", one verb ending that does not match its subject, "an affordable housing". (The other 3 clean cases named two or three slips.)

So the accuracy line, not the skill itself, is the main thing that says "not yet". Under the proposed line below, those 16 tries would likely have passed (to be tested), with the slip still shown as "Good to fix" and saved to the ledger. This is only your local copy up to 18 Oct and only one-sentence and two-to-three sentence skills (stage 1 and 2); I have no data for paragraphs or essays.

### 3.3 Verdict

- C1 accuracy line: too strict. "A basic error such as subject-verb agreement or a missing article means not yet" fails things that Cambridge marks above the C1 pass (article slips got mark 4 on Language). It is also stricter than "rare and difficult to spot" because it names the kind of error instead of counting. The part that is right: an error that blocks meaning, and the same error coming back (that is a pattern, and the ledger already tracks patterns).
- B2 accuracy line: also stricter than the exam. "The same basic error twice means not yet" fails essays that Cambridge marks as a B2 pass (the handbook's candidate B) or as top marks (candidate C: its errors "mainly occur when more ambitious language is attempted"). It is defensible only against the CEFR word "non-systematic". The part that is right: a text where the same basic error is the usual pattern, and meaning that is unclear.
- Both lines also punish ambition: learners who try a participle clause or an inversion risk a block on a slip outside the skill. Cambridge does the opposite.

### 3.4 Proposed text (the AI reads these, so they may use grammar words)

C1, `accuracy`:

- from: "Consistently good grammatical control. An occasional small slip is fine if a fluent reader would barely notice it. Any error that blocks meaning, or a basic error such as subject-verb agreement or a missing article, means not yet."
- to: "Consistently good grammatical control: errors are rare and none makes a fluent reader stop or reread. Isolated slips are fine when the writer clearly knows the rule (a missing article, a preposition, a spelling, a verb ending): allow one in a single sentence, two in a paragraph, three in an essay. Not yet when an error blocks or confuses the meaning, when the same kind of mistake appears twice in the text, or when there are more slips than that. A mistake inside the exact structure the skill asks for belongs to that skill's own language item, not here."

B2, `accuracy`:

- from: "Good control of grammar: a reader never has to guess what is meant. One or two small slips (an article, a preposition, a spelling) are fine if they are not repeated. An error that makes the meaning unclear, or the same basic error twice (for example subject-verb agreement, a wrong verb tense or a missing verb), means not yet."
- to: "Good control of grammar: a reader never has to guess what is meant. Small slips are fine (an article, a preposition, a spelling, a verb ending), even if one kind comes back once. Not yet when an error makes the meaning unclear, or when the same basic error (for example subject-verb agreement or a wrong verb tense) is the usual pattern: three times or more in a paragraph or essay, or twice in a single sentence."

Trade-off for the manager: the new lines are still strict (repeated errors and unclear meaning still block), and nothing is hidden: slips still appear under "Good to fix" and go to the ledger. If you want to keep stage 1 strict, keep "no slip outside the target" for stage 1 only.

### 3.5 The level check prompt (not a curriculum file, but it decides the bands)

Where the problem sits: `level-prompt.js` puts the curriculum accuracy line and the whole ladder into the definition of the level, so the AI asks "does this essay have every C1 feature, with no basic error?". Cambridge asks "is it an adequate example of the level?". Proposed change (text to add inside `levelInstructions`, after the hard rules):

- "4. Judge as a Cambridge examiner would. An error that does not stop the reader from understanding the meaning lowers the band by at most one step (low, solid, high) and never moves the essay to the level below on its own. Repeated small errors in a text with a good range of vocabulary, complex grammar and clear organisation still sit at the level."
- Add a short anchor block, written in the app's own words from the Cambridge scales: B2 pass = clear structure, everyday vocabulary with some less common words, simple and some complex grammar with a good degree of control, errors do not impede; B2 strong = less common words used appropriately, complex forms used flexibly, only occasional errors; B1 = simple grammar only, errors noticeable, meaning still clear; C1 pass = effective use of the genre, a variety of linking devices and patterns, less common vocabulary used appropriately, complex grammar with control and flexibility, occasional errors that do not impede; C1 strong = precise vocabulary, full control, errors only as slips; below C1 (B2) = everyday vocabulary with occasional less common words, some complex grammar.
- In `levelDescription()`, stop sending the task `accuracy` line as the level's rule; send the anchor block instead.
- Do not require a stated thesis in the introduction or an explicit "which is more important" for the band (the examiners gave Content 5 without them). Those stay skill items.

Then re-run the same kind of test with essays written by Claude to the anchors (never Cambridge's texts), and keep `test-levels/` expectations that match.

## 4. Criteria table (method A)

Verdicts: match, gap, too strict, too loose. [U] = CEFR row from my own knowledge, not read.

| Official criterion | Where in the ladder | B2 | C1 |
|---|---|---|---|
| Content: all parts of the task answered, reader fully informed (Cambridge) | "on topic" verdict on every task; intro and conclusion items; tasks that list their parts | match (no skill trains answering every part of a multi-part prompt) | same |
| Communicative Achievement: genre conventions, register, holding the reader's attention; C1 adds complex ideas and all communicative purposes (Cambridge); sociolinguistic appropriateness [U] | one formal-register skill (4 items of 65 / 66); tasks rarely name a reader | gap: one register only, no reader or purpose; the skill is a little too strict on emotional words | gap: same, and no skill for abstract or complex ideas; formal-register list bans "a lot of" and "get" which a neutral essay may use |
| Organisation: B2 variety of linking words and cohesive devices; C1 cohesive devices and organisational patterns (Cambridge); CEFR coherence and cohesion | b2-add-contrast, b2-refer-back, b2-essay-body; c1-summary-nouns, c1-contrast-linkers, c1-emphasis, c1-essay-paragraphing | match | match; stage 2 skills copy B2 |
| Language: vocabulary range, B2 = everyday words with some less common ones; C1 = less common words used appropriately; C2 = precisely (Cambridge); CEFR vocabulary range and control | only stage 1 (b2-word-partners, c1-collocation) plus the Word bank and Learn lists | gap: range never checked after stage 1; core list thin | gap: same; lists are large but the ladder never asks for range |
| Language: grammar range, B2 = simple and some complex forms; C1 = complex forms with control and flexibility | stage 1 skills (relative clause, if, passive; noun phrase, participle, emphasis) | match (if-result is B1 grammar) | match, but only in one-sentence drills; flexibility in a long text is unchecked |
| Language: accuracy, "errors do not impede communication" at B2 and C1 pass; slips only at the top (Cambridge); CEFR C1 rare errors | accuracy line on every task | too strict | too strict |
| CEFR Overall written production / Reports and essays (B2 develops an argument systematically; C1 well-structured expositions of complex subjects) | stages 3 to 5 | match | match |
| CEFR thematic development [U] (B2 expand and support points with detail and examples; C1 develop sub-themes and round off) | b2-main-idea, b2-example, b2-argue-opinion; c1-controlling-idea, c1-developed-argument, essay skills | match | match; paragraphs are not asked to round off before stage 5 |
| CEFR propositional precision [U] (C1 qualify statements by degree of certainty) | b2 "say exactly" items; c1-hedging | match | match, bar slightly low |
| CEFR orthographic control [U] (spelling, punctuation, paragraphing) | accuracy line; linker punctuation; essay paragraphing | partial: no punctuation teaching beyond linkers | same |
| Genres: report, proposal, review, letter, article | none | information only | information only |

## 5. Level C1

### 5.1 What matches

- Stage 5 essay skills, counterargument, weigh-and-judge, developed argument and problem-solution (with evaluation) match what both Cambridge C1 and the CEFR ask. Emphasis and inversion, participle clauses and noun phrases are real C1 grammar; the examiner comments cite "inversion for emphasis".
- Word limits are sensible: C1 Advanced essays are 220 to 260 words; the app's stage 5 is 220 to 300, stage 4 is 150 to 220. The placement paragraph (150 to 220) and the 8 level-check questions are fine.
- The honest rule (no invented studies) is good practice and nothing in the official texts argues against it.

### 5.2 Gaps

1. Accuracy line too strict (section 3).
2. Level check labels one level too low (section 3.5).
3. Stages 3 to 5: 30 of 36 checklist items are about ideas and only 6 about language. From stage 3 on, the only language gate is the accuracy line. Vocabulary range and flexible grammar are never checked in a long text, although Cambridge makes Language a quarter of the mark.
4. Eight skills copy a B2 skill (see 5.4).
5. No skill or task names a reader or purpose; no skill for abstract ideas or figurative language ("an evil instrument of manipulation" is praised in sample 1; the ladder never teaches it).
6. Punctuation is only taught inside linker and participle skills; the examiners call it out ("more attention to punctuation would improve the effect").

### 5.3 Changes

Must fix

- C1-M1: `accuracy` (text in 3.4). Sources: Cambridge C1 scale and C1 guide Language section, samples 1, 2, 7; CEFR C1 grammatical accuracy (mirror).
- C1-M2: level check and placement prompt in `level-prompt.js` (3.5). Sources: the 8-essay comparison in section 2 and the Cambridge scale sheet.

Should fix

- C1-S1, `c1-summary-nouns`, `checklist`: add a fourth item.
  - from: 3 items (Link back with this + a noun / Pick a noun that fits the idea / Move the idea forward).
  - to: add `{ "name": "Refer back in two ways", "kind": "language", "text": "Across the sentences, at least two different ways of referring back are used (for example this/such + noun, 'which', 'the latter', 'doing so', a pronoun for a person or group). Only 'this + noun' every time is not_yet." }`
  - why: b2-refer-back already asks for this + noun with the same bar. Cambridge C1 lists pronouns, substitution and relative clauses as the cohesive devices.
- C1-S2, `c1-cause-chain`, `checklist`: add an idea item.
  - to: add `{ "name": "Say how strong the cause is", "kind": "idea", "text": "At least one step says how strong or how certain the cause is (for example 'largely due to', 'may lead to', 'partly because'). Every step stated as certain, with no sign of degree or likelihood, is not_yet. Questions for this item ask how sure the learner is that this step always follows, and what else could play a part. Never ask for a number, a date or a real name." }`
  - why: it is the same bar as b2-cause-result; CEFR C1 propositional precision [U] is about degrees of certainty.
- C1-S3, `c1-contrast-linkers`, checklist item 2 `text`:
  - from: "The contrast is marked with a sentence linker (However, Nevertheless, That said, Even so, In contrast ...) that fits the meaning."
  - to: "The linker fits the exact kind of contrast: In contrast / On the other hand for two opposite things, However for a simple turn, and Nevertheless / That said / Even so only when the second idea limits a point that is still true. The same linker every time, or a limiting linker for a plain opposite, is not_yet."
- C1-S4, `c1-controlling-idea`, `checklist`: add an idea item.
  - to: add `{ "name": "Round it off", "kind": "idea", "text": "The last sentence rounds off the paragraph: it says what the details add up to or why the point matters, in new words. A last sentence that repeats the first one, or a paragraph that simply stops after the last detail, is not_yet." }`
  - why: CEFR C1 thematic development [U] includes rounding off; the model text already does it ("In this way, pets offer more than company ...").
- C1-S5, `c1-hedging`, checklist item 2 `text`:
  - from: "The claim is softened with at least one hedge (a modal like may/could, 'tend to', 'arguably', 'to some extent', 'in many cases')."
  - to: "The claim is softened in a way that fits what the writer can show: at least one hedge that also names a degree or scope ('in many cases', 'to some extent', 'a significant minority', 'it is likely that'), not only a bare 'may' or 'could'."
  - why: CEFR C1 asks for statements qualified precisely by degree; one 'may' is already B2.
- C1-S6, `c1-developed-argument`, `checklist`: add a language item for vocabulary range.
  - to: add `{ "name": "Precise words", "kind": "language", "text": "The paragraph uses at least three precise or less common words or phrases correctly and naturally (for example 'undermine', 'a compelling case', 'a growing body of evidence') instead of general words (good, bad, big, thing, a lot). An occasional word that is ambitious but not quite right is fine; a pattern of general words, or a less common word that is wrong in its context, is not_yet." }`
  - why: Cambridge C1 Language asks for less common lexis used appropriately; the examiners accept occasional misfits "resulting from ambition" at mark 4.
- C1-S7, reader and purpose in tasks (stage 4 and 5), field `task`:
  - c1-developed-argument from "Write one paragraph (150-220 words) arguing for or against this: {topic}." to "Write one paragraph (150-220 words) for your tutor, arguing for or against this: {topic}."
  - the three essay skills: from "Write a short essay (220-300 words): {topic} Focus on ..." to "Write a short essay (220-300 words) for your tutor: {topic} Focus on ..."
  - why: Communicative Achievement is a quarter of the Cambridge mark and always names a reader.
- C1-S8, `c1-formal-register`, checklist item 1 `text`:
  - from: "No contractions, slang or chatty words (kids, stuff, a lot of, get, pretty, really)."
  - to: "No contractions, slang or chatty words (kids, stuff, pretty, really, gonna). Neutral words such as 'a lot of' or 'get' in a normal phrase are acceptable in an essay; a more formal choice (a great deal of, obtain) is better but not required."
  - why: Cambridge asks for a neutral or formal register in essays; C1 sample 1 (Language mark 4) uses "plenty of".
- C1-S9, `vocab/C1.json`: the core list is the thinnest in the groups that match the Organisation criterion: emphasis 4, reference 5, examples 4, solution 5 (the average is 6.5). Grow each to at least 8 and add two groups: reporting and stance verbs/adverbs (argue, maintain, contend; arguably, undeniably, admittedly) and idiomatic or figurative phrases (a double-edged sword, to pave the way for). Claude writes the content.

Nice to have

- C1-N1, `c1-concession` (same bar as the B2 "Although" skills): require a fairly stated concession with a reason plus a second form (Admittedly ... but, Granted, ... ; while it is true that ...). 
- C1-N2, `c1-essay-introduction`, checklist item 1 ("Open with specific context ... not a general statement"): it is a taste rule, not an official criterion (sample 1 opens with a broad claim ("It is clear for everyone ...") and got Organisation 4). Keep as advice, but do not use it in the band.
- C1-N3, a new skill about complex ideas (define a term, draw a distinction, move from a case to a general principle), and one on punctuation in long sentences.
- C1-N4, `stages[4].words` from [220, 300] to [220, 280]: closer to the C1 Advanced 220 to 260; small gain.
- C1-N5, check a sample of the 285 Learn upgrades for exactness. Pairs such as think / contend or say / assert are not always the same meaning; Cambridge marks "less appropriate usage resulting from ambition" down. I did not audit the whole list.

### 5.4 Skill by skill

Twin = the B2 skill with almost the same bar.

| Skill | Fits C1? | Bar compared with the official bar | Verdict |
|---|---|---|---|
| c1-noun-phrase | yes | complex grammar for formal writing | fine |
| c1-hedging | yes | one "may" passes; official wants precise degrees | S5 |
| c1-concession | partly | "Although X, Y" is B2 | N1 |
| c1-participle | yes | complex grammar | fine |
| c1-collocation | yes | bans good/big/very: stricter than examiners, fine as a drill | fine |
| c1-emphasis | yes | cited in C1 examiner comments | fine |
| c1-summary-nouns | twin b2-refer-back | same bar | S1 |
| c1-cause-chain | twin b2-cause-result | same bar | S2 |
| c1-example-comment | yes (the "why" is the C1 step) | good | fine |
| c1-contrast-linkers | twin b2-add-contrast | same bar, longer list | S3 |
| c1-controlling-idea | twin b2-main-idea | same bar; no round-off | S4 |
| c1-counterargument | yes | good | fine |
| c1-problem-solution | yes | evaluation is a C1 step | fine |
| c1-developed-argument | yes | good; no range item | S6 |
| c1-formal-register | twin b2-formal-style | stricter than examiners | S8 |
| c1-weigh-and-judge | yes | good | fine |
| c1-essay-introduction | yes | fine; opening rule is taste | N2 |
| c1-essay-paragraphing | yes | good | fine |
| c1-essay-conclusion | yes | good | fine |

Fine as they are: c1-noun-phrase, c1-participle, c1-emphasis, c1-collocation, c1-example-comment, c1-counterargument, c1-problem-solution, c1-weigh-and-judge, c1-essay-paragraphing, c1-essay-conclusion (and the "fine" ones above).

## 6. Level B2

### 6.1 What matches

- The ladder follows the B2 First pattern well: opinion with reasons, advantages and disadvantages (an exact match for the CEFR B2 essay descriptor), problem and solution, the other view answered, a four-paragraph essay (introduction, two body paragraphs, conclusion).
- Linking words and reference words are taught directly, which is what the B2 Organisation descriptor asks for.
- Word limits are sensible: B2 First essays are 140 to 190 words; the app's stage 4 is 110 to 170 and stage 5 is 160 to 230. Of the five official B2 essays I used, B2-3 (134 words) is under the minimum and B2-5 (246 words) is over the maximum; the check only adds a quiet note.
- The B2 level check questions and placement topics are fine.

### 6.2 Gaps

1. Accuracy line too strict (section 3).
2. Level check labels one level too low (section 3.5).
3. Same as C1: from stage 3 on, 27 of the 35 checklist items are about ideas and only 8 about language; vocabulary range is never checked after stage 1.
4. The core word list (60 phrases, exactly 6 per group) is thin and about a third of it looks like B1 words (however, for example, finally, in conclusion, because of, to sum up). This is my judgement; I did not check it against a word list.
5. No reader or purpose in tasks; one register only.

### 6.3 Changes

Must fix

- B2-M1: `accuracy` (text in 3.4). Sources: Cambridge B2 scale, B2 handbook candidates B and C, B2-4 and B2-5 in section 2.
- B2-M2: the same level check and placement prompt change as C1-M2 (3.5). One change, shared.

Should fix

- B2-S1, `b2-argue-opinion`, `checklist`: add a language item for vocabulary range.
  - to: add `{ "name": "Some less common words", "kind": "language", "text": "The paragraph uses everyday words correctly and at least two words or phrases beyond the most basic ones (for example 'essential', 'a growing number of', 'as a result'). The same word is not repeated for the same idea when another word would do. Repeating one word (such as 'good' or 'important') four times or more, or only the most basic vocabulary throughout, is not_yet." }`
  - why: the Cambridge scale separates B1 (overuses certain words) from B2 (some less common words appropriately); the CEFR B2 range descriptor asks to vary the wording.
- B2-S2, reader and purpose in tasks, field `task`:
  - b2-argue-opinion from "Write one paragraph (110-170 words) about {topic}. Say whether you are for or against it, give two different reasons and one example." to the same text plus " Write it for your teacher."
  - b2-other-view: add " Write it for a school magazine." The essay skills: add "for your teacher".
- B2-S3, `vocab/B2.json`: grow every group from 6 to 8 or more, replace obvious B1 items with B2 ones, and add the missing linkers: even though, while, in spite of, nevertheless, consequently, therefore, so that, as long as, provided that (the Cambridge B2 Organisation mark rewards a variety of linking words). Claude writes the content.
- B2-S4, `b2-essay-intro` (no text change, a rule for the band check): the item "The introduction states the writer's view" is stricter than the exam (Schools sample 1 has no view in the opening and still got Organisation 4). It is fine as a skill item, but the band check must not count it as a missing B2 feature (covered by 3.5).

Nice to have

- B2-N1, `b2-if-result`, `usefulLanguage` and item 3: the target (if + present / will, if + past / would) is B1 grammar; add `unless`, `provided that` and the third conditional ("If the council had ..., more people would have ...") as accepted forms. Based on my own knowledge of the Cambridge English Grammar Profile, not on the fetched sources.
- B2-N2, `b2-formal-style`, item 3: the banned emotional words ('amazing', 'wonderful') are fine for a letter to a council, but Schools sample 1 gets Communicative Achievement 5 for an essay that says "an amazing thing". Keep the skill, but say in its `tip` that essays may use mild evaluative words.
- B2-N3, `b2-opinion-reason`, item 3: "I think" as the opener is not_yet. The Schools sample 1 (mark 5 for Communicative Achievement) opens its last paragraph with "I think" (and says "an amazing thing"). It is a good drill to widen openers, so leave it, but never use it in the band.
- B2-N4, `stages[4].words` and `levelCheck.words` from [160, 230] to [140, 220], to match the exam (140 to 190) and avoid a "too short" note on exam-length essays.
- B2-N5, a Content habit: B2 First essays must address two given notes and one idea of the writer's own. A skill or task variant "answer every point and add one idea of your own" would help exam use; not needed for general writing.

### 6.4 Skill by skill

| Skill | Fits B2? | Bar compared with the official bar | Verdict |
|---|---|---|---|
| b2-joined-ideas | yes (entry rung, B1+) | good | fine |
| b2-relative-clause | yes | commas rule is B2 | fine |
| b2-opinion-reason | yes | "I think" rule is stricter than examiners | N3 |
| b2-if-result | partly | grammar target is B1, idea items B2 | N1 |
| b2-passive | yes | good | fine |
| b2-word-partners | yes | good | fine |
| b2-add-contrast | yes | good | fine |
| b2-example | yes | good | fine |
| b2-cause-result | yes | good | fine |
| b2-refer-back | yes | good | fine |
| b2-main-idea | yes | good | fine |
| b2-pros-cons | yes | exact match for the CEFR B2 essay descriptor | fine |
| b2-problem-solution | yes | good | fine |
| b2-argue-opinion | yes | good; no range item | S1 |
| b2-other-view | yes | good | fine |
| b2-formal-style | yes | slightly strict on emotional words | N2 |
| b2-essay-intro | yes | thesis in the introduction is stricter than the exam | S4 |
| b2-essay-body | yes | good | fine |
| b2-essay-conclusion | yes | good | fine |

## 7. The other questions

### D3. Is vocabulary range thin?

- In the ladder: yes in both. Only 4 of 66 (C1) and 4 of 65 (B2) checklist items are about words, three of them in stage 1 and one banned-word list in stage 4. No item from stage 2 on asks for range. Cambridge Language is one of four marks and covers vocabulary and grammar together.
- In the lists: C1 is large (65 core phrases, 570 topic phrases, 285 Learn upgrades) and the topic phrases are real C1 collocations. The C1 core list is thin in four groups and has no stance or reporting verbs and no idioms (CEFR C1 vocabulary range talks about idiomatic expressions). B2 is thinner: 60 core phrases (6 per group), 570 topic phrases, 158 upgrades, and many B1 words.
- The risk to watch is the opposite one: the Learn upgrades turn plain words into formal ones. The examiners mark "less appropriate usage resulting from ambition" down, so appropriate use matters more than a long list.

### D4. Is Communicative Achievement (reader, purpose, register) missing?

Mostly yes. It is one of four Cambridge marks. The ladder has one register skill per level (4 items) and no task names a reader. Examiner comments reward things the ladder does not teach: an engaging tone with direct address in a review, headings in a report, "the conventions of the task". If a learner used the style that earned Communicative Achievement 4 for a C1 review ("Did you know that ...", "if you are not a fan of ..."), the formal-register skill would call it not yet. That is right for an essay, but the ladder never teaches when the other style is the right one. The cheap fix is S7 / S8 (C1) and S2 (B2). The bigger fix is a later skill "Match the style to the reader".

### D5. Exam genres (information only)

Cambridge Part 2 tasks are letters or emails, reports and reviews (also proposals at C1, articles at B2, and stories in the Schools version). The marked scripts show what is added by a genre: headings and a neutral tone for a report, a recommendation for a review, an opening and a closing for an email. The app teaches the essay and the paragraph only. Nothing needs to change for the stated goal; if exam genres come later, start with email (B2) and report (C1), where Communicative Achievement depends on conventions.

## 8. Examiner comparison (method C)

For each essay: what the examiners praised, what they criticised, whether the ladder teaches it, and what the app said.

| Essay | Examiner praised | Examiner criticised | Does the ladder teach it? | App said |
|---|---|---|---|---|
| C1-1 | clear development from introduction to conclusion; objective tone; linking devices used flexibly; inversion for emphasis; less common words and figurative phrases | punctuation; article slips; spelling | tone, linking, emphasis, essay shape: yes. Figurative language: no. Punctuation: only in linkers. | solid B2; no reasoned choice between the two roles; articles and spelling |
| C1-2 | concession used to support the argument; precise less common words; complex grammar; essay conventions | occasional slips ("singular opinion", "adept") | concession: yes (c1-concession, counterargument). Range: partly. | solid B2; no clear answer on "more important"; "Though," as a sentence start; word-choice slips |
| C1-3 | logical structure and linking; collocations; vocabulary range | errors with tenses, punctuation, spelling; complex ideas lost to slips | structure and linking: yes. Uncountable nouns ("informations"): ledger tag only. | solid B1; basic errors and sentences that break down (two steps under even a careful reading) |
| B2-1 | essay conventions that hold attention; complex ideas; "stems from", "revolves around"; flexible grammar | only spelling | word partners: yes. Complex ideas: no. | high B1; no view in the opening; short ideas with no examples; a comma splice |
| B2-2 | conventions; lexis ("an amazing region", "comprehension"); good control of simple and some complex grammar | some irrelevance (personal story instead of the notes); small errors | Content: only through "on topic" | solid B1; no clear answer to the question; one long body paragraph; some errors |
| B2-3 | relevant content; essay phrases; clear structure | ideas not clear in the conclusion; limited cohesion and repeated key phrases; verb agreement; passive and modal attempts | reference words, agreement (ledger), passive: yes | solid B1; repeated verb mistake; the view at the end has no reasons (in window) |
| B2-4 | all three points; paragraphs; referencing, substitution and paraphrasing; linking words | repeated errors with prepositions and third-person verbs (Language still 3) | linking and reference: yes | solid B1; "the same mistake comes back" |
| B2-5 | balanced argument; consistent register; complex ideas; ellipsis and substitution; less common words | errors "when more ambitious language is attempted" | balance: partly (b2-other-view). Less common words: lists only. | high B1; missing words in verbs "twice" keeps it below B2 |

I also read the three digital-sample essays of the B2 handbook (marks 4/3/3/3, 3/3/3/3, 5/5/4/5) and the Part 2 scripts (story, email, article, report, review). I did not run them: the digital sample's question text is not in the PDF, and the genres do not fit an essay check.

## 9. Suggested order of work

1. C1-M2 / B2-M2: change the level check prompt, then re-run the same 8 kinds of essay (written by Claude to the anchors, never Cambridge text; about $0.40). Success = most bands inside the window.
2. C1-M1 and B2-M1: new accuracy lines, then `npm run test-tasks` (the accuracy-only cases such as `concession-1-spelling` are the ones to watch). Check that good answers still pass and weak answers still fail.
3. S-items that add checklist items (C1-S1, S2, S4, S6; B2-S1): each is a curriculum edit plus `npm run test-tasks`.
4. Word lists (C1-S9, B2-S3), task wording (C1-S7, B2-S2), then the nice-to-haves.

## 10. Sources

- Cambridge English, Assessing writing for Cambridge English Qualifications: a guide for teachers, B2 First for Schools (cambridgeenglish.org, 2020 print).
- Cambridge English, same guide for C1 Advanced (cambridgeenglish.org/Images/600976-teacher-guide-for-writing-c1-advanced.pdf, 2024 print).
- Cambridge English, B2 First handbook for teachers (cambridgeenglish.org/Images/167791-b2-first-handbook.pdf), writing section.
- Cambridge English, Writing assessment scales sheet, B2 First (cambridgeenglish.org/images/167922-cambridge-english-first-fce-writing-assessment-scales.pdf).
- CEFR Companion Volume 2020: not reachable (rm.coe.int and coe.int blocked). Secondary: cefrlevels.com descriptors (no stated source); LanguageCert B2 writing guide (languagecert.hu); web search snippets.
- Local data: a read-only copy of `data/betterwrite.db` (task tries up to 18 Oct) for the accuracy numbers. The copy was made in the scratchpad.
