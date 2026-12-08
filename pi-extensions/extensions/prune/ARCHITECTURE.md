# prune architecture

The pi side of the session sweep: liveness markers for this process, the sweep at session start and the `/prune` command. Entry: `api/plugin.ts`.

The scan, plan and apply steps and every deletion-safety rule live in [`common/session-prune/`](../../../shared/common/session-prune/ARCHITECTURE.md), which pinata's daily host prune runs too; see its [Safety](../../../shared/common/session-prune/ARCHITECTURE.md#safety) and [Forced removal](../../../shared/common/session-prune/ARCHITECTURE.md#forced-removal). This file does not restate them.

## How it fits

- Session start: `claimMarkers` writes the markers of this side, then, on the first start of the process only, `sweep` runs in the background at the configured `days` and reports in one notice.
- `/prune`: `Prune now` plans every interval from one scan, confirms, and applies through `pruneConfirmed`; `Auto-prune` saves `days` with `saveDays` and removes nothing.

## Invariants

- The sweep runs once per process. The record comes from `globalRecord`, because pi builds a new extension instance for each session in the same process.
- Markers are written at every session start and released only on `quit`, so every session this process opened stays held until it exits.
- No sweep at start when `days` is 0, the settings have errors or the marker could not be written, since a pi whose own session is unmarked could remove it.
- The side is the host unless `PI_PRUNE_SIDE=sandbox`, then the launch id in `PI_PRUNE_LAUNCH`, because each side has its own process ids and judges only its own markers by pid. Pinata sets both in its sandbox. Without a usable launch id a random one is used, and pinata never cleans those markers.
- In a container from a launcher that does not set `PI_PRUNE_SIDE`, prune is on the host side: it marks no session in `PI_CODING_AGENT_SESSION_DIR` and judges other launches' central markers on the shared agent volume by pid, so a host pi or another launch can delete a session still open there. `pinata install` and `pinata update` pin the extensions to the launcher's version; an unpinned `pi install` or `pi update --extensions` can break that.
- On the sandbox side the sources add the absolute folder in pi's `PI_CODING_AGENT_SESSION_DIR`; on the host side it is ignored, so a stray value never widens what the host sweeps.
- Only `/prune` forces a chain held by foreign markers, after its own second confirm. The sweep at start never forces.
- `days` is read only from the user file, so a file committed to a repository cannot remove sessions. A project `pi-prune.json` in a trusted project is a settings error, which stops the sweep at start.

## Depends on

- Pi loads no extensions in agent sessions, so only main pi processes sweep.
- Pinata removes a finished launch's sandbox markers on the host with `clearLaunchMarkers` ([pinata's sweep](../../../launcher/ARCHITECTURE.md#lifecycle-and-sweep)).
