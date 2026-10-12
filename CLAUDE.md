# Project: Better Write, an English writing coach

## About me
I am a coding beginner. Keep the code simple, avoid unnecessary libraries, explain every decision in plain words, and do NOT add features I didn't ask for. After each step, explain what you built and what each file does. Commit to Git after every working step.

## What the app is
A writing coach that takes ME from **B2 to C1** in writing, step by step: from one sentence, to one paragraph, to a short essay. It has every tool that journey needs: a placement check, the C1 skill ladder, grammar fixes for my own recurring mistakes, a word bank, free writing and a final C1 level check.

Every session gives me one small writing task that trains one skill. The coach shows me the skill and a model, I write, it checks my writing against what that skill looks like at C1, helps me fix it myself, and moves me up the ladder when I have proved the skill. It never writes my text for me.

Core loop: **learn the skill, write, check against the level, fix it myself, prove it again on another day, move up.**

My mistakes are still tracked in a personal ledger. The ledger is the coach's memory, not the main screen.

## Long-term plan
Personal tool first, then a paid multi-user SaaS (~$10/month). So from day one:
- Use a database design where every row has a `user_id`.
- API keys live on the server only, never in browser code. `.env` must be in `.gitignore`.
- Use managed services for login and payments later. Never write my own auth.
- Log the token usage and cost of every AI call.

## Golden rules
1. **AI reads, judges and writes content. Code owns the counting, progress and what comes next.** The AI never decides whether I move up, or a pattern's status.
2. One skill per task. Feedback is about that skill first, plus at most 2 other important issues. Everything else is saved quietly.
3. I always write first. Feedback explains in plain words and gives an example on a different topic. After I have tried, the coach can show a C1 version of MY writing (reformulation), with every change marked and explained. The C1 version is only shown after a pass, after my last try, or when I ask for it. Once I have seen it, that task can no longer be passed with my text: I prove the skill on a new topic instead.
4. No decimal scores, XP or streaks. Verdicts are "meets C1" or "not yet", with evidence quoted from my text.
5. A skill is proven only when I pass it more than once, on different days. One lucky answer never moves me up.
6. Real mastery shows in free writing. A mistake pattern only counts as Retired after correct use in free writing.

## The curriculum (the heart of the app)
- Lives in `curriculum/<level>.json`. **Claude writes all curriculum content** (skills, tips, checklists, models, topics). I do not have time to write it; I only report skills that feel wrong in use, and Claude fixes them.
- Only `curriculum/C1.json` exists. Other levels are not in the MVP. The coach uses C1 whatever the profile says until other files exist.
- 5 stages, 19 skills: 1 Sentence (one sentence, 6 skills), 2 Linked sentences (2-3, 4 skills), 3 Short paragraph (80-130 words, 3 skills), 4 Full paragraph (150-220 words, 3 skills), 5 Short essay (220-300 words, 3 skills: introduction and thesis, linked body paragraphs, conclusion). Word limits are in the file. In stage 5 every task is a whole essay; the skill decides which part the checklist focuses on.
- Each skill has: `id`, `stage`, `title`, `canDo` (the goal shown to me), `tip`, `usefulLanguage`, `checklist` (2-5 items the AI judges, each with a short `name` for the margin note), `model` (topic + text, on a topic that is not in the task list, plus `highlight`: 1-4 key phrases copied from the text, marked on the skill card), `task` (with `{topic}`), `topics` (5), `patterns` (related ledger patterns).
- The level has one `accuracy` line, judged on every task as an extra checklist item.
- File order is teaching order. Every model text must itself meet its own checklist and word limits.

## Progress rules (pure code with tests, built before the AI part)
Numbers are constants at the top of the file.
- **Pass** = the AI marks every checklist item, the accuracy line AND "on topic" as "met", and code finds no blocking small thing (capital at the start, final punctuation). Anything else is "not yet".
- **Current skill** = the first skill in file order that has never been passed.
- A first pass opens the next skill. The passed skill comes back as a **review** (new topic) on a later day.
- A skill is **secure** after 2 passes on 2 different days. Reviews stop once it is secure.
- Each session: at most 1 due review first, then the current skill.
- A stage is done when all its skills are secure. Stage 5 done = ladder done: the app offers the **C1 level check**.
- Word count outside the stage limits: a quiet note, never a block and never a "not yet" on its own.
- **Practise a passed skill:** tapping the ladder bar lists the skills I have passed; picking one gives a normal task for it (new topic, same tries and check). Its pass counts like any pass, so secure still needs passes on 2 different days. Practice never takes over today's task.

## Design (premium from day one)
The app must look and feel premium, colourful and easy to come back to, even while I am its only user. **Every UI change follows `DESIGN.md`** (the "set of highlighters": every part of the app has its own colour). The prototypes in `design/` show the older grey look and are kept for history only.

## Each task, step by step
1. Skill card: title, can-do goal, tip, useful language, model (different topic).
2. My task: the task text with one topic (code picks a topic I have not used for this skill yet).
   - **Different topic:** a button swaps in another topic from the skill's list that I have not used yet (code, no AI, free, as often as I like). When all 5 are used, it starts again from the least recently used.
   - **My own topic:** I can type my own topic instead (max 80 characters). Code puts it into the task text.
   - The topic is locked once I check my writing, so a retry is always on the same topic.
   - **Words for this topic:** a folded "Words for this topic" link under the task (closed by default, so I try first). It shows 6 C1 words and word partnerships for the topic, each with a plain meaning and a save button for the word bank. Built-in topics use `vocab/topics-C1.json` (code, free). For my own topic, the small model writes the 6 words once (same shape, schema-validated) and they are saved and reused, so each own topic costs one tiny call at most.
3. I write. Quiet rule-based warnings may be on (existing feature).
4. **Small things** (code, no AI, free): the writing must start with a capital letter and end with `.`, `!` or `?`. Either one missing blocks the pass. Double spaces are only a quiet note.
5. **Task check** (AI, schema-validated JSON, one call per try):
   - For each checklist item and accuracy: `met` or `not_yet`, a quote from my text as evidence (must be found in my text), and one plain-words reason (at most 20 everyday words, talking to me as "you", no grammar jargon, never a pattern id).
   - For every `not_yet`: `how_to_fix` (one plain sentence saying what to DO, without rewriting my words) and `example` (one short sentence on a completely different topic that does it right, sharing no content words with my writing; code drops an example that does).
   - **On topic:** `met` or `not_yet` with a reason. Writing that does not clearly address the task's topic is not yet.
   - Up to 2 other important issues, each with a short plain `title` ("Missing comma"), a quote, a reason, `how_to_fix` and `example`. The AI does not report capitals, spacing or the final full stop (code checks those).
   - Tagged mistakes and correct uses for the ledger, word-bank phrases I used correctly (see Word bank), and at most one word upgrade.
   - **The C1 version** (same call, no extra cost): my whole writing rewritten at C1, keeping my ideas, my topic and roughly my length, plus at most 4 changes (`from` my text, `to` the C1 text, one plain `why`). Code checks that every `from` is in my text and every `to` is in the C1 text; if that part is broken it is dropped and the rest of the check is still shown.
6. **Pass** (code decides): every checklist item met + accuracy met + on topic met + no blocking small thing.
7. **Results, directly under my writing** (the page is one column: skill, task, the writing card, feedback; see DESIGN.md): the verdict box, "Fix these first" (not-yet items, off topic, blocking small things, each with how to fix and an example on another topic), "Also check" (other issues by their titles), the met points folded into one row, the buttons, and the C1 version when it may be shown (see golden rule 3). My text stays in the writing card with the evidence highlighted. The server keeps the C1 version back until then.
8. Not yet: the hint ladder for the first unmet item. I rewrite and resubmit in the same session. Or I ask "Show me a C1 version": the task closes, stays not passed, and "Try it on a new topic" starts a new task for the same skill. After 3 tries the app shows the model and the C1 version and moves on; the task stays not passed.
9. Met: one short line on why it meets C1, my C1 version to compare, then the next task or "done for today".

## Placement check (first launch, once)
- After setup, I write one paragraph (150-220 words) on a topic I choose from 3. One call to the strong model.
- For each skill in stages 1-3, the AI says whether the paragraph clearly shows it used correctly, with a quote as evidence. It also gives a starting band.
- **Code decides what that means:** a skill clearly shown counts as ONE pass (never secure). So it comes back once as a quick review on another day instead of a full lesson, and I start at the first skill not shown. Stages 4-5 are never skipped by placement.
- Mistakes in the placement paragraph go into the ledger as free writing. I can skip placement and start at skill 1.

## Grammar fixes (my recurring mistakes)
- The ledger finds my recurring errors. When a pattern has 3 or more errors in real writing and is still Learning, the Today page offers a short **grammar fix** for it (at most one per session, after the main task, optional).
- A grammar fix is the existing lesson and quiz ladder (`lessons.json`, `practice.js`), un-parked: a short lesson, then pick, fill, rewrite, and write my own sentence. Claude writes the lessons.
- The pattern list grows from 7 to about 19 tags that B2 writers really make: the 7 existing ones plus `comma_splice` (run-on sentences, two sentences joined by a comma), `word_order`, `collocation_error`, `word_form` (economic / economical), `uncountable_noun` (informations, advices), `gerund_infinitive` (enjoy to swim), `relative_clause_error`, `pronoun_reference` (unclear "it" or "this"), `missing_subject` ("Is important to ..."), `conditional_form`, `passive_form`, `register_slip` (informal words in formal writing). `other` stays. Every tag gets a lesson.

## C1 level check
- Offered when stage 5 is done, and any time from the Free write page as a "band check".
- One essay (220-300 words) on a new question, judged on the whole C1 level by the strong model: band (for example "low C1") with evidence, and what is still missing.
- The band is saved for the progress page, which shows my band over time from B2 to C1. The app never changes my target by itself.

## Ledger (kept, now supporting)
- Mistakes and correct uses from tasks and from free writing are saved as evidence events. The rules in `ledger.js` do not change.
- Task writing is saved with source `task`: its errors count like free writing; its correct uses count toward Improving, but Retired still needs a correct use in free writing.
- Warm-ups from old mistakes can open a session (existing feature, max 2 sentences).

## Word bank
My personal bank of C1 words and phrases, proven by using them in my own writing, not by flashcards.
- **Topic words:** `vocab/topics-C1.json`, written by Claude: 6 words for each of the 95 task topics (570 in total). Saved topic words follow the same status rules.
- **Core list:** `vocab/C1.json`, written by Claude: 65 phrases in 10 groups by the job they do (careful claims, cause and effect, contrast, judging, emphasis, linking back, examples, formal verbs, word partnerships, problems and solutions). Each has a plain meaning and an example sentence. Each group is linked to the skills it helps.
- **Saving:** one tap saves a phrase from the skill card's useful language, from the word bank page (core list), or from a check's word upgrade. Saved phrases have `user_id`.
- **Status (code decides, constants at the top of the file):** Saved, then Tried (used once in a task or free write), then **Owned** (used correctly in 2 sessions on 2 different days).
- **Finding uses:** code finds saved phrases in my text with a simple match (ignoring case and simple endings like -s, -ed, -ing). It sends only those to the task check, which says if each one is used correctly. No extra AI call.
- **In the task:** under the task, up to 2 "try to use" phrases from my bank (Saved or Tried, from a group linked to today's skill, oldest first; code picks). Optional: never needed for a pass.
- **Word bank page:** my phrases with meaning, example, status, and my own sentences that used them. Owned phrases move to the bottom.
- No flashcard drills in the MVP.

## Cost guards
Most of the app is plain code and costs nothing: skill cards, topics, word bank matching, progress and word counts. Only checks and hints call the AI.
- Never call the AI for empty text, or for text identical to the last check of the same task (show the saved result instead).
- Max 3 tries per task (see above). Hints use the small model.
- Use prompt caching for the fixed part of the check prompt (instructions + skill + level), if the provider supports it.
- A daily limit of checks per user (constant, start at 20 for me; lower for the SaaS plans later). When reached: a calm message, no call.
- Settings shows today's and this month's AI cost from the `ai_calls` log.
- Rough budget: about $0.01 per sentence check and $0.02 per paragraph check, so about $1.50 to $2.50 a month for one daily session.

## Free write (kept)
The current essay page stays as **Free write**: any text up to 1000 words, analyzed against C1. It is where patterns are proven in real writing, and it is where the level check happens. It is no longer the home screen.

## Build order (one slice at a time)
1. Curriculum loader and checks (pure code, tests): reads `curriculum/C1.json` and `vocab/C1.json`, rejects missing fields, checks every task has `{topic}` every word-bank group links to real skill ids, and every task topic has exactly 6 topic words.
2. Progress logic (pure code, tests): current skill, passes, reviews, secure, stage done, topic choice. New table for task attempts (with `user_id`).
3. Task check AI: prompt, schema and validator (evidence quotes must be in my text). Tests with mocked AI. Add a `test-tasks/` folder with good and weak answers for a few skills; a script runs them like `test-essays`.
4. Today page as the new home screen, built to match `design/today-prototype.html` and `DESIGN.md`: skill card, task, writing box, verdict with highlighted evidence. Restyle `style.css` and the existing pages with the DESIGN.md tokens and self-hosted fonts.
5. Hint ladder and retries for not-yet items (reuse the guided fix).
6. Save task mistakes and correct uses to the ledger; move the essay page to Free write in the nav. Add the cost guards (same-text reuse, daily limit, cost line in Settings).
7. Word bank: load `vocab/C1.json` and `vocab/topics-C1.json`, the folded topic words under the task (small model for my own topics, saved), save phrases, status rules (pure code, tests first), "try to use" phrases on the task, use detection passed to the check, the word upgrade, and the word bank page.

After step 7, I use the app daily for two weeks. Then:
8. Grammar fixes: grow the pattern list (patterns.js, prompt, tests), write a lesson and quiz for every pattern in `lessons.json`, offer one fix on the Today page as described.
9. Placement check and C1 level check (prompts, schema, tests with mocked AI, pages).

## Parked (keep the code, hide it from the nav, do not extend)
Blueprint (its vocabulary list is replaced by the word bank; its ideas may be folded into skill cards later). The lessons and quiz ladder stay hidden until build step 8 turns them into grammar fixes. The ledger, progress page, warm-ups, settings and quiet warnings stay.

## NOT in the MVP (refuse scope creep)
Accounts, payments, mobile app, XP or leaderboards, voice, teacher dashboards, curriculum files for other levels, AI-generated skills at runtime, decimal scores, AI rewrites before I have written and checked my own text, essays longer than 300 words, exam-specific formats (IELTS, Cambridge) for now.

## Real-time warnings (built)
Rule-based checks (regex and word lists, no AI) for predictable mistakes only. Off by default, quiet underlines after a pause, no pop-ups. They fade as patterns improve. Later: record whether warnings were on for each piece of writing, and ignore those sessions for Retired.

## Models
- Task check: a mid model (Sonnet), one call per try. Texts are short.
- Free write analysis: the strong model, once per essay.
- Hints, topics, short judgments: the small model.
- Each model name is one line in `config.js`.

## Testing
- Automated tests for the ledger rules, the curriculum loader and the progress rules.
- Mocked AI in all automated tests.
- `test-essays/` for free write and `test-tasks/` for task checks. Re-run after every prompt or curriculum change and compare: good answers should pass, weak answers should get the right "not yet".

## Goal rules (follow in every task)
- Never read, print, or edit `.env`.
- Never push to GitHub.
- Tests use mocked AI responses, never the real API.
- Commit after each completed goal.
- Update the "Current state" section of this file when a goal is done.
- Keep the UI responsive from 360px wide up to desktop, and follow `DESIGN.md` for every UI change.
- Details of existing files live in `ARCHITECTURE.md`; update it when you change a file's job.

## Current state
- **Spec changed on 2026-10-11** from a mistake tracker to this coach.
- **Build step 1 done (2026-10-11):** `curriculum.js` loads and checks the curriculum and both word bank files (`test/curriculum.test.js`). The checks found one curriculum fix: the c1-contrast-linkers model was on a task topic ("working from home"), now on "Open-plan offices". Next: build step 2 (progress logic).
- **Build step 2 done (2026-10-11):** `ladder.js` holds the progress rules (current skill, passes, reviews, secure, stages, ladder done, pass rule, topic choice, own topic, word count note), `task-store.js` saves attempts in the new `task_attempts` table (`test/ladder.test.js`, `test/task-store.test.js`). Named `ladder.js` because `progress.js` is the band-over-time page. Next: build step 3 (task check AI).
- **Build step 3 done (2026-10-11):** the task check: `task-prompt.js` (prompt and schema per skill, system prompt cached), `task-validate.js` (one verdict per item and accuracy, evidence quotes must be in my text, at most 2 other issues), `task-check.js` (`checkTask()`: Sonnet call, cost log, pass decided by `isPass()` in code). Tests with a fake API in `test/task-check.test.js`. `test-tasks/` has 10 good and weak answers for 4 skills; `npm run test-tasks` runs them with the real AI: first run 10 of 10 as expected, no rewrites in the feedback, about $0.012 per check, caching works. Next: build step 4 (Today page).
- **Build step 4 done (2026-10-11):** the Today page is the home screen (`public/index.html`, `public/today.js`), built on `today.js` (pure code: which task today, skill card, ladder; `test/today.test.js`) and `today-routes.js` (`GET /api/today`, `POST /api/today/topic`, `POST /api/today/check`; `test/today-e2e.test.js`, fake API). A task I started today and have not passed comes back after a reload with its locked topic and verdict. The essay page moved to `write.html` ("Free write" in the nav). `style.css` is rebuilt on the DESIGN.md tokens with self-hosted Literata and Schibsted Grotesk (`public/fonts/`, OFL licences included), and every page has the same nav. The curriculum got two small fields: a short `name` per checklist item and `model.highlight`, both checked by the loader. Browser tests and screenshots at 360px and 1280px, light and dark: `e2e/today.spec.js`. Not in this step (later steps): the 3-try limit and hint ladder (5), ledger saving and cost guards (6), word bank pieces (7), quiet warnings on the Today page. Next: build step 5 (hint ladder and retries).
- **Build step 5 done (2026-10-11):** at most 3 tries per task (`MAX_TRIES_PER_TASK` in `today.js`; a 4th try is refused without an AI call). After a "not yet", "Get a hint" / "Next hint" under the first unmet item (code picks it: `firstUnmet()`), 4 rungs from `POST /api/today/hint` (`task-hint.js`, small model, the guided fix's safety rules: no sentence of my writing, original or fixed, before the frame). "Try 2 of 3" next to the word count. After the third "not yet": the model again and "Move on"; the task stays not passed, a review moves on to the current skill, and the current skill rests until tomorrow (new topic). Tests: `test/today.test.js`, `test/task-hint.test.js`, `test/today-e2e.test.js`, `e2e/today.spec.js` (new screenshots). Real-AI trial: the provider has no channel for `claude-haiku-5-5` (`HINT_MODEL`), so every small-model call fails; the hint prompt worked well with Sonnet (about $0.002-0.004 per hint). `HINT_MODEL` is not changed yet: my decision. Next: build step 6 (ledger saving and cost guards).
- **Build step 6 done (2026-10-11):** every task try saves its mistakes and correct uses to the ledger as `task` events (`saveTaskEvents()` / `pickTaskEvents()` in `ledger-store.js`; one session per task, so an unfixed mistake is not counted twice, and a pattern fixed after the check is not a correct use). `ledger.js` only learned the new source: task errors count like free writing, task corrects count toward Improving, Retired still needs free writing. Cost guards: the same text as the task's last check gets the saved result back (no AI call, no try used, a quiet note on the page); `cost-guard.js` has the daily limit (`DAILY_CHECK_LIMIT` = 20, task checks and Free write analyses together, calm message, no call) and the cost totals; Settings has an "AI cost" section (today, this month, checks today) from `GET /api/costs`. The essay page was already "Free write" in the nav since step 4. Tests: `test/cost-guard.test.js`, more in the ledger, ledger-store, warm-up and Today tests, `e2e/settings.spec.js` (new screenshots). Next: build step 7 (word bank).
- **Spec change 2026-10-11 (the coach teaches), done (parts 1-4):** golden rule 3 allows a C1 version of my own writing after I have tried. The check now gives plain reasons, how to fix and an example on another topic for every "not yet", plain titles for other issues, an "on topic" verdict and a C1 version (same call). Code checks small things (`small-things.js`) and decides the stricter pass (`isTaskPass()` in `ladder.js`). The server holds the C1 version back until a pass, the last try or "Show me a C1 version" (`POST /api/today/reveal`, which closes the task; the same skill comes back on a new topic). 3 new `test-tasks` (off topic, lowercase start, strong answer); `npm run test-tasks` not run yet with the real AI. Part 3: the Today page is one column like `design/today-v2.html` (progress bar, skill with "Example and tips", task, the composer as the only white card with ruled lines, then the feedback under it: verdict box, "Fix these first", "Also check", met points folded, buttons, the C1 version side by side with numbered changes). Every page has the same header and 720px column; Free write uses the composer; the other pages' boxes became rule-separated sections. Fixed "Try NaN of undefined" (falls back to 3, no try line after a pass) and the stray space in the word count. The double-space note now names the word ("Remove the double space after “of”."). Part 4: `e2e/today.spec.js` takes screenshots of the 4 prototype states (writing, not yet, pass with C1 version, after "Show me a C1 version") at 360px and 1280px, light and dark, also saved in `e2e-output/`. Not built yet (build step 7): "Words for this topic" and the Word bank page, so neither is in the page or the nav. Real-AI run of `npm run test-tasks` after this change: 13 of 13 as expected, about $0.012-0.036 per check (more than the planned $0.01, because the check now also writes the C1 version).
- **Small model switched (2026-10-11):** `HINT_MODEL` and `TOPIC_MODEL` are `claude-haiku-4-5` (the provider has no `claude-haiku-5-5`). Real hints work, about $0.0007 each. Its JSON may come wrapped in a ```json fence, so the small-model callers read it with `parseJsonAnswer()`. Next: build step 7 (word bank).
- **Build step 7 done (2026-10-11): the word bank.** `word-bank.js` (pure code, tests first in `test/word-bank.test.js`): finds saved phrases in my text (capitals, -s/-ed/-ing, a leading a/the/be ignored; "..." splits a template into parts that must come in order in one sentence; "a / b" is a choice between single words; brackets and "+ grammar notes" left out), the status (Saved, Tried = used once right or wrong, Owned = correct in 2 sessions on 2 different days; constants at the top), "try to use" (Saved or Tried, from a group linked to the skill or saved from its card, oldest first, at most 2), and the check of the small model's topic words. Three skill-card phrases were reworded so the slash rule reads them right ("pose a threat / risk", "owing / due to + noun", "Rarely / Seldom / Never + auxiliary + subject"). New tables `word_bank`, `phrase_uses`, `own_topic_words` (`word-bank-store.js`). The task check gets the saved phrases code found (in the user message, so the cache still works) and says `correct` / `wrong` / `not_used` for each, plus at most one `word_upgrade` (from my text, a C1 word, its meaning); code tidies both and never rejects a check over them. Routes (`word-bank-routes.js`): `GET /api/words`, `POST /api/words/save` (only phrases the app showed; a skill chip that is also a core phrase is saved as the core phrase), `POST /api/words/topic` (file words free; my own topic: one small-model call, saved and reused, `topic-words.js`). `GET /api/today` sends my saved phrases and the "try to use" phrases. Pages: save chips on the useful language, "Words for this topic" (folded; it stays after a check, only "Different topic" and "My own topic" hide), "Try to use", the word upgrade at the end of the verdict, and the new Word bank page (`words.html`, in every nav). Tests: `test/word-bank*.test.js`, `test/task-check.test.js`, `e2e/today.spec.js`, `e2e/words.spec.js` (new screenshots). `test-tasks` answers can list `phrases` to check how they are judged; real-AI run after this change: 14 of 14 as expected (both phrase answers judged right), word upgrades like "a lot of → large quantities of", about $0.015-0.04 per check, $0.29 for the run. Not done: Free write does not detect bank phrases yet (only task checks do), and the word upgrade is shown with every check (also before a pass). `.claude/launch.json` has a second preview, `betterwrite-empty` (port 3200, in-memory database, no key), for looking at pages safely. Next: two weeks of daily use, then build step 8.
- **Practise a passed skill (2026-10-11):** tapping the ladder bar on Today opens the list of passed skills; a skill opens `index.html?skill=<id>`, a practice task (`canPractise()` and `planToday(..., practiceId)` in `today.js`, new table `task_practice`). Its pass counts like any pass; today's task is never replaced by a practice task. Tests in `test/today.test.js`, `test/task-store.test.js`, `test/today-e2e.test.js`, `e2e/today.spec.js`.
- **Start fresh (2026-10-11):** Settings has a "Reset all my data" button (asks once). `reset.js` deletes all my learning data in one go (ledger, warm-ups, Free write bands, task tries, reveals, practice, word bank, phrase uses, own topic words, profile), so the app opens on setup again. The AI cost log is kept, so costs and the daily limit stay true. `POST /api/reset`, `public/reset.js`. Tests: `test/reset.test.js` (also checks that every new table is either reset or deliberately kept), `e2e/settings.spec.js` (new screenshots).
- **Rewrite it yourself (2026-10-11):** under every C1 version (after a pass, the last try, or "Show me a C1 version") a "Rewrite it yourself" button opens a box with my text. "Compare with the changes" ticks each numbered change that is now in my rewrite (code, no AI, capitals and spaces ignored). Practice only: not saved, never changes progress. `drawRewrite()` in `public/today.js`; test in `e2e/today.spec.js`.
- **Clearer "Also check" and rewrite feedback (2026-10-11):** every not-yet item and other issue shows my own words ("In your text: ..."); other issues name the exact problem, never send me to a dictionary, skip a useless example (spelling), and have the right words behind "Show the right words" (`correct`, max 8 words, tidied by code). "Rewrite it yourself" now has "Check my rewrite": code ticks the changes, and the small model gives two short lines, what works and what is still to fix (`POST /api/today/rewrite`, `task-rewrite.js`; counts toward the daily limit; nothing saved). Real-AI `npm run test-tasks`: 14 of 14 as expected, $0.28.
- **Before you write on Free write (2026-10-11):** the old blueprint (B1-style topic, frames and vocabulary) is hidden; its code and `/api/blueprint` stay parked. In its place, a C1 "Before you write": the topic of the day from the 95 task topics ("Different topic", "My own topic"), a question to answer and 3 ideas to get me thinking (small model, once per topic, saved in `topic_ideas`, about $0.001 each), "Plan a C1 paragraph in 5 steps" (each with a tip and a frame from the curriculum), the 6 words for the topic, "Try to use" from my word bank, and "Watch out for" (my ledger's focus pattern and last slip). Files: `free-write-plan.js`, `free-write-ideas.js`, `free-write-routes.js`, `public/before-write.js`. The topic is only for inspiration: the Free write analysis does not judge it.
- **Colourful redesign (2026-10-12):** the grey look felt dull, unorganized and like a chore, so the whole UI was restyled; nothing the app does changed. `DESIGN.md` is rewritten around a set of highlighters: yellow = Today and the skill, blue = writing and the main buttons, violet = words, pink = not yet and mistakes, green = met and progress, orange = warm-up. `public/style.css` is rebuilt on the new tokens, with simple line icons as CSS masks (`--i-*`, no icon font, no CDN). Every page has a new header: a logo, the nav in two groups (practise: Today, Warm-up, Free write | review: Word bank, My ledger, Progress), each item with its coloured icon, and Settings as an icon on the right; at 900px and under the nav is a tab bar at the bottom. Pages have a body class (`pg-today`, `pg-write`, ...) that gives them their colour and an icon tile next to the title, and their parts are white cards. Today: a journey card (stage names under the bar, from `drawLadder()`), the skill as a yellow card, the task and the writing in one card (`.write-step`: task on a blue band, then the lined paper), the verdict as a coloured banner with a big icon, "Fix these first" (pink, numbered) and "Also check" (blue) as cards (`drawGroup()` adds `group-bad` / `group-flag`), "How to fix" on green, the C1 version as a card. Progress has two cards. Free write: "Before you write" has a blue band, and the paragraph plan now starts folded on every screen (`public/before-write.js`). Every id and text the tests use is unchanged. `e2e/screenshot.css` (set as `stylePath` in `playwright.config.js`) pins the phone tab bar in screenshot tests, so the pictures do not move by a pixel between runs. Tests: all 210 Playwright tests pass; the screenshot baselines were made again on Windows (Edge) on 2026-10-12, after limiting `e2e/screenshot.css` to tab-bar widths (it pinned the desktop nav over the logo) and pinning the tab bar to the bottom of the page (it sat over the writing box).
- **Build step 8 done (2026-10-12): grammar fixes** (started one day after step 7 instead of after two weeks of use, at my request). `patterns.js` has 19 tags plus `other`: the 7 old ones and the 12 new ones, each with a description and (except the two style tags) a correct use; both prompts list them and say to use the most specific tag (`test/patterns.test.js`). The curriculum's skill `patterns` link the new tags. `lessons.json` has a lesson and quiz for all 19 (14 new, written by Claude); a fill gap may have a hint word, `___ (develop)`, that `fillIn()` leaves out of the saved sentence; `test/practice.test.js` checks every question. `grammar-fix.js` (pure code, `test/grammar-fix.test.js`): a pattern qualifies with `GRAMMAR_FIX_MIN_ERRORS` = 3 errors in real writing while still Learning; one is offered (most errors, then most recent, then alphabetical), and none once a quiz run was finished today. `GET /api/today` sends it as `grammarFix`. The Today page shows an optional card ("Optional: a grammar fix", quiet "Start the grammar fix" button) after a pass, after the last try, and under "Done for today" / "Nothing more for today", never on a practice task. The new page `fix.html` (`public/fix.js`) shows the lesson and runs the existing 4-step quiz (`runQuiz()` in `public/practice.js`), then "Back to Today". Fixed on the way: the doubled arrow on "Back to today's task". Tests: `test/today-e2e.test.js`, `e2e/fix.spec.js` (screenshots `fix-*`, `today-fix-offer-*`). Real-AI runs after the prompt change: `npm run test-tasks` 14 of 14 as expected ($0.34), `npm run test-essays` sensible ($0.13). Next: build step 9 (placement check and C1 level check).
- Built under the old spec and kept: write and analyze (now Free write), ledger with correct uses, guided fix (hint ladder), warm-ups, profile (target level and goal), settings, progress page, quiet warnings, lessons and quiz (now the grammar fixes). Parked: blueprint.
- `vocab/topics-C1.json`: 6 words for each of the 95 task topics, written by Claude.
- `vocab/C1.json`: 65 core C1 phrases in 10 groups, written by Claude.
- `curriculum/C1.json`: 19 skills (6 sentence, 4 linked, 3 short paragraph, 3 full paragraph, 3 short essay), written by Claude.
- Stack: Node.js (built-in `http`, `node:sqlite`, `node:test`), plain web pages, local SQLite in `data/` (git-ignored), one npm package `@anthropic-ai/sdk`. Run: `npm start`, `npm test`, `npm run test-essays`, `npm run test-tasks`.
- AI calls go through a third-party provider via `ANTHROPIC_BASE_URL`, so costs are estimates. A shell variable overrides `.env`: on 2026-10-11 the shell had `ANTHROPIC_BASE_URL=https://api.anthropic.com`, which made every call fail with "key rejected". Workaround for one command: `env -u ANTHROPIC_BASE_URL npm run test-tasks`.
- The key I pasted in chat earlier should be rotated.
