# Team review on GitHub

This page is for you when teammates review your pull requests on GitHub. Turn on the approval wait, and sage holds each merge until a teammate approves. Then set three rules on GitHub, so that GitHub holds a merge by hand too.

Setup takes about 2 minutes. Your teammates do not use sage. They do not see the board or the design pages.

## Turn it on

Ask the chief to run this command for the project:

```sh
sage config team_review=yes
```

To turn it off, run `sage config team_review=no`. Off is the default. The full rules are in [Wait for a teammate's approval](using-sage.md#wait-for-a-teammates-approval).

## What happens

1. The agents build the task, and the reviews and QA run as usual.
2. The merge check holds the pull request with "waits for review", until a teammate approves it on GitHub.
3. The board shows the row "waits for review". With autopilot on, the task merges after the approval. With autopilot off, you review and merge it yourself.

Autopilot cannot skip the wait, because its merge goes through the merge check.

An approval counts when all of these are true:

- It is on the exact head commit of the pull request. A new push needs a new approval.
- The person has write, maintain or admin access to the repository.
- The person did not push the head, and did not write it as author or committer.
- No later "changes requested" review by the same person stands. A request for changes holds the merge until that person approves, or someone with write access dismisses the review.

An approval by a person with read or triage access only does not count.

## What your teammates see

Only GitHub:

- the pull request, with its description: the heading "What changes for users" says what the user sees or can do;
- the checks of the pull request;
- the review request, from you or from a code owner.

They review the pull request and click "Approve" or "Request changes". They do nothing else for sage.

## Settings on GitHub

sage's wait holds only the merge that sage makes. Add GitHub's own lock, so that a merge by hand needs the same approval. Set these rules on the default branch, in a branch protection rule or in a ruleset:

| Setting | What it does | Plan, public repository | Plan, private repository |
| --- | --- | --- | --- |
| Require a pull request before merging, with 1 required approval | No merge without one approval | Free | Pro, Team or Enterprise |
| Dismiss stale approvals when new commits are pushed | A new push removes the approval | Free | Pro, Team or Enterprise |
| Require status checks to pass | No merge while CI fails | Free | Pro, Team or Enterprise |
| CODEOWNERS file (option) | GitHub asks the owners of the changed files for review | Free | Pro, Team or Enterprise |

A ruleset is one way to set the first three rules, and a branch protection rule is the other. GitHub's documents give the plans so:

> Protected branches are available in public repositories with GitHub Free and GitHub Free for organizations. Protected branches are also available in public and private repositories with GitHub Pro, GitHub Team, GitHub Enterprise Cloud, and GitHub Enterprise Server.

> Rulesets are available in public repositories with GitHub Free and GitHub Free for organizations, and in public and private repositories with GitHub Pro, GitHub Team, and GitHub Enterprise Cloud.

> You can define code owners in public repositories with GitHub Free and GitHub Free for organizations, and in public and private repositories with GitHub Pro, GitHub Team, GitHub Enterprise Cloud, and GitHub Enterprise Server.

These quotes come from the raw sources of GitHub's documents (`github/docs`, the `gated-features` reusables, read 10 Dec 2026). Check the current plan names when you set up.

Without a paid plan, a private repository has no GitHub lock. Sage's wait still holds sage's own merges. A merge by hand on GitHub does not need the approval.

A CODEOWNERS file is optional. It asks the right person for review. It does not replace the approval rule.

## Prior art

- [About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- [About rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets) and [Available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- [About code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)
