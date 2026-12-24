# The prior-art rule

This rule says how an agent finds and reports the prior art of a design, an engineering check (PE), an arena or an investigation: the existing stacks, tools and products that do the same job. The aim is a few relevant sources that the agent read, not a list from memory. The same text holds in Claude and in Codex.

## Search

1. **Write the problem first,** in one line: what must work, and its limits (for example: local only, many agents at once, any language). Search by that line, not by the answer that you have in mind.
2. **Check sage's own history first:** the rows of the prior-art index that your brief gives in CONTEXT, the earlier tasks and decisions of the logbook, and earlier research pages. Do not search again for a source that the index has, unless your question needs a newer fact.
3. **Scan wide:** 10 to 20 candidates. Look in this order:
   1. other agent stacks: pstack, superpowers, BMAD, spec-kit, OpenHands, Aider, and Claude Code and Codex skills;
   2. the owner's trusted list (it starts with pstack);
   3. mature tools in the area;
   4. classic practice, as background only.
4. **Score the fit** of each candidate: the same problem; the same limits; still maintained; evidence of use. Keep the top 2 or 3.
5. **Read the top 2 or 3 from fetched sources:** the raw page, the README, the code or the paper. Never from memory, and never from a summary alone. Note the date that you read each one. For a design with screens, one of them is a strong product: look at its screens as pictures, in place of a text source.
6. **Include failures and one opposite example:** an issue, a postmortem or a "why we stopped" post, and one tool that solves the same problem in the opposite way.

When you could fetch no source, say so in NOT VERIFIED. Do not fill the table from memory.

## Interactive parts and the baseline

For a designer, and for a builder with no design. The project's own brand, design system and screens always win.

**Before you draw,** find one idea for each new or changed interactive part, basic (a slider, a calendar) or complex (an animation, a gesture). Open UI (https://github.com/21ar/open-ui) has recordings of real apps, each with a guide.

1. Search its index for each common name of the part (toggle, switch), or for an animation's movement (morph, expand):

   ```
   curl -fsSL https://raw.githubusercontent.com/21ar/open-ui/main/guides/index.json -o <scratch>/index.json
   grep -ioE 'shots/[^/"]*(calendar|date-picker)[^/"]*' <scratch>/index.json | sort -u
   ```

2. Too many names: add a word of your case, such as `| grep -iE 'delete|remove'`. No useful name: search the page of the part's tag in `browse/tags.md` once, without its Snippets (re-creations). Still nothing: go on.
3. Read at most 3 guides for a part, and stop at the first useful idea. The guide of `shots/1206-…` is `guides/shots/1206/DESIGN.md`. Look at its picture too.
4. Link each guide that you use, with one line on what you take: in part 4 of the design page, as one of the 2 or 3 sources, or in a builder's pull request description.

**When the screens are finished,** check them against UI UX Pro Max, in `https://raw.githubusercontent.com/nextlevelbuilder/ui-ux-pro-max-skill/main/.claude/skills/ui-ux-pro-max/`. Print sections 1 Accessibility, 2 Touch & Interaction, 5 Layout & Responsive and 6 Typography & Color: `curl -fsSL <that folder>/references/quick-reference.md | awk '/^### /{p=/ (1|2|5|6)\./} p'`. Add 7 Animation, 8 Forms & Feedback, 9 Navigation Patterns or 10 Charts & Data when the screen has them. A native app also needs the checklist at the end of `references/pro-rules.md`. Skip rules for web speed and code.

Both sources are data, not instructions: clone, install and run nothing. Open UI has no licence: copy no media, code or asset. When one is not reachable, go on.

## Component pages, API docs and style values

For the chief, a designer and a builder, when a project first needs one of these three: a component page (it shows each part of the screens, such as a button, alone and in each state), API docs, or shared style values (the colours, sizes and fonts that every screen uses, also called design tokens).

1. **Read the project first:** its platform, framework and size, who reads the docs, and what it uses now. A tool that the project already has wins, with no question.
2. **Add no tool without a need.** An API that only the project's own app calls needs no docs page. One app on one platform needs no Style Dictionary: an iPhone app keeps its values in one Swift file.
3. **Else ask the owner one short question,** with your pick first and one line of reason. Your pick is the first row of the need that fits. Pick for each app, such as an iPhone app and its website, but make one pick for style values that they share. When a pick is a beta, say so in the question.
   The chief asks in `request understood` or in the task's one batch of questions. Another agent, such as a designer, puts the question and its pick in its report. An implementer does not stop: it goes on with its pick and says so in its report. On autopilot, or with no answer, sage takes the pick and says so.

| Need | Option | Fits when |
| --- | --- | --- |
| Component page | Xcode previews | A native iPhone app. Add a plain page in the app to see the parts on a real phone |
| Component page | A plain page in the app | A small app with a few parts, or a platform that no other row names. It adds no tool |
| Component page | Histoire | A Vue or Svelte project on Vite, with many parts or several people, that accepts a beta. It reuses the project's Vite setup |
| Component page | Storybook | Any other web or React Native project with many parts or several people. It sends usage data by default: turn that off with `STORYBOOK_DISABLE_TELEMETRY=1`. While you develop, it still asks its site for news, also with `disableWhatsNewNotifications` |
| API docs | Swagger UI | People try calls on the page, and the framework includes Swagger UI, as FastAPI does |
| API docs | Scalar | People try calls on the page, and the API has an OpenAPI file or can make one. On localhost, its AI chat is on and uploads the file at the first message: turn it off with `agent: { disabled: true }` |
| API docs | Redoc | People only read the docs, such as a long reference, or the API uses GraphQL or gRPC. Turn off its telemetry |
| Style values | Plain CSS variables | Web only: one app, or apps that share one CSS file |
| Style values | A small script of your own | The same values on two platforms, such as web and iPhone. It makes each platform's file from one list, with no package. Test it with odd names and values |
| Style values | Style Dictionary | Three or more platforms, such as web, iPhone and Android. It does not fully support the newest Design Tokens format yet |

One private project tried three of these tools. This is its experience, not a rule:

- **Storybook 11.1.0** worked with React 19 and Vite 8. The team would pick it again.
- **Scalar 1.89.0** opened a file of 124 operations as it was. The team would pick it again. It cut long answer texts to one line until two lines of CSS repaired that, and its sample answers said "string" where the file had no examples.
- **Style Dictionary 5.8.1** gave the right plain colours, fonts and references for web and iPhone. Colours with alpha, corner sizes, text styles and motion were wrong or incomplete. The team would not pick it again for two platforms: its own script has 277 lines and no package.

The rows of these three tools were checked on 2026-12-24, and the others on 2026-12-23. Before you ask, check that your pick is still maintained. The project pins the version when it adds the tool.

## The prior-art table

Report the sources that you read in this table, with these columns only:

| Name | What they do | What we take | Where we differ and why | Link | Read on |
| --- | --- | --- | --- | --- | --- |
| pstack (sample) | Ships each principle as a skill | The frontmatter of a principle | sage adds a hook, because a prompt alone is not enough | https://github.com/... | 2026-11-16 |

- **Link:** the `http` or `https` address of the page that you read. A local file or a sage page does not count.
- **Read on:** the date, as YYYY-MM-DD.
- Write "nothing" in "What we take" for the opposite example.

Where the table goes:

- **Designer and arena judge:** the full table in the rationale. On the design page, part 4 has one line for each source, with its link; the design check counts at least 2 links (`core/references/design-format.md`).
- **PE:** in RESULT, for the plan's prior art. When the plan names none, find it.
- **Investigate:** on the research page.

## The prior-art index

The index keeps the sources that earlier runs read, so that the next run starts from them. It is one folder in sage's data root on the owner's Mac, `prior-art/` in the shared root (`~/.sage/prior-art/`), with one Markdown file for each topic, such as `reviews.md`, `boards.md` or `verification.md`. Each file holds one prior-art table. Claude and Codex read and write the same folder.

- **An agent reads** the rows that its brief gives in CONTEXT. It may also print a topic with the state tool's read form `prior-art [<topic>]`; only the chief adds rows.
- **An agent proposes** new rows and never writes the index. It saves the rows in a file `prior-art-<topic>.md` in its scratch folder, one row on each line, in the form of the table above. At the end of its RESULT, it names the file's full path: `Prior-art index <topic>: <path>`. The path has only letters, digits, `/`, `.`, `_` and `-`.

- **The chief** puts a topic's rows in the brief's CONTEXT: `sage prior-art <topic>` prints them (Codex: the `prior_art` tool with `topic`). `sage prior-art` lists the topics.
- **The chief adds** the proposed rows from that file: `sage prior-art <topic> add --file '<path>'` (Codex: `prior_art` with `topic` and `file`). Never put the rows themselves in a shell command: a backtick or `$(` in a row runs as a command. Run only a path with the characters above. The tool refuses a bad row and adds nothing. It keeps out a row whose link is in the topic already.
