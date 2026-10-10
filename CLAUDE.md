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
1. Write + analyze: text box (120-250 words), word count, submit. AI returns schema-validated JSON: a CEFR-style band, 2-3 strengths, top 2-3 issues, and tagged mistakes with quoted spans.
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
