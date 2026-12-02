# Findings: footer

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started. Pi's own footer was read in `node_modules/@earendil-works/pi-coding-agent` 1.7.0 (`dist/modes/interactive/components/footer.js`).

Verdict: footer imports no extension, but it interprets two other extensions' payloads (spending's totals, session-limits' settings) through formats that sit in `platform/`, names subagents' data "agents" in its own text, and owns a status-key rule that also sits in `platform/`; every other extension it touches degrades cleanly when off, but with spending off the footer shows no cost at all, where pi's own footer would.

## Imports

`grep -rn 'from "' extensions/footer --include='*.ts' | grep -v /tests/ | grep -v '"node:'` shows only `platform/extension-manager/index.ts`, `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/ui-kit/index.ts` and its own files. No import from another extension.

## Findings

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | Spending's output: channel `spending:totals`, shape `{ main, sources[], subscription }`, sums `sessionSpend`, `agentsSpend` | `extensions/footer/api/plugin.ts:24`, `extensions/footer/core/segments.ts:9`, `extensions/footer/ui/render.ts:91-125` | `extensions/spending/api/plugin.ts:24`; `platform/shared/channels/host-channels.ts:134-176` | REAL COUPLING: a new totals shape means new footer layout code. Format in `platform/`: kind E. | Relations, row 1. | M |
| 2 | That every non-main source is subagents: all sources summed and labelled ` agents` | `extensions/footer/ui/render.ts:109`, `:117`, `:122` | `extensions/subagents/api/plugins/usage-report.ts:9` (`source: "agents"`) | REAL COUPLING, low harm: a second reporter would show as "agents". Spending's own text uses source names (`extensions/spending/ui/footer-text.ts:12`). | Label by source name, or row 1. | S |
| 3 | Session-limits' settings, channel `session-limits:limits`, `mainLimit`, `limitLevel`, the words `working context` | `extensions/footer/api/plugin.ts:25`, `extensions/footer/core/segments.ts:63-66`, `extensions/footer/ui/render.ts:71` | `extensions/session-limits/api/plugin.ts:52-54`; `handoff-limit.ts:4-47`, `host-channels.ts:178-185` in `platform/shared` | REAL COUPLING: footer re-evaluates session-limits' policy via `mainLimit` in `platform/` (kind E). | Relations, row 2. | M |
| 4 | Status-key roles: `hint:` joins the hint row, `mirror:` is hidden | `extensions/footer/core/segments.ts:52-59` | `platform/shared/channels/status-keys.ts:1-3`; writers `extensions/subagents/api/plugins/agent-panel.ts:17`, `extensions/spending/api/plugin.ts:10` | `hint:` ACCEPTABLE: a role, not a key. `mirror:` REAL COUPLING, low harm: it means "a figure this footer draws", true only of spending's totals. | Keep `hint:`; recast `mirror:` as a fallback-only role (Relations, row 5). | S |
| 5 | The `ui-kit` limit figures `limitFigure`, `limitTail`, used only by footer | `extensions/footer/ui/render.ts:19`, `:78-79` | `platform/ui-kit/context-limit.ts:15-23` | RISK of kind E rather than coupling: generic code, one user. Not footer's data. | Leave, or move with row 3 when the level comes ready-made. | S |
| 6 | The adapter's footer slot: widget key `pi-footer` equals footer's namespace | `platform/pi-adapter/ui/footer.ts:17`, `extensions/footer/api/extension.ts:6` | adapter | ACCEPTABLE as a capability (one user, as many adapter exports); the key's text is kind E. | Rename the key to something not equal to an extension namespace. | S |
| 7 | Notices (`HostUi.setNotice`) from session-limits and update-notice are drawn above the block | `platform/pi-adapter/ui/footer.ts:33-36`, `platform/pi-adapter/ui/notices.ts:43-73` | adapter; writers `extensions/session-limits/core/limits.ts:225`, `extensions/update-notice/api/plugin.ts:36` | NOT COUPLING: footer code never sees them; the adapter routes them. | none | none |
| 8 | Cache hit rate and the `no model` text | `extensions/footer/core/segments.ts:39`, `extensions/footer/ui/render.ts:65` | `platform/shared/cache-hit.ts:13`, `platform/ui-kit/context-limit.ts:13`; also used by context (`extensions/context/core/breakdown.ts:94`, `extensions/context/ui/summary.ts:17`) | ACCEPTABLE: generic arithmetic over pi's usage and a word; two users. `NO_MODEL` would read better outside `context-limit.ts`. | none | none |
| 9 | Subagents' hint text arrives pre-styled with `dim` and `muted` to match the footer's look | `extensions/subagents/api/plugins/agent-panel.ts:52-54` | subagents | ACCEPTABLE: a contribution; footer does not parse it. The look is a convention, not a contract. | none | none |
| 10 | RISK: footer replaces pi's footer, which shows the main session's cost, context percent and token counts (`footer.js:134-175`). Footer draws cost only from spending. | `extensions/footer/ui/render.ts:104-107` | pi | RISK: with spending off and footer on, no cost is shown anywhere. | Footer falls back to pi's own session cost (the adapter has `sessionUsage`) when no totals arrive, or the fallback is a contributed segment from a generic source. | S |

Checked and not coupling: the launcher tests name `pi-footer.json` (`launcher/tests/provision/sync.test.ts:78`) as sample data only; footer has no settings (`extensions/footer/api/plugin.ts:15`).

## How the layout depends on meaning

The footer does not place opaque segments; it builds them from meaning. `extensions/footer/ui/layout.ts:4-9` is already a generic `Segment` (`text`, `drop`, `tight`, `next`), but only `extensions/footer/ui/render.ts` creates segments:

- Line 2 right is built from spending's totals: tokens (drop 1), a `main · agents` split shown only when the agents' cost is above zero (drop 4), and a total whose form depends on the same test: labelled `total` only beside the split (`render.ts:99`, `:122-124`), with ` on subscription` shortening to ` on sub` (drop 2, `render.ts:101`). The subscription flag also chooses the figure's colour (`render.ts:93`).
- Line 2 left switches its label between `context` and `working context`, its base between the model window and session-limits' handoff point, and its tone by level (`segments.ts:63-66`, `render.ts:70-81`); `of <base>` drops at 5.
- Drop levels are global per line: `lowestDrop` takes the minimum over both sides (`layout.ts:26-27`), so any contributed segment's `drop` is ranked against the footer's own. A generic contract has to publish that scale.
- Hints are opaque: any `hint:` text gets drop 2 after the footer's own cycle hint (`render.ts:131`), ordered by key (`segments.ts:48`).

## Relations

| Other party | Direction, data | Shape | Generic contract possible? What it would be; what is lost |
|---|---|---|---|
| spending | spending to footer: `spending:totals` | CONTRIBUTION in intent; today a format footer must understand | Yes: a footer-segment channel. A contributor publishes `{ id, line, side, segments }`, each segment themed text plus a drop on a published scale, like `layout.ts:4-9`. Awkward: no theme on the bus, so contributors style with `host.ui.style` (as subagents does); line and side are footer's words in the contract. |
| session-limits | session-limits to footer: `session-limits:limits` | QUERY: footer needs the handoff point and level | Yes: a "context budget" channel `{ base, warn }`, republished on model change, turn end and compaction; footer keeps its context segment. Lost: footer now recomputes per render from the live window; a published value can lag a model switch. Contributing the whole segment would be artificial: it exists without session-limits. |
| subagents | subagents to footer: `hint:subagents` status, pre-styled text | CONTRIBUTION | Already generic: a role prefix, not a name. Only the prefix's home (`platform/shared/channels/status-keys.ts`) is debatable; as a generic role it can stay. |
| subagents | subagents to footer, through spending: `source: "agents"` | QUERY hidden in a label: footer assumes what the sources are | Yes: render each source by its own name, or take labels from spending (row 1). Nothing lost. |
| spending | spending to footer and pi's footer: `mirror:spending` status | PROTOCOL: spending writes a duplicate for pi's footer, footer must hide it | Yes: a "fallback-only" status role meaning "show only when no richer footer is drawn". With the segment channel, spending could stop writing the status while a segment consumer exists, but it cannot tell that without a query, so the role stays simpler. |
| session-limits, update-notice | to footer, via the adapter's notices | CONTRIBUTION, adapter-mediated | Already generic; footer does not name them. |
| context | none; both use `sessionCacheHit` and `NO_MODEL` | NOT COUPLING | Shared generic helpers. |

## With another extension disabled

- Spending disabled: `totals()` stays undefined (`extensions/footer/core/status.ts:9-22`), so line 2 right is empty (`render.ts:104-107`). No tokens, no cost, not even the main session's, which pi's own footer would have shown. Nothing errors.
- Session-limits disabled: `limits()` stays undefined, the base is the model window, the label is `context`, the figure is untoned (`segments.ts:63-66`, `render.ts:71`). Matches `extensions/footer/README.md:33`.
- Subagents disabled: no `hint:subagents`, so the hint row has only the cycle hint or is left out (`render.ts:127-133`); no `agents` source, so no split and an unlabelled total (`render.ts:122-124`). `extensions/footer/README.md:48` describes the agents hint as always there.
- Load order: plugins are enabled when the extension is constructed (`platform/extension-manager/extension-manager.ts:82-109`), so footer subscribes before any `session_start` publish; order in `package.json` does not matter.
- Footer disabled: pi draws its own footer. It shows every status on one line, texts only, sorted by key, joined by spaces (`footer.js:252-261`), so prefixes are never shown raw: `← to list agents` and, when a source spent, `main $x · agents $y · total $z` sit side by side.
- Also with footer disabled: spending's `main` includes inherited cost and pi's own `$` does not, so after a fork they differ. Notices fall back to the adapter's `pi-notices` widget (`platform/pi-adapter/ui/notices.ts:55-60`). The two channels go to nobody; harmless.

## Reverse direction

- `platform/shared/channels/host-channels.ts:134-176`: spending's totals format and the sums footer uses. Readers: footer `api/` (`plugin.ts:24`), `core/` (`segments.ts:9`) and `ui/` (`render.ts:10-16`). Moving it to spending means footer's `api/` passes values down, since `core/` and `ui/` cannot import an extension (`biome.json:566-569`); the segment channel (Relations, row 1) avoids that.
- `platform/shared/channels/host-channels.ts:178-185` and `platform/shared/handoff/handoff-limit.ts:4-28`: session-limits' settings, channel and `mainLimit`. Footer uses them in `api/` and `core/`.
- `platform/shared/channels/status-keys.ts`: footer's placement rule, written by two other extensions.
- `platform/ui-kit/context-limit.ts:15-23`: `limitFigure`, `limitTail`, footer only.
- `platform/pi-adapter/ui/footer.ts:17`: the `pi-footer` key; `setFooter` and `mainRequestUsage` exist for footer (context also reads `mainRequestUsage`, `extensions/context/api/plugin.ts:50`).
- Docs: `platform/shared/ARCHITECTURE.md:25` and `platform/ui-kit/ARCHITECTURE.md:18` name the footer.

## Existing checks

Biome and `test/architecture.test.ts` see imports only. Nothing checks that channel strings in `platform/` are named after an extension, that footer's `agents` label matches the sources, or that the footer works with spending off.

## Not checked

- How pi orders `pi:` event delivery if two extensions publish in the same tick.
- Whether a settings reload mid-session reaches the footer: settings load at `session_start` (`platform/extension-manager/managed-extension.ts:71-84`) and session-limits republishes only then (`extensions/session-limits/api/plugin.ts:52-54`), so they appear to agree; not traced further.
