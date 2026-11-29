# Prune architecture

Prune removes old sessions and what the other extensions wrote for them. The sweep itself, its scan, plan and apply steps and its safety rules live in [common/session-prune/](../../common/session-prune/ARCHITECTURE.md), which pinata's host side runs too. `/prune` and the sweep at session start share those steps. They differ only in what they plan and in whether empty handoff folders are cleared.

The sweep runs the steps once at the configured days and then clears empty handoff folders. `Prune now` plans every interval from one scan; after the confirm it scans again and applies only what both plans remove.

## Modules

### api

- `extension.ts` builds the extension with `createManagedExtension`, one plugin and the user-only `pi-prune.json` setting. The default export passes the real handoff root, `pidAlive` (from `common/session-prune`), `pinataSandbox()` from `platform/shared` and a once-per-process record from `globalRecord`. That record survives pi building a new extension for each session in the same process, so the sweep runs once per process. Tests pass their own.
- `plugin.ts` writes the liveness markers on every session start and removes them on `quit` only. In pinata's sandbox its side is the launch id (a random one when pinata set none), and its sources add the session folder pinata hands pi; it holds its own session and no folder; outside it the side is the host and no folder is added. On the first start of the process it runs the sweep in the background, unless `days` is 0, the settings have errors or the marker could not be written. It reports in one notice what it removed or why it removed nothing, and stays silent when nothing was old. It registers `/prune`.
- `prune-command.ts` runs `/prune`. It needs the interactive terminal and allows one open copy. It shows a progress line above the editor while it scans or removes and clears it in a `finally`. The menu leads to two interval lists. `Prune now` confirms and then removes; in a list or the confirm, Escape or no goes back one step. When the picked interval has old sessions that only markers this pi cannot judge hold, a second confirm follows (or comes alone when nothing else is old); yes removes them too, with their runs and handoff folders, through `pruneConfirmed` with `forced`, which forces only the chains the confirmed plan marked foreign ([forced removal](../../common/session-prune/ARCHITECTURE.md#forced-removal)), no removes only the rest, or goes back to the list when there is no rest. The sweep at start never passes `forced`. `Auto-prune` saves the picked days through `saveDays`, reads them back with `loadDays` and removes nothing.

### core

- `settings.ts` holds the user-only `days` schema, built from `DAYS` of `common/session-prune`, and `loadDays` and `saveDays` of the user file.

### ui

- `prune-picker.ts` builds the menu and the two interval lists with their counts, bytes, preselected row and the mark on the configured days; `Prune now` rows also count the sessions kept only by markers this pi cannot judge.
- `prune-report.ts` holds every text: progress, confirm, outcome, abort and failure warnings, and the sweep's one-line report with its byte sizes.

## Safety

- The sweep's own rules are in [common/session-prune](../../common/session-prune/ARCHITECTURE.md#safety).
- A pi judges only markers of its own side (the host, or its own launch id) by process id, since each side has its own process ids; any other marker keeps its session unless the user confirms its removal in `/prune`. The marker name is a contract with pinata, which removes a launch's `<launch id>.*` markers from the host session folder's `sandbox/` after removing that launch's container, at the launch's end or at a later sweep ([pinata's host sessions](../../launcher/ARCHITECTURE.md#host-sessions)); a random launch id, used when pinata set none, is never cleaned. Pinata's daily prune on the host runs the same sweep with no side of its own ([pinata's sweep](../../launcher/ARCHITECTURE.md#lifecycle-and-sweep)).
- Nothing is removed at the configured days while the settings have errors. A project `pi-prune.json` is one, since the setting is read from the user file only.
- Extensions are not loaded in agent sessions, so only main pi processes sweep.
