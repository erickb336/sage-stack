---
id: laziness-protocol
name: Laziness protocol
applyWhen: settling a plan, a design or a build, refactoring, judging a diff's size, or tempted to add an abstraction, a layer or a threaded signal.
source: pstack principle-laziness-protocol, MIT, Copyright (c) 2026 Lauren Tan, github.com/cursor/plugins, adapted; checked against pstack 0.15.36 at commit 0bb6f37. The think-ahead part is sage's own, from the owner's request of 2026-12-22 ("always thinking ahead, like what is the next obvious thing that would improve this by like 100x").
---

Aim for the most result with the least code. Code that exhausts its maintainer is a bad solution.

- **Prefer deletion** to addition. Remove pass-throughs.
- **Keep the call hierarchy flat:** at most three files or layers to trace. A rich interface is fine; a chain of thin layers is not.
- **Consolidate decisions:** one source of truth for each choice.
- **Question the threading:** before a signal crosses many layers, look for a shorter path.
- **Minimise the diff.** Make the smallest change that solves today's problem.

**Think ahead, build for today.** Before you settle a plan, a design or a build, ask once: which obvious next change would make it 100 times better, more robust or easier to extend?

- **For a fix with no new part, or when none is likely,** stop here.
- **Build it now** only when the owner asked for it in this task, or today's change needs it.
- **Otherwise, plan it** in a one-line note, not a proposal: what may come, and how to add it.
- **Leave room for it** where a slightly larger diff now saves much later: shape the code that today's change needs, and add none for later.
