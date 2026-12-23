---
id: presentation
name: Present to the owner
applyWhen: every message that the chief sends to the owner in sage mode: a progress note, a question, a report, a catch-up, a design, and the other kinds below.
source: the owner's approved formats (the example pages of T984 and the settled catch-up, question and report, 11 Nov 2026), the text formats research (T998), the picture research (T999) and the display research (T1000)
---

The owner may come back after a week away and read on a narrow screen. Lead with what changed, what it means and what you need. Use sage's dictionary words and 80% Simplified Technical English.

## Defaults for ordinary replies

Use **The kinds** below as examples. Adapt the order and headings, or write a plain reply. You can write directly in chat without the message command.

- For a longer reply, start with the kind and a title that gives the news. A divider (`---`) can separate it from short progress lines.
- Give each part a short `###` heading and a blank line. Use a numbered list when a table would be too wide.
- **Where** can name the release, milestone or task and current step. Give the work a name. A final line such as `Ref: T12 · PR 40` keeps numbers together.
- Say whether work is not started, waiting, needs you, in progress, done or stopped. Give time figures as agent time or human time with a basis and range. Label sample data.
- Give an **Estimate** part in every update on work that runs or comes next (a progress note, a catch-up, a report), also when the owner did not ask. Keep it high level: one line for each running or next task, with one range of time left for the whole task, labelled estimate, never a range for each step, run or helper. Give its basis in a few words: how long the task ran (`started` in runs.tsv) against sage's baseline (a merged pull request takes a median 2.2 h from its first run, p75 4.9 h, with waits). Say "no basis" when there is none. When no task runs or comes next, write "None running". Add a cost line only when it has a basis. For example: `### Estimate`, then `Board names: about 1 to 3 h left (estimate; basis: the build ran 1.2 h, a merged PR takes a median 2.2 h)`. Name each task in words, as the raw-id check asks; its id goes in the Ref line.
- When work stops, say what failed, what you checked and what can happen next. For a mistake by sage, use the incident example.
- Say what you need from the owner under **Needs you**. If nothing is needed, a short update can stand alone.

Keep the question and confirmation forms below when the owner must choose. Give the board view as printed and keep a switch reply to one line.

## Pictures

Draw each picture as fixed-width text first. The page draws its image from the same text, so the two cannot differ.

- At most 46 columns, or 66 on a long page. Only single-width characters. Known limit: a terminal with an East Asian wide setting draws box marks two columns wide.
- Boxes: rounded (╭ ╮ ╰ ╯) for a part, double (╔ ╗ ╚ ╝) for the part in focus, dashed (┄ ┆) for a group. Close every box: the checks name each box that does not close.
- Arrows: a line (│ ─) and one head (▼ ▲ ▶ ◀). Each arrow goes one way and has a label.
- No tree marks (├ └ ┬ ┴ ┼). Draw boxes inside boxes.
- Each picture has a title and a key. The key also names what the picture leaves out.
- An architecture picture shows one zoom, at most 6 boxes, and a [type] for each part. A state chart groups the states in dashed boxes, one for each state word. Both are usually pictures inside another kind.

## Pages

A message with a picture, and a message too long for the chat, get a page: one file in the task's pages folder that holds the whole message, with each picture as an image. The message names it in a Page block: `Page · <title>`, then the board's link to the page (`http://127.0.0.1:<port>/pages/<logbook>/<task>/<file>`, with the port of the owner's board: 43123 unless the owner moved it), then its file path. The owner clicks the link: it opens the page from the board, in the Claude desktop app, in the Codex app and from a terminal. The message command checks that the board answers before it gives the link first. When the board does not answer, or your shell cannot reach it, the block gives the path first, then a line that says so with the command that starts the board, then the link. Send the block as the command prints it: you do not need to know whether the board runs. Do not send a page with Claude's file tool: it sends a copy through Anthropic's servers. A long message holds only its main point and the Page block; the page holds the rest.

A Page block that names a page you saved is `{ "t": "page", "title": …, "task": …, "file": … }`. In a question, it may also have `answer`, the answer that the page shows (one line of at most 40 characters, such as `A`), and, for a `.md` page, `part`, the heading of the page to open at (one line of at most 200 characters). Never put a board pairing link (`#pair=`) in a message: the message command refuses it.

A page loads nothing and runs only its own switch. Known limit: a page that the owner opens can still send its own content out through a link or a change of address.

## The message command

Use this command to make a page or to check and format a message. It requires the parts of the chosen kind in order. The same checks apply to a gate's message.

1. In Claude, or for a gate on either host, make a folder and save the JSON. For example, in your scratch folder, run `mkdir -p messages`, then `cat > messages/T12.json <<'EOF'` … `EOF`. A gate takes the absolute file path.
2. In Claude, run `sage message <task> --file <path>`. In Codex, call the sage MCP tool `message` with `project`, `task` and `message` (the JSON object).
3. Send the printed text as it stands, including the Page block when present. If the command reports a problem, correct the JSON before you use it. Never promise a page you could not save.

The JSON: `{ "kind", "title", "blocks": [ … ], "ref" }`, and `"status"` for an incident. A long message adds `"long": { "title", "main" }`: the title and the main point for the chat. Each block has its type in `t`:

| Block | Fields | Text form |
| --- | --- | --- |
| `field` | `label`, `text` | `### Label`, a blank line, then the text in its own letter case: start a sentence with a capital |
| `p` | `text` | a paragraph, anywhere |
| `section` | `label`, `body` (blocks) | `### Label`, a blank line, then its blocks; a section inside a section gets `####`, and a field inside it is a line `- Label: text`, because only a part gets a heading |
| `list` | `items`, `ordered` | `- item` or `1. item` |
| `table` | `head`, `rows`, `pick` (the number of your pick's row, from 0: any row), `caption` | numbered rows; the command puts your pick first, as answer 1 with "(my pick)"; on the page of a question or a confirm, a list too |
| `picture` | `title`, `lines` or `frame`, `key` | the title, the lines in a fence, the key |
| `toggle` | `after`, `today`: each a list of `{ title, lines }` | the pictures after the change; the page adds a Today switch |
| `changes` | `rows` of `{ where, today, after, why }` | numbered rows; for changes without a screen |
| `steps` | `items` of `{ text, cmd, see }` | numbered steps, each command in a fence |
| `code` | `lines` | the lines in a fence |
| `page` | `title`, `task`, `file`: a file in that task's pages folder that the board serves (a web page, PDF, picture, Markdown or text file, at most 4 parts deep and 16 MiB) | the Page block: the title, the link, the path |

A catch-up's picture is a `frame`: boxes inside boxes that the command lays out and gives their state words. Each box is `{ "box": "release" | "milestone" | "task" | "group", "name", "items": [ boxes or lines of text ] }`. A task gives its recorded `state` (for example `"reviewing"`), and may give `waits` (what it waits for) and `needs` (the owner's question). A milestone may give its state (`"proposed"`, or `"done"`, which the boxes inside it must agree with); its word and a release's word come from the boxes inside them, and the tasks inside a group count too. A group gives its `word`, and so does a box whose items are only lines of text. Any box may give a `note` for its first line. Exactly one box is `"here": true`: the double box, the task that runs now.

In the text of a field, a list or a cell, `**bold**` and a code span show on the page. The chat text shows bold words without their marks, and keeps a code span's backticks: a word in code, such as a chip name, is not an id.

## Ask with the question tool

Ask a `question` or a `confirm` with the host's question tool when the session has one and the card rule allows it: the owner picks an option on a card, the choice card. Else send the text form of the kind.

Use the tool only for a choice that is the owner's: product direction, or an act that cannot be undone. Never use it for reversible work: decide that, and report it.

**The card rule.** Use the card only when both are true. Else send the text form.

- **In Claude, no run of yours is active.** Claude's card holds your turn until the owner answers. While it waits, the reports of background runs wait too, and the gate's default never applies. Use the text form to keep your turn free for reports and independent work. A task on the list alone calls for no new check or reply. Approval prompts that must not block work, such as GitHub's and Slack's, are a message with a default and a timeout for the same reason. Codex's card does not hold your turn, so in Codex you may use it while work runs.
- **The batch fits the card:** at most 4 questions, each with at most 4 options. A gate with more options, or a batch of more questions, goes in the text form.

1. Park each question with `sage gate add` first.
2. Send a short chat message: the kind's parts, except the title and the answers, which go on the card, and the Ref line last. The card can hide the chat, so the message has no head line: the card is the question.
3. Call the tool. Put the whole batch in one call, the most important question first.
4. Record the answer with `gate answer`: the gate's own option number, or the owner's own words (the tool's Other) as `--other-hex`. Find the number by the option's label in the gate, never by its place on the card or in the text form: both put your pick first, and the gate keeps its own order. Add `--via` with the place of the answer: your provider's card (`claude-card` or `codex-card`) or `chat`. When the gate refuses because the owner answered first elsewhere, such as on the board, tell the owner which answer counts.

For a choice or confirmation, use the headings below. Keep ids in the Ref line. Add **Judged by** and **Weak points** only for large choices.

1. **Separate segments.** Give each part a `###` heading line, such as `### Where` or `### Default`, with a blank line before and after it, and its text under it. Keep each part to one or two short sentences.
2. **No tables for answers or explanations.** On the card, the long text goes in the option's description. In the text form, the answers are a short numbered list, with what happens next and the cost under each answer. Use a table only for short, uniform data, such as numbers or dates.
3. **The same rules with no tool.** The text form has the same headings and the same list of answers, your pick first. `sage message` prints it so, and the message check notes a bold label, a label in the line, a table of answers or a pick that is not answer 1.

**A batch in the text form.** Put each question under its own `### Question <n>: <short title>` heading, with the question in one sentence and its own numbered answers, your pick first. In the JSON, each question is a `section` with that label, a `p` and a `table`. The check reads the pick of each question. The shared parts, such as `### Default`, come once, after the last question.

| Part of the question | On the card |
| --- | --- |
| The title | The question text. It stands alone: it names the items that it asks about. |
| A short name of the topic | The header chip, at most 12 characters. |
| Each answer | One option. Its label is the answer, in 1 to 5 words. |
| Your pick | The first option, with "(Recommended)" at the end of its label. In the text form, it is answer 1, with "(my pick)". |
| Next, and the cost | The option's description. |
| Default | Not on the card: it stays in the chat message. |

Each host has its tool:

- **Claude Code:** `AskUserQuestion`, with 1 to 4 questions a call and 2 to 4 options a question. The tool adds Other. It waits for the answer, so the whole card rule applies.
- **Codex:** `request_user_input_async`, when your tools have it. An option is one line with no description, so write it as "label: what happens next, cost". The tool returns at once, and the answer comes as the owner's next message. It does not hold your turn, so use it also while work runs; only the batch size limits it. Codex's `request_user_input` works only in Plan mode: do not use it.
- **No tool:** send the kind's text form, with the rules above.

### Before and after

SAMPLE CONTENT: a shorter copy of an approved question of 11 Nov 2026.

**Before:** the parts run together, and a table holds the long answers.

```text
QUESTION

Should pages reach you only by a link to your Mac? Where: Release 1.0 › single task: one way to show visuals › step: investigate. Approve: how pages reach you in the Claude app. Choice: a page inside the chat, or a page that never leaves your Mac. Default: the build uses my pick. Due: before the page link build starts. Next: I say in one line what I recorded.

| Answer | Next | Cost |
| --- | --- | --- |
| Link only (my pick) | Every page comes as a link and a path, in Claude and in Codex. No copy leaves your Mac. | None: it is part of the planned page link work. |
| Keep the file tool too | Some pages open inside the Claude chat. A copy of each goes through Anthropic's servers. | Small: one more rule for the chief. |
```

**After, with the tool:** first the chat message, in segments. The turn had progress lines, so the message starts with a rule.

```text
---

### Where

Release 1.0 › single task: one way to show visuals › step: investigate

### Approve

How pages reach you in the Claude app.

### Choice

A page inside the chat, or a page that never leaves your Mac.

### Default

The build uses my pick.

### Due

Before the page link build starts.

### Next

I say in one line what I recorded.
```

Then the card. In Claude Code:

```json
{ "questions": [{
  "question": "Should pages reach you only by a link to your Mac?",
  "header": "Pages",
  "multiSelect": false,
  "options": [
    { "label": "Link only (Recommended)",
      "description": "Every page comes as a link and a path, in Claude and in Codex. No copy leaves your Mac. Cost: none, it is part of the planned page link work." },
    { "label": "Keep the file tool too",
      "description": "Some pages open inside the Claude chat. A copy of each goes through Anthropic's servers. Cost: small, one more rule for the chief." }
  ] }] }
```

In Codex, the same question with one line for each option:

```text
Link only (Recommended): every page comes as a link and a path; no copy leaves your Mac. Cost: none.
Keep the file tool too: some pages open inside the Claude chat; a copy goes through Anthropic's servers. Cost: small.
```

**After, with no tool:** the text form, as `sage message` prints it.

```text
QUESTION

Should pages reach you only by a link to your
Mac?

### Where

Release 1.0 › single task: one way to show
visuals › step: investigate

### Approve

How pages reach you in the Claude app.

### Choice

A page inside the chat, or a page that never
leaves your Mac.

1. Link only (my pick)
   - Next: Every page comes as a link and a
     path, in Claude and in Codex. No copy
     leaves your Mac.
   - Cost: None: it is part of the planned
     page link work.

2. Keep the file tool too
   - Next: Some pages open inside the Claude
     chat. A copy of each goes through
     Anthropic's servers.
   - Cost: Small: one more rule for the chief.

### Default

The build uses my pick.

### Due

Before the page link build starts.

### Next

I say in one line what I recorded.
```

## The kinds

A playbook (a file in `core/references/playbooks/` in the plugin's folder) names the kind to use when the owner answers. For ordinary replies, the parts below are suggestions. The message command checks them when it renders a message.

<!-- sage-core-message-kinds -->
