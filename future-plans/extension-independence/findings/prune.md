# Findings: prune

> First checked 2026-11-20 at `c7e3f023`. Trimmed 2026-12-01 at `898d7349`: prune's sweep engine has since moved from `extensions/prune/core/` to `common/session-prune/`, so the old findings table, its line numbers and the list of fixes were history and are gone. Read from code only; no pi was started.

Verdict: prune imports no other extension, but its sweep engine still knows the subagents run layout and manifest meaning, now as a second copy beside the one in `platform/shared`. Liveness still depends on prune being loaded.

## Imports

`grep -rn 'from "' extensions/prune --include='*.ts' | grep -v /tests/` shows imports from `common/session-prune/index.ts`, `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/ui-kit/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from `extensions/*`.

The engine (scan, plan, apply, markers) is `common/session-prune/`. Pinata's launcher runs the same sweep once a day (`launcher/cli/prune-sessions.ts`). Under `AGENTS.md`, `common/<name>/` imports only `node:*`, package dependencies and its own files, and the launcher may import only `common/<name>/index.ts`. So the engine cannot import `platform/shared` or any extension.

## What still holds

| # | What prune knows | Where | Owner | Rating |
|---|---|---|---|---|
| 1 | The run layout and the manifest rule: `RUN_MANIFEST`, `sessionStem`, `runsDir` = `<stem>/agents`, `fallbackStemsRoot` = `<agentDir>/pi-subagents`, and `runRules` (a run's links, and that a run whose worktree was not removed is kept). Also the handoff root, `handoffRoot`. | `common/session-prune/paths.ts` | subagents writes runs through `platform/shared/agent-runs/agent-runs.ts` (`extensions/subagents/core/model/paths.ts`); the manifest `satisfies RunManifest` (`extensions/subagents/core/agent-registry/registry.ts`) | REAL COUPLING. Two copies of one layout and rule, kept equal only by `test/session-prune.test.ts`, which compares them. A change to either copy alone fails that test. A new manifest field that should keep a run, added to neither copy, is caught by nothing. |
| 2 | Each subfolder of `runsDir(stem)` is one run, named by its id; removing a run then clears the empty `agents/` folder and the empty stem folder above it. | `common/session-prune/agent-runs.ts` (`scanRuns`, `removeRun`) | subagents' layout | REAL COUPLING, low harm: a new nesting leaves runs unswept, and the `rmdir` calls are not recursive. |
| 3 | Liveness. A host pi with prune writes a central marker `<agentDir>/pi-prune/live/<id>.<pid>.json`; every pi with prune also writes empty folder markers beside the session files, `<session folder>/.pi-prune/host/` or `.pi-prune/sandbox/`. Pinata's launcher holds the session folders its launches use. | `common/session-prune/live-markers.ts`, `folder-markers.ts`; written only by `extensions/prune/api/plugin.ts` (`claimMarkers`) | prune | RISK, not coupling. A pi process that does not load prune writes no marker, so its open session is protected only by its mtime against the cutoff. Section 8, question 6 of the README. |

## Reverse direction

R6 is not done. `platform/shared/agent-runs/agent-runs.ts`, added by PR #43 as an interim step, still holds subagents' run layout, manifest type and keep rule, and spells subagents' namespace (`fallbackStemsRoot` = `<agentDir>/pi-subagents`). Its only shipped user is now subagents; prune reads its own copy (row 1). Under the owner's rule this is one extension's knowledge in the platform (kind E, [platform-audit.md](../platform-audit.md)). Moving it back to `extensions/subagents/core/model/` does not by itself reach the engine, which cannot import an extension (see the README, section 7).

## With another extension disabled

- Subagents disabled: no new runs appear. The engine still sweeps runs left from before, by its own copy of the layout. Nothing breaks.
- Session-limits disabled: no `main-handoff.md` and no handoff `parentSession` links. `/fork` and `/clone` still make links through pi. Prune works the same.
- Prune disabled: no markers are written, and sessions, runs and handoff folders pile up, except what pinata's daily sweep removes when pi runs through pinata. Subagents and session-limits do not rely on prune.
- Subagents changes its layout or manifest meaning and both copies are not updated: runs are not found and stay, or a run that points at a kept worktree loses its manifest. Worktrees and branches themselves are never removed by prune.

## Not checked

- Whether pi itself can tell which sessions are open, which would make the markers unnecessary.
