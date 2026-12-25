---
id: project-log-skill
name: The project's log skill
applyWhen: a project with a live service has no `live-logs` skill and you repair that service or deploy it for the first time; a change there adds, renames or removes a service, a log group or a logged field; `live-logs` missed something in a repair; or the owner asks for a log skill.
source: this kit's own words; the ready queries and the map of services adapt the log-review skill of RoboSystems (github.com/RoboFinSystems/robosystems), and the short table that points adapts Cloudflare's observability reference (github.com/cloudflare/skills, Apache-2.0)
---

A project with a live service has one short skill, `live-logs`. It says where the logs are, which queries to run and how to follow one request. You write it and keep it true. The owner does no upkeep, and an update of sage never overwrites it.

It holds only this project's facts. General knowledge comes from the vendor's plugin. The rules and the sign-in are in parts 1 and 4 of `skills/cloud-work/SKILL.md` in the plugin folder.

**1. When you write or change it**

| When | What you do |
| --- | --- |
| The first repair of a live service, with no log skill | Find the cause first. Then write the skill from the queries that you ran |
| The first deploy, with no log skill | Write it from the code. No service runs yet, so mark each line `from the code` |
| Each repair, at its start | Compare the skill's table with the real list (part 2, step 2) |
| A query shows a live fault | Part 4 of `cloud-work` comes first: when users lose data or money now, tell the chief at once |
| The skill missed something or was wrong in a repair, or the owner asks for it | Write it or correct it, by part 2 |
| A change that adds, renames or removes a service, a log group or a logged field | Change its lines too. The code reviewer checks this |

Do it in the pull request of that same task, and do not ask the owner. Say it there in one line: "Log skill updated: added the order job." When the task has no pull request, name the gap in your report.

**2. How you fill it**

1. Read the infrastructure files and the log calls in the code.
2. With the read-only sign-in, get the real list of log groups, or on Cloudflare of service names (part 3). Without that sign-in, go to step 6.
   - **An old group misleads.** A deleted group gives an error. A group that no service writes to any more gives an empty result and no error, so look at the time of its newest line.
   - **A renamed service** keeps its old name in the table until its old lines expire. The old name stays the current one until the deploy, and gets its end date after it.
   - **Groups of other apps** in the account get one line with their names, so that the next comparison skips them. In a public repository, give only their number.
3. Get the names of the fields first: `aws logs get-log-group-fields`, or `telemetry/keys` on Cloudflare. The names and the log calls show which ones hold people's data. Then read a few new lines of each service, with only the fields that you need. For plain-text lines, see `core/references/cloud-access.md` in the plugin folder.
4. Run each query exactly as the file will give it, on a short time range that has such lines. Keep it when its result is right. An empty result proves nothing. Compare a 0 with a plain count by that field: `ok = 0` gives a false 0 when `ok` is text.
5. Follow one real request through all services.
6. Mark each line that no query proved: `from the code` when you read it there, and `not checked` for the rest.

**3. What it holds**

Parts 2 and 5 of `skills/agent-ready-tools/SKILL.md` give the place of the file, its frontmatter, the link for Claude and the line in `AGENTS.md`. Keep the file to about 40 lines, and do not count code that the queries share:

| Part | Example |
| --- | --- |
| The read-only sign-in, which each command in the file names, and how to run a query | `--profile sample-shop-read --region us-east-1`; times in epoch seconds; ask again while the answer is `Running` |
| A table: each service, its log group (on Cloudflare, the Worker's name), its metrics, and the file that defines it | Order job, `/aws/lambda/sample-shop-orders`, `AWS/Lambda` `Errors`, `infra/orders.ts` |
| Three or four queries to copy, each with its use | Errors by kind; slow requests by kind; one request in all services |
| How to follow one request | The API makes `requestId`, and puts it in each order message |
| The fields with people's data. Each query names its fields, and none of these | `customerEmail`, and the whole message of the order job |
| What is not logged, and the log lines that mislead | The payment provider's own errors; `out_of_stock` also when the warehouse did not answer |

On Cloudflare:

- **The list:** call `telemetry/values` with the key `$metadata.service`, the type `string`, `datasets` (`[]` is the default) and a time range: the longest time that the logs keep. One day can miss an old name.
- **The metrics:** the read-only sign-in cannot read the metrics API. Use `$workers.wallTimeMs`, `$workers.cpuTimeMs` and `$workers.outcome`, on Cloudflare's own log line for each request.
- **People's data:** the `events` view and `wrangler tail` return whole events. So each query's code picks its fields by name and returns only those, and the file does not use `wrangler tail`.

Never put an account id, a key, a real log line or a real request id in it.

**4. When the project needs a small command**

Start with ready queries, on each cloud. Add a command by `agent-ready-tools` only when one of these happens twice: one answer needs three or more steps or log groups, a result is longer than about 200 lines, or an agent gets the time format or the wait for a query wrong. Note the first time in `live-logs`, so that the next agent can count it.
