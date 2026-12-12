# shared architecture

Pi-free, theme-free, host-free helpers that more than one extension, or an extension's `core/`, needs: the plugin contract, settings files, `<cwd>/.pi/`, the handoff format, the agent-run layout, the cross-extension channels and plain text helpers. `index.ts` is the only import surface.

## Invariants

- A module belongs here only if it imports nothing but node built-ins, other `pi-extensions/platform/shared/` files and `pi-extensions/platform/pi-adapter/index.ts` (types and row geometry only), takes no `Host` or `AgentRuntime`, and paints no theme (measuring text through `ThemeLike` is fine). Biome enforces the imports; the other two are by review. A module that needs a host goes to `pi-extensions/platform/extension-manager/`, one that paints to `pi-extensions/platform/ui-kit/`.
- The plugin contract types (`plugin/plugin-contract.ts`) live here and not in the extension manager, because an extension's `core/` may not import the manager but its plugins and events need the types.
- `writeSettingsFile` and `ensureProjectSubdir` are the only ways to write under `<cwd>/.pi/`; nothing checks this mechanically, so never build a `.pi` path by hand to write to. When either creates `.pi/` it writes `.pi/.gitignore` with `*`, which keeps pinata's files out of the user's repository.
- `.pi/.gitignore` is never written over, and an existing `.pi/` is left alone, so a user who deletes that file to track `.pi/` does not get it back. `ensureProjectSubdir` with `ignored` also gives the folder its own `.gitignore`, which keeps it out of git even under a tracked `.pi/` (worktrees use it).
- Settings are the user file `<agentDir>/<file>` overridden key by key by `<cwd>/.pi/<file>`, and the project file is read only in a trusted project. `settingsPath` is the single choice between the two paths, shared by the reader, the writer and every extension that builds a settings path itself. A setting that a committed project file must not set for everyone is read with the file scope `"user"`: the project file is then ignored and reported.
- Formats that two extensions share live here because extensions never import each other: the handoff document, prompt, tool and seam label, and the agent-run layout and manifest that subagents writes and prune reads and deletes by.
- `writeHandoffFile` recreates the folder and writes once more when the folder vanished between the two steps, because a session sweep may clear an empty handoff folder from another process.
- `formatPercent` returns `""` (as `formatDuration` from `shared/helpers/index.ts` does), and `formatCost` returns `undefined`, for a value that is not a finite number, and every caller then leaves out that figure with its label, brackets or separator, so a missing figure never prints as `NaN` or a stray label.

## Channels

The channel names and payload parsers live in `channels/host-channels.ts`. Two look alike and answer different questions:

- `pi:busy`: work a source runs is still going. A consumer holds whatever must wait for idle work, such as a session switch or an idle notice, through `trackBusy`.
- `pi:background-work`: results that will reach the main session on their own and that it has not answered yet, counted per source. A consumer keeps the last count per source and treats the session as settled only when every count is 0. A source drops a unit no later than the start of the reply that answers it, so a count read at that reply's end is current.
- `pi:handoff-pending` and `pi:held-results`: while a handoff is pending, a source holds back results that would start a run and publishes all it holds as one text with its own heading, which the handoff carries into the new session's seed as it is.
- `pi:usage`: a source reports what it spent on the session's behalf. Reports are cumulative per `(source, id)`, and the latest one that is ahead wins. Each report names the `model` (`provider/id`) the spend ran on.
- `pi:session-cost`: the session's cost for display, drawn as published without adding anything up.
- `pi:context-budget`: where the main session's context should hand off. Each mark is `min(window × ratio, tokens)`, computed only by `budgetLimit`, so it follows the current window without a republish.
- `pi:awaiting-input`: a source waiting for the user outside pi's own dialogs.
- Sessionless run roots (`runs/run-roots.ts`) are announced at load and listed at sweep time; they live on `globalThis` because pi may load each extension with its own copy of this module, and the bus keeps nothing for a later listener.
- `channels/status-keys.ts` holds status-key roles, never concrete keys: `hint:` statuses belong in a hint row and `mirror:` statuses repeat a figure that a status block draws itself, so it hides them.

## Non-obvious files

- `handoff/handoff-prompt.md`: the handoff instruction template, the only non-TypeScript file here, read by `handoff/handoff-prompt.ts` through `import.meta.dirname`. Each consumer owns its audience and successor preface.
- `cache-hit.ts`: the cache hit rate; its colour is `pi-extensions/platform/ui-kit/cache-tone.ts`.
