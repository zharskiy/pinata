# Findings: spending

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: spending imports no extension and reads only pi's formats and its own entries, but its input and output channels are named after it and defined in `platform/`, it writes a status in a format only the footer understands, and alone (no subagents, no footer) it is invisible: it counts but shows nothing.

## Imports

`grep -rn 'from "' extensions/spending --include='*.ts' | grep -v /tests/ | grep -v '"node:'` shows only `platform/extension-manager/index.ts`, `platform/pi-adapter/index.ts`, `platform/shared/index.ts` and its own files.

## Findings

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | Its input channel `spending:usage`, `UsageReport`, `parseUsageReport` | `extensions/spending/api/plugin.ts:27`, `extensions/spending/core/spending.ts:77`, `extensions/spending/core/ledger.ts:59` | `platform/shared/channels/host-channels.ts:10`, `:28`, `:126-132`; writer `extensions/subagents/api/plugins/usage-report.ts:9` | Kind E: spending's own format in `platform/`, named after it, so subagents spells spending's name to report. | A neutral usage channel (Relations, row 1). | S |
| 2 | Its output channel `spending:totals`, `SpendingTotals`, `sessionSpend` | `extensions/spending/api/plugin.ts:24`, `extensions/spending/core/spending.ts:90-100`, `extensions/spending/ui/footer-text.ts:1`, `:13` | spending; defined in `platform/shared/channels/host-channels.ts:134-176`; read only by footer | Kind E: spending's output format in `platform/`. | Move to spending, or replace by a generic footer-segment contribution (see `findings/footer.md`, Relations row 1). | M |
| 3 | The `mirror:` role: a richer footer draws this figure and hides the status | `extensions/spending/api/plugin.ts:10`, `:23` | `platform/shared/channels/status-keys.ts:3`, applied in `extensions/footer/core/segments.ts:55` | REAL COUPLING, low harm: spending relies on the footer hiding it; if it stops, the cost shows twice. | A "fallback-only status" role (Relations, row 3). | S |
| 4 | That the reporters' cumulative-per-id contract holds: the ledger keeps the latest report per `(source, id)` and drops one that falls | `extensions/spending/core/ledger.ts:14-44` | spending | ACCEPTABLE: spending's own rule, documented as such (`extensions/spending/ARCHITECTURE.md:13`). It is part of the contract a generic usage channel would have to state. | Write it into the channel's contract when it moves. | S |
| 5 | Handoff: a session created with a parent inherits the parent's totals | `extensions/spending/api/plugin.ts:42`, `extensions/spending/core/spending.ts:45-74` | pi's session header `parentSession`, which session-limits sets through pi (`extensions/session-limits/core/limits.ts:382`) | NOT COUPLING: spending reads pi's header, not session-limits' format. The README's "handoff" wording describes the effect only. | none | none |
| 6 | The word `agents` and subagents in docs | `extensions/spending/ARCHITECTURE.md:8`, `extensions/spending/README.md:5`, `:35` | subagents | ACCEPTABLE under rule 7 of the plan where it says "if enabled"; the README tagline says subagents are included without that. Code does not name subagents: the label comes from the reporter (`extensions/spending/ui/footer-text.ts:12`). | Reword the tagline. | S |
| 7 | Its only output goes through others: the status is set only when a source spent (`extensions/spending/ui/footer-text.ts:4-6`); only the footer reads the totals | `extensions/spending/api/plugin.ts:20-25` | spending | RISK: with footer and subagents off, spending counts and inherits but shows nothing, so inherited cost is invisible. | Also set the status when the total differs from pi's own session cost. | S |

## Relations

| Other party | Direction, data | Shape | Generic contract possible? What it would be; what is lost |
|---|---|---|---|
| subagents | subagents to spending: `spending:usage` `{ source: "agents", id, usage }`, cumulative per id | CONTRIBUTION: spending sums reports without understanding the source | Yes, and natural: a neutral usage channel named after the capability ("usage reports", `pi:usage`), with the cumulative-per-id rule as the contract. Any extension that spends on the session's behalf reports there; neither side names the other. Nothing is lost. |
| footer | spending to footer: `spending:totals` | CONTRIBUTION in intent; footer must understand the format today | Yes: spending contributes segments to a generic footer-segment channel ([footer.md](footer.md), Relations row 1) and owns the main/agents/total forms. Lost: styling without the render-time theme, and spending must learn the footer's drop scale. A neutral "totals" channel would only rename the coupling: the footer would still need to know what totals mean. |
| footer, pi's footer | spending to both: `mirror:spending` status | PROTOCOL: spending writes a duplicate, footer hides it | Yes: a "fallback-only status" role. Spending cannot tell whether a rich footer is on without a query, so the role is the simplest generic form. |
| session-limits | none in code; inheritance across a handoff rides on pi's `parentSession` | NOT COUPLING | Already generic (pi's format). |

## With another extension disabled

- Subagents disabled: no `spending:usage` reports. Totals are main cost plus inherited offsets and inherited reports (`extensions/spending/core/spending.ts:59-64`). The status is set only if inherited sources spent (`extensions/spending/ui/footer-text.ts:4`). Nothing errors.
- Footer disabled: `spending:totals` goes to nobody. Pi's footer shows the `mirror:spending` text when a source spent, text only, sorted by key (`node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/footer.js:252-261`); its `main` includes inherited cost while pi's own `$` figure beside it does not.
- Footer and subagents both disabled: spending is invisible unless the session inherited agent reports (finding 7).
- Session-limits disabled: no handoff sessions; `/fork` and `/clone` still inherit through pi's header. No change to spending.
- Spending disabled: subagents publishes usage to nobody (harmless); the footer's line 2 right is empty (`extensions/footer/ui/render.ts:104-107`), so no cost is shown at all; no `pi-spending:*` entries are written, and a later fork with spending back on inherits only what pi's `sessionUsage` and earlier entries hold.
- Load order: plugins enable at construction (`platform/extension-manager/extension-manager.ts:82-109`), so the footer hears the first totals whatever the order, as `extensions/spending/ARCHITECTURE.md:23` says.

## Reverse direction

- `platform/shared/channels/host-channels.ts:10`, `:28`, `:126-132`: spending's input format, named after it. Readers: spending `api/` and `core/` (`spending.ts:3`, `ledger.ts:2`). If it moves into spending, spending's own `core/` keeps direct access; subagents' `api/` would import it from spending's `index.ts`.
- `platform/shared/channels/host-channels.ts:134-176`: spending's output format; read by footer's `api/`, `core/` and `ui/`.
- `platform/shared/channels/status-keys.ts:3`: the `mirror:` role, which spending writes.
- `platform/shared/cache-hit.ts` and `platform/ui-kit/cache-tone.ts` are not spending's: the first serves footer and context, the second only context (`extensions/context/ui/render.ts:44`).
- Docs: no platform doc names spending (`grep -i -w spending platform/*/ARCHITECTURE.md` finds nothing).

## Existing checks

Biome and `test/architecture.test.ts` see imports only. Nothing checks that `spending:usage` and `spending:totals` keep one shape on both sides beyond both importing the same parser.

## Not checked

- Whether subagents reports usage for nested agents at every depth, as `extensions/spending/ARCHITECTURE.md:8` says; only the publish site (`extensions/subagents/api/plugins/usage-report.ts:9`) and the emits (`extensions/subagents/core/run-agent/runner.ts:333`, `:644`) were seen.
- Whether any other extension spends money (a model call outside the main session) without reporting it.
