# Access to a live cloud service

This page says how the owner lets agents into a live service, what an agent runs, and how the access ends. Read it before you ask the owner for access, and before you read or repair a live service. The rules are in the cloud guide (`skills/cloud-work/SKILL.md` in the plugin folder, parts 1 and 4).

**Read only means logs, metrics and alarms,** and not what people saved, such as database rows and files. A vendor's own choice with that name can be wider: the [table](#each-service) says where, and gives the narrower way when there is one.

Each fact here was read on the vendor's page on 2026-12-24. **No agent tried a sign-in, a command or a setup on this page on a real account.** The first use is the test. In the names, `sample-shop` is the project.

## The two levels

The owner grants a level once for each project and each service. The agent then runs each query itself, in Claude, in Codex or in another program.

| | Read only: `sample-shop-read` | Full access: `sample-shop-full` |
| --- | --- | --- |
| For | Each query, also while a full sign-in exists | A change that repairs the service, and nothing else but the check of step 1 |
| Stays | All the time, until its end date | For the time of the repair. Then the owner signs out |
| Goes at once | Logs, metrics and alarms | A restart, and a rollback to the version that ran just before, when the shape of the data did not change since. The owner gets a message |
| Waits for the owner's yes | | A new release, a feature flag, spending, a delete of data, and people, permissions and sign-ins |

1. **Look which level you have.** Lists give the names: `aws configure list-profiles`, `npx wrangler auth list`, and `claude mcp list` or `codex mcp list`. Never open a credential file. A name can stay after its sign-in ended, so look also if a full sign-in still works. This is the one use of `sample-shop-full` outside a repair. The owner's own sign-in can have another name, such as `default`: do not use it, but name it in your report.
   - **The logbook decides:** when the last line on the grant is its end, a full sign-in that works is the owner's own, and you do not use it. On AWS, a later `aws login` of the owner under another name can make `sample-shop-full` work again, because the [CLI keeps one sign-in for each identity](https://github.com/aws/aws-cli/blob/v2/awscli/customizations/login/logout.py).
   - **In a sandbox that hides the sign-in folders** ([Claude Code's can](https://code.claude.com/docs/en/sandbox-reference.md#credentials-hidden-by-default)), an empty list proves nothing: say that you could not check.
   - **AWS:** `aws sts get-caller-identity --profile sample-shop-full --region us-east-1`. An account number means that it works. An error that says to use `aws login` again means that it ended. [`aws logout`](https://github.com/aws/aws-cli/blob/v2/awscli/customizations/login/logout.py) deletes the sign-in and leaves the name.
   - **Cloudflare:** `npx wrangler auth delete` takes the name out of the list. For the older `npx wrangler login`, run [`npx wrangler whoami`](https://developers.cloudflare.com/workers/wrangler/commands/general/#whoami) in a folder with no profile of its own.
   - **An MCP server:** in Claude, the list says [`Connected` or `Needs authentication`](https://code.claude.com/docs/en/mcp). How Codex shows an ended sign-in: not checked. A server that is gone from the list can still have its right at the vendor, so the owner ends it [there](#each-service).
   - **Another service:** `gcloud auth list`, `az account show`, [`fly auth whoami`](https://docs.fly.io/flyctl/cmd/fly_auth_whoami), [`vercel whoami`](https://vercel.com/docs/cli/whoami) or [`sentry auth list`](https://cli.sentry.dev/commands/auth/), which shows all stored accounts. If it shows the level of each one: not checked.
2. **No read only yet:** put the setup of the service in your report once, as `steps for you`, with the full path or link and the project's real names. Go on from the code meanwhile. Never read with a full sign-in in its place.
3. **Read, and find the cause** (the cloud guide, part 4).
4. **A repair, with full access:** first name the change and its way back. Check the account and the environment. **The version that ran just before** is the last one that differs from the one that runs now: a restart is often a deploy of the same version. Before a rollback, ask the owner first when one of these is true:
   - The data changed its shape (a migration) between the two versions.
   - The version just before has the fault too: the errors began while it still ran, or an earlier rollback took it away. A version further back is the owner's decision.

   Then run it with the full profile, and tell the chief what you did.
5. **At the end,** ask the owner to end the full access. The chief records each grant and each end: `sage log - "sample-shop, AWS: full access, granted" --why "<the owner's words>"`.

Without full access, a repair goes through the pull request and the project's own deploy, and a restart or a rollback is the owner's decision.

## Tell the owner before a grant

- **Read only shows people's data** when the service writes it to its logs. Log an id and an error code, not a person's data.
- **When a vendor has only a wide read-only choice,** say in `steps for you` what it opens. The owner decides.
- **Full access can break all of it:** delete the database, the files and the backups, make data public, and spend money. A mistake can do that, and so can a false line in a log that an agent believes.
- **A profile is a name and not a wall.** While the full sign-in is on the computer, each program of that user can use it, also an agent that works on something else. So full access ends with a sign-out.
- **A user or a key that somebody made during full access** still works after the sign-out, because [a key is long-term](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html). Look for one at the end.

These protections need no code from sage:

| Protection | What it does | Its cost or catch |
| --- | --- | --- |
| [AWS spend limit](https://docs.aws.amazon.com/accounts/latest/reference/create-spend-limit.html) | AWS mails at 50%, 75% and 90%, then pauses the project | At least $20, and only on the Paid Plan. The pause stops the service. After 90 days paused, AWS deletes the data |
| [Cloudflare spending limit](https://developers.cloudflare.com/billing/manage/spend-management/) | Blocks `Workers` or `Durable Objects` at the limit | It stops each app of the account, and it can act late. It does not cover KV and R2 |
| [AWS Backup Vault Lock](https://docs.aws.amazon.com/aws-backup/latest/devguide/vault-lock.html), compliance mode | Nobody can delete a backup before its end date, also not AWS | It cannot be undone after a waiting time of 3 days or more. You [pay for the storage](https://aws.amazon.com/backup/pricing/) until that date |
| [Cloudflare R2 bucket lock](https://developers.cloudflare.com/r2/buckets/bucket-locks/) | Files cannot be deleted or replaced for a set time | A full sign-in may also remove the rule: not checked |
| [Cloudflare D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) | Brings a database back to a minute of the last 30 days (Free plan: 7) | It is always on. Whether it helps after the database itself is deleted: not checked |

## AWS

**Read only: the owner runs one file, once.** On a project account, users and roles are for programs only and [cannot sign in to the console](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html). So read only is a user with a key.

1. Install the AWS CLI, [version 2.32 or newer](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html).
2. Run the file beside this page in your own terminal, with the project's name and its Region. An agent gives you this line with the full path, and never runs it:
   `bash <plugin folder>/core/references/cloud-access-aws.sh sample-shop us-east-1`
3. Your browser opens. Sign in, and choose the project.
4. The file says what it will make and what it replaces. Type `yes`.

- **What it makes:** the user `sample-shop-read`, one policy, and one key in a profile of the same name. It never shows the key. The key is plain text in your AWS credentials file, as with each AWS key. Your own sign-in stays in a temporary folder, and the file ends it also when a step fails or you stop it.
- **When it stops and changes nothing:** AWS has a user of that name with other rights, which a live service can use. Or this computer has a key of another AWS account under that name ([AWS says whose key it is](https://docs.aws.amazon.com/STS/latest/APIReference/API_GetAccessKeyInfo.html)). The text gives the next step.
- **What it can do:** 14 actions on logs, metrics and alarms, in one Region. They reach **each log group of the AWS account** in that Region, also those of other apps in it. A run of the file with a second Region ends the access to the first one. AWS lists each one as read or list, for [logs](https://docs.aws.amazon.com/service-authorization/latest/reference/list_logs.html) and for [metrics](https://docs.aws.amazon.com/service-authorization/latest/reference/list_cloudwatch.html). It cannot see [masked data](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/mask-sensitive-log-data.html). A log group with [its own KMS key](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/encrypt-log-data-kms.html) can also need `kms:Decrypt`, which the file does not give.
- **How long:** 180 days, by an [end date in the policy](https://docs.aws.amazon.com/IAM/latest/UserGuide/access-keys_inline-policy.html). Run the same line again to add 180 days. For a new computer or a lost key, add `--new-key`. After you deactivated the key, that is the way back too: the same line alone leaves the key [inactive](https://docs.aws.amazon.com/IAM/latest/APIReference/API_AccessKeyMetadata.html).
- **To end it:** in the console, IAM, Users, `sample-shop-read`: [deactivate the key, then delete the user](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_users_remove.html).
- **The test:** before the file makes the key, it asks AWS's [policy simulator](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_testing-policies.html), which runs none of the actions. Then the agent runs `aws secretsmanager list-secrets --profile sample-shop-read --region us-east-1`. The answer must be `AccessDenied`.

**An error 502: what the agent runs.** A query costs by the [amount of log data that it reads](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/AnalyzingLogData.html), so keep the time short.

```sh
aws logs describe-log-groups --profile sample-shop-read --region us-east-1
aws logs get-log-group-fields --profile sample-shop-read --region us-east-1 --log-group-name /aws/ecs/sample-shop-api
aws logs start-query --profile sample-shop-read --region us-east-1 --log-group-names /aws/ecs/sample-shop-api --start-time $(($(date +%s) - 3600)) --end-time $(date +%s) --query-string 'fields @timestamp, status, errorCode, requestId | filter status >= 500 | sort @timestamp desc | limit 50'
aws logs get-query-results --profile sample-shop-read --region us-east-1 --query-id <the id from start-query>
aws cloudwatch get-metric-statistics --profile sample-shop-read --region us-east-1 --namespace AWS/ApplicationELB --metric-name HTTPCode_ELB_502_Count --dimensions Name=LoadBalancer,Value=app/sample-shop/0123456789abcdef --start-time 2026-12-24T09:00:00Z --end-time 2026-12-24T11:00:00Z --period 60 --statistics Sum
aws cloudwatch describe-alarms --profile sample-shop-read --region us-east-1 --state-value ALARM
```

**Name the fields, also in the filter, and leave out `@message`.** It is [the whole line](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/CWL_AnalyzeLogData-discoverable-fields.html), with each email and phone number in it, and a free-text field such as `message` can hold them too. [`get-log-group-fields`](https://docs.aws.amazon.com/AmazonCloudWatchLogs/latest/APIReference/API_GetLogGroupFields.html) gives the names in the lines of the last 15 minutes, or around a `--time`. When it gives only names that start with `@`, the lines are plain text, and only `@message` has their text. Then take few lines (`limit 5`), and quote nothing from them.

`get-query-results` can say `Running`: ask again. [`HTTPCode_ELB_502_Count`](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-cloudwatch-metrics.html) counts the errors that the load balancer made itself, and `HTTPCode_Target_5XX_Count` those of your service. `aws cloudwatch list-metrics` gives the names. AWS lists [the causes of a 502](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/load-balancer-troubleshooting.html).

**Ready log tools of AWS, as a possible help.** No agent tried one with this setup.

- AWS's hosted servers for [ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs-mcp-introduction.html) and [EKS](https://docs.aws.amazon.com/eks/latest/userguide/eks-mcp-tools.html) (both previews) read container logs. Both need rights that the file does not give ([ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs-mcp-getting-started.html), [EKS](https://docs.aws.amazon.com/eks/latest/userguide/eks-mcp-getting-started.html)). The [CloudWatch server](https://github.com/awslabs/mcp/tree/main/src/cloudwatch-mcp-server) queries any log group, and some of its tools need more rights too.
- The AWS MCP server has [`search_logs` and `diagnose`](https://docs.aws.amazon.com/agent-toolkit/latest/userguide/capabilities.html) for Lambda. `diagnose` also reads the setup of the function and of what it connects to. If the user of the file has enough rights for the two: not checked.
- The option `--read-only` of [AWS's local connector](https://github.com/aws/mcp-proxy-for-aws) refuses each tool that is not marked as read only. It is a setting of your program and not a permission: the rights of the profile are the limit.

**Full access:** the owner runs `aws login --profile sample-shop-full --region us-east-1` and chooses the project. A [newer AWS CLI](https://github.com/aws/aws-cli/blob/v2/awscli/customizations/login/login.py) can then ask two questions. For the Region, type the one of the project. For AWS skills and a server for your agents, answer `n`: nothing here needs them. To end it: `aws logout --profile sample-shop-full`. It lasts [12 hours](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html); AWS's page for project accounts says that it [renews for 90 days](https://docs.aws.amazon.com/accounts/latest/reference/connect-ai-coding-tool.html). A program that loaded the sign-in keeps it for up to 15 minutes after the sign-out, as `aws logout` says.

| Repair | Command, with `--profile sample-shop-full --region us-east-1` |
| --- | --- |
| Restart on ECS | `aws ecs update-service --cluster sample-shop --service api --force-new-deployment`. When the image has a tag that moves, such as `latest`, this can start a newer image: that is a new release, and it waits |
| Rollback on ECS | `aws ecs update-service --cluster sample-shop --service api --task-definition sample-shop-api:41`, with the revision that ran just before. While a deploy still runs, [stop it with a rollback](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/stop-service-deployment.html) |
| Rollback on Lambda | [`aws lambda update-alias`](https://docs.aws.amazon.com/lambda/latest/dg/configuration-aliases.html)` --function-name sample-shop-api --name live --function-version 41`, when callers use the alias |

**The version just before, on ECS.** [Each restart is a deploy too](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/service-deployment.html), so the deploy before the newest can be the same broken version.

1. `aws ecs describe-services --cluster sample-shop --services api --query 'services[0].taskDefinition'` gives the version that runs now.
2. `aws ecs list-service-deployments --cluster sample-shop --service api --status SUCCESSFUL` gives the last deploys. Give their `targetServiceRevisionArn` values to `aws ecs describe-service-revisions --service-revision-arns`.
3. Take the newest one whose [`taskDefinition`](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_ServiceRevision.html) differs from the one that runs now. When its image has a tag that moves, such as `latest`, a deploy [reads the tag again](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-type-ecs.html), so it can start the same broken image: ask the owner.

On Lambda, `aws lambda get-alias --function-name sample-shop-api --name live` gives the version that runs now. The project's deploy record names the last different version of that alias. Do not count one down: a version with a lower number may never have run. All these commands need the full profile, as a part of the repair.

The next deploy of the project can bring the fault back, so the fix still goes through its pull request.

## Cloudflare

**Read only: Cloudflare's own sign-in, with one right that you type. There is no key and no file.** The steps come from Cloudflare's code and pages. How smoothly they go in Claude and in Codex: not checked.

1. Add [Cloudflare's MCP server](https://github.com/cloudflare/mcp) to your program, with the project's name. In Claude: `claude mcp add --transport http sample-shop-read https://mcp.cloudflare.com/mcp`, then `/mcp` to sign in. In Codex: `codex mcp add sample-shop-read --url https://mcp.cloudflare.com/mcp`, then `codex mcp login sample-shop-read`.
2. Your browser opens the page **Authorize application**. Keep [**Minimal**](https://github.com/cloudflare/mcp/blob/main/src/auth/scopes.ts), the default: it knows who you are and which accounts you have. **Do not choose Read only there:** it takes [each read right](https://github.com/cloudflare/mcp/blob/main/src/auth/derived-oauth-scopes.json), so it also opens what is saved in D1, KV and R2.
3. Open [**Advanced**](https://github.com/cloudflare/mcp/blob/main/src/auth/workers-oauth-utils.ts), and type `workers-observability.read` in the box **Edit base scopes**. The page then shows `Workers Observability Read`. Choose **Continue**.
4. On [Cloudflare's own page](https://developers.cloudflare.com/fundamentals/oauth/authorizing-an-application/), choose the account. Look that the list names no D1, KV or R2 and no write right. Then choose **Authorize**.

- **What it can do:** read the saved logs and traces of `Workers`, and their settings. This right is [enough for the query below](https://developers.cloudflare.com/api/resources/workers/subresources/observability/subresources/telemetry/methods/query/).
- **The sign-in page opens again** when a call needs a right that is missing. Choose **Cancel** when it asks for a write right, or for a read of D1, KV or R2: the page chooses the read rights for you. Without step 3, the server can ask for `Workers Observability Write`, because [its own list](https://github.com/cloudflare/mcp/blob/main/src/generated/spec/permissions.json.txt) names only that right for the log query. Each right more than step 3 is a new grant: the owner decides.
- **How long:** no end date found. **To end it:** [Manage OAuth authorizations](https://dash.cloudflare.com/?to=/profile/access-management/authorization), then [**Revoke** in the row](https://developers.cloudflare.com/fundamentals/oauth/authorizing-an-application/) of the MCP server. The row of Wrangler is full access.

**An error 502: what the agent runs.** First look at the error page. With [Cloudflare's brand on it](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-502-504/), the 502 came from the server behind Cloudflare: read that server's logs. For an app on Cloudflare `Workers`, ask [its saved logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) (7 days at most) with the MCP server's `execute` tool:

```js
async () => (await cloudflare.request({
  method: "POST",
  path: `/accounts/${accountId}/workers/observability/telemetry/query`,
  body: {
    queryId: "errors-last-hour", view: "events", limit: 50,
    timeframe: { from: Date.now() - 3600000, to: Date.now() },
    parameters: { filters: [
      { key: "$workers.scriptName", operation: "eq", type: "string", value: "sample-shop" },
      { key: "$workers.event.response.status", operation: "gte", type: "number", value: 500 },
    ] },
  },
})).result.events.events.map((e) => ({
  time: e.timestamp,
  status: e.$workers.event.response.status,
  outcome: e.$workers.outcome,
  kind: e.$metadata.error?.match(/\b[A-Za-z]*Error\b/)?.[0],
  requestId: e.$metadata.requestId,
}))
```

- **It picks [fields by name](https://developers.cloudflare.com/api/resources/workers/subresources/observability/subresources/telemetry/methods/query/),** because a whole event also holds the URL, the headers and all that the app logged. For a field of the app, get its name first with [`telemetry/keys`](https://developers.cloudflare.com/api/resources/workers/subresources/observability/subresources/telemetry/methods/keys/), and pick only that one from `e.source`.
- **It gives no error text,** which can hold an email or a phone number. `kind` is only the name of the error, such as `TypeError`. When you need the text, read it for one `requestId`, and quote nothing from it: `$metadata.errorTemplate`, or else `$metadata.error`. If Cloudflare takes people's data out of the template: not checked.

**Full access:** the owner runs [`npx wrangler auth create sample-shop-full`](https://developers.cloudflare.com/workers/wrangler/profiles/) (a beta; `npx wrangler login` is the older way, with [all rights](https://developers.cloudflare.com/workers/wrangler/commands/general/)). To end it: `npx wrangler auth delete sample-shop-full` (the older way: `npx wrangler logout`), then **Revoke** for Wrangler on the page above. The other line there, of the MCP server, is your read only.

**A rollback:** `npx wrangler deployments list --name sample-shop --profile sample-shop-full` gives the last 10 deploys, with [the newest at the end](https://github.com/cloudflare/workers-sdk/blob/main/packages/wrangler/src/versions/deployments/list.ts). The deploy before the newest can be the same broken version: a rollback or a new share of the traffic is a deploy too, and [a new secret](https://developers.cloudflare.com/workers/configuration/secrets/) makes a new version of the same code. So take the newest version id that differs from the one that runs now. When only a secret changed between the two, it can have the fault too: ask first. Then run `npx wrangler rollback <version id> --name sample-shop --message "<why>" --profile sample-shop-full`. Always give the id: without it, wrangler takes [the version that was uploaded before the latest](https://developers.cloudflare.com/workers/wrangler/commands/workers/#rollback), which may never have run. A rollback [does not change the data](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/), so an older version can fail on a newer shape. We found no restart command for `Workers`.

## Each service

| Service | Read only: how the owner grants it | Full access | How long, and how to end it | What the agent runs | Does read only open saved data? |
| --- | --- | --- | --- | --- | --- |
| **AWS** | The file above | `aws login` | 180 days · 12 hours. See above | `aws logs`, `aws cloudwatch` | No |
| **Cloudflare** | **Minimal** and one right, at the sign-in | `npx wrangler auth create` | No end date found. See above | The `execute` tool | No, with the steps above. **Yes with the choice Read only:** D1, KV and R2 |
| **Google Cloud** | A service account with [Logs Viewer](https://docs.cloud.google.com/logging/docs/access-control) and [Monitoring Viewer](https://docs.cloud.google.com/monitoring/access-control), signed in with [its key](https://docs.cloud.google.com/sdk/gcloud/reference/auth/activate-service-account) in a [configuration](https://docs.cloud.google.com/sdk/docs/configurations) of its own. Not the basic role Viewer: it is [far wider](https://docs.cloud.google.com/iam/docs/roles-overview) | [`gcloud auth login`](https://docs.cloud.google.com/sdk/docs/authorizing) in another configuration | Give each role an [end date](https://docs.cloud.google.com/iam/docs/configuring-temporary-access) · [`gcloud auth revoke <your account>`](https://docs.cloud.google.com/sdk/gcloud/reference/auth/revoke). It does not end the key of the service account: delete that key in IAM | [`gcloud logging read`](https://docs.cloud.google.com/sdk/gcloud/reference/logging/read)` 'severity>=ERROR' --freshness=1h --limit=50 --format='csv(timestamp,severity,httpRequest.status,trace,insertId)' --configuration=sample-shop-read`. It [prints only these fields](https://docs.cloud.google.com/sdk/gcloud/reference/topic/formats), and [none of them](https://docs.cloud.google.com/logging/docs/reference/v2/rest/v2/LogEntry) is free text, a URL or an IP address. When `trace` has a value, it finds the other lines of the same request | No: the two roles hold rights on logs and on metrics. The audit logs of data access stay closed too. Monitoring Viewer can read your uptime checks, also a header in them that is [not masked](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/projects.uptimeCheckConfigs). If it sees a password there: not checked |
| **Azure** | [`az ad sp create-for-rbac`](https://learn.microsoft.com/en-us/cli/azure/ad/sp)` --name sample-shop-read --role "Log Analytics Data Reader" --scopes <id of the workspace>`, signed in with a [folder of its own](https://learn.microsoft.com/en-us/cli/azure/azure-cli-configuration) (`AZURE_CONFIG_DIR`) | `az login` | 1 year by default; end it with `az ad sp delete` · [`az logout`](https://learn.microsoft.com/en-us/cli/azure/reference-index) | [`az monitor log-analytics query`](https://learn.microsoft.com/en-us/cli/azure/monitor/log-analytics), with [`project`](https://learn.microsoft.com/en-us/kusto/query/project-operator) in the query to name the columns | No: the role [only runs queries on that workspace](https://learn.microsoft.com/en-us/azure/role-based-access-control/built-in-roles/monitor#log-analytics-data-reader). It opens the logs of each service that sends them there, and no alarms. **Yes, it can, with the wider role Monitoring Reader:** it reads the settings of each resource in its scope, and that includes [the read-only keys of Cosmos DB](https://learn.microsoft.com/en-us/azure/role-based-access-control/permissions/databases), which [open its documents](https://learn.microsoft.com/en-us/rest/api/cosmos-db-resource-provider/database-accounts/get-read-only-keys). It can also write to Azure support requests (`Microsoft.Support/*`) |
| **Fly.io** | For one app: a [read-only app token](https://fly.io/changelog/readonly-app-tokens-from-dashboard/) from the dashboard. For the whole organization: [`fly tokens create readonly`](https://docs.fly.io/security/tokens)` --name sample-shop-read --expiry 4320h` | `fly auth login`, or for one app `fly tokens create deploy --expiry 12h` | **20 years** without `--expiry`. [`fly tokens revoke <id>`](https://docs.fly.io/security/tokens#revoke-tokens) ends the one token with that id, of either level · [`fly auth logout`](https://docs.fly.io/flyctl/cmd/fly_auth_logout) ends the sign-in of `fly auth login` | [`fly logs`](https://docs.fly.io/flyctl/cmd/fly_logs)` -a sample-shop --no-tail` | Not checked. Fly names [logs](https://docs.fly.io/security/org-roles-permissions) as a use of the organization's token, which reads all of its apps and resources. If the app token reads logs, and if one of the two shows a secret: not checked |
| **Vercel** | Enterprise only: a second account with the [Viewer role](https://vercel.com/docs/rbac/access-roles). On Pro, a Viewer **cannot see logs**, so we found no read-only way: the owner gives the log lines. A token's [scope](https://vercel.com/kb/guide/how-do-i-use-a-vercel-api-access-token) limits the project, not the writes | `vercel login` | Until you remove the account · [`vercel logout`](https://vercel.com/docs/cli/logout) | [`vercel logs requests`](https://vercel.com/docs/cli/logs)` --environment production --since 1h --query 'httpStatus >= 500' --json --fields httpStatus,requestId` | It can view [environment variables](https://vercel.com/docs/rbac/access-roles#project-viewer), which can hold secrets. Databases and files: not checked |
| **Supabase** | [Supabase's MCP server](https://supabase.com/docs/guides/ai-tools/mcp) with `?project_ref=<id>&read_only=true&features=debugging`, and a [token](https://supabase.com/docs/guides/platform/personal-access-tokens) for this one project with only **Logs**, **Read only** | The same address without the last two settings, added as the server `sample-shop-full`, and the normal sign-in | No end date found. Read only: delete the token on [the token page](https://supabase.com/dashboard/account/tokens) · Full: in your Supabase account settings (for a grant of the whole organization, in its settings), **OAuth Apps**, the app, [**Revoke access**](https://supabase.com/docs/guides/integrations/build-a-supabase-oauth-integration/manage-oauth-app-access). The name of the app there: not checked. A removed server is not enough: [Claude does not revoke it](https://code.claude.com/docs/en/mcp) | `query_logs`, with [each column by name](https://supabase.com/docs/guides/observability/advanced-log-filtering): not `event_message`, and not all of `log_attributes` | No, with that token: `query_logs` needs [only **Logs**](https://supabase.com/docs/guides/platform/personal-access-tokens#mcp-tools). **Yes with only `read_only=true` and the normal sign-in:** each table of the database. That is a setting of the address, not a permission |
| **Sentry** | [`sentry auth login --read-only`](https://cli.sentry.dev/commands/auth/) | `sentry auth login` | No end date found · [`sentry auth logout <account>`](https://cli.sentry.dev/commands/auth/) signs out that one account. A new sign-in of the same user replaces the old one, so after full access sign in again with `--read-only`. If the sign-out also ends the right at Sentry: not checked | [`sentry issue list`](https://cli.sentry.dev/commands/issue/)` <org>/<project> --json --fields shortId,metadata.type,count,lastSeen`. [`--fields`](https://github.com/getsentry/cli/blob/main/packages/cli/src/lib/command.ts) leaves out the title, which can hold the error text | Only what your app sends to Sentry, such as errors, which can hold people's data. It also reads the teams and members. Narrower: `sentry auth login --scope org:read,project:read,event:read` |
| **Datadog** | A [personal access token](https://docs.datadoghq.com/account_management/personal-access-tokens/) with only these [scopes](https://docs.datadoghq.com/account_management/rbac/permissions/): [MCP Read](https://docs.datadoghq.com/mcp_server/setup/), Logs Read Data, Logs Read Index Data, Metrics Read, Timeseries Query, Monitors Read. Or a second user that has only one role, with only these rights: a user [gets the rights of all of its roles](https://docs.datadoghq.com/account_management/rbac/), so the role does not narrow your own sign-in | A role with MCP Write | Token: 1 day to 1 year, then it ends by itself. Revoke it on the access token page · A sign-in: [**Personal Settings, Authorized Apps**](https://docs.datadoghq.com/mcp_server/setup/#revoke-oauth-access), and take the role with MCP Write away. This does not end a token | [`search_datadog_logs`](https://docs.datadoghq.com/mcp_server/tools/) | No, with these rights: only the logs, metrics and monitors that Datadog holds. None of them shows an API key, which has [a right of its own](https://docs.datadoghq.com/account_management/rbac/permissions/). The ready role Datadog Read Only is far wider |
| **Grafana** | Grafana Cloud: [leave only **Read access** on](https://grafana.com/docs/grafana-cloud/ai-tools/mcp-servers/cloud-mcp/) at the sign-in of the MCP server: clear **Write access** and **Query any data source**. Your own Grafana: a [service account](https://grafana.com/docs/grafana/latest/administration/service-accounts/) with the role Viewer | Also **Write access** · the role Editor or Admin | Cloud: the Assistant settings list each connection with its access level. Click [**Revoke**](https://grafana.com/docs/grafana-cloud/platform/grafana-assistant/configure/cloud-mcp/) next to each one that has **Write access** or **Query any data source**. Read only stays when it is a connection of its own. Your own: delete the token of the service account with the role Editor or Admin, and the Viewer's token stays. A token has no end date by default, so set one | The Loki and Prometheus tools of the MCP server | Cloud: no, while **Query any data source** is off. **Your own: yes.** A Viewer can [query each data source](https://grafana.com/docs/grafana/latest/administration/roles-and-permissions/), also a database. Narrower, on Enterprise only: [permissions for each data source](https://grafana.com/docs/grafana/latest/administration/data-source-management/). If a Viewer sees the password of a data source: not checked |

**When a tool prints whole lines,** such as those of Fly.io, Datadog and Grafana, take few lines, name the fields where the tool can, and quote nothing from them.

**A token or a key is a secret.** The owner puts it in the sign-in of the vendor's own tool, or in the variable that the tool reads. It never goes into the chat, a file of the project or a report, and an agent never prints it.

**A service that is not in the table.** Look on the vendor's page for its own read-only role, token or sign-in choice, with an end date. Then look if that choice also opens saved data, such as database rows, files or secrets: read its list of rights, not only its name. When it does, or when there is none, the owner makes a role of the project's own that only reads logs and metrics. When that is not possible either, say so and ask. Never give a full sign-in the name read only. Full access there is the owner's normal sign-in at the vendor, or a role that can restart and roll back. The owner ends it at the vendor, not only on the computer.
