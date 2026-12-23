# What a shell command writes, reads and removes

`shell-write-policy.mjs` reads the text of a shell command and gives the paths that it writes, reads or removes. It runs no part of the command. Its one git read tells a branch from a file (`git rev-parse`). Its one caller is `hard-rules.mjs`, the owner's four hard rules (T1563).

| Function | What it gives |
|---|---|
| `protectedWrite(text, cwd, open, { protect, home, known })` | the first part that writes into a place of `protect`, and the name of the place |
| `protectedRead(text, cwd, open, { protect, home, known, skip })` | the first part that shows the content of a place of `protect` |
| `destroyParts(text, cwd, { home, known })` | each part that removes a folder tree, moves a path away or throws away uncommitted work, with its paths, and `unread` for a git part whose folder the reader cannot tell |
| `placeHit(path, cwd, open, { home, protect, holds })` | the place that one path of a file tool or a patch hits |

- `protect` is a list of places (`hardPlaces` in `protected-places.mjs`). `open` lists folders inside a place that stay open: the nearer folder wins.
- `WRITES` is the one table of write programs and where their targets come from.
- A target counts through its real path, so a link or `..` does not hide it.
- A folder that holds a place counts only for a program that changes the whole tree, such as `rm`, `find -delete` or `chmod -R`. `cp x ~/` writes beside the places, so it passes.
- For `mv`, only the sources count as removed.
- `git checkout <word>` throws work away when the word names a path of the folder and no commit, or when a second word follows it. A word with `*`, `?`, `[` or a leading `:` is a path, because no branch name can hold these.
- A git command that throws work away in a folder that the reader cannot tell is `unread`, and rule 3 refuses it for every role and place. So is `git worktree remove --force` of an unread path. A literal relative path of a removal counts in the session's folder and in the last folder that the reader could tell (`folders` of `command-reader.mjs`) when it exists there, as a push does (`push-policy.mjs`).
- A plain value that the same command sets is read (`literalNames`). It may start with `~/`, `$HOME/` or an earlier value of the line, but not of the same `export`. A value with a space is not read.
- `test`, `[`, `ls` and `stat` show no content. The pattern of `grep` or `rg` and the message of `git commit -m` are text.

**Limits.** The reader keeps the literal start of a word: `~/.ssh/*` names `~/.ssh`. Else a path with no literal start passes: a variable, a pattern, a run-time path, the `{}` of `find -exec` or `xargs`, a `%` of `xargs -I %`, code inside a script or an interpreter, and a wrapper program that the reader does not know. These are documented limits, not new code (standing order 70).
