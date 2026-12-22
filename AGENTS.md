# AGENTS.md

- [ARCHITECTURE.md](ARCHITECTURE.md): layers, codemap, cross-module invariants, files written. Read a unit's own `ARCHITECTURE.md` before changing that unit.
- [README.md](README.md#development): development setup.

Checks:

- `npm run check`: typecheck, biome, knip and unit tests. Run before finishing.
- `npm run test`: unit tests only.
- `npm run test:live`: real agents, local only, needs pi credentials and `PI_LIVE_MODEL`. Never run in CI.
- `npm run evals`: prompt-quality evals in `pi-extensions/test/evals/`, real agents, local only, needs pi credentials and `PI_LIVE_MODEL`; `PI_EVAL_RUNS` repeats each case. Never run in CI.

Layers (enforced by biome and by the dependency-cruiser rules in `test/import-rules.ts`, which `test/architecture.test.ts` runs):

- Only `pi-extensions/platform/pi-adapter/`, `pi-extensions/test/framework/pi/` and `launcher/hostpi/*.mjs` reference pi packages; everything else reaches pi through `pi-extensions/platform/pi-adapter/index.ts`. Shipped code never imports `test/` or a `tests/` folder.
- `shared/helpers/` is the bottom layer: it imports only `node:*` and its own files, holds no product words or locations, and everyone reaches it through `shared/helpers/index.ts`. Use a helper instead of its raw shape, and never shadow a helper name.
- Extensions never import each other; pi and tests use `index.ts`.
- `launcher/` (pinata's host side) imports only `node:*`, its own files and `shared/helpers/index.ts`, never `pi-extensions/platform/`; its folder graph is fixed by `LAUNCHER_GRAPH` in `test/import-rules.ts`.
- Where launcher code goes is the Blocks table in [launcher/ARCHITECTURE.md](launcher/ARCHITECTURE.md#blocks): Colima stays in `launcher/vm/`, the Docker Engine API in `launcher/engine/`, the sandbox variables in `launcher/sandbox-contract/`; no extension name goes in `launcher/`, the user config declares them (`examples/company/config.fragment.json`).
- A lint or test error at one of these boundaries means the code is in the wrong place: move it. Never suppress the rule or loosen `biome.json`, `test/lint/`, `test/import-rules.ts` or the test to get past it.

Invariants no test checks:

- No provider knowledge: no provider or model names in code or prompts. Pi handles providers; cost comes from pi's usage figures. Only the shipped agent files (`model: provider/id:thinking`) name models.
- Extensions write only under pi's agent dir or session dir; the exceptions are listed in [ARCHITECTURE.md](ARCHITECTURE.md#files-written). Write under `<cwd>/.pi/` only through `writeSettingsFile` or `ensureProjectSubdir` from `pi-extensions/platform/shared`, never a hand-built `.pi` path.
- Only prune deletes, apart from a `worktree: true` agent's checkout and branch, which subagents may remove. What prune may and may never delete is in [prune/core/sweep/ARCHITECTURE.md](pi-extensions/extensions/prune/core/sweep/ARCHITECTURE.md#safety); read it before touching deletion code.
- Pinata's host side writes only what [launcher/ARCHITECTURE.md](launcher/ARCHITECTURE.md#files-written) lists.

Tests:

- Follow the `tests` skill ([.agents/skills/tests/SKILL.md](.agents/skills/tests/SKILL.md)) whenever a test is written, changed or deleted, which includes every bug fix and feature.
- A test names a fault in its unit's own responsibility that no other test catches and who it harms; the worse the harm, the more coverage. Search for it first and extend it when it exists.
- The unit that makes a decision keeps its case table; a layer that calls it (cli over a launcher block, an extension over the platform) gets one wiring case per branch.
- Assert what crosses a boundary: an Engine API request, argv, a file, a call into pi, shown text, an exit code. Never call counts, spies, a fake's state, private helpers, or what tsc, node or pi guarantee.
- Safety rules (what prune deletes, secrets, proxy allow and deny, what enters the sandbox) keep a wiring test at every layer and path that reaches them. Delete only a test whose survivor, found by title in the current tree, fails for the same fault.

Backward compatibility:

- Code kept only for backward compatibility (data an older release wrote, an older pi) lives in its own file behind one call, and its export carries the JSDoc tag `@deprecated Remove after YYYY-MM-DD: <what>`. `test/deprecations.test.ts` fails once that date passes; then delete the file, the call and its tests.

Docs:

- Docs hold only what the code cannot say: why, cross-file invariants, behaviour of pi, Docker or the OS the code relies on, and the user contract.
- Change a doc only when such a fact changes, and a unit's `README.md` when user-visible behaviour or settings change. Never narrate code, list files or record history.
- `test/docs.test.ts` caps each doc's size and its lines at 500 characters, checks its links and checks that backticked repo paths exist. Over the cap, cut restatement; do not raise the cap.

Commits:

- Subjects are Conventional Commits; release-please turns them into the version and `CHANGELOG.md`. Mark a commit breaking (`!` or `BREAKING CHANGE:`) only when it breaks users.
- Follow that convention, and beyond it do not spend thought on how to commit: the history need not read well, because the `release` skill rewrites the changelog wording.
- Never edit `CHANGELOG.md`, the `package.json` version or `.release-please-manifest.json` by hand, and never merge the release PR: only the `release` skill does both, and only the user starts it, by typing `/release` in Claude Code or `/skill:release` in pi. Asked in other words to release or to rewrite release notes, tell them to type it.
- A fix to an earlier commit is a new commit on top. Never amend, squash, reorder, rebase or force-push pushed commits to fold in a fix or tidy history.
