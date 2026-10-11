# Project: AI English Writing Coach

## About me
I am a coding beginner. Keep the code simple, avoid unnecessary libraries, explain every decision in plain words, and do NOT add features I didn't ask for. After each step, explain what you built and what each file does. Commit to Git after every working step.

## What the app is
An English writing coach that makes ME a better writer. It does not rewrite my text for me. Its core is a **personal mistake ledger**: it tracks my recurring errors, makes me practice them, and shows whether they actually stop.

Core loop: find the gap, teach it, practice it, prove it in real writing.

## Long-term plan
Personal tool first, then a paid multi-user SaaS (~$10/month). So from day one:
- Use a database design where every row has a `user_id`.
- API keys live on the server only, never in browser code. `.env` must be in `.gitignore`.
- Use managed services for login and payments later. Never write my own auth.
- Log the token usage and cost of every AI call.

## Golden rules
1. **AI reads, labels, and writes content. Code owns the counting, status, and what comes next.** The AI never decides a pattern's status.
2. Show only the top 2-3 issues per session. Save the rest quietly.
3. No full AI rewrites. Use a hint ladder: locate, name the category, show an example on a different topic, offer a partial frame.
4. No decimal scores (like 7.6/10), no XP, no streaks. Use a CEFR-style band (like "solid B2") plus evidence.
5. Mastery only counts when the skill is used correctly in free writing, more than once, across different sessions. Quiz results alone can never mark a pattern Retired.
6. Count opportunities, not just errors. Avoiding a skill is not mastery.

## The ledger
- A fixed list of about 20-25 mistake patterns (start with the ones I actually make: "discuss about", articles, "people is", repeated sentence openers, overuse of "I think").
- Each AI-tagged mistake is saved as an evidence event: pattern, sentence, outcome (correct / error / avoided), session, date.
- Status is computed by code: **Learning, Improving, Retired.** It takes several correct uses across different sessions to move up, and a couple of relapses to move down. One lucky sentence never retires a pattern.
- The ledger page shows each pattern with times seen, last seen, status, and real example sentences.
- Add an export/import JSON button early.
- Write the status logic as a small separate piece of code with automated tests, before connecting it to the AI.

## MVP (build in this order, one slice at a time)
1. Write + analyze: text box (any length up to 1000 words), word count, submit. AI returns schema-validated JSON: a CEFR-style band, 2-3 strengths, top 2-3 issues, and tagged mistakes with quoted spans.
2. Ledger: save evidence events, compute status, show the ledger page.
3. Guided fix using the hint ladder.
4. Lessons and a quiz ladder for my top 3-5 mistakes (pick, fill, rewrite, write my own sentence, use in free writing).
5. Warm-ups from my own old mistakes, spaced at 1, 3, and 7 days.
6. Blueprint + personalized topic driven by the ledger, then a progress page.

After step 2, I will use the app for two weeks before building more.

## Real-time warnings (later feature, after steps 1-2 work)
- Use plain rule-based checks (word lists / regex), NOT AI, for predictable mistakes like "discuss about" and "people is", plus counts like repeated "I think" or repeated sentence openers.
- Start with only 3-5 patterns. Do not try to detect context-heavy errors (articles, tense) with rules, because false alarms teach users to ignore warnings.
- Keep the editor distraction-free: warnings are OFF by default, shown as quiet underlines (no pop-ups), and only after I pause typing.
- **Warnings fade as patterns improve.** Once a pattern is close to Retired, stop warning about it so I am tested without help. Retirement must be measured in sessions with warnings off.

## Pre-writing blueprint (later)
Gives structure and language frames only, never ideas or arguments. It includes one focus skill chosen by code from the ledger. Fade the scaffolding as I improve.

## NOT in the MVP (refuse scope creep)
Accounts, payments, mobile app, XP or leaderboards, voice, teacher dashboards, multiple goals, a taxonomy bigger than ~25 patterns, decimal scores, full AI rewrites.

## Models
- Building: Sonnet for most work, Opus only for the ledger logic, the analysis prompt, and hard bugs.
- Inside the app: one stronger model for essay analysis (once per session), a small cheap model for judging short practice answers. Keep the model name in a single config line so it's easy to swap.

## Testing
- Automated tests for the ledger rules.
- Keep a folder of 5-10 of my own essays and their analysis output. Re-run them after every prompt change to check for unstable results and false corrections.

## Goal rules (follow in every task)
- Never read, print, or edit `.env`.
- Never push to GitHub.
- Tests use mocked AI responses, never the real API.
- Commit after each completed goal.
- Update the "Current state" section of this file when a goal is done.
- Keep the UI responsive from 360px wide up to desktop.

## Current state (updated after build step 9: correct uses)
MVP slices 1 and 2 are built, plus slice 3 (guided fix). Next: use the app for two weeks, then decide what to build.

**Stack:** Node.js (built-in `http`, `node:sqlite`, `node:test`), plain web page, local SQLite in `data/` (git-ignored). One npm package: `@anthropic-ai/sdk`. Repo: private GitHub `mamakochina/betterwrite`.

**Run:** `npm start` (http://localhost:3000), `npm test`, `npm run test-essays` (calls the AI, costs a few cents).

**Files**
- `server.js`: web server and API: `POST /api/analyze`, `GET /api/ledger`, `GET /api/export`, `POST /api/import`. Serves only `public/`.
- `analyze.js`, `prompt.js`, `validate.js`, `patterns.js`, `config.js`: AI analysis. Model name, effort and word limits are in `config.js` (single config line). Output is checked by schema and by `validate.js`. Every call is logged to `ai_calls` (tokens and estimated cost).
- `guided-fix.js`, `guided-fix-routes.js`, `hint-ai.js`, `public/guided-fix.js`: the guided fix. Under each of the top 2 issues, a button opens a hint ladder (locate, category, example on another topic, partial frame), one hint at a time from `POST /api/hint`. Code rejects any hint that contains the full sentence (original or corrected) before the last rung, retries once, then fails. `POST /api/attempt`: the small model (`HINT_MODEL` in `config.js`) labels the attempt correct/error, and code saves it as a `practice` event (all attempts from one feedback screen share one session id). Tests: `test/guided-fix.test.js`, `test/guided-fix-e2e.test.js` (mocked AI; `server.js` exports `{ server, ai }` so tests can swap the AI).
- `warmup.js`, `warmup-ai.js`, `warmup-store.js`, `warmup-routes.js`, `public/warmup.html` + `warmup.js`: the warm-up page. `warmup.js` is pure code (no AI, no DB) that schedules: a pattern with a real-writing mistake comes back 1 day after its last mistake or warm-up, then 3 days after a passed warm-up, then 7 days, then stops after 3 passes in a row. Any error (warm-up or free writing) restarts the ladder; Retired patterns, `other` and patterns without an error are skipped. Up to 3 old sentences per warm-up, one per pattern first, most overdue first. `GET /api/warmup`: the small model (`HINT_MODEL`) rewrites each old sentence into a new topic that keeps the same mistake (an unanswered warm-up is reused, so reloads cost nothing). `POST /api/warmup/answers`: the small model only says correct/error; code saves one `practice` event per answer, all in one session (`warmup-<id>`), and a warm-up can be answered once. Tests: `test/warmup.test.js` (scheduling, edge cases), `test/warmup-e2e.test.js` (fake AI, real routes and database), `e2e/warmup.spec.js` (browser, mocked requests).
- `lessons.json`, `practice.js`, `practice-routes.js`, `public/practice.js`: lessons and the quiz ladder (slice 4, first part). `lessons.json` is the one file to review: for discuss_about, missing_article, subject_verb_agreement, tense_error and wrong_preposition it holds a lesson (under 150 words) and 2 questions each for pick, fill and rewrite, plus a prompt for "write your own sentence". On the ledger page, a pattern whose status is Learning has a "Lesson and practice" section with the quiz (pick, fill, rewrite, own). `GET /api/lessons` sends the questions without answers; `POST /api/practice` checks one answer. Pick, fill and rewrite are checked by code; own is labelled by the small model (`HINT_MODEL`) and code saves one `practice` event per answer (one quiz run = one session, `quiz-<id>`). Practice alone can never retire a pattern (Retired needs a correct use in free writing). A wrong practice answer never counts as a relapse or recent error, and the ledger numbers (errors, opportunities, last seen, examples) count real writing only; practice corrects are shown separately as `practiceCorrect`. Tests: `test/practice.test.js` (mocked AI).
- Profile (target level and goal): `profile.js` saves and loads `{ targetLevel (B1/B2/C1/C2), goal (General/Academic/Professional/IELTS/TOEFL) }` in the new `profile` table (user_id 1). `GET/PUT /api/profile`. First launch: `profile-guard.js` (first script on every page) sends me to `setup.html` when no profile exists; `setup.html` skips ahead once it is saved. `settings.html` (nav bar link) changes it; both use `profile-form.js`. `analyze.js` puts the profile in the analysis prompt (`buildSystemPrompt()` in `prompt.js`) and the answer has a new `target_feedback` field (how the writing compares to the target, what is between me and the next level), shown under the band. The band itself is not changed by the target. The blueprint passes the profile to the topic writer (`blueprint-ai.js`) and C1/C2 targets get harder language frames, and a "Useful vocabulary for your level" list (`vocabFor()`: 3 neutral words for the level plus 2 for Academic/Professional/exam goals, none extra for General, plain code, no AI) (`ADVANCED_FRAMES` in `blueprint.js`; their nouns are blanks so they fit any topic). On the page, only focus, topic, frames and challenge are shown; structure and vocabulary sit in a folded "More help" section; the topic cache key includes the profile. Tests: `test/profile.test.js`, `test/profile-e2e.test.js`, `e2e/profile.spec.js` (the other e2e specs save a profile first). Re-run `npm run test-essays` after this prompt change.
- `ledger.js`: pure status rules (Learning, Improving, Retired) and `summarize()`. No database, no AI.
- `ledger-store.js`: saves, loads, exports and imports events in SQLite.
- `db.js`: opens the database, creates `users`, `ai_calls`, `events`, `warmups`. Every table has `user_id` (always 1 for now). `BETTERWRITE_DB=:memory:` is used by tests.
- `public/`: `index.html` and `script.js` (write and analyze), `ledger.html` and `ledger.js` (ledger page, export and import).
- `public/checks.js`: quiet rule-based writing checks (regex and word counts, no AI): discuss about, people is/was, "I think" 3+, same sentence opener 3 in a row, good/very 3+ each. `rulesToSkip()` turns off a rule when the ledger marks its pattern Improving or Retired. Used by `script.js` and by the tests.
- Blueprint and progress (step 8): `blueprint.js` is pure code. `chooseFocus()` picks the focus pattern from the ledger (skips Retired and "other"; Learning before Improving; then most errors, most recent, alphabetical). `makeBlueprint()` adds a simple structure, 3-4 language frames (4 for Learning, 3 for Improving, so help fades) and a personal challenge ("use it correctly N times, avoiding does not count"). `blueprint-ai.js` asks a small model (`TOPIC_MODEL` in `config.js`) to word ONE topic from the pattern name only; if it fails or answers badly, a built-in topic is used. `progress.js` makes the band-over-time and retired-pattern numbers. New table `analyses` (user_id, session_id, band, date) stores each band; the JSON export now includes it. Routes: `GET /api/blueprint` (topic cached until the next essay), `GET /api/progress`. Pages: blueprint box on `index.html` (`blueprint-view.js`), `progress.html` and `progress.js`. Tests: `test/blueprint.test.js` (selection logic), `test/blueprint-e2e.test.js` (real server, fake AI), `e2e/blueprint.spec.js` (browser, faked API).
- `test/`: validator, ledger rule, ledger store and writing-check tests (61 tests).
- `test-essays/` and `test-results/`: starter essays, and dated results from `npm run test-essays`.

**Ledger rules (numbers are constants at the top of `ledger.js`)**
- Session = one analysis. Several events in one session count as one session. Avoided never counts as correct or as an error.
- Improving: 3+ correct uses across 2+ sessions (practice counts). Retired: 5+ correct across 3+ sessions, at least one in free writing, and no error in the last 14 days.
- Relapse = an error in a new session after 3 correct uses. 1 open relapse moves down one level, 2 or more go to Learning. A relapse never expires; it clears after 2 new correct uses in sessions other than the relapse session. Earlier correct uses still count.
- Summary shows errors (headline) and opportunities (errors + correct). Avoided is separate.

**Quiet warnings (on the writing page):** off by default, a checkbox turns them on. Wavy underlines (drawn on a see-through layer behind the textarea) appear 2 seconds after you stop typing and vanish when you type. A short note line under the box explains them. No pop-ups.

**Known limits**
- Bands were not saved before step 8, so the progress page only shows essays analyzed from now on. The blueprint never picks an Improving pattern while any Learning pattern exists.
- Correct uses (step 9): the analysis now returns `correct_uses` (pattern + full sentence) for the 5 patterns that have a clear "correct use" (`correctUse` in `patterns.js`; not repeated openers, "I think" or "other"). `pickCorrectUses()` in `ledger-store.js` (code, not AI) keeps them only for patterns I have already got wrong in free writing, drops any sentence also tagged as a mistake of that pattern, and keeps at most 2 per pattern per essay. They are saved as `correct` free-writing events, so patterns can now reach Improving and Retired from real writing. Not shown on the feedback page yet. The AI still does not report "avoided".
- The real essay test (`npm run test-essays`) has not been re-run since step 9. Check that the clean essay gets correct uses only where they are real, and that the mistake-heavy essay does not get correct uses for its own errors.
- Cost numbers use Anthropic's price table, so they are estimates (I use a third-party provider via `ANTHROPIC_BASE_URL`).
- A shell variable `ANTHROPIC_BASE_URL` overrides `.env` (a variable already set in the shell wins). If the key is "rejected", check that variable.
- Issues are 0-3 (not 2-3) so a clean essay is not forced to invent errors.

**Safety (checked)** `.env`, `data/` and `node_modules/` are git-ignored. No key is in any commit or tracked file, and nothing in `public/` mentions a key. The browser only talks to this server, never to the AI. The key I pasted in chat earlier should be rotated.
