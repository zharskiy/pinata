# Findings: prune

> First checked 2026-11-20 at `c7e3f023`. Trimmed 2026-12-01 at `898d7349`: prune's sweep engine had moved from `extensions/prune/core/` to `common/session-prune/`, so the old findings table was history. Re-checked 2026-12-02 at `823a71c1`: every row below is still true. `git log` shows no change to `extensions/prune`, `common/session-prune` or `platform/shared/agent-runs` since the trim except doc cuts (`27b8bfc3`). Read from code only; no pi was started.

Verdict: prune imports no other extension, but its sweep engine still knows the subagents run layout and manifest meaning, as a second copy beside the one in `platform/shared`. Liveness still depends on prune being loaded.

## Imports

`grep -rhn 'from "' extensions/prune --include='*.ts' | grep -v /tests/` shows imports from `common/session-prune/index.ts` (7), `platform/shared/index.ts` (6), `platform/pi-adapter/index.ts` (6), `platform/ui-kit/index.ts` (2), `platform/extension-manager/index.ts` (1) and its own files. No import from `extensions/*`. Its tests import `platform/shared` (`extensions/prune/tests/support/session-layout.ts:3`: `RUN_MANIFEST`, `runsDir`) and `test/framework`, not another extension.

The engine (scan, plan, apply, markers) is `common/session-prune/`. Pinata's launcher runs the same sweep once a day (`launcher/cli/prune-sessions.ts:8`, `:70`). Under `AGENTS.md`, `common/<name>/` imports only `node:*`, package dependencies and its own files, and the launcher may import only `common/<name>/index.ts`. So the engine cannot import `platform/shared` or any extension.

## What still holds

| # | What prune knows | Where | Owner | Rating | Status at `823a71c1` |
|---|---|---|---|---|---|
| 1 | The run layout and the manifest rule: `RUN_MANIFEST` (`manifest.json`), `sessionStem`, `runsDir` = `<stem>/agents`, `fallbackStemsRoot` = `<agentDir>/pi-subagents`, and `runRules` (a run's `predecessorId`/`successorId` links, and that a run whose worktree was not removed is kept). Also the handoff root, `handoffRoot` = `<tmp>/pi-handoff`. | `common/session-prune/paths.ts:5`, `:7`, `:9`, `:11`, `:13`, `:15-25`; exported at `common/session-prune/index.ts:3` | subagents writes runs through `platform/shared/agent-runs/agent-runs.ts` (`extensions/subagents/core/model/paths.ts:4`, `:8`, `:10`); the manifest is built `satisfies RunManifest` at `extensions/subagents/core/agent-registry/registry.ts:48` | REAL COUPLING. Two copies of one layout and rule, kept equal only by `test/session-prune.test.ts:23-37` (paths, `handoffRoot`) and `:40-58` (`runRules`), which compare them. A change to either copy alone fails that test. A new manifest field that should keep a run, added to neither copy, is caught by nothing. The `pi-handoff` folder name has a third reader in `platform/shared` (`platform/shared/index.ts:43-44`), which has no single owner (README section 8, question 1). | Still true. Code unchanged. |
| 2 | Each subfolder of `runsDir(stem)` is one run, named by its id; removing a run then clears the empty `agents/` folder and the empty stem folder above it. | `common/session-prune/agent-runs.ts:55-61` (`readRuns`), `:63` (`scanRuns`), `:100-116` (`removeRun`, `rmdir` at `:111-112`) | subagents' layout | REAL COUPLING, low harm: a new nesting leaves runs unswept, and the `rmdir` calls are not recursive. | Still true. |
| 3 | Liveness. A host pi with prune writes a central marker `<agentDir>/pi-prune/live/<id>.<pid>.json`; every pi with prune also writes empty folder markers beside the session files, `<session folder>/.pi-prune/host/` or `.pi-prune/sandbox/`. Pinata's launcher holds the session folders its launches use. | `common/session-prune/live-markers.ts:35` (`liveDir`), `:93` (central path), `common/session-prune/folder-markers.ts:7` (`MARKERS_DIR`), `:23`; written only by `extensions/prune/api/plugin.ts:53` (`claimMarkers`) | prune | RISK, not coupling. A pi process that does not load prune writes no marker, so its open session is protected only by its mtime against the cutoff. README section 8, question 6. | Still true. |

## Reverse direction

Still true; R6 is not done. `platform/shared/agent-runs/agent-runs.ts`, added by PR #43 as an interim step, holds subagents' run layout, manifest type and keep rule, and spells subagents' namespace (`fallbackStemsRoot` = `<agentDir>/pi-subagents`, `:18`; `sessionRunsDir` `:20-21`; `RunManifest` `:8-12`; `runRules` `:26-33`; exported at `platform/shared/index.ts:2-10`). Its only shipped user is subagents (`extensions/subagents/core/model/paths.ts:4`, `extensions/subagents/core/agent-registry/registry.ts:4`); prune reads its own copy (row 1) and uses the shared one only in its tests. Under the owner's rule this is one extension's knowledge in the platform (kind E, [platform-audit.md](../platform-audit.md)). Moving it back to `extensions/subagents/core/model/` does not by itself reach the engine, which cannot import an extension (see the README, section 7).

The engine's docs also spell `pi-subagents/` (`common/session-prune/ARCHITECTURE.md:17`, `:27`, `:41`), and the launcher holds `pi-subagents.json` keys in its write-back table (`launcher/shared/write-back-table.ts:54`, `:85`) and `pi-subagents/` in its cleanup table (`launcher/ARCHITECTURE.md:202`). Those belong to the launcher and common passes.

Other extensions: `grep -rn -i 'prune' extensions/subagents extensions/session-limits --include='*.ts'` finds only `pruneSubagentGraph` in `extensions/subagents/core/agent-definitions/loader.ts:153`, an unrelated name. Neither extension relies on prune.

## With another extension disabled

- Subagents disabled: no new runs appear. The engine still sweeps runs left from before, by its own copy of the layout. Nothing breaks.
- Session-limits disabled: no `main-handoff.md` and no handoff `parentSession` links. `/fork` and `/clone` still make links through pi. Prune works the same.
- Prune disabled: no markers are written, and sessions, runs and handoff folders pile up, except what pinata's daily sweep removes when pi runs through pinata. Subagents and session-limits do not rely on prune.
- Subagents changes its layout or manifest meaning and both copies are not updated: runs are not found and stay, or a run that points at a kept worktree loses its manifest. Worktrees and branches themselves are never removed by prune.

## Not checked

- Whether pi itself can tell which sessions are open, which would make the markers unnecessary.
- Whether `test/session-prune.test.ts` would catch a new manifest field (it compares `runRules` outputs only for the cases listed in the test).
