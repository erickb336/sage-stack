# Working on sage

- **Edit the sources only:** `principles/`, `writing/`, `preferences/`, and `packages/` (shared code and provider sources).
  - Never edit build output: `plugins/sage/`, `plugins/sage-codex/`, or `instructions/core.md`.
  - A pull request description says what changed for users. At a release, the chief drafts the notes on the [releases page](https://github.com/erickb336/sage-stack/releases) from the merged pull requests and asks the owner before it publishes them (see CONTRIBUTING.md).
  - Core must not name provider models or settings. The sandbox reader (`packages/sage-core/sandbox-state.mjs`) reads sandbox keys as data. Check each key against the provider's docs when you change it.
  - In each adapter, `sandboxPlaces` gives both providers' sandbox file locations and `legacyRoots` may name both providers' logbook settings. Keep the locations the same in both adapters. No other adapter code names the other provider's settings.
  - The board (`packages/sage-board`) reads both providers' logbook settings (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `SAGE_HOME`). Only its Markdown renderer imports a vendor package on the server (`markdown-it`). The browser app uses React, with React Flow in the graph. Its two core files are `state-words.mjs`, the one table of state words, marks and object labels, and `board-page.mjs`, the page's model of levels and deltas.
  - Run `npm run build`, then `npm run check`. Before each push, run `npm run before-push`: it builds, checks, and runs the tests that read your changed files. CI runs `npm test`.
- **Principles:**
  - `ROLE_PRINCIPLES` in `packages/sage-core/roles.mjs` is the one map of each role's principles.
  - A principle adapted from pstack names the pstack principle and commit in its `source`. sage keeps its own text and does not sync pstack.
  - Credit the source.
- **Hooks:**
  - The Claude hooks are hand-written.
  - Only verified events go in the Codex hook manifest.
- A rule that matters goes into code (the sage hook or the state tool), with a test. An instruction in a prompt alone is not enough.
- The routes, states and verdict kinds live in the state tool. The design page and the chief's instructions describe them; change all three together.
- Change the README's graphics in `scripts/graphics.mjs`, then run `npm run graphics`. Never edit an SVG by hand.
- Write at 80% of Simplified Technical English (`writing/ste-80.md`). Use sage's approved words from `writing/dictionary.md`.
