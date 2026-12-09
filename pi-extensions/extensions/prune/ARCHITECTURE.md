# prune architecture

The pi side of the session sweep: freshness for the sessions this process holds, the sweep at session start and the `/prune` command. Entry: `api/plugin.ts`.

The scan, plan and apply steps, the freshness rule and every deletion-safety rule live in [`common/session-prune/`](../../../shared/common/session-prune/ARCHITECTURE.md); see its [Open means fresh](../../../shared/common/session-prune/ARCHITECTURE.md#open-means-fresh) and [Safety](../../../shared/common/session-prune/ARCHITECTURE.md#safety). This file does not restate them.

## How it fits

- Session start: `keepFresh` runs for the new session and again every hour on an unref'd timer, which the session's shutdown clears. On the first start of the process only, `sweep` then runs in the background at the configured `days` and reports in one notice.
- `/prune`: `Prune now` plans every interval from one scan, confirms, and applies through `pruneConfirmed`; `Auto-prune` saves `days` with `saveDays` and removes nothing.
- `/prune sweep`: waits for the start sweep, sweeps once more and tells both as one line, on stderr in print and json mode, as a notice otherwise. It needs no model, so `pi --no-session -p "/prune sweep"` can run on a schedule.

## Invariants

- The sweep runs once per process and a freshness failure is told once per process. The record comes from `globalRecord`, because pi builds a new extension instance for each session in the same process; the timer belongs to the instance.
- No sweep when `days` is 0 or the settings have errors. A freshness failure does not stop the sweep, because the sweeping pi holds its own session in memory.
- The sources add the absolute folder in pi's `PI_CODING_AGENT_SESSION_DIR`, which is how a sandbox hands pi its session folder. No other variable changes what is swept.
- `days` is read only from the user file, so a file committed to a repository cannot remove sessions. A project `pi-prune.json` in a trusted project is a settings error, which stops the sweep.

## Depends on

- Pi loads no extensions in agent sessions, so only main pi processes sweep.
- In print mode pi runs an extension command without a model and drops notices, so `/prune sweep` writes its line itself, and a freshness failure in a print run goes untold.
