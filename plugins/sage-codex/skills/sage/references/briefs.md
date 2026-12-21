# Briefs and reports

The chief gives the lead the full task; the lead gives each specialist its scoped part. Every brief uses these fields at the start of a line:

```text
GOAL        one outcome a stranger can act on
SCOPE       project, task ID, run ID, role, worktree, branch, base/head and exclusive allowed paths
CONTEXT     file pointers and complete earlier reports needed for this work
DECISIONS   the owner's decisions and current mode, known capacity and ownership limits, the scope of any earlier stop and the later decision
ACCEPTANCE  observable pass conditions and required independent review cycles
VERIFY      exact checks, app commands and evidence to retain
BUDGET      the agent time as a range, and the clock time to stop by (read the clock with `date`); at that time, stop and report; in the trial arm of T1433, also the files, the test and a line budget (the chief's role text)
FORBIDDEN   no out-of-scope edits, logbook writes, merge, force-push or publication
REPORT      the report below; define RESULT for this assignment
STANDING    The standing orders apply in full: read them with sage standing --project <absolute project path> --role <the agent's role> before you start.
```

In CONTEXT, require `mcp__sage__standing` with the absolute assigned project and the agent's role after the canonical role read. Replace the path in STANDING. The command is a reference only. Never run bare `sage` in Codex.

Include the available skill names relevant to the assignment and their actual paths. The child reads each needed skill itself unless its content is demonstrably inherited. Do not claim a missing skill or role exists. Include this report contract in every brief; it does not require Claude's report skill.

Name the active approval policy and inspected absolute Node path. Use `git config --get user.email` for the identity read. For repository work, authorize dependency preparation in that worktree, such as `npm ci --ignore-scripts`, with no manifest or lockfile changes. A new worktree does not inherit another worktree's dependencies. Build before tests that import generated plugin files. Import the built provider hooks; source imports of `sage-core` need the build's package resolution.

Scope refusals to the denied action. Keep independent permitted work active, and require a precise NOT VERIFIED entry. Do not turn a refused progress message into a failed test or permission to send another message.

For required documents, follow [canonical and complete section reads](roles.md#canonical-first-read). Keep the canonical role command one complete read. In CONTEXT, name each document's absolute path and expected ending. Give `brief` the [required file metadata](roles.md#long-required-documents) in `required_documents`, including the measured `sections` above 16000 bytes. Include the returned plan unchanged before GOAL. In VERIFY, require complete coverage without truncation and a match to the plan, including every section in order, before and after each read. A failed, missing or changed required read stops that run. The chief or lead checks a fresh brief. Never retry a denied effect through another form.

```text
STATUS        done, blocked or question
RESULT        outcome requested by the brief, such as PASS/FAIL or CLEAN/FINDINGS
EVIDENCE      commands and results; retained artifact paths; task/run IDs and role
FINDINGS      stable key, high/medium/low, location and reproduction for each finding
QUESTIONS     product choices and recommendation
NOT VERIFIED  unchecked behavior, limitations and unresolved owned agents
BRANCH        branch, exact final SHA and PR link when one exists
```

Use `none` for an empty field. End with this report, with nothing after it. Keep it near 2,000 tokens or fewer; put long evidence in named files. Distinguish simulated data, reported success and independently verified results. Do not invent token usage. The chief records actual results and proposed transitions through the CLI.

For `investigate` and `evidence-review`, identify the actual task, run, role and assigned project in the brief and report. A task without a build needs no SHA; use `BRANCH none` when no branch was checked. Preserve `blocked` and `question` outcomes. The chief saves complete reports and records actual outcomes; a saved report alone does not grant `evidence-clean`.

For `designer`, name its artifact paths in the task’s `pages` folder; an arena candidate also gets its exclusive branch and worktree. Name the sage plugin's folder, so that the designer follows the design format (`core/references/design-format.md` there) and the prior-art rule (`core/references/prior-art.md`), and runs its check (`core/design-page.mjs`). Require one page in that format, with the diagrams that fit the design, labelled sample data and screenshots at 1440 px and 390 px. The designer creates files; only the chief records them and saves the complete report.

For `pe`, supply those actual artifacts, the complete designer report and the sage plugin's folder, so that PE checks the prior art by the prior-art rule. PE changes nothing. Preserve its `OK`, `CHANGE` and `QUESTION` results, and any `blocked` or `question` status. A retained report is not a verdict or owner approval. When the design waits for approval, the chief obtains the owner’s design approval before dependent implementation. Name installed acceptance separately from generated-package checks; synthetic examples are not actual role runs.

For `designer`, `pe`, `code-reviewer` and `security-reviewer`, the brief names the plugin's folder and the fragile-pattern rule (`core/references/fragile-patterns.md` there). Pattern 4, a special case that a rule, a table or the data could hold, applies in every project; patterns 1 to 3 apply only to sage's own code. The designer names each fragile pattern in the design's rules part, the PE rates each one `CHANGE` with its structural option, and a reviewer reports each one as a finding of the class `fragile-pattern`.

For `designer`, `pe`, `arena-judge` and `investigate`, the brief asks for the prior art by the prior-art rule (`core/references/prior-art.md` in the plugin's folder). Put the rows of the matching topic of the prior-art index in CONTEXT: `prior_art` with `topic` prints them. When a report names a file of proposed index rows, add them with `prior_art` with `topic` and `file`; the tool refuses a bad row and keeps out a known link.
