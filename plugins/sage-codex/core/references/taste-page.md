# The taste page

Each project has one taste page: the before and after pictures of each changed screen, the owner's words, and at most 10 lines on what the owner likes. The designer reads those lines. The owner does nothing to fill it.

**Keep a pair** right after the merge of a task of kind ui or design that saved both pictures. The before picture is today's screen, the first update picture of the task. The after picture is the last one of the built screen. Record it with `sage log` (in Codex, the `log` tool), in this form:

`sage log T12 "Look: Home page · before updates/R40-1.png · after updates/R42-3.png · The search went first." --why "<the owner's words about it, word for word, or none>"`

- The paths start in the task's pages folder. The tool copies both pictures into the logbook, so the pair stays when the pages folder goes. It refuses a missing picture and one over 400 KB: correct it, and log the line again.
- A new line with the same task and screen replaces the old one on the page.
- With no before picture, such as for a new screen, there is no pair.

**Taste lines** are standing orders for the designer only. Add one from the owner's own words about taste, or when you decide that two picks agree. Name the source and the date, and tell the owner:

`sage standing add "Taste: Few colours. · 2 picks: events 4 Dec, tool list 11 Dec" --for designer`

- After the line, `·` separates where it holds (when not everywhere), its source, and its mark. For the owner's words, the source is `the owner's words, 9 Dec`.
- **One different pick marks the line:** retire it, and add it again with ` · Marked: <the pick and its date> is different` at its end.
- **Two different picks, or the owner's words, take it out:** `sage standing retire <n> --why "<reason>"` (in Codex, `standing_retire`).
- **At 10 lines,** join two before you add one, or ask the owner which one goes out.
- The task's request always wins over a line.

**"Show my taste page":** run `node <the plugin's folder>/core/looks.mjs <the folder that sage logbook prints>`. It writes the page again and prints its place. Show it to the owner with a Page block. In Claude Code, also send the file with SendUserFile, display render. When it prints a `not read:` line, repair that record first, if its pictures still exist, and run it again.
