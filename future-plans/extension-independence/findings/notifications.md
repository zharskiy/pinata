# Findings: notifications

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: no code names another extension. notifications imports none and talks to others only through two generic `pi:` channels. One real coupling: the launcher restates its settings keys. One doc-level leak: platform docs name it.

## Imports

`grep -rn 'from "' extensions/notifications --include='*.ts' | grep -v /tests/ | grep -v '"node:'` gives `platform/pi-adapter/index.ts`, `platform/shared/index.ts` and `platform/extension-manager/index.ts` and its own files. No import from `extensions/*`.

## Strings, files, channels

- The name-and-words grep (every other `pi-<name>` namespace, plus subagent, handoff, spending, footer, questionnaire, session-limits, prune, manifest, worktree, usage, limit) on `extensions/notifications`, tests excluded, finds only docs: `ARCHITECTURE.md:8` ("Subagents holds that channel"), `ARCHITECTURE.md:17` ("the questionnaire"), and its own settings file name `core/settings.ts:10`. No code names another extension.
- Files: the path grep from method step 4 only matches timer `arm(` calls (`core/notifications.ts:62,68`). It reads and writes only its own settings file `pi-notifications.json` through the manager (`api/extension.ts:11`).
- Bus, subscribed (`api/plugin.ts`): `BUSY_CHANNEL` `pi:busy` (`:20`) and `AWAITING_INPUT_CHANNEL` `pi:awaiting-input` (`:28`). Pi events: `onIdle` (`:22`), `onAgentStart` (`:24`), `onDialog` (`:26`), `onKeyPress` (`:16`). It publishes nothing and requires no service (`Plugin<never, never, NotificationSettings>`, `:5`).
- Other side of `pi:busy`: subagents publishes (`extensions/subagents/api/plugins/agent-registry.ts:19`); session-limits also reads (`extensions/session-limits/core/limits.ts:93,528`).
- Other side of `pi:awaiting-input`: the questionnaire publishes (`extensions/questionnaire/core/questionnaire.ts:105`) and so does subagents' agent setup (`extensions/subagents/api/plugins/agent-setup.ts:247`). Source of both: `grep -rn 'BUSY_CHANNEL\|AWAITING_INPUT_CHANNEL' extensions platform --include='*.ts' | grep -v /tests/`.

## Findings table

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | `pi:busy` `{ source, busy }`: while any source is busy, the idle timer waits. `source` is an opaque label | `core/notifications.ts:64` (`trackBusy`), `api/plugin.ts:20` | `platform/shared/channels/host-channels.ts:6,56-80` | ACCEPTABLE: a generic capability channel; the publisher is named only as a label string, never matched on. Parser and tracker are shared with session-limits | none | none |
| 2 | `pi:awaiting-input` `{ source, waiting, title }`: each source is its own open wait; the title goes into the text | `core/notifications.ts:144-157`, `api/plugin.ts:28` | `platform/shared/channels/host-channels.ts:12,20,94-108` | ACCEPTABLE: generic; `source` is used only as a map key (`sourceKey`, `core/notifications.ts:9`) | none | none |
| 3 | Its settings keys and file name `pi-notifications.json` are restated by the launcher for write-back and in the config schema | `launcher/shared/write-back-table.ts:104`; schema line 907; owner `core/settings.ts:10-24` | notifications | REAL COUPLING (kind C, launcher side): a key added or renamed here is not written back and nothing fails; no test outside the launcher refers to the table; the launcher cannot import an extension | a comparing test, or a shared list in `common/` | small |
| 4 | Channel names and payload parsers for a notifications-only and subagents-only protocol sit in the platform, with prose naming notifications | `platform/shared/channels/host-channels.ts:6-20`; `platform/shared/ARCHITECTURE.md:21,24` | the channels are generic; the docs name consumers | RISK, docs only: no code names notifications; the doc lines do (kind E in prose) | reword to capabilities | tiny |
| 5 | Both channels carry transitions, not state. A subscriber that joins after `busy: true` was published (for example on a reload with agents open) learns nothing until the next change | `api/plugin.ts:20,28`; `platform/pi-adapter/runtime/host.ts:665` | the bus | RISK: replay in pi's emitter not checked; the idle notice could fire while agents still work | replay or a QUERY, at platform level | unknown |
| 6 | Pi's dialog and idle events, kind `custom` ignored; key press to cancel | `core/notifications.ts:131-142`; `ARCHITECTURE.md:16-18` | pi, adapter | ACCEPTABLE | none | none |

## Relations

| Other party | Direction | Data | Shape | Generic? |
|---|---|---|---|---|
| subagents | subagents publishes, notifications reads | `pi:busy` while agents are open | CONTRIBUTION: the source offers a busy signal that notifications and session-limits use without understanding it | generic: channel named after a capability, `source` is a label |
| session-limits | none with notifications; both read `pi:busy` | same channel | CONTRIBUTION (shared reader) | generic |
| questionnaire | questionnaire publishes, notifications reads | `pi:awaiting-input`, title "questionnaire" | CONTRIBUTION | generic |
| subagents (agent setup) | subagents publishes, notifications reads | `pi:awaiting-input`, title "agent skills" | CONTRIBUTION | generic |
| launcher | launcher restates | settings keys and file name | none (copy, kind C) | not generic: names `pi-notifications.json` |

None is a PROTOCOL: if a publisher is absent or a signal is lost, notifications only notifies earlier (busy) or not about that wait. Docs: notifications' ARCHITECTURE.md names subagents and the questionnaire (`:8,17`); `platform/shared/ARCHITECTURE.md:21,24` names notifications; `extensions/subagents/ARCHITECTURE.md:32` and `extensions/questionnaire/ARCHITECTURE.md:9` name it as the reader.

## Reverse direction

The grep for `notifications` over `extensions`, `platform`, `common` and `launcher` (own folder excluded) finds the docs above, `package.json`, the root README, `launcher/shared/write-back-table.ts:104`, `launcher/schema/sandbox-config.schema.json:907`, launcher tests for sync, and `notificationSequence` (`platform/pi-adapter/ui/create-ui.ts:74`), which is the adapter's terminal-notify helper for `HostUi.terminalNotify` and names no extension. No platform code holds notifications' rules.

## With another extension disabled

- subagents disabled: no `pi:busy`; the idle notice fires after `idleDelayMs` once the run settles, with no wait for agents.
- questionnaire disabled: its form no longer exists, so no `pi:awaiting-input` from it.
- session-limits disabled: no effect.
- notifications disabled: subagents, the questionnaire and session-limits keep publishing and reading; nobody else listens to `pi:awaiting-input`, so those events go unread. No other extension depends on it.
- A publisher that disables itself mid-wait: its `waiting: false` may never come; notifications clears all waits at session shutdown (`core/notifications.ts:159-166`).

## Not checked

- Whether pi's event bus replays the last value (row 5).
- Whether the launcher's write-back table covers every key in `core/settings.ts` beyond the three listed.
