# Architecture

Pinata is one pi package: pi extensions and skills on a small set of shared layers, plus `pinata`, a host-side command that runs pi in a sandbox. This file holds what spans folders. How a unit works is in its own `ARCHITECTURE.md`, when it has one.

## Layers

```
pi-adapter ← shared ← ui-kit ← extension-manager ← extensions (core ← ui ← api ← index.ts) ← test/framework ← test/evals
```

An arrow points at what a layer may import, and always through the target's `index.ts`. Biome's `noRestrictedImports` overrides (`biome.json`) and `test/architecture.test.ts` with its dependency-cruiser rules in `test/import-rules.ts` enforce every rule below; read those for the exact rules.

- `platform/pi-adapter/` imports nothing from the repo. It is the only shipped code that imports pi, so a pi upgrade touches one folder.
- `platform/shared/` imports only the adapter. It holds pi-free, theme-free, host-free helpers and the formats extensions share.
- `platform/ui-kit/` imports the adapter and `shared`.
- `platform/extension-manager/` imports the adapter and `shared`, never `ui-kit`.
- In an extension, `core/` is logic and never imports its own `ui/` or `api/`; `ui/` is rendering; `api/` is the composition root; `index.ts` only re-exports from `api/`.
- Extensions import each other only through `index.ts`. None does today: they talk over pi's event bus through capability contracts named `pi:<capability>` that no extension owns (`platform/shared/channels/host-channels.ts`), through formats in `platform/shared/`, and through the records the adapter keeps on `globalThis`, which let one extension's tool rows and renderers show in transcript panes another draws.
- `helpers/` is the bottom layer: `node:*` and its own files only, product-free, and anything may import it through `helpers/index.ts`. `test/lint/helpers.grit` bans the raw shapes it replaces.
- `common/<name>/` stands outside the chain: pi-free code shared by an extension and the launcher, reached only through its `index.ts`.
- `launcher/` stands apart: `node:*`, its own files, `common/<name>/index.ts` and `helpers/index.ts` only, and nothing imports it. `launcher/hostpi/*.mjs` runs as a separate Node process against the host pi.
- `test/framework/` never imports an extension; `test/evals/` is imported by nothing. Shipped code never imports `test/` or a `tests/` folder.
- No import cycles, no `export *`, no dead code (biome and knip).

## Codemap

Platform and shared code:

- [platform/pi-adapter/](platform/pi-adapter/): the only shipped code that imports pi: the host, the child-session runtime and the UI bridge.
- [platform/shared/](platform/shared/): pi-free helpers and cross-extension formats: settings files, the handoff document and prompt, bus channels, `.pi/` writes.
- [platform/ui-kit/](platform/ui-kit/): theme-aware components: rows, hints, lists, scroll windows, forms and tabs.
- [platform/extension-manager/](platform/extension-manager/): `createManagedExtension`, plugins, the bus and settings loading.
- [common/mcp-migrate/](common/mcp-migrate/): reads MCP servers from Claude Code, Cursor and Codex and merges them into a `mcp.json`, for `/mcp-import` and `pinata install`.
- [common/sandbox-contract/](common/sandbox-contract/): the variables pinata sets for pi and the extensions, and the update notice's shape; each extension reads its own `PI_<EXTENSION>_*` variable and imports nothing from here.
- [common/session-prune/](common/session-prune/): the sweep of old sessions, agent runs and handoff folders, for `/prune` and pinata's daily host prune.

Extensions, each a folder under `extensions/` listed in `package.json` `pi.extensions`:

- [command-aliases](extensions/command-aliases/): friendlier names for built-in commands.
- [composer](extensions/composer/): the input box between two rules.
- [context](extensions/context/): `/context`, what fills the context window.
- [footer](extensions/footer/): the status block below the editor.
- [mcp-import](extensions/mcp-import/): `/mcp-import`, copies MCP servers from other tools.
- [model-default](extensions/model-default/): the last picked model and thinking level become pi's defaults.
- [notifications](extensions/notifications/): a terminal notification when pi waits for input.
- [prune](extensions/prune/): removes old sessions; `/prune`.
- [questionnaire](extensions/questionnaire/): a tool that asks the user multiple-choice questions.
- [session-limits](extensions/session-limits/): hands the main session over to a new one before its context fills.
- [spending](extensions/spending/): the session's total cost, agents included.
- [style](extensions/style/): `/style`, the main session's reply style.
- [subagents](extensions/subagents/): background agents, `/agents`, the shipped agent files and the delegation prompts.
- [transcript](extensions/transcript/): tool calls drawn as state rows.
- [update-notice](extensions/update-notice/): under pinata, the company update notice at session start.
- [working-indicator](extensions/working-indicator/): the verb and elapsed time beside pi's spinner.

Everything else:

- [launcher/](launcher/): `pinata`, which runs pi in a container on a Colima VM with no credentials inside. Published built: `prepack` compiles it to `launcher/dist/`, because Node does not strip types under `node_modules`.
- [skills/](skills/): shipped skills: `pinata-self-description` points the user's pi at these docs, and `pinata-code-style` is granted to the implementer agent.
- [test/framework/](test/framework/): fakes, harnesses and real-pi helpers for tests and evals.
- [test/evals/](test/evals/README.md): prompt-quality runs with real agents, local only.
- [examples/company/](examples/company/README.md): a team's install, update and uninstall scripts for rolling pinata out.
- `test/architecture.test.ts`, `test/docs.test.ts`, `test/pinata-skill.test.ts`: repo-wide checks of layers, docs and the self-description skill.

The package ships every extension's `README.md` and every `ARCHITECTURE.md` (the bare `ARCHITECTURE.md` entry in `package.json` `files` matches in every folder), so the self-description skill's paths resolve in an install.

## Invariants no test checks

- **No provider knowledge.** No code or prompt names a model provider or a model id; pi resolves providers, credentials and models, the harness passes `provider/id[:thinking]` strings through, and cost is pi's own usage figure. Only the shipped agent files name their `model`; unit-test fixtures use invented names. This keeps pinata working with whatever providers the user's pi has.
- **User-facing failures are data, not exceptions.** A failed agent is a closed record with its error, also when its launch or settle step throws; tool misuse returns an error result; bad settings or agent files become warnings and are skipped. A throw would take down the user's session or leave a batch that never settles.
- **Write locations.** Extensions write only where [Files written](#files-written) says, so a user can find, back up or delete everything pinata leaves behind.
- **Deletion.** Only prune deletes, within the rules in [common/session-prune](common/session-prune/ARCHITECTURE.md#safety); subagents may also remove a `worktree: true` agent's checkout and branch. A user's sessions are not recoverable once gone.
- **Private by convention.** Class members outside a unit's API are `private` or `#`; no tool checks it.

## Files written

Extensions write under pi's agent dir (`~/.pi/agent` by default) or session dir (the `sessionDir` setting or `--session-dir` moves it). Inside them:

- settings files `<agentDir>/pi-<extension>.json`, and `<cwd>/.pi/pi-<extension>.json` in trusted projects;
- pi's own `<agentDir>/settings.json`, through pi's `SettingsManager`: model-default writes `defaultProvider`, `defaultModel`, `enabledModels` and `defaultThinkingLevel` when the user picks a model or thinking level in the main session;
- custom session entries named `<namespace>:<kind>`, and each session's agent runs (`<session stem>/agents/`, or `<agentDir>/pi-subagents/<id>/` without a session file);
- prune's liveness markers: `<agentDir>/pi-prune/live/<session id>.<pid>.json` from a host pi, and empty files under `.pi-prune/host/` or `.pi-prune/sandbox/` beside the session file while a session is open;
- `<agentDir>/pi-prune.json`, which `/prune` writes when the user picks an `Auto-prune` interval.

Outside them:

- handoff documents in the OS temp dir: `pi-handoff/<session id>/main-handoff.md` for the main session and `pi-handoff/<session id>/<agent id>-handoff.md` for agents;
- `worktree: true` agents: a checkout under `<cwd>/.pi/worktrees/`, git's `pi-agents/<agent id>-<base36 time>` branch and its `.git/worktrees/` metadata, and `<cwd>/.pi/worktrees/.gitignore` containing `*`, written when missing even into an existing, tracked `.pi/` so checkouts never show in git;
- two project files, written on the user's command in a trusted project: `.pi/pi-subagents.json` from `/agents setup`, whose write may follow a model tool call once the user confirms the form, and `.pi/mcp.json` from `/mcp-import … project apply` or the interactive `/mcp-import` picker;
- `<cwd>/.pi/.gitignore` containing `*`, written only when one of these writers creates `.pi/`. Every write under `<cwd>/.pi/` goes through `writeSettingsFile` or `ensureProjectSubdir` from `platform/shared`, which own the `.pi` name, so a new `.pi/` stays out of git; an existing `.pi/` gets no `.gitignore` of its own, only the one inside `worktrees/`.

`/agents create` writes nothing itself: it briefs the main session, whose write tool creates `.pi/agents/<name>.md` or the user agent file. Registries, ledgers and limit phases live in memory and are lost on reload.

Pinata's host side writes nothing under `<repo>/.pi/` and no file into a git dir; everything it writes, and the engine objects it creates, is listed in [launcher/ARCHITECTURE.md](launcher/ARCHITECTURE.md#files-written).
