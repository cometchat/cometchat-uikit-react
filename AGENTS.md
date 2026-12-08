# CometChat UI Kit for React

This repository is the CometChat React UI Kit (v7), published to npm as `@cometchat/chat-uikit-react`.
App developers use it to add chat and calling UI to a React app. README.md is for people who install
the kit; this file is for agents and people who change the kit itself.

Releases are published to this repository from CometChat's internal source by an automated pipeline.
A change merged here is overwritten by the next release unless a maintainer carries it upstream, so
small fixes are welcome as pull requests and larger changes should start with an issue.

## Commands
- Toolchain: Node 22 (`.nvmrc`), npm, TypeScript ~5.7. Runtime peers: React and React DOM >=18 <21,
  `@cometchat/chat-sdk-javascript` ^4.2.1, `@cometchat/calls-sdk-javascript` ^5.1.1 (optional).
- Install: `npm ci`. If it stops because package-lock.json is out of sync with package.json, run
  `npm install` and keep the lock-file change out of your PR unless it is the point of the PR.
- Build the library (tsup, writes dist/): `npm run build`
- Lint (zero warnings allowed): `npx eslint src/ --max-warnings=0`. `npm run lint` also lints `.github/`,
  which holds no script files in this public repository, so there ESLint stops with "No files matching".
- Typecheck: `npm run typecheck` (library), `npm run typecheck:all`, `npm run typecheck:spec` (tests)
- Unit tests (Vitest, jsdom): `npm test`; coverage: `npm run test:coverage`
- One test file: `npx vitest run src/components/CometChatUsers/__tests__/<file>.spec.tsx`
- Storybook: `npm run storybook` (port 6006); static build: `npm run build-storybook`
- Sample app (separate package): `cd sample-app && npm ci && npm run dev`; its checks are
  `npm run typecheck` and `npm test`. Its Playwright e2e suite needs a dedicated CometChat app and is
  described in README.md ("Testing").
- This public repository ships no CI workflow. Before a PR, run the lint command above,
  `npm run typecheck` and `npm test`, and report each with its exit code. Fix lint errors in the files
  you change.

## Layout
- `src/index.ts`: the public API, named exports only. Anything not exported there is internal.
- `src/components/<Name>/`: one folder per component (`CometChatUsers`, `CometChatMessageList`, ...),
  holding the component, `*Root`, `*.types.ts`, `*.context.ts`, `*.css`, hook(s), reducer/manager,
  `*.stories.tsx` and `__tests__/`. `src/components/base/` holds shared building blocks.
- `src/CometChatUIKit/`: init, login, `UIKitSettings`. `src/context/`: `CometChatProvider`.
- `src/hooks/`, `src/utils/`, `src/formatters/`, `src/plugins/`, `src/constants/`, `src/types/`.
- `src/resources/CometChatLocalize/`: localisation (translations in `resources/<locale>`).
- `src/styles/`: global CSS; themes in `src/styles/themes/light.css` and `dark.css`.
- `src/version.ts`: the package version constant. `sample-app/`: reference app and e2e suite.
- `scripts/`: build and compatibility checks. `.storybook/`: Storybook config.
- dist/ is build output (git-ignored): never edit it or commit it.

## Conventions
- TypeScript strict via `typescript-eslint` strictTypeChecked: no `any` in library code, no cycles
  (the import/no-cycle rule), and no imports from barrel `index` files inside the library; import from the
  source file. `jsx-a11y` rules are errors: keep interactive elements keyboard accessible.
- Components follow the existing compound pattern (Root + parts sharing a context); copy a sibling
  such as `src/components/CometChatUsers` when adding one, and export it from `src/index.ts`.
- Styling is CSS with `--cometchat-*` custom properties declared in the theme files; do not hard-code
  colours or spacing that a variable already covers.
- User-visible strings go through `CometChatLocalize`; add a key to the locale files, not a literal.
- Tests sit next to the code in `__tests__/` (`*.spec.ts` / `*.spec.tsx`), plus stories for visual states.
- Commits: Conventional Commits, `type(scope): summary` (for example `fix(users): keep selection on search`).
- Branches (lowercase kebab-case, hyphens only):
  - CometChat team: `feature/<name>`, `docs/<name>`, `release/<version>`, `chore/<task>`, `hotfix/<issue>`
  - Community contributors: `fix/<description>`, `docs/<description>`, `community/<description>`

## Boundaries
- **Always:** run lint, typecheck and unit tests before a PR and report them with exit codes; add an
  entry to CHANGELOG.md for user-visible changes; keep the public API backwards compatible; take
  CometChat behaviour from https://www.cometchat.com/docs/ui-kit/react/overview or the code, never
  memory; update this file in the same PR when a command or path in it changes.
- **Ask first (open an issue):** public API changes or breaking changes, new dependencies, version
  bumps, changes to build, release or CI files, changes to the sample app's credentials setup.
- **Never:**
  - Commit App IDs, auth keys, REST API keys or tokens. Sample-app credentials go in
    `sample-app/src/AppConstants.ts` locally (or the in-app credentials screen) and e2e keys in
    sample-app/.env.e2e (copy of `sample-app/.env.e2e.example`), which is git-ignored. Enforced only by `.gitignore` for that file;
    not enforced by a check for `AppConstants.ts`.
  - Hand-edit generated output: dist/. Enforced by `.gitignore` (not tracked).
  - Bump the version (`package.json`, `src/version.ts`) or publish a release. Not enforced by a check.
  - Commit with `--no-verify`. This repository ships no commit hooks, so it is not enforced by a check.

## More context
- README.md (install, sample app, testing), CHANGELOG.md, SECURITY.md, SUPPORT.md, CONTRIBUTING.md.
- Docs for this kit: https://www.cometchat.com/docs/ui-kit/react/overview
- https://www.cometchat.com/docs/agent-skills covers the CometChat skills that help agents integrate
  the kit into an app; this file is about changing the kit itself.
