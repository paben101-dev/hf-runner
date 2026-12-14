# Working on this fork

Keep each feature easy to review and submit to the original HF Runner project.

- Reserve `main` for syncing with upstream. Never commit fork changes there or merge feature or integration branches into it.
- Start independent changes on `feat/<name>` from the fork's synced `main`. If a feature depends on another feature branch, branch from that dependency and document the relationship.
- Keep implementation, tests, and relevant documentation together on the feature branch. For an upstream pull request, review the diff against upstream and exclude unrelated features and fork-only automation.
- Merge feature branches into `dev/integrated` for combined testing. Keep integration-specific fixes here. Never merge this branch back into a feature branch or use it as the source of an upstream pull request.
- Run `npm run typecheck`, `npm test`, and `npm run build` after integrating code. The local build compiles the app. A push to `dev/integrated` triggers the [Windows test build](.github/workflows/windows-test-build.yml), which uploads the installer and portable ZIP on success. Check the run's commit before sharing artifacts.

This guide lives on `dev/integrated`. From another branch, after fetching the integration branch, read it with `git show origin/dev/integrated:AGENTS.md`.
