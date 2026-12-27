# Principles

A principle is a short rule for one kind of moment, for example "test behaviour, not implementation" when you change a test. In sage mode, each role agent starts with the principles of its role.

<!-- The principles table comes from principles/: edit them there, then run npm run build. -->

There are 13 principles: 12 come from pstack, by Lauren Tan (MIT), and 1 is sage's own. sage keeps its own text of each one. The baseline below compares each text with pstack's latest text.

<details>
<summary><strong>All 13 principles</strong></summary>

| Principle | Apply when |
| --- | --- |
| attack-the-premise<br>*from pstack* | two or more fixes that share one premise have failed the same check or review |
| boundary-discipline<br>*from pstack* | reviewing or writing validation, error handling or framework adapters |
| build-the-lever<br>*from pstack* | the work is not trivial: edits, migrations, analyses or checks |
| delusion-protocol<br>*sage's own* | you make a recommendation of any kind (a design, a plan, an investigation, a proposal, a task, a follow-up or a next step), or you set a goal |
| exhaust-the-design-space<br>*from pstack* | a new interaction or an architectural choice has no precedent in the code |
| experience-first<br>*from pstack* | you make a decision or a recommendation of any kind: product, UX, scope, technical, process or cost |
| explain-the-number<br>*from pstack* | you plan a measurement, or you trust, report or act on a number that you measured: a speedup, a regression, a throughput, a latency or an eval result |
| fix-root-causes<br>*from pstack* | debugging a failure or repairing a finding |
| laziness-protocol<br>*from pstack* | settling a plan, a design or a build, refactoring, judging a diff's size, or tempted to add an abstraction, a layer or a threaded signal |
| model-the-domain<br>*from pstack* | you write stateful logic, or code branches a lot or repeats an assumption about a shape across files |
| never-block-on-the-human<br>*from pstack* | tempted to ask "should I do X?" about reversible work |
| prove-it-works<br>*from pstack* | before declaring a task done, or when judging a claim that something works |
| test-behavior-not-implementation<br>*from pstack* | writing, changing or keeping a test |

Under each name, a note says where its text comes from:

- "from pstack" is sage's text of a pstack principle, in sage's writing standard. Its status against pstack's latest text is in the [baseline](#baseline-against-pstack) below. Its `source` line names the pstack version and commit that its text was checked against.
- "sage's own" has no pstack source.

</details>

<!-- The end of the principles table. -->

Agents seldom load a skill by themselves, so each **role** brings its principles:

- A Claude Code agent loads them from the `skills:` list of its agent file.
- A Codex role agent gets them in its role text, and a lead gets the path of each one to read. The Codex chief gets the paths of its principles from the mode hook.
- One map in core, `ROLE_PRINCIPLES` in `packages/sage-core/roles.mjs`, says which role gets which principle. `npm run check` checks the agent files against it.
- A role brings at most 3 principles, so that each agent starts with less text. `npm run check` refuses a fourth. One principle has no role, `attack-the-premise`: the state tool names it when a repair fixed none of its findings.

Outside sage mode, no hook gives a principle: name one in your request, for example "apply prove it works".

## Baseline against pstack

sage's principles come from pstack, by Lauren Tan (MIT). sage keeps its own text of each one, and nothing syncs it with pstack. Instead, a review compares each text with pstack's latest text by hand, and this table records the result.

- **Checked against:** pstack 0.15.36, at commit `0bb6f379f2c3cd07c92a4e0bfa815ffa773bd4f3` of [github.com/cursor/plugins](https://github.com/cursor/plugins), on 2026-11-09 (task T935). pstack's principles are the same there as at commit `6b03002`, which T924 used.
- **Where the commit is:** each principle's `source` line names the version and the commit.
- **To repeat the check:** compare each text with pstack's text, its references and the pstack skills that took over cut content. Then update the texts, this table and each `source` line. [CONTRIBUTING.md](../../CONTRIBUTING.md#credit) shows how a principle credits pstack.

The status says how sage's text compares with pstack's text:

| Status | Meaning |
| --- | --- |
| matches pstack | The same rules as pstack, in sage's format and writing standard. It is shorter, and it has no links to pstack skills that sage does not have. |
| adapted from pstack | pstack's rules, and sage adds or changes a rule on purpose, for example a Stop rule. |
| sage keeps fuller text | pstack cut its text to little more than its description. sage keeps the rules that pstack dropped, and carries the rules that moved to pstack's description or to another pstack skill. |
| sage only | pstack has no such principle. |

| Principle | pstack version checked | Status | What differs |
| --- | --- | --- | --- |
| attack-the-premise | 0.15.36 (`0bb6f37`) | adapted from pstack | Says "check or review" for pstack's "gate", because a gate in sage is a question for the owner. sage adds: report the premise that you questioned. |
| boundary-discipline | 0.15.36 (`0bb6f37`) | adapted from pstack | sage adds files as a boundary, and a line for reviewers: report input that reaches logic unvalidated. |
| build-the-lever | 0.15.36 (`0bb6f37`) | adapted from pstack | Shorter. sage adds a pointer to its `agent-ready-tools` skill, for a tool that stays in a project. |
| delusion-protocol | none | sage only | The owner's request (2026-12-07): be delusionally optimistic in your ambitions, and show the dream (the highest 100x answer you can imagine) beside the practical option. Never shrink the goal: shrink the first step to one that we can measure this week, and stay honest about facts. Its idea comes from Google X's moonshots, which aim at 10x; sage aims at 100x on purpose. |
| exhaust-the-design-space | 0.15.36 (`0bb6f37`) | sage keeps fuller text | pstack cut its text to one line; the rule stays in its description. sage keeps when it applies and when it does not, and adds a Stop rule. |
| experience-first | 0.15.36 (`0bb6f37`) | adapted from pstack | sage widens it from product, UX and scope trade-offs to every decision and recommendation, with customer obsession and working backwards from Amazon's leadership principles: name the customer first, and say what each option changes for them. sage adds a Stop rule: cut an option that has no benefit for the customer. Shorter. |
| explain-the-number | 0.15.36 (`0bb6f37`) | matches pstack | Shorter. No link to pstack's `benchmark-checklist` skill. |
| fix-root-causes | 0.15.36 (`0bb6f37`) | adapted from pstack | sage adds a Stop rule: stop when the reproduction no longer fails for the reason you found. |
| laziness-protocol | 0.15.36 (`0bb6f37`) | adapted from pstack | pstack cut its text to two rules. Two rules moved, and sage keeps them in the principle: prefer deletion (to pstack's description) and a flat call hierarchy (to pstack's `architect` skill). sage also keeps the rules that pstack dropped (question the threading, remove small leaks, and the test), and adds the owner's request of 2026-12-22: think ahead for the likely next change, but build it only when it is needed or asked for. |
| model-the-domain | 0.15.36 (`0bb6f37`) | matches pstack | Shorter. |
| never-block-on-the-human | 0.15.36 (`0bb6f37`) | adapted from pstack | Takes pstack's new wording (T935). sage widens pstack's "delete production data" to deleting any data, and adds spending money as an irreversible action, as sage's working preferences do. sage adds a last paragraph on how the user steers. |
| prove-it-works | 0.15.36 (`0bb6f37`) | adapted from pstack | sage adds a Stop rule: say what you ran, what you saw and what you did not verify. No link to pstack's `show-me-your-work` skill. |
| test-behavior-not-implementation | 0.15.36 (`0bb6f37`) | matches pstack | Shorter. |
