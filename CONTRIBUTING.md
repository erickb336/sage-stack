# Contributing to sage

This page tells you how to change sage: which files are sources, how to build and check them, and how sage credits pstack. An agent that works on sage also reads [AGENTS.md](AGENTS.md), which has the same rules in short form.

To report a security problem, do not open an issue: see [SECURITY.md](SECURITY.md).

## The folders

| Path | What it is |
| --- | --- |
| `packages/` | The sources: shared core, the Claude Code and Codex parts, and the board server. |
| `plugins/sage/`, `plugins/sage-codex/` | The built plugins for Claude Code and Codex. Never edit them by hand. |
| `principles/`, `writing/`, `preferences/` | The principles (adapted from pstack, and sage's own), the writing standard, the dictionary and the author's working preferences. |
| `docs/` | The guides, the design pages, the dry run report and the README's graphics: see the [docs index](docs/README.md). |
| `scripts/` | The build, the checks, the tests, and the scripts that draw the graphics and take the board screenshots. |

## Sources and build output

Edit only the sources. The build makes everything else, and `npm run check` fails when a built file differs from its sources.

| Edit these sources | Never edit by hand |
| --- | --- |
| `principles/`, `writing/`, `preferences/` | `plugins/sage/` and `plugins/sage-codex/` (the built plugins) |
| `packages/` (shared code, and each provider's hooks, agents and skills) | `instructions/core.md` (built from `preferences/` and `writing/`) |
| `scripts/graphics.mjs` (draws the README's graphics) | `docs/assets/*.svg` (drawn by the script) |
| `scripts/board-shots.mjs` (takes the board screenshots) | `docs/assets/board-*.png` and `learn-*.png` (taken by the script) |
| `scripts/board-tour.mjs` (records the tour of the board) | `docs/assets/board-tour.mp4` (recorded by the script) |
| `scripts/board-clip.mjs` (films the two board clips of the README) | `docs/assets/board-story-*.webp`, `board-still-*.png` and `board-tabs-*` (filmed by the script) |

To add a principle, add `principles/<name>.md`. A principle adapted from pstack has `source: pstack principle-<name>`, with the credit and the pstack version and commit that it was checked against (see [Credit](#credit)).

To export a name from core, add one line to `packages/sage-core/index.mjs`, at its place in sorted order: `export { name } from "./module.mjs";`. `npm run check` fails on a line with two names and on a line out of order. So two pull requests that each add an export change different lines, and they merge with no conflict.

## Change it

1. Install the pinned build dependencies. Installed plugins do not need this step.

   ```sh
   npm ci --ignore-scripts
   ```

2. Edit a source.
3. After a change to a graphic, draw the graphics again:

   ```sh
   npm run graphics
   ```

4. Build:

   ```sh
   npm run build
   ```

5. Run the checks:

   ```sh
   npm run check
   ```

   The checks do these things:
   - They check the README's limits, its links and sage's word check.
   - They run the tests of the no-comments rule set in [`packages/sage-core/lint/`](packages/sage-core/lint/README.md), with `ast-grep test` from the pinned `@ast-grep/cli` devDependency.
   - They scan `packages/`, `scripts/` and `.github/` with that rule set, and fail on each comment that is not an allowed directive. The scan skips each folder that `SCAN_EXCLUSIONS` in `scripts/lint-rules.mjs` lists, with its reason.

   To remove the comments of your change:
   1. Commit your change.
   2. Run `node scripts/strip-comments.mjs`.
   3. Run `node scripts/comment-proof.mjs`. For each file that the strip changed, it checks that the code tokens and the minified code (for YAML, the parsed value) did not change. It must report 0 failed.
   4. Put a reason that a reader needs in a name, a test name or a doc, never in a comment.

6. Run the tests. CI runs the check and the tests on each pull request. It runs `npm test` in 10 parts at the same time: each part runs a tenth of the tests of each long test file, and each other file runs in exactly one part. CI runs on Ubuntu 24.04, not on `ubuntu-latest`, because Playwright 1.55.1 has no headless shell for Ubuntu 26.04 (`ubuntu-latest` since 2026-10-19). The last job of the workflow, `check`, passes only when every other job passed. The protection of `main` requires that job by its name, so keep the name.

   Before each push, run the build, the check and each test file that tests or reads your changed files, each file alone. To find most of these files, run `git grep -l <file name> -- scripts`, also with a phrase that you changed in a text. You need no full `npm test` on your computer: CI runs it on each push to a pull request. When CI fails, repair the failure on the same branch.

   ```sh
   npm test
   TEST_SHARD=2/10 npm test                  # one CI part
   node --test scripts/lead-agent.test.mjs   # one test file, with all its tests
   node scripts/test-commands.mjs --list     # the files of npm test; add browser for npm run test:browser
   ```

   `scripts/test-commands.mjs` (the runner of `npm test`) takes these arguments. With `npm test`, put them after `--`, for example `npm test -- --shard 2/10 --list`.

   | Argument | What it does |
   | --- | --- |
   | `browser` | Use the files of `npm run test:browser`. |
   | `--list` | Print the files, and run nothing. |
   | `--shard <n>/<m>` | Run only CI part n of m, also the part's share of each long file. `TEST_SHARD=<n>/<m>` does the same for `npm test`, and for a long file alone: `TEST_SHARD=2/10 node --test scripts/sage.test.mjs`. |
   | `<file filter>` | Use only the files whose path contains one of the filters, for example `sage-hook.`. A filter that matches no file runs nothing and exits with 1. |
   | `--all` | Use every file. Give it with a `--test-<option>` that runs every file, for example `npm test -- --all --test-name-pattern=board`. |
   | `--test-<option>` | Give the option to `node --test`, for example `--test-name-pattern=board` or `--test-concurrency 1`. The word after an option that takes a value goes to node, and is not a filter. For `--test-shard`, use `--shard`. |
   | `--help` | Print the usage, and run nothing. |

   Any other option runs nothing: the runner prints the usage and exits with 2. Every file runs only with no argument (as `npm test` and CI do), with `browser` alone, or with `--all`. A filter that every file path contains (such as `test` or `c`), a `--test-<option>` without a filter, and an empty argument run nothing: the runner prints the usage and exits with 2. So a run with your real `HOME` never starts the full suite by mistake. With `--shard`, a filter may pick the whole part.

   To add a test file, add `scripts/<name>.test.mjs`. There is no list of test files to edit: `npm test` runs each `scripts/*.test.mjs` file, and `npm run test:browser` runs each one with `browser` in its name instead. `scripts/test-commands.mjs` holds this rule, and its `BROWSER_JOB` names each other file of `npm run test:browser`, with its reason. `npm run check` fails on a test file in another folder, because no test command runs it. Make `import "./test-env.mjs";` the first import of the file: this test setup keeps tests away from your real home folder and settings, and `npm run check` fails without it.

   A long test file takes `test` from `splitTest` in place of `node:test`: `import { splitTest } from "./test-split.mjs";`, then `const test = splitTest();`. Each CI part then runs a share of its tests, and `scripts/test-split.test.mjs` proves that the parts together run each test exactly once.

7. Run the browser tests of the board. They are not in `npm test`, so that it stays fast. They use the Chromium headless shell of the pinned `playwright` devDependency. `npm ci` downloads no browser, so install it once:

   ```sh
   node scripts/browser-prerequisite.mjs setup
   npm run test:browser
   ```

   To run one file: `node --test scripts/board-app-browser.test.mjs`. Every browser test checks the same prerequisite before it starts a board or browser. The check requires matching Playwright 1.55.1 packages, the expected headless shell executable and its installation completion marker. It refuses `BOARD_BROWSER_PATH`; another cached revision is not a substitute. Tests never install a browser or skip an assertion when setup is incomplete.

   Setup uses the pinned Playwright installer, with `pw:install` diagnostics. It keeps stdout and stderr through the child's close event. A ten-minute deadline requests termination through that child handle, unless its exit was already observed. Setup then waits at most ten seconds for close. A signal request or progress at 100% proves no completion. If close does not arrive, setup fails with cleanup unknown; its output snapshot covers the bounded wait. Do not start another installer until the host resolves that unknown cleanup. A direct child's close does not prove that every descendant stopped.

   The prerequisite checks installation files. Only a successful browser startup and close checks that the browser can run on this host. CI uses a fresh Linux environment, installs with the same `node scripts/browser-prerequisite.mjs setup`, and runs `npm run test:browser` after `npm run check`. CI installs no system packages: the GitHub runner image already has the browser's libraries, and an apt update there depends on every outside package source of the image. Agents use their own scratch home and browser cache; they do not borrow the owner's browser or cache.

   Run test commands in their own process and environment. `scripts/test-env.mjs` disables global Git configuration on purpose. Keep publication in the invoking authenticated context, outside that test process and its scratch home. Do not copy credentials or change Git configuration to publish from a test environment.

## The README and the docs

- The README is a short front page. `npm run check` holds it to 150 lines, a first screen that answers what sage is and its status, a link to the releases page, and relative links that resolve. A longer text goes into a page under `docs/`, listed in the [docs index](docs/README.md).
- **No history file.** The repository keeps no `CHANGELOG.md` and no change files, because an agent that arrives fresh reads old history as current fact. Git history and the merged pull requests are the record. A task pull request says what changed for users in its description, in plain words. `npm run check` fails on a `CHANGELOG.md` or a file in a `changes/` folder: delete it, and put its text in the pull request description.
- **Prior art.** sage leaves the practice of one change file per pull request, as in [changesets](https://github.com/changesets/changesets) and [towncrier](https://github.com/twisted/towncrier) fragments, and of a changelog file in the repository. It follows [GitHub's generated release notes](https://docs.github.com/en/repositories/releasing-projects-on-github/automatically-generated-release-notes), which draw the notes from the merged pull requests, as [release-please](https://github.com/googleapis/release-please) also does for its release notes. So each change is written once, in its pull request, and no file in the tree goes stale.
- **Release notes, for the chief.** Each release gets one set of notes, on the [releases page](https://github.com/erickb336/sage-stack/releases). At a release:
  1. Draft the notes from the pull requests that merged since the last release. GitHub's generated release notes are the default, so sage needs no new tool. This command makes a draft and saves nothing: `gh api --method POST repos/erickb336/sage-stack/releases/generate-notes -f tag_name=<new tag>`. After the first release, add `-f previous_tag_name=<last tag>`. The answer has a name and a body, with one line for each merged pull request.
  2. Rewrite the draft in plain words for users. Group the lines by what changed for them, leave out the changes that users do not see, and keep the task numbers.
  3. Show the notes to the owner, and ask before anything is published. A GitHub release and its tag are published, so only the owner's yes starts `gh release create <tag> --title <name> --notes-file <notes file>`. Do not use `--generate-notes` there: it publishes GitHub's draft as it is.
- The word table of [Concepts](docs/guide/concepts.md) and the table of [Principles](docs/guide/principles.md) come from the build: edit `writing/dictionary.md` or the principles, then run `npm run build`.
- Write at about 80% of Simplified Technical English ([writing/ste-80.md](writing/ste-80.md)), with sage's words from [writing/dictionary.md](writing/dictionary.md). `npm run check` fails on a flagged word.

## The board screenshots

The board screenshots of the [board guide](docs/guide/board.md) and [Learn sage in 5 minutes](docs/guide/learn-sage.md) come from `scripts/board-shots.mjs`. It writes sample logbooks (made-up data, from `scripts/fixtures/board-app.mjs` and `scripts/fixtures/board-walkthrough.mjs`) to a temporary folder, starts a board server on a free port with the built app, and opens each page in Playwright's Chromium. Each shot is at laptop width (1280 by 800 CSS pixels; the narrow shot is 390 by 844) and 2x, and carries a SAMPLE DATA label. It uses the same browser as the browser tests (step 7 above):

```sh
node scripts/board-shots.mjs
```

`npm run check` fails when a PNG is missing, or when the sample data changed after the last screenshots. It does not compare pixels.

## The board clips

The README shows the real board in motion: two clips, each an animated WebP, in dark and in light. Film a clip again after a visible change of the board, not after each one: a new recording adds about 5 MB for each clip to the history. One command writes every file. With a name, it writes only the files of that clip, and `--help` lists the names and the files:

```sh
npm run clip
npm run clip -- tabs
```

- **What they show:** in `story`, one request goes from a card to "Merged", with one answer from you (`scripts/board-clip-films.mjs`). In `tabs`, the pages Now, Needs you, Agents and Results each answer one question (`scripts/board-tabs-films.mjs`). The look around the board is in `scripts/board-clip-stage.mjs`. The first frame equals the last, so that the loop has no visible cut.
- **To add a clip,** add it to `CLIPS` in `scripts/board-clip.mjs`: its first page, its sample data, and its files. A `.webp` file holds the whole film, and a `.png` file holds its last frame. A clip with no `now` films today.
- **A still** is for a person who turned motion off, and for a browser with no WebP.
- **Why WebP:** an iPhone and Safari show an AVIF with one key frame slower with each frame. The film has 15 frames a second at 1080 px. `scripts/board-clip-webp.mjs` writes only the changed rectangle of each frame. Do not use `img2webp`: it skips small changes of colour, so a slow fade leaves old blocks on the picture.
- **What it reads:** its own sample logbooks (`scripts/fixtures/board-clip-data.mjs` and `board-tabs-data.mjs`), in a temporary folder. The answer goes to a stand-in for the state tool.
- **It stops** when a frame shows the temporary folder, the home folder or the user name.
- **It needs** `cwebp` and `webpmux` of libwebp on PATH (macOS: `brew install webp`), and stops before it films when one is missing. It uses Playwright's Chromium, or the browser in `BOARD_BROWSER_PATH`. CI films it only at a few frames a second, and writes no file.
- **Before you commit,** watch each clip that you filmed. A test fails when a moving picture of the README is not an animated WebP, or is larger than 2.5 MB. If a clip is too large, lower `QUALITY` in `scripts/board-clip-webp.mjs`.

## The board tour

The README links a film of the board, `docs/assets/board-tour.mp4`, because GitHub does not play a video of the repository in a README. Record it again after a board change:

```sh
npm run tour
```

- **What it shows:** eight scenes, each with its caption (`CAPTIONS` in `scripts/board-tour.mjs`): Now, a question on Needs you, the answer, then Work as a board, a task beside it, Time, Order and the jump box. It is an H.264 MP4 of at most 60 seconds. When its length changes, change the length in the README too.
- **What it reads:** the sample logbook of the screenshots, in a temporary folder, through a board server on a free port with the built app.
- **The answer is not written.** The film clicks an answer, and the board server gets a stand-in for the state tool that says yes and does nothing. So the film shows what a browser shows, and no logbook changes.
- **It records frame by frame,** 20 frames a second, so the film does not depend on the speed of the computer. ffmpeg adds the window, with its SAMPLE DATA label, and the caption under the board.
- **It stops** when a frame shows the temporary folder, the home folder or the user name.
- **It needs** ffmpeg 6 or later on PATH, or its path in `FFMPEG` (macOS: `brew install ffmpeg`; Debian or Ubuntu: `sudo apt-get install ffmpeg`). It uses Playwright's Chromium, or the browser in `--browser <path>` or `BOARD_BROWSER_PATH`. `--frames <folder>` keeps the frames in a new or empty folder. CI does not record it.

For board QA, `node scripts/board-sample.mjs <empty folder>` writes sample logbooks (made-up data), with sample agent slots for the Agents page. It prints the board sources as JSON.

## The reviewer replay

The reviewer replay measures one reviewer definition on past heads. It reviews 20 heads that had a known real problem and 5 clean heads, 2 times each, and scores the result. Use it to compare a changed reviewer with today's code reviewer: change only the definition, and keep the manifest and the scoring.

- `scripts/replay/manifest.json` holds the picks: the task, the pull request, the head and base SHAs, and for a known problem its finding (key, severity, file, cause and class). `node scripts/replay.mjs check` refuses a pick whose brief holds its known finding.
- Each review is a headless Claude Code process (`claude -p`) in a scratch copy of the head. It gets the definition and its skills as its system prompt, and a brief with the task's goal, its acceptance lines and the diff from base to head. It has no Edit or Write tool. Its home folder, its Claude Code settings and its sage home are in the output folder. Claude Code's sandbox lets its commands write in two places only: its own scratch folder in the output folder (the head copy, its home and its plugin copy), and its own temporary folder, `/tmp/sage-replay-<random>` (`CLAUDE_CODE_TMPDIR` and `TMPDIR`). The script removes both when the review ends. A known limit: Claude Code uses that temporary folder only while the path is short (44 bytes in Claude Code 2.1.332; its docs give no number). For a longer path, Claude Code gives the commands the temporary folder that all sessions share (`/tmp/claude-<uid>` on macOS). The script's path is under that limit, but a later Claude Code version can lower it. It reads its own copy of the definition's plugin folder (the definition, its skills and the files they name) in that folder, so no review can change the input of another review. Claude Code removes the login token from the environment of the review's commands (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`). Background commands are off, so a review cannot end its turn to wait for a test run. A complete report (a RESULT, and a FINDINGS field with its findings) counts also when the time limit (45 minutes) stops the process after it. A half report never counts. The minutes of a review stop at its report.
- A judge model reads each review of a known head and says whether the review names the known problem: the same file and the same cause. A hand check of 10 trials measures the judge. The hand check must be blind: the person who checks reads the reviews and the known problems, never the judge's answers.
- Recall counts a known problem that a review names at medium or high, because only those stop a merge. The false-alarm rate counts the reviews of clean heads with a medium or high finding. Two measures show how much two reviews of one head differ. `noiseKnown` counts the known heads whose two reviews differ on the known problem at medium or high. `noiseAny` counts the heads whose two reviews differ on any medium or high finding: the stop rule for a build replay in [Speed trials](docs/guide/reference.md#speed-trials) uses it. Each rate has its 95% Wilson range.
- The replay stops when the reviews have spent the budget (25 M weighted tokens by default). It also stops at half of the reviews when their cost shows that all of them would spend more.

To rerun the replay for a changed reviewer:

1. Set `CLAUDE_CODE_OAUTH_TOKEN` (a token from `claude setup-token`) or `ANTHROPIC_API_KEY` in the environment. The replay never reads or writes `~/.claude`.
2. Run the replay with the path of the changed definition and a new, empty output folder outside the repository:
   ```sh
   node scripts/replay.mjs run --reviewer <path to the changed agent file> --out <folder>
   ```
3. Write the hand check, blind to the judge. For 10 trials of known heads, read the review in `<folder>/trials/` and the known problem of its pick in the manifest. Write your own answer for each to `<folder>/hand-check.json`, as `[{"trial": "<trial id>", "hit": true}]`. Do not open `<folder>/judge/` before you write all 10 answers. Then score again:
   ```sh
   node scripts/replay.mjs score --out <folder>
   ```
4. Compare `<folder>/scores.json` with the numbers of the baseline on the [reviewer replay page](docs/evals/reviewer-replay.md). For recall, the spread between two reviews is `noiseKnown` (3 of 16 known heads in the baseline). For any medium or high finding, it is `noiseAny` (8 of 20 heads). A difference smaller than that spread is not a measured change.

The same `run` command continues after a stop: it skips each trial that has a result. `--only <id,id>` reviews only some picks. `--trials`, `--parallel`, `--budget`, `--model` and `--timeout-minutes` change the defaults: 2 trials, 4 reviews at a time, 25000000 weighted tokens, opus and 45 minutes for each review.

## Credit

sage's principles come from pstack, by Lauren Tan (poteto), under the MIT licence. sage keeps its own text of each principle in `principles/`, and it does not copy or sync pstack.

- Each principle's `source` line names its pstack principle, and the pstack version and commit that its text was checked against, for example `checked against pstack 0.15.36 at commit 0bb6f37`.
- pstack's MIT licence is in [principles/LICENSE-pstack](principles/LICENSE-pstack). The build puts it in each plugin as `LICENSE-pstack`.
- The [baseline table](docs/guide/principles.md#baseline-against-pstack) gives the state of each principle against that commit.
- To check against a later pstack, compare each text by hand and adapt it in `principles/`. Then update the baseline table and the version and commit in each `source` line.

pstack's own modes (poteto mode, orchestrate, autopilot) stay out, because sage mode is the orchestration layer here. Another pstack skill comes in only when it works in Claude Code and has a test.

## Design pages

- [Separate provider packages](docs/design/provider-packages.md): the Claude Code and Codex plugins, and the shared core.
