# To-do: the coach's plan for your day

Approved design: the first sketch, `design/todo-sketch.html` (moments A to D). A more compact second version was tried and declined on 2026-10-24 ("I like the first design better").

Status: **all 3 slices built (2026-10-24)**: the list on Today (live since v58), "Next on your to-do" at the end of each activity with the To-do section in the Problem log (live since v60), and the to-do on every page (not deployed yet).

## The idea in one paragraph

Every day the coach gives you a short list of things to do in the app, in the order to do them. Each line says in one sentence why it is on the list today ("This point stopped 10 of your 14 tries on today's skill."). You open BetterWrite and you know what to do. Each line ticks itself when you have really done it: you never tick anything by hand. When the list is done, the coach shows what moved today, and a new list comes tomorrow.

## Why

- **Your own data.** The research report (`reports/BetterWrite proven writing method.md`) found that you did the warm-up twice, last used Learn on 20 October and had not used Free write since 16 October. The app has good tools, but you mostly use one page. The to-do brings the other tools into your day, at the right moment.
- **The research.**
  - "The schedule should belong to the app, not to the learner." Learners pick the less useful way to practise even after their own scores show it is worse (Kornell and Bjork 2008; Roediger and Karpicke 2006). Evidence: strong.
  - Optional help goes unused, even in big trials. What must be practised belongs in the main flow (Oreopoulos and Low 2026; Robinson et al. 2026). Evidence: moderate.
  - Many short sessions on many days work; minutes per session matter less. Evidence: strong.
  - No rewards or streaks; feedback on what you did well raises interest (Deci, Koestner and Ryan 1999). Missing one day does not break a habit (Lally et al. 2010). Evidence: moderate.
  - A small choice helps a little (Patall et al. 2008), so extras can wait for another day ("Not today"). Evidence: moderate, weaker for adults.
  - Planning dashboards did not predict learning in adults (Sitzmann and Ely 2011), so every line is something you DO (write, type), never "look at a page". Evidence: moderate.
  - **Honest note:** no study tests a to-do list like this one. It is a way to deliver practice that research supports, so we measure whether it works (see the end).
- **Your earlier wish** (22 October): one coach that knows every page, so the app feels connected. The to-do is the first piece of that.

## The rules (code decides, never the AI)

Golden rule 1: code owns what comes next. The list is made by plain code (`todo.js`) from what the app already knows. No AI call, no cost.

### The lines

| Line | Colour | Time | On the list when | Ticks when | Opens |
|---|---|---|---|---|---|
| Fix N of your old mistakes | orange | 2 min | today's warm-up has sentences due | the warm-up is finished ("Skip today" shows "Skipped") | Today, the warm-up card |
| Practise: (move) | pink | 5 min | a thinking point stopped one of your tries in the last 7 days and you have not been Ready in it since (on today's review or skill one stop is enough; on another skill it takes two) | a practice run of that move ends today | the Practice page |
| Review: (skill) | yellow | by stage | Today starts with a review | a task of that skill is passed or closed today | Today, your task |
| Today's skill: (skill) | yellow | by stage | always, until the ladder is done | a task of that skill is passed or closed today | Today, your task |
| Use “(word)” in your writing | violet | no extra time | a word from your bank or Learn is not yours yet (the first "Try to use" phrase) | you use it right today in a task or Free write; once the writing is over without it, it says "Not used this time" | Today, your task |
| Learn 5 words | violet | 5 min | words wait for their second day or a review; or you have not played Learn for 2 days | 5 different words typed today | Learn |
| Free write a paragraph | blue | 15 min | no Free write check for 3 days | a Free write check today | Free write |
| Grammar fix: (pattern) | pink | 5 min | a grammar fix is offered (3+ mistakes of one kind, still learning) and you have not finished one for 7 days | a grammar fix finished today | the grammar fix page |
| C1 level check | green | 20 min | the ladder is done and there was no level check for 28 days (it takes the place of today's skill) | a level check today | Level check |

A task by stage: sentence 5 min, linked sentences 8, short paragraph 12, full paragraph 18, essay 25 (a first guess, to be fixed from real use).

### How the coach picks and orders them

1. **Must do**, in this order: the warm-up, the review, today's skill (or the level check), and the word to use.
2. **Practice moves up.** When the practice trains the point that stopped you on today's review or skill, it is a must-do and comes right before that line: practise the move, then use it at once.
3. **If you have time:** at most 2 extras, picked in this order while the whole day stays about 30 minutes: practice on another skill, Learn with words waiting, Free write, a grammar fix, new words in Learn. A long essay day leaves room for fewer extras. Each extra has "Not today" (and "Put it back").
4. **The coach's line** on top is one sentence about the next line, made by code ("Start with 3 of your old mistakes. Then practise the point that stops you most, and use it straight away in today's skill.").

### Once a day

- The list is made the first time you open the app that day (one per level) and stays the same all day; only the ticks change. It is made from where you were at the start of the day.
- Days follow the server's time zone, like everything else.
- A day you skip is not mentioned. Whatever was due is still due tomorrow.

### What the to-do never does

- No streaks, no points, no record of finished days (golden rule 4). "2 of 5 done" only counts today's list.
- It never changes passes, the ledger or the word bank. A tick means "you did the work today"; passes, secure skills and Owned words follow their own rules.
- No line only asks you to look at a page. No reminders or pop-ups. No AI.

## What it looks like

- **Morning.** A white card on Today, right under the journey card: "Your to-do today", a small bar per line, "0 of 5 done · about 20 min", the coach's line, then one boxed row per line in the colour of the page it opens. The next line is marked and says "Start". Extras sit under "If you have time" with "Not today".
- **Half done.** When Today loads after something is done, the card is folded to one line ("To-do · 2 of 5 done · Next: ..."), so your writing box moves back up. A tap opens it; "Hide" folds it again; your choice is kept in this browser for the day. A line that ticks while you are on the page never folds the card by itself.
- **All done.** A green tick, "All done for today", "Your next to-do comes tomorrow.", "What moved today" (only facts: "You passed ... One more pass on another day makes it secure.") and "Want more? (not on your list)" with the next skill and Free write. Shown open once, folded after.
- **On another page (slice 2).** The end of each activity says "Next on your to-do" with the next line.

## Decided (my picks; say if you want them different)

1. It lives on Today, under the journey card. No new menu tab.
2. A day is about 30 minutes, fixed. No setting.
3. A task closed after 5 tries (or after "Show me a C1 version") ticks as done: you did the work; the ladder still shows it is not passed.

## How we will know it works

The usage log gets `todo_made`, `todo_opened`, `todo_done`, `todo_all_done`, `todo_not_today` and `todo_put_back` rows. After 14 days, compare with the 14 days before: days with a finished warm-up, Learn answers, a Free write check and a practice run; passes per week; how often the whole list is done, and which line is left most often (then the list is too long or the order is wrong).

## Slices

1. **The list on Today. Built 2026-10-24.** `todo.js` (pure rules, constants at the top, `test/todo.test.js`), `todo-store.js` (table `daily_todos`, emptied by a reset), `todo-routes.js` (`GET /api/todo`, `POST /api/todo/not-today`, `POST /api/todo/opened`; Today gets the list with `GET /api/today`), `public/todo.js` and its styles, `test/todo-e2e.test.js`, `e2e/todo.spec.js`.
2. **"Next on your to-do" everywhere. Built 2026-10-24** (`public/todo-next.js`). At the end of the warm-up, a passed or closed task, Learn's round, a practice, a Free write check, a grammar fix and the level check, a row with the next line (moment D of the sketch). Plus a "To-do" section in the Problem log.
3. **The to-do on every page. Built 2026-10-24** (`public/todo-nav.js`). A small block under the menu in the left sidebar, and a "To-do 2/5" button in the top bar on phones, both opening the list.
