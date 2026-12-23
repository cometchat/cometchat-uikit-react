# Contributing to CometChat UI Kit for React

Thank you for helping improve the CometChat React UI Kit. Bug reports, fixes and docs improvements are welcome.

Small fixes are welcome as pull requests; for a larger change, open an issue first so we can agree on
the approach.

## Reporting issues

Open a [GitHub issue](https://github.com/cometchat/cometchat-uikit-react/issues) and include:

- The kit and version (`@cometchat/chat-uikit-react`), and the Chat SDK version
- Browser and OS, React version, and your framework (Vite, Next.js, ...)
- Steps to reproduce, expected result and actual result
- Console output or logs (with App IDs, Auth Keys, auth tokens and user data removed), and a minimal repro if you can

Security problems must not go in a public issue. Follow [SECURITY.md](SECURITY.md).

## Submitting changes

1. Fork the repository and clone your fork.
2. Create a branch from `v7` using the naming rules below.
3. Make the change. Keep the public API backwards compatible and add or update tests.
4. Run the checks and fix what fails:
   ```sh
   npm ci
   npx eslint src/ --max-warnings=0
   npm run typecheck
   npm run typecheck:spec
   npm test
   ```
5. Commit with a clear Conventional Commits message, `type(scope): summary`, for example
   `fix(users): keep selection while searching`.
6. Push the branch to your fork.
7. Open a pull request against `v7` and fill in the template.

## Branch naming

Use lowercase kebab-case with no special characters except hyphens.

- Community contributors: `fix/<description>`, `docs/<description>`, `community/<description>`
  (for example `fix/message-list-scroll-jump`, `docs/readme-install-steps`)
- CometChat team: `feature/<name>`, `docs/<name>`, `release/<version>`, `chore/<task>`, `hotfix/<issue>`

`feature/`, `release/`, `chore/` and `hotfix/` are for CometChat organization members.

## Pull request checklist

- `npx eslint src/ --max-warnings=0`, `npm run typecheck`, `npm run typecheck:spec` and `npm test` pass
- Tests are added or updated for the change
- CHANGELOG.md has an entry under `## Unreleased` (at the top; add the heading if it isn't there) for any
  user-visible change
- README or the docs are updated if behaviour changed
- No App IDs, auth keys, REST API keys or tokens are committed
- The description says what changed, why, and how you tested it

## Using an AI coding agent?

[AGENTS.md](AGENTS.md) has the commands and rules for this repository. Claude Code, Codex, Cursor,
GitHub Copilot and Gemini CLI read it.

## License

By contributing you agree that your contribution is covered by the terms in [LICENSE.md](LICENSE.md).

## Questions?

Open an issue, or see the [CometChat docs](https://www.cometchat.com/docs).
