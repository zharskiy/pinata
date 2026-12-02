# Findings: subagents

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: subagents imports no other extension and no extension breaks or hangs when it or a partner is disabled, but it writes footer's `hint:` status, reports cost in spending's `spending:usage` format, names questionnaire's tool, and its run layout lives in two places outside it (`platform/shared/agent-runs/` and `common/session-prune/paths.ts`).

## Imports

`grep -rn 'from "' extensions/subagents --include='*.ts' | grep -v /tests/ | grep -v '"node:'` shows imports only from `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/ui-kit/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from `extensions/*` and none from `common/`.

## Findings

Rows are short; the notes below carry the detail.

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | footer's `hint:` placement rule | `extensions/subagents/api/plugins/agent-panel.ts:17` | footer, `extensions/footer/core/segments.ts:55`; constant in `platform/shared/channels/status-keys.ts:1` | REAL COUPLING, low harm | a generic status role in the adapter (relation R1) | S |
| 2 | spending's input channel and its ledger rule | `extensions/subagents/api/plugins/usage-report.ts:9` | spending, `extensions/spending/core/ledger.ts:14`; channel in `platform/shared/channels/host-channels.ts:10` | REAL COUPLING | a generic usage contribution contract (R2) | S |
| 3 | the handoff hold protocol | `extensions/subagents/api/plugins/run-agent.ts:58-105` | none: session-limits is the other side, `extensions/session-limits/core/limits.ts:131`, `:554` | ACCEPTABLE as a shared format if README section 8, question 1 allows it | rename in the docs only; contract already generic (R3) | S |
| 4 | the handoff document, tool, prompt, seam and folder | `extensions/subagents/core/model/paths.ts:12`, `extensions/subagents/core/run-agent/runner.ts:399` | none: `platform/shared/handoff/` | ACCEPTABLE as a shared format, same question | none beyond question 1 (R7) | none |
| 5 | its own run layout and keep rule, held outside it | `extensions/subagents/core/model/paths.ts:4-10`, `extensions/subagents/core/agent-registry/registry.ts:48` | subagents; copies in `platform/shared/agent-runs/agent-runs.ts:4-33` and `common/session-prune/paths.ts:5-25` | REAL COUPLING (kind B and E) | see Reverse direction and R8 | M |
| 6 | questionnaire's tool name | `extensions/subagents/core/agent-setup/autosetup.ts:15` | questionnaire, `extensions/questionnaire/core/questionnaire.ts:82` | REAL COUPLING, low harm | keep as a text heuristic, or tool metadata (R9) | S |
| 7 | the footer widget is placed first | `extensions/subagents/ARCHITECTURE.md:51`, `extensions/subagents/ui/agent-panel/panel.ts:13` | footer's widget, `platform/pi-adapter/ui/footer.ts:68-87` | RISK | an ordering option on `setWidget` in the adapter (R10) | S |
| 8 | `pi:busy`, `pi:background-work`, `pi:awaiting-input` | `extensions/subagents/api/plugins/agent-registry.ts:19`, `extensions/subagents/api/plugins/run-agent.ts:50`, `extensions/subagents/api/plugins/agent-setup.ts:247` | none: `platform/shared/channels/host-channels.ts:6-12` | ACCEPTABLE: generic names, keyed by source, safe with no listener | none (R4-R6) | none |
| 9 | the previous session's runs | `extensions/subagents/api/plugins/agent-registry.ts:42-46` | pi's `parentSession`, set by session-limits' handoff or by `/fork` and `/clone` | NOT COUPLING: pi's format, its own layout | none | none |
| 10 | the whole main-session system prompt | `extensions/subagents/api/plugins/run-agent.ts:258` | pi; `platform/pi-adapter/runtime/host.ts:377-384` | NOT COUPLING; see note | none | none |

Notes:

1. Row 1: the status text is `← to list agents` (`extensions/subagents/api/plugins/agent-panel.ts:52-61`). Footer moves `hint:` keys out of the status line into its hint slot (`extensions/footer/core/segments.ts:52-59`). The prefix is footer's rule but lives in `platform/shared`, so the key says "footer, put me in the hints" without naming footer.
2. Row 2: subagents sends `{ source: "agents", id, usage }` for every agent at any depth (`extensions/subagents/api/plugins/usage-report.ts:9`), where `usage` is the agent's running total, not a delta (`extensions/subagents/core/run-agent/runner.ts:637-644`). That matches spending's ledger, which keeps the latest report per source and id and drops one that is not ahead (`extensions/spending/core/ledger.ts:14-44`).
   The cumulative rule is written nowhere; a delta sender would be undercounted silently. The channel name is spending's namespace.
3. Row 2, continued: footer labels the sum of every source "agents" (`extensions/footer/ui/render.ts:109-117`), so footer knows that today the only source is subagents. That is footer's finding, listed here because it exists for subagents.
4. Subagents holds wakes (row 3) while a handoff is pending and re-publishes all held texts each time (`extensions/subagents/api/plugins/run-agent.ts:60-91`); session-limits keeps the last text per source (`extensions/session-limits/core/limits.ts:554-562`) and puts them into the seed (`:372`). That "latest text per source replaces" rule is stated nowhere; `platform/shared/ARCHITECTURE.md:23` says only "as one text" and names both extensions.
5. Row 4: both write into `<tmp>/pi-handoff/<main session id>/`: session-limits `main-handoff.md`, subagents `<agent id>-handoff.md` (`platform/shared/handoff/handoff-document.ts:58-61`). Agent ids are `<agent>-<hex>` (`extensions/subagents/core/agent-registry/registry.ts:17`) and never collide with `main`.
   Subagents also registers renderers for session-limits' main-session entry types (`extensions/subagents/api/plugins/run-agent.ts:162-163`); the adapter keeps one (`platform/ui-kit/ARCHITECTURE.md:12`).
6. Row 5: a new manifest field that should keep a run has to be added in three places: the writer (`extensions/subagents/core/agent-registry/registry.ts:22-48`), `platform/shared/agent-runs/agent-runs.ts:26` and `common/session-prune/paths.ts:18`. `test/session-prune.test.ts:23` only checks that the two copies agree, not that they match what subagents writes.
7. Row 6: `INTERACTIVE_TERMS` (`extensions/subagents/core/agent-setup/autosetup.ts:13-19`) marks a skill that mentions a user-asking tool as unfit for agents, since no extension boots in a child (`platform/pi-adapter/ARCHITECTURE.md:7`). A rename of questionnaire's tool only weakens the heuristic; nothing fails.
8. Row 7: pi stacks `belowEditor` widgets in the order they are set; subagents sets its panel only when the first row appears, never at session start, so it lands under footer's widget, which is set at session start. If footer ever sets its widget later, the panel moves above the footer. Nothing enforces it.
9. Row 10: subagents replaces pi's main prompt through `setMainPrompt`, which only it calls (`platform/pi-adapter/ARCHITECTURE.md:13`). Other extensions' prompt sections still merge after it (`platform/pi-adapter/runtime/host.ts:381-384`), so style keeps working. With subagents off the main session runs on pi's default prompt, which is subagents' own feature going away, not a break.

## Reverse direction

| What | Where | Exists for subagents? | Rating |
|---|---|---|---|
| Run layout, `RunManifest`, `RunCleanup`, `runRules`, `fallbackStemsRoot` = `<agentDir>/pi-subagents` | `platform/shared/agent-runs/agent-runs.ts:4-33` | yes; its only shipped user is `extensions/subagents/core/model/paths.ts:4` and `extensions/subagents/core/agent-registry/registry.ts:4` | ONE EXTENSION'S (kind E); move to `extensions/subagents/core/model/` |
| A second copy of the layout and keep rule | `common/session-prune/paths.ts:5-25` | yes; prune's sweep and pinata's launcher read it | REAL COUPLING; cannot import subagents (`AGENTS.md` layer rules) |
| `limitLine` | `platform/ui-kit/context-limit.ts:25` | only user `extensions/subagents/ui/agent-view/view.ts` | ONE EXTENSION'S; move to subagents' `ui/` |
| `workingContextText` | `platform/shared/handoff/handoff-limit.ts:46` | only users `extensions/subagents/ui/agent-view/view.ts`, `extensions/subagents/core/agent-status/snapshot.ts` | one user today, generic text; could move to subagents |
| `writeHandoffFile` | `platform/shared/handoff/handoff-file.ts:9` | subagents (`runner.ts:399`) and the shared handoff tool (`platform/shared/handoff/handoff-tool.ts:45`) | PURE helper |
| Child runtime, child scope, codemode cap, `resolveModel`, `createTranscript` (the `AgentRuntime` every extension is handed) | `platform/pi-adapter/child/`, `platform/pi-adapter/runtime/child-scope.ts`, `platform/pi-adapter/runtime/extension.ts:57-69` | only subagents' plugins take `runtime` (`run-agent.ts:44`, `agent-setup.ts:59`, `agent-definitions.ts:14`, `agent-view.ts:36`) | ACCEPTABLE: pi capabilities, named generically |
| `setMainPrompt` | `platform/pi-adapter/prompt/main-prompt.ts:64`, `platform/pi-adapter/runtime/host.ts:619` | only subagents calls it | ACCEPTABLE: generic pi capability |
| `childExclude`, `skillInventory` options | `platform/extension-manager/managed-extension.ts:28-29`, `platform/pi-adapter/runtime/extension.ts:39-52` | only `extensions/subagents/api/extension.ts:18-19` sets them | ACCEPTABLE by name; exists only for subagents |
| `pi:busy`, `pi:background-work`, `pi:handoff-pending`, `pi:held-results` | `platform/shared/channels/host-channels.ts:6-16` | subagents is the only publisher of busy and background work | SHARED FORMAT; the code is generic, the doc `platform/shared/ARCHITECTURE.md:21-23` names subagents |
| `spending:usage` | `platform/shared/channels/host-channels.ts:10`, `:28`, `:126` | subagents is the only publisher | ONE EXTENSION'S (spending's) |
| `hint:` | `platform/shared/channels/status-keys.ts:1` | subagents is the only writer | ONE EXTENSION'S (footer's) |
| Docs naming subagents | `platform/shared/ARCHITECTURE.md` (7), `platform/ui-kit/ARCHITECTURE.md` (2), `platform/pi-adapter/ARCHITECTURE.md` (2), counted with `grep -o -i -w subagents` | | reword |

Other units that name subagents: `extensions/notifications/ARCHITECTURE.md:8`, `extensions/spending/ARCHITECTURE.md:8`, `extensions/transcript/README.md:39`, `extensions/session-limits/README.md:17`, `extensions/footer/README.md:13`. Outside the extensions, pinata's launcher restates subagents' settings file and keys (`launcher/shared/write-back-table.ts:54`, `:85-101`) and its knowledge file (`launcher/provision/render.ts:33`); that is the launcher's audit.

## With another extension disabled

- Session-limits off: nobody publishes `pi:handoff-pending`, so `handoffPending` stays false (`extensions/subagents/api/plugins/run-agent.ts:58`) and every wake goes out at once. Nothing is held or lost. Agents' own handoffs are subagents' (`extensions/subagents/api/plugins/limits.ts:15-44`) and still work.
- Session-limits on, subagents off: no `pi:busy`, so the switch never waits (`extensions/session-limits/core/limits.ts:283`); no held results, so the seed has none. Correct, since no agents run.
- Both on: the switch waits until agents close unless it is manual; a manual switch asks first, naming `pi-subagents` (`extensions/session-limits/core/limits.ts:333-344`), and the old session's agents are ended at shutdown (`extensions/subagents/api/plugins/run-agent.ts:263-266`). Correctness needs both sides, see R3.
- Spending off: usage is published to nobody. Each agent's cost is still in its own record and manifest (`extensions/subagents/core/run-agent/runner.ts:326-331`) and shown in the panel. The session total has no agent part, and spending cannot recover it later: it only persists what it received (`extensions/spending/core/ledger.ts:46-55`).
- Spending on, subagents off: `sources` is empty and the footer shows no main/agents split (`extensions/footer/ui/render.ts:122`). Correct.
- Footer off: pi's default footer shows `← to list agents` as a plain status, since the `hint:` key means nothing to pi. Cosmetic.
- Transcript off: the background-work count is published to nobody. Transcript on, subagents off: its pending map stays empty and turns settle as usual (`extensions/transcript/api/plugin.ts:82-93`).
- Notifications off: nothing. Notifications on, subagents off: the idle notice is not delayed by agents.
- Questionnaire off: nothing; skills that mention it are still kept from agents, which is right since children have no questionnaire either.
- Prune off: runs pile up under `<stem>/agents/` and `<agentDir>/pi-subagents/<id>/agents/`, and handoff files under `<tmp>/pi-handoff/`; subagents removes only its worktrees (`extensions/subagents/README.md:79` points to prune). Prune on, subagents off: old runs are swept by prune's own copy of the layout.
- Subagents off: no extension breaks or hangs. They lose only what subagents contributes: the agents cost, the busy hold, the background-work hold, the held results and the setup form's awaiting-input signal.
- Within subagents: `disabledPlugins` can turn off `usage-report` alone (`extensions/subagents/api/plugins.ts:19`), which silently drops agent cost from spending.

## Relations

| # | Other party, direction | Data | Shape | Generic phrasing and its cost |
|---|---|---|---|---|
| R1 | subagents → footer | the hint text, key `hint:subagents` | CONTRIBUTION | Natural: an adapter status role (`setStatus(key, text, { role: "hint" })` or a hint call) that any footer may place. Nothing lost; the role leaves `platform/shared`. |
| R2 | subagents → spending (→ footer) | cumulative usage per agent id | CONTRIBUTION | Natural: a `pi:usage` channel, "cumulative usage per (source, id), latest wins", as a types-only contract. One producer today. Awkward: footer's "agents" label must then come from the source's own label. |
| R3 | session-limits ↔ subagents | `pi:handoff-pending`, `pi:held-results` | PROTOCOL | Already capability-named in code ("a session switch is pending; carry my undelivered results"). Only one producer per direction, so more generic would be artificial; what remains is to state the replace rule in the contract and drop both names from the doc. |
| R4 | subagents → session-limits, notifications | `pi:busy` | QUERY answered by broadcast | Already generic, keyed by source. Session-limits shows the source name to the user, so the source should be a display label, not a namespace. |
| R5 | subagents → transcript | `pi:background-work` count | CONTRIBUTION | Generic name, one producer and one consumer. Its meaning (kept until the reply after the wake starts) was shaped by transcript (`extensions/subagents/ARCHITECTURE.md:30`); that is fine if the contract states it. |
| R6 | subagents → notifications | `pi:awaiting-input` | CONTRIBUTION | Already generic, two producers (subagents' setup form, questionnaire). |
| R7 | session-limits ↔ subagents | handoff document, tool, prompt, seam, renderers, `<tmp>/pi-handoff/` folder | shared library, no runtime exchange | "Handoff" is a capability, not an extension; each side works alone. Fine in `platform/shared` if question 1 allows shared formats. |
| R8 | prune (and pinata's daily sweep) → subagents' run folders | run layout, manifest links and keep rule | CLEANUP | A footprint declared on disk (for example a small file per run saying "keep while linked or a worktree is kept") would let the sweep read the rule instead of copying it, and fits `common/`. One producer and one consumer, so a generic format is somewhat artificial; its gain is removing the triple copy. |
| R9 | subagents → questionnaire's tool name | the string `questionnaire` | QUERY ("which tools ask the user?") | Tool metadata ("interactive") would be generic, but the check reads skill text offline, including third-party tools, so a word list stays simplest. Generic phrasing here is artificial. |
| R10 | subagents ↔ footer | order of `belowEditor` widgets | implicit CONTRIBUTION | An order or priority option on the adapter's `setWidget` would make it explicit for any widget. Small. |

## Not checked

- The order of events at a successful switch: whether session-limits publishes `pending: false` before the old session shuts down, which would wake held results into the old session as well as into the seed (`extensions/session-limits/core/limits.ts:207-215`, `extensions/subagents/api/plugins/run-agent.ts:100-104`, `:263-264`).
- Whether pi delivers `pi.events` to an extension whose `session_start` has not run yet; all subscriptions here are made at enable, so it seemed not to matter.
- The launcher's copy of subagents' setting keys, left to a launcher audit.

## Corrections to the plan and the platform audit

- `platform/extension-manager/ARCHITECTURE.md` no longer names any extension; the audit's `:11`, `:17`, `:25` are gone. Its code holds two options only subagents uses (`childExclude`, `skillInventory`), which the audit does not mention.
- Doc counts have dropped: `platform/shared/ARCHITECTURE.md` names subagents 7 times, not 14; `platform/pi-adapter/ARCHITECTURE.md` 2, not 8.
- `workingContextText` has subagents as its only user today; the audit lists the generic part of `handoff-limit.ts` as used by footer, session-limits, subagents and ui-kit.
- The README's "Leads" paragraph holds; it misses `pi:busy`, `pi:background-work` and `pi:awaiting-input`, subagents' questionnaire term and the widget order.
