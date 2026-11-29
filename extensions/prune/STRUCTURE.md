# Prune structure

- `index.ts`: pi entry, re-exports `api/extension.ts`.
- `api/extension.ts`: `pruneExtension(deps)` and the default export with the real handoff root, `pidAlive`, `pinataSandbox()` and the per-process record.
- `api/plugin.ts`: `prunePlugin`, `PruneDeps`; the markers on start and quit, the sandbox side and session folder, the first-start sweep, `/prune` registration.
- `api/prune-command.ts`: `registerPrune`, the `/prune` menu, lists, confirm, the second confirm for sessions only markers this pi cannot judge hold (and their runs and handoff dirs), progress line and `Auto-prune` save.
- `core/settings.ts`: `settingsSpec`, `loadDays`, `saveDays`; the sweep and its rules are in [common/session-prune/](../../common/session-prune/STRUCTURE.md).
- `ui/prune-picker.ts`: `menuForm`, `intervalForm`.
- `ui/prune-report.ts`: every `/prune` and sweep text, `bytesText`.
- `tests/support/session-layout.ts`: `fabricate`, a temp agent dir and handoff root with builders for sessions, runs, empty folders, central and folder markers.
- `tests/report.test.ts`: the byte sizes and report texts.
- `tests/prune.test.ts`: the plugin and booted extension on a fake host: the sweep, markers, the sandbox, `/prune` with its second confirm, and `Auto-prune`.
