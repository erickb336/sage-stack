# Sage package boundaries

Sage has one shared rule system and one adapter for each host. The adapters
translate native events into shared operations. Core decides the shared rules;
the adapter translates the result back into the host's response format.

```mermaid
flowchart LR
  Claude[Claude events and tools] --> SC[sage-claude]
  Codex[Codex events and tools] --> SX[sage-codex]
  SC --> Core[sage-core public API]
  SX --> Core
  Core --> State[Task state, logbook and shared rules]
```

| Package | Owns | Must not own |
| --- | --- | --- |
| `sage-core` | Task states and the state tool, the logbook, board data, role rules and role text, the principles of each role, briefs and reports, the chief's text, command reading and shared policy | Native tool names, host event formats, model names, host configuration paths, installation or hook responses |
| `sage-claude` | Claude identity and events, command fields, native responses, model defaults, hook manifests, launcher and installation | A second implementation of shared task or role rules; Codex code |
| `sage-codex` | Codex transport, identity evidence, event records, command fields, native responses, configuration, hook manifests and installation | A second implementation of shared task or role rules; Claude code |

## Data and authority

A provider verifies the native actor and event before calling core. Model text
cannot select an actor or provide authority. Core receives explicit project,
session, task, run, role, and operation data. Its decisions never depend on a
native event name. Core owns the logbook; a provider owns the native evidence
that ties an actual child to its task and run (the run line of a Claude brief,
or the task name of a Codex child).

Provider settings supply storage roots and supported model defaults. Core does
not read a host's profile or import a host adapter. A project uses one shared
logbook for both providers, or a logbook in each provider's root. The board
reads every provider's logbook.

Shared role and chief text belongs in core. Provider bindings supply commands,
setup, and delivery details. Instructions describe the rules; executable policy
and tests must enforce rules that matter.

## Imports and build output

A provider imports shared code only from `sage-core`. It must not import a core
file by relative path or subpath, or import the other provider. Use ESM imports
and re-exports, including literal dynamic imports; CommonJS `require` of core
is not supported. Core imports its
own modules and platform libraries. Its public entry point is `index.mjs`.

`npm run check` analyzes static imports, re-exports, literal dynamic imports,
and literal require calls with esbuild. It rejects package-boundary violations
without running package code. It also rejects module URLs that could bypass
package resolution. The build uses a pinned ES module lexer to rewrite public
core imports in either quote style, without rewriting comments or string data.
Computed module paths are outside that analysis;
never derive a code path from model text or a native tool request.

The build creates `plugins/sage/` from core plus the Claude adapter, and
`plugins/sage-codex/` from core plus the Codex adapter. Those folders are output,
not another source layer. Tests run each bundle outside the checkout.

## What core holds

Task state, the state tool, the board, role rules and role text, the principles
of each role, brief and report reading, the command reader and the shared
policies live in core. The shared policies are the four hard rules
(`hard-rules.mjs`), the merge-command reading, the push rule, the agents'
state-tool rule, the agent `gh` list, the stash and process rules, and the mode
phrases. Both providers call them.

The sandbox reader (`sandbox-state.mjs`) reads the sandbox keys of Claude Code's
settings and of Codex's `config.toml`, kept as data. It names no host
configuration path: each provider passes the places of the files
(`sandboxPlaces`), and both providers pass the same places, so that the status
command shows both providers from either plugin. It never writes those files.

The protected places (`protected-places.mjs`, T1518) are one table of the 17
places that no agent command may write. Hard rule 1 of the hook, `sage sandbox
entries` and the probe all read it. The probe
(`skills/sage/probe.mjs` in each plugin) runs inside the sandbox, because the
state tool is an excluded command. The lines of a place follow the kernel's
walk: each link on the way, in its real folder, and the end or its first missing
part. The same walk follows each link directly inside a place, and no deeper
link. No line is the home folder or a folder above it. The probe touches each
line, a link itself too, and what is directly inside a place.

The shared command policy takes a trusted state-tool path from each provider.
A recognized merge is only a candidate; mode, role and ledger checks still decide
whether it can run. An omitted path grants no state-tool text exception.

The shared push policy receives a synchronous branch reader and a refusal message.
Missing branch evidence keeps the existing Claude behavior; Codex must use a
reader that throws when it cannot verify the branch.

The four hard rules (`hard-rules.mjs`, T1559) are one module that both hooks
call before their other checks, with the act (a shell command, a file write or
read, a state-tool call, a message or a merge) and the caller (role, task, run,
the logbook roots, both providers' config folders and the plugin folder). It
answers with the rule's number, its name for the refusal log, `deny` or `ask`,
and the text. Rule 1 reads the protected places table with a read column
(`hardPlaces` in `protected-places.mjs`); rule 2 calls the push policy and the
agent gh list; rule 3 holds the table of each role's own place; rule 4 holds the
first upload and the default branch move (`first-upload.mjs`, moved from the
Claude hook). A hook that can ask the owner passes `ask: true`; the Codex hook
cannot, so the module refuses there with the command for the owner. No
other guard of a hook refuses a call, except the answers of the start record
(a queued run, a lead with no run, an agent that already runs) and, in Claude Code,
to a state tool write that names another chief. When the hook or
core fails, `fault-rule.mjs` loads with no other module: it refuses only a call
that can touch a hard rule. In Codex, when the gate itself does not load or
answer, the launcher (`launch.mjs`) refuses only a merge or a push.

The Claude hook still holds rules that only Claude can run, such as the
start record and the stop notes. Move such a rule into core behind an explicit
operation contract when the other provider needs it. Keep native identity and
event correlation in each provider. Do not move native transport code into core
merely to reduce adapter size.

Migrate a rule with its callers and tests in one pull request; do not keep two
copies, or claim that moving it fixes an open finding.
