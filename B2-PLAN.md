# B2 level plan (2026-10-22)

**Status: built on 2026-10-22.** The level switch, the four B2 files, the tests and the real-AI checks are done; see "Current state" in `CLAUDE.md` and "Levels (C1 and B2)" in `ARCHITECTURE.md`.

The app gets a second level: **B2**, for a learner going from B1 to B2. It works exactly like the C1
coach (same pages, same golden rules, same progress rules), with its own skill ladder, words and
checks. Claude (the manager session) wrote this plan; helper sessions build it.

This changes the spec: CLAUDE.md said "Only `curriculum/C1.json` exists" and listed "curriculum
files for other levels" as not in the MVP. The owner asked for B2 on 2026-10-22.

## Product decisions

1. **Who gets B2.** The level comes from the profile's target level (Setup or Settings). Target B2
   gets the B2 ladder. A target with no file of its own gets the nearest level that has one:
   B1 gets B2, C2 gets C1. No profile yet gets C1. My own profile (AYB, target C1) does not change.
2. **Everything says the level.** A B2 learner sees "Meets B2", "B2 version", "Show me a B2
   version", "B2 ladder", "B2 level check", "Core B2 phrases", "Which B2 word ...". The AI judges
   against B2 and writes the reformulation at B2 ("rewritten at B2"). A C1 learner sees exactly
   what they see today.
3. **Explanations follow the reader level** (already built, `reader-level.js`): target B2 means
   explanations in B1 words.
4. **Progress is per level.** Task tries on skills of another level are ignored on every page (the
   skill ids differ: every B2 id starts with `b2-`). Switching B2 -> C1 -> B2 keeps both ladders.
   The ledger, word bank, Learn answers and cost log are shared by the profile.
5. **Think first and Fix it together (the coach chat) are spread stage by stage (COACH-SPREAD, from
   2026-10-23).** When this plan was made they were only on the two C1 pilot skills and B2 had none. Now
   stage 2 of B2 has them (`b2-add-contrast`, `b2-example`, `b2-cause-result`, `b2-refer-back`: the coach;
   Think first on the first three); a B2 skill outside the coach skills still uses the normal feedback
   (What to fix, hints, Ask yourself) and has no `think`, `model.thinking`, `examples` or `exampleShape`
   fields. See ARCHITECTURE.md, "Think first and Fix it together on every skill".
6. **Shared, not per level:** grammar fixes (`lessons.json`, pattern tags), the band list, the
   ledger rules.

## The B2 files (Claude content, written by helper sessions)

| File | What | Rules |
|---|---|---|
| `curriculum/B2.json` | the B2 ladder: 19 skills, placement, level check | the skeleton below, exactly |
| `vocab/B2.json` | core B2 phrases: 10 groups, 60 phrases | groups below |
| `vocab/topics-B2.json` | 6 words for each of the 95 B2 task topics (570) | below |
| `vocab/upgrades-B2.json` | Learn words: weak word -> B2 word, at least 150 (aim 180) | below |

Every id in a B2 file starts with `b2-` (skills, word groups, phrases, Learn words), so nothing can
clash with a C1 id in the database. Checklist item ids are local to their skill and keep plain ids.

### Stages and word limits

| Stage | Name | Shape | Words | Model text at most |
|---|---|---|---|---|
| 1 | Sentence | one sentence | 8-40 | 25 |
| 2 | Linked sentences | 2-3 sentences | 20-70 | 40 |
| 3 | Short paragraph | one short paragraph | 60-110 | 80 |
| 4 | Full paragraph | one full paragraph | 110-170 | 130 |
| 5 | Short essay | a short essay (4 paragraphs) | 140-220 | 200 |

Placement: one paragraph, 110-170 words. Level check: one essay, 140-220 words.

### Accuracy line (judged on every task)

"Good control of grammar: a reader never has to guess what is meant. Small slips (an article, a
preposition, a spelling, a verb ending) are fine: at most one in a one-sentence task, three in 2-3
sentences or a paragraph, four in an essay, and one kind may come back once. Not yet when an error
makes the meaning unclear, when the same basic error (for example subject-verb agreement or a wrong
verb tense) appears three times or more, or when there are more slips than that. A mistake inside
the exact structure the skill asks for is judged by that skill's own language item, not here."
(Changed 2026-10-22 after the check against the Cambridge scales: SKILLS-CHECK.md.)

### The ladder (skeleton: ids, titles, can-dos, checklist items, topics, patterns are fixed)

The curriculum session keeps every value of the skeleton as it is (it may only fix a typo it
reports), and writes the rest of each skill: `tip`, `whenToUse`, `usefulLanguage`, each checklist
item's `text`, `model` (`topic`, `text`, `highlight`) and `task` (with `{topic}`).

```json
{
  "level": "B2",
  "stages": [
    { "stage": 1, "name": "Sentence", "words": [8, 40], "shape": "one sentence" },
    { "stage": 2, "name": "Linked sentences", "words": [20, 70], "shape": "2-3 sentences" },
    { "stage": 3, "name": "Short paragraph", "words": [60, 110], "shape": "one short paragraph" },
    { "stage": 4, "name": "Full paragraph", "words": [110, 170], "shape": "one full paragraph" },
    { "stage": 5, "name": "Short essay", "words": [140, 220], "shape": "a short essay (4 paragraphs)" }
  ],
  "placement": {
    "words": [110, 170],
    "topics": [
      "Should everyone learn to swim at school?",
      "How has the internet changed the way people spend their free time?",
      "Is it better to have a job you love or a job that pays well?"
    ]
  },
  "levelCheck": {
    "words": [140, 220],
    "questions": [
      "Should mobile phones be allowed in classrooms?",
      "Is it better to have one long holiday or several short ones?",
      "Should people be paid more for working at night?",
      "Do people spend too much time shopping?",
      "Should children get pocket money?",
      "Is it better to grow up in a big family or a small one?",
      "Should restaurants show how many calories their meals have?",
      "Should children choose the subjects they study at school?"
    ]
  },
  "skills": [
    { "id": "b2-joined-ideas", "stage": 1, "title": "Join two ideas in one sentence",
      "canDo": "I can join two connected ideas in one sentence with a word like because, although, when or unless.",
      "checklist": [
        { "id": "two-ideas", "name": "Two ideas that connect", "kind": "idea", "move": "because" },
        { "id": "joiner", "name": "The right joining word", "kind": "language" },
        { "id": "complete", "name": "One complete sentence", "kind": "language" }],
      "topics": ["living in a big city", "cooking at home", "using public libraries", "taking a gap year", "shopping at local markets"],
      "patterns": ["comma_splice", "missing_subject", "word_order"] },
    { "id": "b2-relative-clause", "stage": 1, "title": "Add detail with who, which or where",
      "canDo": "I can add useful detail about a person, thing or place with who, which, that, where or whose.",
      "checklist": [
        { "id": "useful-detail", "name": "Add useful detail", "kind": "idea", "move": "so_what" },
        { "id": "right-word", "name": "The right word: who, which, where", "kind": "language" },
        { "id": "commas", "name": "Commas only for extra detail", "kind": "language" }],
      "topics": ["online banking", "a person you admire", "your favourite place in your town", "video calls", "second-hand clothes"],
      "patterns": ["relative_clause_error", "missing_article", "word_order"] },
    { "id": "b2-opinion-reason", "stage": 1, "title": "Give your opinion and a reason",
      "canDo": "I can give a clear opinion and the reason for it in one sentence, without starting with 'I think'.",
      "checklist": [
        { "id": "opinion", "name": "A clear opinion", "kind": "idea", "move": "point" },
        { "id": "reason", "name": "A real reason", "kind": "idea", "move": "because" },
        { "id": "opener", "name": "More than 'I think'", "kind": "language" }],
      "topics": ["homework for young children", "eating less meat", "working at weekends", "watching the news on TV", "owning a car"],
      "patterns": ["overused_i_think", "subject_verb_agreement", "gerund_infinitive"] },
    { "id": "b2-if-result", "stage": 1, "title": "Say what would happen if ...",
      "canDo": "I can show the result of an idea with if, using the right verb forms.",
      "checklist": [
        { "id": "follows", "name": "The result follows from the if-part", "kind": "idea", "move": "chain" },
        { "id": "exact-result", "name": "Say exactly what changes", "kind": "idea", "move": "chain" },
        { "id": "verb-forms", "name": "The right verb forms", "kind": "language" }],
      "topics": ["free public transport", "a ban on plastic bags", "a longer school day", "cheaper train tickets", "a week without your phone"],
      "patterns": ["conditional_form", "tense_error"] },
    { "id": "b2-passive", "stage": 1, "title": "Say what happens, not who does it (the passive)",
      "canDo": "I can use forms like 'is made' or 'was built' (the passive) when the person who does the action is not important.",
      "checklist": [
        { "id": "passive", "name": "A correct passive", "kind": "language" },
        { "id": "fits", "name": "The passive fits here", "kind": "language" },
        { "id": "clear", "name": "Clear and complete", "kind": "language" }],
      "topics": ["recycling in your town", "the history of your town", "a famous building in your country", "rules at work or school", "how food reaches supermarkets"],
      "patterns": ["passive_form", "subject_verb_agreement", "tense_error"] },
    { "id": "b2-word-partners", "stage": 1, "title": "Use exact words and words that go together",
      "canDo": "I can use exact words and natural word partners, like 'make a decision' or 'have an effect on', instead of very general words.",
      "checklist": [
        { "id": "exact-words", "name": "No very general words", "kind": "language" },
        { "id": "partner", "name": "A natural word partner", "kind": "language" },
        { "id": "correct", "name": "Partners used correctly", "kind": "language" }],
      "topics": ["keeping fit", "saving money", "making new friends", "climate change", "stress at work"],
      "patterns": ["collocation_error", "wrong_preposition", "discuss_about", "uncountable_noun"] },
    { "id": "b2-add-contrast", "stage": 2, "title": "Add a point or show a contrast",
      "canDo": "I can show how my sentences connect, with linking words like In addition, However and On the other hand.",
      "checklist": [
        { "id": "relationship", "name": "A real link between the ideas", "kind": "idea", "move": "other_side" },
        { "id": "linker", "name": "More than 'and' or 'but'", "kind": "language" },
        { "id": "punctuation", "name": "Full stop before However", "kind": "language" }],
      "topics": ["living with your parents as an adult", "living near an airport", "electric scooters", "working in a team", "big supermarkets"],
      "patterns": ["comma_splice", "repetitive_sentence_openers"] },
    { "id": "b2-example", "stage": 2, "title": "Support a point with an example",
      "canDo": "I can support a point with an example a reader can picture, and say what it shows.",
      "checklist": [
        { "id": "point", "name": "Make a clear point first", "kind": "idea", "move": "point" },
        { "id": "specific-example", "name": "An example a reader can picture", "kind": "idea", "move": "picture" },
        { "id": "shows", "name": "Say what it shows", "kind": "idea", "move": "so_what" }],
      "topics": ["the value of hobbies", "kindness to strangers", "learning a skill online", "the importance of sleep", "pets and health"],
      "patterns": ["missing_article", "pronoun_reference"] },
    { "id": "b2-cause-result", "stage": 2, "title": "Explain a cause and its result",
      "canDo": "I can explain why something happens and what it leads to, with words like because of, as a result and this means that.",
      "checklist": [
        { "id": "cause-result", "name": "A cause and what it leads to", "kind": "idea", "move": "chain" },
        { "id": "exact-result", "name": "Say exactly what happens", "kind": "idea", "move": "chain" },
        { "id": "linkers", "name": "The right cause and result words", "kind": "language" }],
      "topics": ["fast food", "long working hours", "very cheap clothes", "cheap flights", "noisy neighbours"],
      "patterns": ["wrong_preposition", "gerund_infinitive", "comma_splice"] },
    { "id": "b2-refer-back", "stage": 2, "title": "Refer back instead of repeating",
      "canDo": "I can point back to an idea with words like this, these, it or they, so I do not repeat the same words.",
      "checklist": [
        { "id": "refer", "name": "Point back, do not repeat", "kind": "language" },
        { "id": "clear-reference", "name": "Clear what it points to", "kind": "language" },
        { "id": "moves-on", "name": "Add something new", "kind": "idea", "move": "chain" }],
      "topics": ["a new shopping centre", "bottled water", "a popular TV series", "a local festival", "online courses"],
      "patterns": ["pronoun_reference", "repetitive_sentence_openers"] },
    { "id": "b2-main-idea", "stage": 3, "title": "Start a paragraph with its main idea",
      "canDo": "I can open a paragraph with its main idea and make every other sentence support it.",
      "checklist": [
        { "id": "topic-sentence", "name": "Open with the main idea", "kind": "idea", "move": "point" },
        { "id": "on-topic", "name": "Every sentence supports it", "kind": "idea", "move": "because" },
        { "id": "support", "name": "Explain and support it", "kind": "idea", "move": "because" }],
      "topics": ["the benefits of walking", "why friends matter", "learning to drive", "family meals", "spending time in nature"],
      "patterns": ["repetitive_sentence_openers", "pronoun_reference", "comma_splice"] },
    { "id": "b2-pros-cons", "stage": 3, "title": "Give advantages and disadvantages",
      "canDo": "I can explain an advantage and a disadvantage of something and say which matters more.",
      "checklist": [
        { "id": "advantage", "name": "An advantage with a reason", "kind": "idea", "move": "because" },
        { "id": "disadvantage", "name": "A disadvantage with a reason", "kind": "idea", "move": "because" },
        { "id": "signals", "name": "Clear signal words", "kind": "language" },
        { "id": "judgement", "name": "Say which matters more", "kind": "idea", "move": "weigh" }],
      "topics": ["studying abroad", "a part-time job while studying", "living in a small village", "working for a big company", "paying by card instead of cash"],
      "patterns": ["gerund_infinitive", "missing_article", "overused_i_think"] },
    { "id": "b2-problem-solution", "stage": 3, "title": "Explain a problem and suggest a solution",
      "canDo": "I can explain a problem and why it happens, suggest a solution, and say how it would help.",
      "checklist": [
        { "id": "problem", "name": "Name the problem clearly", "kind": "idea", "move": "point" },
        { "id": "cause", "name": "Say why it happens", "kind": "idea", "move": "because" },
        { "id": "solution", "name": "A solution that fits", "kind": "idea", "move": "chain" },
        { "id": "result", "name": "Say how it would help", "kind": "idea", "move": "chain" }],
      "topics": ["too much traffic near schools", "food waste at home", "young people who cannot find work", "plastic on beaches", "not enough doctors in small towns"],
      "patterns": ["conditional_form", "collocation_error", "missing_subject"] },
    { "id": "b2-argue-opinion", "stage": 4, "title": "Argue your opinion with two reasons",
      "canDo": "I can argue for my opinion in one paragraph with two different reasons and an example.",
      "checklist": [
        { "id": "position", "name": "State your opinion first", "kind": "idea", "move": "point" },
        { "id": "two-reasons", "name": "Two different reasons, each explained", "kind": "idea", "move": "because" },
        { "id": "example", "name": "An example for one reason", "kind": "idea", "move": "picture" },
        { "id": "order", "name": "Guide the reader", "kind": "language" },
        { "id": "close", "name": "Come back to your opinion", "kind": "idea", "move": "what_follows" }],
      "topics": ["cooking lessons at school", "free entry to museums", "a ban on smoking in parks", "school trips abroad", "a tax on sugary drinks"],
      "patterns": ["overused_i_think", "repetitive_sentence_openers", "comma_splice"] },
    { "id": "b2-other-view", "stage": 4, "title": "Mention the other view, then answer it",
      "canDo": "I can give the opposite view fairly and then explain why my view is still stronger.",
      "checklist": [
        { "id": "position", "name": "Make your view clear", "kind": "idea", "move": "point" },
        { "id": "other-view", "name": "Give the other view fairly", "kind": "idea", "move": "other_side" },
        { "id": "answer", "name": "Answer it with a reason", "kind": "idea", "move": "other_side" },
        { "id": "linkers", "name": "Words for the other side", "kind": "language" }],
      "topics": ["tipping in restaurants", "uniforms at work", "video games for children", "shops that no longer take cash", "reality TV shows"],
      "patterns": ["overused_i_think", "comma_splice", "word_order"] },
    { "id": "b2-formal-style", "stage": 4, "title": "Write in a formal style",
      "canDo": "I can write a paragraph in a calm, formal style, with full forms and no chatty words.",
      "checklist": [
        { "id": "no-informal", "name": "No chatty words", "kind": "language" },
        { "id": "full-forms", "name": "Full forms, not short forms", "kind": "language" },
        { "id": "neutral-tone", "name": "A calm, neutral tone", "kind": "language" },
        { "id": "argument", "name": "Still a clear point", "kind": "idea", "move": "point" },
        { "id": "less-common-words", "name": "Some less common words", "kind": "language" }],
      "topics": ["better cycle paths in your town", "more sports facilities for young people", "more public toilets in the city centre", "cleaner streets in your town", "help for new residents"],
      "patterns": ["register_slip", "overused_i_think", "missing_subject"] },
    { "id": "b2-essay-intro", "stage": 5, "title": "Start an essay and give your view",
      "canDo": "I can open an essay by introducing the topic in my own words and giving my view.",
      "checklist": [
        { "id": "context", "name": "Introduce the topic in your own words", "kind": "idea", "move": "so_what" },
        { "id": "view", "name": "Give your view", "kind": "idea", "move": "point" },
        { "id": "delivers", "name": "The essay does what you said", "kind": "idea", "move": "point" }],
      "topics": ["Should students have to learn a foreign language at school?", "Is it better to live alone or with other people?", "Should all young people learn first aid?", "Do young people spend too much money on clothes?", "Should children help with housework?"],
      "patterns": ["overused_i_think", "missing_article", "word_order"] },
    { "id": "b2-essay-body", "stage": 5, "title": "Write clear body paragraphs",
      "canDo": "I can write body paragraphs that each have one main idea, explained and supported, and linked to each other.",
      "checklist": [
        { "id": "one-idea", "name": "One main idea per paragraph", "kind": "idea", "move": "point" },
        { "id": "topic-sentences", "name": "Each paragraph opens with its idea", "kind": "idea", "move": "point" },
        { "id": "support", "name": "Each idea explained and supported", "kind": "idea", "move": "because" },
        { "id": "links", "name": "Link the paragraphs", "kind": "language" }],
      "topics": ["Is it better to travel alone or with friends?", "Should supermarkets give unsold food to charities?", "Is it better to work in an office or at home?", "Should sport be part of every school day?", "Is reading books better than watching films?"],
      "patterns": ["repetitive_sentence_openers", "comma_splice", "pronoun_reference"] },
    { "id": "b2-essay-conclusion", "stage": 5, "title": "End your essay clearly",
      "canDo": "I can end an essay by summing up my main points in new words and giving my final answer.",
      "checklist": [
        { "id": "sums-up", "name": "Sum up in new words", "kind": "idea", "move": "what_follows" },
        { "id": "answers", "name": "Give your final answer", "kind": "idea", "move": "point" },
        { "id": "no-new", "name": "No new argument at the end", "kind": "idea", "move": "what_follows" },
        { "id": "signal", "name": "Signal the end", "kind": "language" }],
      "topics": ["Should people use their cars less?", "Should shops close on Sundays?", "Are celebrities good role models for young people?", "Should people get a day off on their birthday?", "Is it important to keep traditional festivals?"],
      "patterns": ["word_form", "tense_error", "overused_i_think"] }
  ]
}
```

### What each skill must judge (for the checklist texts)

The checklist `text` is for the AI and may be technical. The rules of CLAUDE.md apply ("The
curriculum"): an idea item's `text` says what weak thinking is not_yet; the honest rule (a real case,
a clearly typical case or a well-known fact; never reward an invented study, number, place or date);
questions for an idea item never ask for a number, a date or a real name. The bar is **B2**: clear,
correct and developed, not C1 precision. Examples of what B2 means here:

- `b2-joined-ideas`: one sentence with a subordinate clause (because, although, while, when, unless,
  so that, as soon as) whose joiner fits the real relation; "and", "but" or "so" alone is not_yet; a
  comma joining two sentences, or a half sentence ("Because it is cheap."), is not_yet.
- `b2-relative-clause`: who (people), which / that (things), where (places), whose; no extra pronoun
  ("the app which I use it"); commas around extra information only, never "that" after a comma.
- `b2-opinion-reason`: the opinion is stated directly ("Schools should ...") or with a varied opener
  (In my view, I am convinced that, It seems to me that, I would argue that); "I think" is not_yet.
  The reason explains why; "it is good because it is useful" (the opinion again) is not_yet.
- `b2-if-result`: first conditional (if + present, will / can / may) or second (if + past, would /
  could); no will / would in the if-part; "it would be better" or "it would be a problem" is not an
  exact result (not_yet).
- `b2-passive`: be in the right tense + past participle, agreeing with its subject; it fits because
  the doer is unknown, obvious or unimportant; "by + doer" only when it adds information.
- `b2-word-partners`: no empty words (thing, stuff, nice, good, bad, very big) where an exact word
  fits; at least one correct partnership (make a decision, have an effect on, a growing problem);
  "do a mistake" or "discuss about" is not_yet.
- `b2-add-contrast`: the linker matches what really happens between the ideas (no However for an
  added point); However / In addition start a sentence (or follow a semicolon) with a comma after.
- `b2-example`: as in C1 `c1-example-comment`, but the comment only needs to say what the example
  shows for the point, in new words; the point copied again is not_yet.
- `b2-cause-result`: at least two linked steps, no jump; "because of / due to + noun", "because +
  clause", "As a result,", "This means that", "lead to + noun"; "it has an impact" is not exact.
- `b2-refer-back`: this / these / it / they / such / one, or "this + noun", each pointing to one
  clear thing; the next sentence adds something new.
- `b2-pros-cons` `judgement`: the last sentence says which side matters more and gives a short reason.
- `b2-formal-style`: no chat words (kids, stuff, gonna, okay, a bunch of, super), no contractions,
  no exclamation marks or "you know"; still a clear point.
- Stage 5: the same parts as C1 (introduction, body, conclusion) at B2: the introduction introduces
  the topic without copying the question and gives the writer's view; body paragraphs one idea each,
  with a topic sentence, explained and supported, linked; the conclusion sums up in new words, gives
  the final answer, adds no new argument and signals the end.

### Free write plan for B2 (code table in `free-write-plan.js`, same step ids as C1)

The plan aims at the B2 stage 4 limits (110-170 words). C1 keeps its current steps.

| id | title | size | tip | frame |
|---|---|---|---|---|
| point | Make your point | 1 sentence | Answer the question with one clear side. Every other sentence must support it. | In my view, ... |
| reason1 | Give your first reason and explain it | 2 sentences | Say why, then explain what happens because of it, and to whom. A reason with no explanation is only a claim. | The main reason is that ... This means that ... |
| reason2 | Give a second, different reason | 2 sentences | A new reason, not the first one in other words. Explain it too. | Another reason is that ... |
| example | Give an example | 1 sentence | One example a reader can picture: a typical person, place or moment. Not another general statement. | For example, ... |
| other_side | Mention the other view | 1-2 sentences | Say what people on the other side think, then say why your view is still stronger. | Some people argue that ... However, ... |
| close | End clearly | 1 sentence | Come back to your point in new words. Do not copy your first sentence. | For these reasons, ... |

### Core B2 phrases (`vocab/B2.json`): 10 groups, 60 phrases (5-7 each)

| id | name | skills |
|---|---|---|
| b2-opinion | Giving your opinion | b2-opinion-reason, b2-argue-opinion, b2-essay-intro |
| b2-adding | Adding a point | b2-add-contrast, b2-argue-opinion, b2-essay-body |
| b2-contrast | Contrast and the other side | b2-joined-ideas, b2-add-contrast, b2-other-view, b2-pros-cons |
| b2-cause | Causes and results | b2-joined-ideas, b2-cause-result, b2-if-result, b2-problem-solution |
| b2-examples | Giving examples | b2-example, b2-argue-opinion, b2-essay-body |
| b2-order | Putting points in order | b2-main-idea, b2-argue-opinion, b2-essay-body |
| b2-refer | Pointing back | b2-refer-back, b2-essay-body |
| b2-partners | Word partners | b2-word-partners, b2-formal-style |
| b2-problems | Problems and solutions | b2-problem-solution |
| b2-ending | Summing up | b2-essay-conclusion, b2-pros-cons, b2-argue-opinion |

Each phrase: `id` (`b2-v-...`), `phrase`, `meaning` (plain, B1 words), `example` (one B2 sentence that
uses the phrase), `group`. The word bank finds phrases in my text by simple rules (`word-bank.js`):
"..." splits a phrase into parts that must come in order in one sentence; "a / b" is a choice between
single words only; brackets and "+ grammar notes" are left out. Phrases are B2: common in good B2
writing, never C1 rarities.

### Topic words (`vocab/topics-B2.json`)

Exactly the 95 task topics above, 6 each. Like the C1 file, they are the verbs, word partnerships
and judging phrases a **B2** writer uses to argue about the topic (not plain topic nouns), 1-4 words
in the form they are written ("save time", "have a negative effect on", "a waste of money", "put
pressure on"), each with a plain meaning in B1 words. No "one's", "oneself", "someone" or
"something" inside a phrase, no "...", no "/". Not C1 rarities, not A2 basics.

### Learn words (`vocab/upgrades-B2.json`)

Same shape and loader rules as `vocab/upgrades-C1.json`. The key that holds the stronger word is
called `c1` in both files (a name from history; in this file it holds the B2 word). Each item: `id`
(`b2-up-<word>`), `weak` (the everyday A2-B1 word a B1 writer overuses, in every form, lower case),
`c1` (the B2 word), `meaning` (plain), `example` (holds the B2 word), `weakSentence` (the same sentence
with a weak word), 2 `distractors` (real words that are WRONG in that sentence: wrong meaning, not
sound-alikes), and `"underline": false` when the weak word is too common to mark. The B2 word is a B2
word (common in good B2 writing), never one of the `c1` words of `upgrades-C1.json`.

## Who builds what (helper sessions, Sonnet; Haiku helpers for bulk drafting)

| Session | Builds | Where |
|---|---|---|
| A, code | the level switch: loader per level, content per request, prompts and page texts that name the level, tries of another level ignored, B2 plan steps, tests with a small B2 fixture | its own worktree (branch), merged by the manager after review |
| B, ladder | `curriculum/B2.json` and `vocab/B2.json` | this folder, only those two files |
| C, topic words | `vocab/topics-B2.json` | this folder, only that file |
| D, Learn words | `vocab/upgrades-B2.json` | this folder, only that file |
| E, check | after A is merged and B-D are done: all tests, a browser test with a B2 profile, real-AI runs (B2 model texts and weak answers in `test-tasks/b2-*.json`, B2 samples in `test-levels/`), a walkthrough, CLAUDE.md and ARCHITECTURE.md | this folder |

Real-AI cost for session E: about $2 at most (each B2 model text must pass its own skill; each weak
answer must get the right "not yet"; 2 placement and 2 level check samples).

The manager reviews every file and diff before it counts as done.
