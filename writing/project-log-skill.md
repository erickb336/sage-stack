---
id: project-log-skill
name: The project's log skill
applyWhen: a project with a live service has no `live-logs` skill and you repair that service or deploy it for the first time; a change there adds, renames or removes a service, a log group or a logged field; `live-logs` missed something in a repair; or the owner asks for a log skill.
source: this kit's own words; the ready queries and the map of services adapt the log-review skill of RoboSystems (github.com/RoboFinSystems/robosystems), and the short table that points adapts Cloudflare's observability reference (github.com/cloudflare/skills, Apache-2.0)
---

A project with a live service has one short skill, `live-logs`. It says where the logs are, which queries to run and how to follow one request, so the next fault gets its cause sooner. You write it and keep it true. The owner does no upkeep.

- **It holds only this project's facts.** General knowledge comes from the vendor's plugin. The rules are in part 4 of `skills/cloud-work/SKILL.md` in the plugin folder, and the sign-in is in `core/references/cloud-access.md` there.
- **The file belongs to the project.** An update of sage never overwrites it.

**1. When you write or change it**

| When | What you do |
| --- | --- |
| The first repair of a live service, with no log skill | Find the cause first. Then write the skill from the queries that you ran |
| The first deploy, with no log skill | Write it from the code. No service runs yet, so mark each line `not checked` |
| Each repair, at its start | Compare the skill's table with the real list of log groups. A query on an old group returns nothing and no error |
| A repair where the skill missed something or was wrong | Correct it |
| A change that adds, renames or removes a service, a log group or a logged field | Change its lines too. The code reviewer checks this |

Do it in the pull request of that same task, and do not ask the owner. Say it there in one line: "Log skill updated: added the order job." When the task has no pull request, name the gap in your report.

**2. How you fill it**

1. Read the infrastructure files and the log calls in the code.
2. With the read-only sign-in, get the real list of log groups, or of the services that wrote saved logs. Without that sign-in, go to step 6.
3. Read a few new lines of each service. They show the real fields, and which ones hold people's data.
4. Run each query exactly as the file will give it, on a short time range. Keep it when its result is right. An empty result proves nothing: use a time range that has such lines.
5. Follow one real request through all services.
6. Mark each line that no query proved `not checked`.

**3. What it holds**

Parts 2 and 5 of `skills/agent-ready-tools/SKILL.md` give the place of the file, its frontmatter, the link for Claude and the line in `AGENTS.md`. Keep the file to about 30 lines:

| Part | Example |
| --- | --- |
| The sign-in, and how to run a query | `--profile sample-shop-read --region us-east-1`; times in epoch seconds; ask again while the answer is `Running` |
| A table: each service, its log group (on Cloudflare, the Worker's name), its metrics, and the file that defines it | Order job, `/aws/lambda/sample-shop-orders`, `AWS/Lambda` `Errors`, `infra/orders.ts` |
| Three or four queries to copy, each with its use | Errors by kind; slow requests by kind; one request in all services |
| How to follow one request | The API makes `requestId`, and puts it in each order message |
| The fields with people's data. No query selects them | `customerEmail`, and the whole message of the order job |
| What is not logged | The payment provider's own errors |

Never put an account id, a key, a real log line or a real request id in it.

**4. When the project needs a small command**

Start with ready queries, on each cloud. Add a command by `agent-ready-tools` only when one of these happens twice. Note the first time in `live-logs`, so that the next agent can count it.

- One answer needs three or more steps or log groups.
- A result is longer than about 200 lines.
- An agent gets the time format or the wait for a query wrong.
