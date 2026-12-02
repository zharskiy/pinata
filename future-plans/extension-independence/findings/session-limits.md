# Findings: session-limits

> Checked 2026-12-02 at `823a71c1` on `main`. Read from code only; no pi was started and nothing was run against real data.

Verdict: session-limits imports no other extension and works alone, and nothing waits on a missing partner; its coupling is that its own settings, channel and threshold rule sit in `platform/` for the footer, and that the main-session hold protocol with subagents is written down only in docs that name both extensions.

## Imports

`grep -rn 'from "' extensions/session-limits --include='*.ts' | grep -v /tests/ | grep -v '"node:'` shows imports from `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/ui-kit/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from another extension.

## Findings

Paths starting `core/`, `api/`, `ui/` or `tests/` are in `extensions/session-limits/`; `sa/` stands for `extensions/subagents/`.

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | Its settings type, schema and threshold rule `mainLimit` = `min(window × ratio, cap)` | `api/extension.ts:3`, `:12`; `core/limits.ts:119`, `:574`; `ui/threshold-text.ts:20` | session-limits; defined in `platform/shared/handoff/handoff-limit.ts:4-28` | REAL COUPLING (kind E) | Relations row 3 | M |
| 2 | Its output channel `session-limits:limits` and `parseLimits` | `api/plugin.ts:52-54` | session-limits; defined in `platform/shared/channels/host-channels.ts:178-185` | REAL COUPLING (kind E) | move with row 1, or a capability channel | S |
| 3 | The hold protocol: publishes `pi:handoff-pending`, collects `pi:held-results` | `core/limits.ts:130-132`, `:203-218`, `:372`, `:554-562`, `:566` | no owner; `platform/shared/channels/host-channels.ts:14-16`, `:110-124` | ACCEPTABLE in code, RISK in contract | Relations row 1 | S to M |
| 4 | "Batch results", subagents' word, heads the held results in the seed | `core/handoff.ts:21-24` | subagents (`sa/api/plugins/run-agent.ts:195`) | REAL COUPLING, low harm | holder supplies the heading, or a neutral one | S |
| 5 | The instruction promises background work keeps running and its results reach the seed | `core/handoff.ts:15` | true only with a `pi:busy` and `pi:held-results` participant | RISK | keep; it states a generic contract | S |
| 6 | Reads `pi:busy`; the automatic switch waits, the manual one asks | `core/limits.ts:93-96`, `:283`, `:328`, `:333-344`, `:528` | no owner; `platform/shared/channels/host-channels.ts:6`, `:48-78` | ACCEPTABLE | none | - |
| 7 | The handoff library: template, validator, tool, seam, path scheme, message types, rows | `core/limits.ts:8-29`; `core/handoff.ts:2-6`, `:64-66`; `api/plugin.ts:2-14`, `:37-44` | no owner; `platform/shared/handoff/`, `platform/ui-kit/handoff-rows.ts` | ACCEPTABLE as a library; MIXED in its details types | callers pass their own titles | S |
| 8 | Renderers for `pi-handoff-request` and `pi-handoff-seed`, also registered by subagents | `api/plugin.ts:30-31` | shared; `sa/api/plugins/run-agent.ts:162-163` | ACCEPTABLE | none | - |
| 9 | Writes `main-handoff.md` in the folder subagents writes `<agent id>-handoff.md` into | `core/handoff.ts:64` | shared scheme, `platform/shared/handoff/handoff-document.ts:58-61` | ACCEPTABLE | footprint (README section 7) | - |
| 10 | Docs name subagents, spending and the footer | `README.md:17`, `:21`, `:23`; `ARCHITECTURE.md:3`, `:26`, `:29` | - | NOT COUPLING | "if it is enabled" wording | S |
| 11 | Tests use subagents' namespace `"pi-subagents"` as a busy source | `tests/limits.test.ts:88`, `:503` | subagents (`sa/core/model/paths.ts:6`) | NOT COUPLING | a neutral label | S |

Notes:

- Row 1: the settings stay in the platform so the footer can recompute the same thresholds (`extensions/footer/core/segments.ts:63-66`). The plain level scale (`LimitLevel`, `limitLevel`, `WORKING_CONTEXT`) is generic arithmetic that subagents also uses; only `Limits`, `limitsSchema` and `mainLimit` are session-limits'.
- Row 2: `parseLimits` validates with `limitsSchema` (`platform/shared/channels/host-channels.ts:3`, `:181`), so the platform's channel parser depends on session-limits' settings.
- Row 3: the code names no extension, accepts any `source`, and each side works alone (see "With another extension disabled"). The contract itself (the holder re-sends its full set, the receiver keeps the last per source, the holder re-delivers on cancel) is written only in `platform/shared/ARCHITECTURE.md:23` and `extensions/session-limits/ARCHITECTURE.md:37`, and the first names both extensions.
- Row 5: with no participant the line is idle text, never a wrong action.
- Row 6: notifications reads the same channel (`extensions/notifications/api/plugin.ts:20`).
- Row 7: `HandoffSeedDetails` `{ from: "agent", id, link }` (`platform/shared/handoff/handoff-document.ts:12`) and the title "handoff from agent X · link N" (`platform/ui-kit/handoff-rows.ts:29-30`) are subagents' chain vocabulary; `{ reason: "manual", command }` (`platform/shared/handoff/handoff-document.ts:18-20`) is session-limits'.
- Row 8: deliberate, so either extension draws the rows alone (`platform/ui-kit/ARCHITECTURE.md:12`). pi draws a type with the first registration (`platform/pi-adapter/ARCHITECTURE.md:40`); both registrations are the same function.
- Row 9: agent ids are `<agent>-<hex>` (`extensions/subagents/core/agent-registry/registry.ts:17`), so they never collide with `main`. Prune sweeps the folder by its own copy of the root, `common/session-prune/paths.ts:13` (see [prune.md](prune.md)).

## Relations

| # | Other party, direction, data | Shape | Could it be generic? |
|---|---|---|---|
| 1 | subagents, both ways: `pending` out (`core/limits.ts:131`), held text in (`sa/api/plugins/run-agent.ts:60-62`) | PROTOCOL | yes, as a runtime mechanism; not artificial |
| 2 | subagents → session-limits: `pi:busy` (`sa/api/plugins/agent-registry.ts:17-20`) | QUERY | already generic |
| 3 | session-limits → footer: the settings object at session start (`api/plugin.ts:53`, `extensions/footer/api/plugin.ts:25`) | QUERY | yes, a threshold channel |
| 4 | subagents ↔ session-limits: the same renderers for `pi-handoff-*` (row 8) | CONTRIBUTION | already generic |
| 5 | subagents ↔ session-limits: the handoff library and the `pi-handoff/<session id>/` folder (rows 7, 9) | none at run time | generic but for the details types |
| 6 | session-limits → prune: handoff folders left to sweep | CLEANUP | the footprint idea |
| 7 | session-limits → spending, subagents: `parentSession` of the new session (`core/limits.ts:382`) | none: pi's format | already generic |
| 8 | session-limits and the agent view: `handoffNotice` (`platform/ui-kit/context-limit.ts:28`) | none at run time: a widget | fine as is |

Notes:

- Row 1: the contract can be stated without names: "a session replacement is pending; whoever is about to start a turn holds it and offers text for the successor's seed; on cancel each holder delivers its own". The extension manager or adapter could own it as a `replacing` state plus a seed-contribution call that whoever calls `newSession` collects. Costs: one replacer at a time is assumed, and the heading (findings row 4) and the replace-per-source rule become API.
- Row 2: notifications reads it too. Nothing to change.
- Row 3: footer needs "where is the handoff point for this window", a fact session-limits owns; it keeps the last payload and recomputes `mainLimit` and `limitLevel` (`extensions/footer/core/segments.ts:63-66`). A generic channel such as "context thresholds" `{ source, warnRatio, warnCap, requestRatio, requestCap }`, with `min(window × ratio, cap)` as a neutral helper, lets session-limits keep its setting names and schema.
- Row 3, cost: publishing token figures instead would need a republish on every model change, which session-limits does not observe today. The footer label `working context` implies a handoff point, true only if the publisher hands off.
- Row 4: separate per-extension types would drop the mutual cover, and old main sessions would draw with pi's default when session-limits is off. Keep.
- Row 5: splitting the library per extension would duplicate the template and validator, the drift the plan wants to avoid.
- Row 7: spending carries totals over (`extensions/spending/api/plugin.ts:42`) and subagents lists the parent's agents (`extensions/subagents/ARCHITECTURE.md:45`); `/fork` and `/clone` make the same link.
- Row 8: the agent view uses it at `extensions/subagents/ui/agent-view/view.ts:53`. A neutral "threshold notice" taking its own words would be generic; today both users mean "handoff at N tokens".

## Handoff protocol as built

There are two things under one name. Only the second is a runtime relation.

The handoff document, a library used independently in different sessions:

- Session-limits, main session: at the hard level or on `/handoff` it sends `pi-handoff-request` (`core/limits.ts:126-128`, `:228-243`). Its `handoff` tool writes `main-handoff.md` and reports the validation (`api/plugin.ts:37-44`, `platform/shared/handoff/handoff-tool.ts:35-61`).
- The switch calls `newSession` with `parentSession` and a `fill` that sends `pi-handoff-seed` (`core/limits.ts:367-387`). Nothing is read back from disk.
- Subagents, each child session: its `limits` plugin routes `pi-handoff-request` into the child (`sa/api/plugins/limits.ts:30-37`). The child's own `handoff` tool writes `<agent id>-handoff.md` in the same folder (`sa/api/plugins/run-agent.ts:117-125`), or the runner writes a valid final reply (`sa/core/run-agent/runner.ts:399`).
- The successor agent gets `pi-handoff-seed` (`sa/core/run-agent/runner.ts:500-507`). Audience, statuses and preface are subagents' own (`sa/core/model/handoff.ts:7-23`).
- Neither reads the other's files or messages. Each registers both renderers (Relations row 4).

The hold, a two-party bus protocol in the main session only:

1. Session-limits publishes `pending: true` when its phase enters `requested`, `waiting` or `switching` (`extensions/session-limits/core/thresholds.ts:14`, `extensions/session-limits/core/limits.ts:203-218`), and `pending: false` on leaving them and at every session start (`:566`).
2. Subagents, on `pending: true`, stops waking the main session; each new result is added to its list and the whole list is published as one text (`extensions/subagents/api/plugins/run-agent.ts:60-91`, `:93-105`).
3. Session-limits keeps only the latest text per source, and only while it announced pending (`extensions/session-limits/core/limits.ts:554-562`). It waits for `pi:busy` to be quiet before an automatic switch (`:283`, `:95`).
4. On a successful switch, `fill` appends the held texts to the seed (`extensions/session-limits/core/limits.ts:372`); it runs after the old session's shutdown handlers, so results subagents publishes while its runner shuts down still arrive (`extensions/subagents/api/plugins/run-agent.ts:263-266`). Subagents clears its own list at shutdown and does not deliver it again.
5. On cancel or failure session-limits clears its copy and publishes `pending: false` (`extensions/session-limits/core/limits.ts:212-217`); subagents then delivers everything it held as one wake (`extensions/subagents/api/plugins/run-agent.ts:100-104`).

What each side assumes: session-limits assumes a holder re-sends its full set each time and re-delivers on cancel; subagents assumes that while pending is true its held results reach the next session through the seed, and that pending false will come. Each side's tests fake the other with literal namespaces (`extensions/subagents/tests/plugins/run-agent/background-work.test.ts:153-160`); no test runs both.

Where the plan is wrong or out of date:

- "Two writers, no owner" ([README.md](../README.md), section 7 rule 4; [platform-audit.md](../platform-audit.md), section 1) mixes the two. The document library has two users that never exchange data. The bus hold is a separate, generic-looking protocol with no owner.
- "Subagents uses it in `core/`" cites one file, `extensions/subagents/core/model/paths.ts:12`. Today seven files in subagents' `core/` import handoff pieces (`sa/` + `core/model/paths.ts:4`, `core/model/handoff.ts:2-4`, `core/model/context-limit.ts:1`, `core/run-agent/runner.ts:18-22`, `core/run-agent/task.ts:1`, `core/agent-view/source.ts:3`, `core/agent-status/snapshot.ts:5-6`), and one in `ui/` (`ui/agent-view/view.ts:10-16`).
- Subagents uses `HandoffLimit` and `limitLevel` but not `mainLimit` or `limitsSchema`; those serve session-limits and the footer only.
- The platform audit lists `limitsSchema` as used by session-limits only; the platform's own `parseLimits` uses it too (`platform/shared/channels/host-channels.ts:3`, `:181`), so the channel parser depends on session-limits' settings.
- The audit rates `handoff-document.ts` SHARED FORMAT without noting that its details types encode each side's vocabulary (row 7).
- The audit's line numbers for this slice (`core/limits.ts:131`, `:554`, `run-agent.ts:61`, `:93`, `host-channels.ts:178`, `:180`, `handoff-limit.ts:4`, `:10`, `:19`, `context-limit.ts:13-28`, `handoff-rows.ts:49`, `:74`, `:85`) are still correct at `823a71c1`.
- `handoffRoot` in `platform/shared/handoff/handoff-document.ts:58` has no shipped importer outside `platform/shared`; prune and the launcher use the copy in `common/session-prune/paths.ts:13`; `test/session-prune.test.ts:36` pins the two equal.

## Reverse direction

| Item | Where | Exists for | Readers, and from which layer |
|---|---|---|---|
| `Limits`, `limitsSchema`, `mainLimit` | `platform/shared/handoff/handoff-limit.ts:4-28` | session-limits' settings and rule | session-limits `api/` and `core/` and `ui/`; footer `core/segments.ts:8`, `:64`. Footer's `core/` cannot import session-limits, so a move needs footer's `api/` to pass values down. |
| `LIMITS_CHANNEL`, `parseLimits` | `platform/shared/channels/host-channels.ts:178-185` | session-limits' output | footer `api/plugin.ts:25` only. Moving is plain for this reader. |
| `limitFigure`, `limitTail` | `platform/ui-kit/context-limit.ts:15-23` | footer's figure, toned by the session-limits level | footer `ui/render.ts:78-79`; `limitLine` (`:25`) is subagents' `ui/agent-view/view.ts:82`. |
| `handoffNotice` | `platform/ui-kit/context-limit.ts:28-34` | session-limits' notice, reused by the agent view | session-limits `ui/threshold-text.ts:22`; subagents `ui/agent-view/view.ts:53`. Shared on purpose (`extensions/session-limits/ARCHITECTURE.md:26`). |
| hold channels | `platform/shared/channels/host-channels.ts:14-16`, `:24-26`, `:110-124` | the hold protocol | session-limits `core/limits.ts`, subagents `api/plugins/run-agent.ts`. Code names no extension. |
| Platform docs naming session-limits | `platform/shared/ARCHITECTURE.md:12`, `:21`, `:23`; `platform/ui-kit/ARCHITECTURE.md:12`, `:18` | - | kind E in docs; reword by capability. |

Why the ui-kit limit figures sit in the platform: `platform/ui-kit/ARCHITECTURE.md:18` says the footer, session-limits and the agent view share one look for the context figure and the notice; `extensions/session-limits/ARCHITECTURE.md:26` says the notice is shared so the main and agent notices cannot drift. The plain level scale (`LimitLevel`, `limitLevel`, `WORKING_CONTEXT`) is generic arithmetic; only `mainLimit` and the settings are session-limits'.

## With another extension disabled

- Subagents disabled: nobody publishes `pi:busy`, so `busy.sources()` is empty and an automatic switch never waits (`extensions/session-limits/core/limits.ts:283`); nobody publishes held results, so the seed has no late section (`extensions/session-limits/core/handoff.ts:23-24`); `pending` goes to no listener. Nothing waits for a missing message. The instruction's background-work line (row 5) is idle text.
- Session-limits disabled: subagents' `handoffPending` stays `false` (`extensions/subagents/api/plugins/run-agent.ts:58`), so results wake the main session at once and are never held; holding forever cannot happen because only a `pending: true` starts it. Its busy signals go to notifications or nobody.
- Session-limits disabled, others: footer gets no payload and draws `context N of <window>`, untoned (`extensions/footer/ARCHITECTURE.md:8`). Old sessions' handoff rows are still drawn by subagents' renderer. No `main-handoff.md` and no handoff `parentSession` links are made.
- Footer disabled: session-limits publishes its settings to nobody and loses nothing. Its notice still shows: the adapter's notice board falls back to its own below-editor widget when no footer draws notices (`platform/pi-adapter/ui/notices.ts:43-59`).
- Prune disabled: handoff folders are not swept by `/prune`; session-limits does not rely on prune.
- Only in TUI and RPC modes: session-limits wraps its host (`extensions/session-limits/core/conversation-host.ts:5-44`, `extensions/session-limits/api/extension.ts:11`), so in print and JSON modes it never sets pending and never publishes limits; subagents and footer behave as if it were off.

## Not checked

- Whether subagents' busy signal can stay true while the results that would close an agent are held, which would keep an automatic switch waiting; reading `extensions/subagents/api/plugins/agent-registry.ts:9-30` suggests not (busy tracks open agents, held results are main-session wakes), but no run confirmed it.
- The order in which pi runs each extension's `session_shutdown` handlers relative to `fill`; the claim in row 4 of the protocol rests on `extensions/session-limits/ARCHITECTURE.md:23`.
- What the `pi:` channel names promise to third-party extensions; none was looked for.
