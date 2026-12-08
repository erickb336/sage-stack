# A ready report on a moved head

These steps go with step 5 of **Run the route** in the chief's start text: a lead's ready report whose SHA is not the head SHA of its pull request on GitHub. "You" means the chief.

When they differ, the head moved past the clean cycles: record no verdict. The fresh lead reads the head with `git rev-parse <branch>`, so first bring GitHub's head into the local branch: `git fetch origin <branch>`, then a fast-forward. In the folder where `git worktree list` shows the branch, run `git -C <folder> merge --ff-only origin/<branch>`; when no folder has the branch, run `git fetch origin <branch>:<branch>`. When git refuses (the local branch has other commits, or the folder has changes), ask the user with `sage gate add`, and start no lead until the answer. Then start a fresh lead (step 7).
