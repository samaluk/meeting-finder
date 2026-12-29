# Pullfrog review

Pullfrog reviews and approves PRs. Keep Pullfrog auto-merge disabled. Agents merge their own PRs after review. A separate bot merges Renovate PRs after Pullfrog approves them. Both must satisfy the branch rules below.

Before merging, read the Pullfrog review body and all review threads. Check each finding against the code, then fix it or explain why no change is needed. Zero unresolved threads does not mean zero findings. An approval can include non-blocking findings in the review body.

## Setup

1. Confirm the Pullfrog GitHub App has access to `samaluk/meeting-finder` and the [dispatch workflow](../.github/workflows/pullfrog.yml) is on `main`. The app dispatches the workflow with a prompt and run name. The job uses a read-only GitHub token and obtains short-lived app credentials through OIDC.
2. In the [Pullfrog console](https://pullfrog.com/console/samaluk?repo=meeting-finder), select a funded model and verify access to an approved credential. Keep credentials out of the repository.
3. Configure automatic review and approval checks in Pullfrog.

   ```sh
   pullfrog config set enabled true -R samaluk/meeting-finder
   pullfrog config set review.mode agent -R samaluk/meeting-finder
   pullfrog config set review.non-collaborators true -R samaluk/meeting-finder
   pullfrog config set review.re-review true -R samaluk/meeting-finder
   pullfrog config set review.approve true -R samaluk/meeting-finder
   pullfrog config set review.drafts true -R samaluk/meeting-finder
   pullfrog config set review.own-prs true -R samaluk/meeting-finder
   pullfrog config set review.status-check true -R samaluk/meeting-finder
   pullfrog config set review.approval-check true -R samaluk/meeting-finder
   ```

4. Protect `main` with an active ruleset. Require a PR, resolved review conversations, and both checks below. Set the required review count explicitly and keep bots subject to these rules.
   - `check` from GitHub Actions (the `Check` workflow runs `hk check --all`).
   - `pullfrog-approval` from Pullfrog (app ID `1768019`). If missing from the picker, wait for a review to publish it.

## Verify without changing settings

```sh
gh api repos/samaluk/meeting-finder/rules/branches/main
pullfrog config list -R samaluk/meeting-finder
pullfrog secret list -R samaluk/meeting-finder
```

On the next PR, confirm the app dispatches a review, publishes its verdict, and leaves the PR open for review of the findings. Verify both required checks run.
