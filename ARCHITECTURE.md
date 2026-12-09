# Architecture

Pinata is one pi package. `pi-extensions/` holds pi extensions and skills on platform layers; `launcher/` holds `pinata`, which runs pi in a sandbox; `shared/` holds code both use. This file holds what spans folders. How a unit works is in its own `ARCHITECTURE.md`, when it has one.

## Layers

```
pi-adapter ← shared ← ui-kit ← extension-manager ← extensions (core ← ui ← api ← index.ts) ← test/framework ← test/evals
```

An arrow points at what a layer may import, and always through the target's `index.ts`. Biome's `noRestrictedImports` overrides (`biome.json`) and `test/architecture.test.ts` with its dependency-cruiser rules in `test/import-rules.ts` enforce every rule below.

- `pi-adapter` imports nothing from the repo. It is the only shipped code that imports pi, so a pi upgrade touches one folder.
- Platform `shared` imports only the adapter.
- `ui-kit` imports the adapter and `shared`.
- `extension-manager` imports the adapter and `shared`, never `ui-kit`.
- In an extension, `core/` is logic and never imports its own `ui/` or `api/`; `ui/` is rendering; `api/` is the composition root; `index.ts` only re-exports from `api/`.
- Extensions import each other only through `index.ts`. None does today: they talk over pi's event bus through capability contracts named `pi:<capability>` that no extension owns (`pi-extensions/platform/shared/channels/host-channels.ts`), through formats in platform `shared`, and through the records the adapter keeps on `globalThis`, which let one extension's tool rows and renderers show in transcript panes another draws.
- `shared/helpers/` is the bottom layer: `node:*` and its own files only, product-free, and anything may import it through `shared/helpers/index.ts`. `test/lint/helpers.grit` bans the raw shapes it replaces.
- `shared/common/<name>/` stands outside the chain: pi-free code shared by an extension and the launcher, reached only through its `index.ts`.
- `launcher/` stands apart: `node:*`, its own files, `shared/common/<name>/index.ts` and `shared/helpers/index.ts` only, and nothing imports it. `launcher/hostpi/*.mjs` runs as a separate Node process against the host pi.
- `pi-extensions/test/framework/` never imports an extension; `pi-extensions/test/evals/` is imported by nothing. Shipped code never imports `test/` or a `tests/` folder.
- No import cycles, no `export *`, no dead code (biome and knip).

## Codemap

Platform layers, under `pi-extensions/platform/`, and `shared/common/`:

- [pi-adapter](pi-extensions/platform/pi-adapter/): the only shipped code that imports pi: the host, the child-session runtime and the UI bridge.
- [shared](pi-extensions/platform/shared/): pi-free, theme-free, host-free helpers and cross-extension formats: settings files, the handoff document and prompt, bus channels, `.pi/` writes.
- [ui-kit](pi-extensions/platform/ui-kit/): theme-aware components: rows, hints, lists, scroll windows, forms and tabs.
- [extension-manager](pi-extensions/platform/extension-manager/): `createManagedExtension`, plugins, the bus and settings loading.
- [mcp-migrate](shared/common/mcp-migrate/): imports MCP servers from other tools into a `mcp.json`, for `/mcp-import` and `pinata install`.
- [session-prune](shared/common/session-prune/): the sweep of old sessions, agent runs and handoff folders, for `/prune` and pinata's daily host prune.

Extensions, each a folder under `pi-extensions/extensions/` listed in `package.json` `pi.extensions`:

- [command-aliases](pi-extensions/extensions/command-aliases/): friendlier names for built-in commands.
- [composer](pi-extensions/extensions/composer/): the input box between two rules.
- [context](pi-extensions/extensions/context/): `/context`, what fills the context window.
- [footer](pi-extensions/extensions/footer/): the status block below the editor.
- [mcp-import](pi-extensions/extensions/mcp-import/): `/mcp-import`, copies MCP servers from other tools.
- [model-default](pi-extensions/extensions/model-default/): the last picked model and thinking level become pi's defaults.
- [notifications](pi-extensions/extensions/notifications/): a terminal notification when pi waits for input.
- [prune](pi-extensions/extensions/prune/): removes old sessions; `/prune`.
- [questionnaire](pi-extensions/extensions/questionnaire/): a tool that asks the user multiple-choice questions.
- [session-limits](pi-extensions/extensions/session-limits/): hands the main session over to a new one before its context fills.
- [spending](pi-extensions/extensions/spending/): the session's total cost, agents included.
- [style](pi-extensions/extensions/style/): `/style`, the main session's reply style.
- [subagents](pi-extensions/extensions/subagents/): background agents, `/agents`, the shipped agent files and the delegation prompts.
- [transcript](pi-extensions/extensions/transcript/): tool calls drawn as state rows.
- [update-notice](pi-extensions/extensions/update-notice/): under pinata, the company update notice at session start.
- [working-indicator](pi-extensions/extensions/working-indicator/): the verb and elapsed time beside pi's spinner.

Everything else:

- [launcher/](launcher/): `pinata`, which runs pi in a container on a Colima VM with no credentials inside. Published built: `prepack` compiles it to `launcher/dist/`, because Node does not strip types under `node_modules`.
- [skills](pi-extensions/skills/): shipped skills: `pinata-self-description` points the user's pi at these docs, and `pinata-code-style` is granted to the implementer agent.
- [test framework](pi-extensions/test/framework/): fakes, harnesses and real-pi helpers for tests and evals.
- [evals](pi-extensions/test/evals/README.md): prompt-quality runs with real agents, local only.
- [examples/company/](examples/company/README.md): a team's install, update and uninstall scripts for rolling pinata out.
- `test/`: repo-wide checks and the unit-test setup.

The package ships every extension's `README.md` and every `ARCHITECTURE.md` (the bare `ARCHITECTURE.md` entry in `package.json` `files` matches in every folder), so the self-description skill's paths resolve in an install.

## Invariants no test checks

- **No provider knowledge.** No code or prompt names a model provider or a model id; pi resolves providers, credentials and models, the harness passes `provider/id[:thinking]` strings through, and cost is pi's own usage figure. Only the shipped agent files name their `model`; unit-test fixtures use invented names. This keeps pinata working with whatever providers the user's pi has.
- **User-facing failures are data, not exceptions.** A failed agent is a closed record with its error, also when its launch or settle step throws; tool misuse returns an error result; bad settings or agent files become warnings and are skipped. A throw would take down the user's session or leave a batch that never settles.
- **Write locations.** Extensions write only where [Files written](#files-written) says, so a user can find, back up or delete everything pinata leaves behind.
- **Deletion.** Only prune deletes, within the rules in [common/session-prune](shared/common/session-prune/ARCHITECTURE.md#safety); subagents may also remove a `worktree: true` agent's checkout and branch. A user's sessions are not recoverable once gone.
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
- `<cwd>/.pi/.gitignore` containing `*`, written only when one of these writers creates `.pi/`. Every write under `<cwd>/.pi/` goes through `writeSettingsFile` or `ensureProjectSubdir` from `pi-extensions/platform/shared`, which own the `.pi` name, so a new `.pi/` stays out of git; an existing `.pi/` gets no `.gitignore` of its own, only the one inside `worktrees/`.

`/agents create` writes nothing itself: it briefs the main session, whose write tool creates `.pi/agents/<name>.md` or the user agent file. Registries, ledgers and limit phases live in memory and are lost on reload.

Pinata's host side writes nothing under `<repo>/.pi/` and no file into a git dir; everything it writes, and the engine objects it creates, is listed in [launcher/ARCHITECTURE.md](launcher/ARCHITECTURE.md#files-written).
