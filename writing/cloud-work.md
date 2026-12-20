---
id: cloud-work
name: Work on a cloud
applyWhen: you deploy to, change, tear down or debug a service on a cloud (AWS, Google Cloud, Azure, Cloudflare, Fly.io or another provider), or you design, review or test such work.
source: this kit's own words; the debugging habits adapt the AWS agent toolkit's rules file and its aws-investigation skill (github.com/aws/agent-toolkit-for-aws, Apache-2.0), the superpowers systematic-debugging skill (github.com/obra/superpowers) and Google SRE "Effective Troubleshooting" (sre.google/sre-book/effective-troubleshooting); the failure-mode list follows BMAD's production readiness template (github.com/bmad-code-org/BMAD-METHOD)
---

This guide is for each agent on a task that touches a cloud: the chief, pe, the lead, the implementer, qa and each reviewer. A cloud costs money while it runs, and one wrong command can delete live data. Follow its five parts; the provider's own toolkit gives the commands.

pe, the lead, qa and the reviewers have no Skill tool, so they read this guide by its path: `skills/cloud-work/SKILL.md` in the plugin folder. On a cloud task, the chief names the path in each brief of pe and of the lead, and of evidence-review when an investigation touches a cloud. The lead names it in each brief of qa, code-reviewer, security-reviewer and ux-reviewer.

The owner's asks come first, and this guide does not repeat them: see "Ask before anything you cannot undo" in the working preferences, and the chief's rule that each deploy needs the owner's yes, also on autopilot.

**1. Before the first deploy**

Check these once for each project. pe checks them in the design. The chief puts each missing one in a question for the owner.

- **Spend alert and spend limit.** The owner sets both in the provider's billing settings. Where the provider has no hard limit, the owner sets its nearest control. Do not deploy until both exist.
- **A deploy role with least rights.** The deploy uses its own role or token, with only the rights that it needs. Never use the owner's own sign-in or an admin user. The owner makes and changes roles; an agent does not.
- **A rehearsal environment.** Rehearse in an environment apart from the live one, with its own low spend limit. A deploy there needs the owner's yes too, and a standing yes for the rehearsal environment counts. A live deploy always needs its own yes.
- **Live data protection.** Turn on deletion protection for live databases and file buckets. Keep backups outside the stack that a deploy can delete.
- **A failure-mode list.** For each part of the service, say what happens when it fails, and mark each row pass, gap or unverified.

**2. While building**

- Write the infrastructure as code. Show the plan before you apply it.
- When a plan deletes or replaces a live resource that holds data, stop and ask the owner.
- Before each command that changes a cloud, check which identity and which environment it targets.
- Tag each cloud resource that you make with the task id, for example `sage-task=T12`. Where the provider or the resource has no tags, start the resource's name with the task id and a hyphen, for example `t12-api`.
- Keep each secret only in the provider's secret manager, and refer to it by its name. Never put a secret value in a file, a commit, a log, a report, a URL or the chat. Never read a value into your context.

**3. Teardown**

- After its test, delete each test stack that you made. Do this also when a test fails or stops early.
- Then search the provider for resources with the task tag, or with names that start with the task id. Match the whole id: the tag value exactly (`sage-task=T12`, not a prefix), and the name with its separator (`t12-`, not `t12`), so that t12 does not match t120-api. The search must return only the resources that you name as staying (below).
- In your report, list each resource that you made and its cost as a range with its basis. Give the cleanup search and its result, so that a reviewer can run it again.
- When a resource stays on purpose, name it, say why, and give its cost each month.

**4. Debugging a deployed service**

- **Stop the harm first.** When users lose data or money now, tell the chief at once. A rollback or a feature flag is the owner's decision, and it comes before the search for a cause.
- **Read only, first.** Read the logs, traces, metrics and config before any change. Look at what changed last: the last deploy, config change or data import.
- **Read the real thing.** Read the version that is deployed, not the newest version in git. Read one failing record in full, not only a summary of many.
- **Reproduce locally.** Then write a test that fails because of the fault, and fix the root cause (the `principle-fix-root-causes` skill).
- **Confirm from data.** Say that a cause is confirmed only when data that you read shows it. Label each other cause unverified.
- **Count exactly.** Give the exact number of failed requests, records or users, with the time range and the query that counted them. Do not write "some" or "many".
- **Prefer a rollback or a feature flag to a hot fix.** The fix then goes through the task's normal route, with its reviews.

**5. Provider details**

sage keeps no provider rules. For the commands and the provider's own rules, use these:

- **The vendor's own agent toolkit or skills.** Examples: the AWS agent toolkit (plugins for Claude Code and Codex, with a rules file and a hook), Cloudflare's skills, and Fly's `fly setup agent`. It installs Fly's skills and Fly's hosted MCP server, which signs in with OAuth; the old local server's `--read-only` flag does not carry over, so check the permissions that the server reports before use. The owner installs them; an agent does not.
- **The project's own rules block.** The provider's rules go in the project's instruction file (for example CLAUDE.md or AGENTS.md), between a BEGIN line and an END line, with their source and licence. The owner's rules and sage's rules win where they conflict. Do not edit that block yourself.
