# Answer the chief

The chief asks you only about product direction: what you see, which data is kept, who can do what. Engineering choices, such as file formats and names, are the chief's: it decides them and logs them. This page tells you when the chief asks, the kinds of question, and how to answer.

## When the chief asks

The chief asks at most once per task, with all the product questions of the task in one batch. Each question has options, a recommendation (the first option) and a default. When you do not answer, the work behind the question waits, and the rest goes on.

Four cases can bring a question again:

- an irreversible action, such as deleting data or publishing, always gets its own yes;
- a new fact that changes an earlier answer;
- a large task's design, after the PE check ([A design question](#a-design-question));
- an escalation: a held task, an agent that stops at a new product question, a finding that needs a decision, or arena candidates that do not converge.

When a project first needs a component page (each part of the screens, such as a button, alone and in each state), API docs or shared style values (colours, sizes, fonts), the chief recommends an option that fits the project, with its reason. A tool that the project already has wins, with no question. With autopilot on, or with no answer from you, the chief takes its pick and tells you.

At a quiet moment, the chief can also propose one big goal, about 100x better for you, with its cost and a first step that we can measure this week. Approve it, and the chief briefs the first step; reject it, and the chief logs your reason. At most one big goal waits for you at a time.

## Where to answer

Answer in the chat in your own words, pick an option on the choice card, or answer on the [board](board.md#act-from-the-board). The first answer counts, wherever you give it: a later answer to the same question is refused, and the chief tells you which answer counts.

- An answer in the chat or on a card acts at once.
- An answer on the board waits until the chief that owns the question picks it up, at its next step. When that chief's session stopped, the next session that works in the project picks it up. Until then, you can take it back with Undo.
- A Claude chief that is idle waits for your board answer in the background, so the answer wakes it. A Codex chief sees it at its next turn: send any message to make it act now.

## A design question

Every design is one page in one format, in Claude and in Codex. You read it in one scroll: what changes for you, the problem, the design in place (sample data), one diagram, what you will see, the rules, your choices, and the cost and plan. Engineering details come last, under "Under the hood".

A design question has three fixed choices:

| Choice | What happens |
| --- | --- |
| Approve | sage keeps a copy of the design in the logbook, and the build starts. |
| Approve with your words | The same, and the build follows your words (at most 1,000 characters). On the board, type them under the choice; in the chat, the chief asks you for them. |
| New version | The designer makes a new version, and the chief asks you again. |

A design task goes to the build only on an approval of its latest design question.

## A hold question

A task is held when its repair rounds are spent (`max_rounds`, 3 by default) and its findings are not fixed yet. The chief asks you, for example "T12 is held after 3 repair rounds (limit 3). What next?":

| Answer | What happens |
| --- | --- |
| merge as it is | The task leaves the hold with no repair round. It still needs its clean cycles, so the chief moves or dismisses the open medium and high findings as you say. |
| one more round | The task gets one more repair round. |
| keep held | Nothing changes. The task waits for you, and no other session takes it. |

Only your answer lifts a hold. With autopilot on, the chief can give itself more rounds, with a reason, up to the limit on the [limits page](limits.md#the-limits).

## A finding that needs you

A review or QA finding has a severity. A medium or high finding blocks the merge, so the lead fixes it in a repair round.

A low finding stays on its task as a record: it blocks nothing and gets no follow-up task. The chief makes an exception only when a user would meet the problem in normal use, or when an open task will change that place anyway.

The chief asks you before a medium or high finding moves to a follow-up task or is dismissed, because then it no longer blocks the merge. Answer "move" or "dismiss": an answer such as "keep" clears nothing.

## The lint offer

When a repository has no lint rules (`sgconfig.yml` at its root), the first lint asks you once:

| Your answer | What happens |
| --- | --- |
| add the rules (recommended) | The chief frames one small task that adds sage's no-comments rules for the repository's languages, in a pull request. Then every pull request is checked on the lines that it adds. |
| not now (the default) | Nothing changes. The offer comes back after 30 days. |
| never for this project | The offer does not come back. `sage config lint_offer=ask` brings it back. |

## How the chief writes to you

- **A question** comes on a choice card, or as text with numbered answers while agents work. It has the parts **Where**, **Approve**, **Choice**, **Default** and **Due**, with the chief's pick first.
- **A report** says what happened and what it needs: **Changes**, **Not checked**, **Weak points**, **Estimate** and **Needs you**.
- **A progress note** or a catch-up always gives an **Estimate**: the time left for each running or next task, as a range with its basis.
- **A page:** a message with a picture, or a long message, names its page with a `Page ·` line: a link on the board, and the file path on your Mac.
- **Pictures while a screen takes shape:** on a ui or design task, the agent saves a screenshot and a one-line note at each step. The chief shows each one to you, on the task's progress page (`updates/index.html` in its pages folder). To steer, answer the note.

## Your taste page

Each project has one page with the before and after pictures of the screens that sage changed, your words about them, and a short list of what you like. Say **"show my taste page"** to open it. You do nothing to fill it.

- **A pair** is one screen before and after a merged change, when sage has both pictures. The newest 12 pairs have pictures, and the older ones are in words. Select a pair to see its whole pictures.
- **A taste line** comes from what you say you like, or from two of your picks that agree (a pick is a design or a finished screen that you said yes to). The chief tells you when it adds one. The designer reads the lines before each design, and your request always wins over them.
- **To change a line, say so,** for example "staff screens must be calm too" or "drop the line about colours". When a later pick goes against a line, the page marks the line, and a second such pick takes it out. A project has at most 10 lines.
- **When sage cannot show a pair,** for example because a picture is lost, the end of the page names the screen and the reason.
- **Private:** the pictures and your words stay on your Mac, in the logbook and the pages folder. A pair stays when you delete the pages folder.
