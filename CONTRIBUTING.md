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
| `scripts/board-walkthrough.mjs` (records the board walkthrough and the tour) | `docs/assets/board-walkthrough-*.gif` and `board-tour.mp4` (recorded by the script) |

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

   A branch made before the no-comments sweep (PR 540) has comments that main does not have. See [A branch from before the sweep](#a-branch-from-before-the-sweep).

6. Run the tests. CI runs the check and the tests on each pull request. It runs `npm test` in 10 parts at the same time: `node --test` sorts the test files by path and gives each file to exactly one part. CI runs on Ubuntu 24.04, not on `ubuntu-latest`, because Playwright 1.55.1 has no headless shell for Ubuntu 26.04 (`ubuntu-latest` since 2026-10-19). The last job of the workflow, `check`, passes only when every other job passed. The protection of `main` requires that job by its name, so keep the name.

   Before each push, run `npm run before-push`. It finds the CI failures that your own change causes, without the full suite:
   - It runs `npm run build` and `npm run check`, with their size limits.
   - It runs each test file that your branch changed, in full.
   - It runs each test file that names a file that your branch changed since its merge base with `origin/main`, including the built files. In a part file of a split test file, only the tests that name the file run, unless the shared code of the split file names it.
   - It runs each test file that has a phrase of 5 words that your change removed from a text, such as a regex on a reworded line, and each test file that runs the check on a copy, where more text can cross a size limit.
   - Each file runs alone, with the `TEST_SHARD` of its CI part. A browser test file that stops because the pinned browser is not installed is listed as skipped, not failed.
   - It fails when a change is in no commit, because a push carries only commits.

   It prints one line for each step and each test file, with the reason that picked the file. Add `--list` to see the files and run nothing, or `--base <commit>` to compare with another commit. It does not replace CI: a test that reads your change only through other code can still fail there. Its time depends on the change: a change to a file that many tests name, such as `package.json`, `AGENTS.md` or `CONTRIBUTING.md`, picks each of those test files, which can be most of `npm test`.

   ```sh
   npm test
   TEST_SHARD=2/10 npm test                  # one CI part
   node --test scripts/lead-agent-2.test.mjs # one numbered file of a large test file
   node scripts/test-commands.mjs --list     # the files of npm test; add browser for npm run test:browser
   ```

   `scripts/test-commands.mjs` (the runner of `npm test`) takes these arguments. With `npm test`, put them after `--`, for example `npm test -- --shard 2/10 --list`.

   | Argument | What it does |
   | --- | --- |
   | `browser` | Use the files of `npm run test:browser`. |
   | `--list` | Print the files, and run nothing. |
   | `--shard <n>/<m>` | Use only CI part n of m: the same files that `node --test --test-shard` gives that part. `TEST_SHARD=<n>/<m>` does the same for `npm test`. |
   | `<file filter>` | Use only the files whose path contains one of the filters, for example `sage-hook-1.`. A filter that matches no file runs nothing and exits with 1. |
   | `--all` | Use every file. Give it with a `--test-<option>` that runs every file, for example `npm test -- --all --test-name-pattern=board`. |
   | `--test-<option>` | Give the option to `node --test`, for example `--test-name-pattern=board` or `--test-concurrency 1`. The word after an option that takes a value goes to node, and is not a filter. For `--test-shard`, use `--shard`. |
   | `--help` | Print the usage, and run nothing. |

   Any other option runs nothing: the runner prints the usage and exits with 2. Every file runs only with no argument (as `npm test` and CI do), with `browser` alone, or with `--all`. A filter that every file path contains (such as `test` or `c`), a `--test-<option>` without a filter, and an empty argument run nothing: the runner prints the usage and exits with 2. So a run with your real `HOME` never starts the full suite by mistake. With `--shard`, a filter may pick the whole part.

   To add a test file, add `scripts/<name>.test.mjs`. There is no list of test files to edit: `npm test` runs each `scripts/*.test.mjs` file, and `npm run test:browser` runs each one with `browser` in its name instead. `scripts/test-commands.mjs` holds this rule, and its `BROWSER_JOB` names each other file of `npm run test:browser`, with its reason. `npm run check` fails on a test file in another folder, because no test command runs it.

   The three largest test files each run as numbered files: `scripts/sage-tests.mjs` as 10 (`scripts/sage-1.test.mjs` to `scripts/sage-10.test.mjs`), `scripts/lead-agent-tests.mjs` as 10 and `scripts/sage-hook-tests.mjs` as 20. Each numbered file sets its number and imports the large file. The large file takes `test` from `splitTest` in `scripts/test-split.mjs`, so numbered file k of n runs tests k, k + n, k + 2n and on. Because the count of numbered files is a multiple of the 10 CI parts, each CI part runs the same share of each large file. `scripts/test-split.test.mjs` proves that the numbered files run each test exactly once, and that each CI part gets the same count of them.

   To split another large test file `scripts/<name>.test.mjs`:

   1. Rename it to `scripts/<name>-tests.mjs`.
   2. In it, replace the import of `test` from `node:test` with `const test = splitTest(10, globalThis.<NAME>_PART);`, with `splitTest` from `./test-split.mjs`. Use a multiple of 10.
   3. Add `scripts/<name>-1.test.mjs` to `scripts/<name>-10.test.mjs`. File k has two lines: `globalThis.<NAME>_PART = k;` and `await import("./<name>-tests.mjs");`.
   4. Run `node --test scripts/test-split.test.mjs`. Its message names the cause and the fix of a wrong count or number.

7. Run the browser tests of the board. They are not in `npm test`, so that it stays fast. They use the Chromium headless shell of the pinned `playwright` devDependency. `npm ci` downloads no browser, so install it once:

   ```sh
   node scripts/browser-prerequisite.mjs setup
   npm run test:browser
   ```

   To run one file: `node --test scripts/board-app-browser.test.mjs`. Every browser test checks the same prerequisite before it starts a board or browser. The check requires matching Playwright 1.55.1 packages, the expected headless shell executable and its installation completion marker. It refuses `BOARD_BROWSER_PATH`; another cached revision is not a substitute. Tests never install a browser or skip an assertion when setup is incomplete.

   Setup uses the pinned Playwright installer, with `pw:install` diagnostics. It keeps stdout and stderr through the child's close event. A ten-minute deadline requests termination through that child handle, unless its exit was already observed. Setup then waits at most ten seconds for close. A signal request or progress at 100% proves no completion. If close does not arrive, setup fails with cleanup unknown; its output snapshot covers the bounded wait. Do not start another installer until the host resolves that unknown cleanup. A direct child's close does not prove that every descendant stopped.

   The prerequisite checks installation files. Only a successful browser startup and close checks that the browser can run on this host. CI uses a fresh Linux environment, installs with the same `node scripts/browser-prerequisite.mjs setup`, and runs `npm run test:browser` after `npm run check`. CI installs no system packages: the GitHub runner image already has the browser's libraries, and an apt update there depends on every outside package source of the image. Agents use their own scratch home and browser cache; they do not borrow the owner's browser or cache.

   Run test commands in their own process and environment. `scripts/test-env.mjs` disables global Git configuration on purpose. Keep publication in the invoking authenticated context, outside that test process and its scratch home. Do not copy credentials or change Git configuration to publish from a test environment.

## A branch from before the sweep

PR 540 removed every comment from the sources. Strip the files that a branch made before it changed, with main's script, so that the merge has only real conflicts. Both scripts work in the git repository of the current folder, so run each command at the root of your worktree:

1. Commit your work.
2. In a checkout of main that has PR 540, run `npm ci --ignore-scripts`.
3. Run `git fetch origin`. If `git diff --name-only --diff-filter=d origin/main...HEAD` lists no file, skip to step 5. Else strip the files that your branch changed, and no other file: `node <main checkout>/scripts/strip-comments.mjs $(git diff --name-only --diff-filter=d origin/main...HEAD)`.
4. Run `node <main checkout>/scripts/comment-proof.mjs HEAD`. It must report 0 failed, except for a YAML file whose `run:` block lost a shell comment: that file always fails, so check its change by hand with `git diff HEAD -- <file>`. Each line that changed must only have lost a `#` comment. A file type with no proof, such as `.json`, is "not proved" and does not fail.
5. Commit, then run `git merge origin/main`. In a conflict, take main's side of each line that only lost a comment.
6. Run `npm ci`. The merge brought the tools of the strip and the proof into `package.json`.
7. If `git diff --name-only --diff-filter=d origin/main...HEAD` lists no file, skip to step 9. Else strip your branch's files again: `node scripts/strip-comments.mjs $(git diff --name-only --diff-filter=d origin/main...HEAD)`. It removes the comments that the merge brought.
8. Run `node scripts/comment-proof.mjs HEAD`. It must report 0 failed, except for a YAML file whose `run:` block lost a shell comment: check that file by hand, as in step 4.
9. Run `npm run build` and `npm run check`, then commit.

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

The board screenshots of the README, the [board guide](docs/guide/board.md) and [Learn sage in 5 minutes](docs/guide/learn-sage.md) come from `scripts/board-shots.mjs`. It writes sample logbooks (made-up data, from `scripts/fixtures/board-app.mjs` and `scripts/fixtures/board-walkthrough.mjs`) to a temporary folder, starts a board server on a free port with the built app, and opens each page in Playwright's Chromium. Each shot is at laptop width (1280 by 800 CSS pixels; the narrow shot is 390 by 844) and 2x, and carries a SAMPLE DATA label. It uses the same browser as the browser tests (step 7 above):

```sh
node scripts/board-shots.mjs
```

`npm run check` fails when a PNG is missing, or when the sample data changed after the last screenshots. It does not compare pixels.

## The board walkthrough

The README's board walkthrough, `docs/assets/board-walkthrough-dark.gif`, comes from `scripts/board-walkthrough.mjs`. Make it again after a board change:

```sh
npm run walkthrough
```

The full tour of every board page, `docs/assets/board-tour.mp4`, comes from the same script. The README links it under the walkthrough. Make it again after a board change:

```sh
npm run tour
```

- It writes the sample logbook of the screenshots (`scripts/fixtures/board-app.mjs`) to a temporary folder and starts a board server on a free port, with the built app.
- It pairs a Playwright browser at 1320 by 800 pixels and plays one fixed path of three scenes: the Overview, a zoom on Needs you, and a click that opens one task. The clip is about 9 s long and loops.
- It records frame by frame, 20 frames a second: for each frame it sets the zoom, the cursor, the click ring, the caption and any fade, then takes one screenshot. So the clip does not depend on the speed of the machine, and the text stays sharp in a zoom.
- ffmpeg puts a window frame around each frame: a title bar with a SAMPLE DATA label, and a caption band under the board. So the label and the caption never cover board text.
- The board server of the walkthrough refuses every write, so the script never runs the state tool.
- It stops when a frame shows the temporary folder, the home folder or the user name.
- The tour adds an archived sample project, and plays nine scenes in the dark theme: the Overview, zooms on Needs you and Sessions, then Tasks, one task, Agents, Pull requests, Stats and the Archive. It is about 53 s long, an H.264 MP4 of about 1.6 MB. A video in the repository does not play in a GitHub README, so the README links the file.
- It needs ffmpeg 6 or later, to write the GIF and the MP4: on PATH, or its path in `FFMPEG` (macOS: `brew install ffmpeg`; Debian or Ubuntu: `sudo apt-get install ffmpeg`).
- It uses Playwright's Chromium, or the browser in `--browser <path>` or `BOARD_BROWSER_PATH`. `--theme dark` or `--theme light` makes one GIF; `--frames <folder>` keeps the frames in a new or empty folder, to compare two runs.
- Each GIF is about 5 MB. CI does not run it. Two runs make the same frames, except for the clock times on the board.

For board QA, `node scripts/board-sample.mjs <empty folder>` writes sample logbooks (made-up data), with sample agent slots for the Agents page. It prints the board sources as JSON.

## The reviewer replay

The reviewer replay measures one reviewer definition on past heads. It reviews 20 heads that had a known real problem and 5 clean heads, 2 times each, and scores the result. Use it to compare a changed reviewer with today's code reviewer: change only the definition, and keep the manifest and the scoring.

- `scripts/replay/manifest.json` holds the picks: the task, the pull request, the head and base SHAs, and for a known problem its finding (key, severity, file, cause and class). `node scripts/replay.mjs check` refuses a pick whose brief holds its known finding.
- Each review is a headless Claude Code process (`claude -p`) in a scratch copy of the head. It gets the definition and its skills as its system prompt, and a brief with the task's goal, its acceptance lines and the diff from base to head. It has no Edit or Write tool. Its home folder, its Claude Code settings and its sage home are in the output folder. Claude Code's sandbox lets its commands write in two places only: its own scratch folder in the output folder (the head copy, its home and its plugin copy), and its own temporary folder, `/tmp/sage-replay-<random>` (`CLAUDE_CODE_TMPDIR` and `TMPDIR`). The script removes both when the review ends. A known limit: Claude Code uses that temporary folder only while the path is short (44 bytes in Claude Code 2.1.332; its docs give no number). For a longer path, Claude Code gives the commands the temporary folder that all sessions share (`/tmp/claude-<uid>` on macOS). The script's path is under that limit, but a later Claude Code version can lower it. It reads its own copy of the definition's plugin folder (the definition, its skills and the files they name) in that folder, so no review can change the input of another review. Claude Code removes the login token from the environment of the review's commands (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`). Background commands are off, so a review cannot end its turn to wait for a test run. A complete report (a RESULT, and a FINDINGS field with its findings) counts also when the time limit (45 minutes) stops the process after it. A half report never counts. The minutes of a review stop at its report.
- A judge model reads each review of a known head and says whether the review names the known problem: the same file and the same cause. A hand check of 10 trials measures the judge. The hand check must be blind: the person who checks reads the reviews and the known problems, never the judge's answers.
- Recall counts a known problem that a review names at medium or high, because only those stop a merge. The false-alarm rate counts the reviews of clean heads with a medium or high finding. Two measures show how much two reviews of one head differ. `noiseKnown` counts the known heads whose two reviews differ on the known problem at medium or high. `noiseAny` counts the heads whose two reviews differ on any medium or high finding: the stop rule for a build replay in [Speed trials](docs/guide/using-sage.md#speed-trials) uses it. Each rate has its 95% Wilson range.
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

- [Rules held in code](docs/design/rules-in-code.md): every rule that the hook and the state tool hold.
- [Separate provider packages](docs/design/provider-packages.md): the Claude Code and Codex plugins, and the shared core.
