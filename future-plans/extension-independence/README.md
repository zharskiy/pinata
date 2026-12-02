# Extension independence

> Status: plan decided, not started. Date: 2026-12-02, at `823a71c1`. All sixteen extensions and the platform were audited (section 10). Facts below were read from code at that commit; nothing was run in pi. Items marked "owner decides" need an answer before code is written.

## 1. The principle

The owner's words: "extensions ideally should know nothing about each other… enable and disable extensions individually… move common logic to the upper level. The extension manager is that common upper level."

And for the platform: "platform/shared must be having something purely shareable, not something specific to an extensions, reflect that in the plan. so we'll be refactoring the whole list of extensions".

The four rules this plan implements:

1. No extension imports or names another.
2. Every cross-extension contract is named by capability, lives in `platform/shared`, names no extension and works with zero, one or many counterparts. Payloads describe themselves: labels and computed values travel in the data.
3. Knowledge only one extension understands moves into that extension.
4. Each extension alone starts, runs a session and shuts down. Tests enforce rules 1-3; rule 4 follows from them and is not booted per extension (section 6).

Why: each extension is its own `pi.extensions` entry in `package.json`, so a user can turn any of them off; shared knowledge in the wrong place drifts silently.

## 2. Verified facts the design rests on

- Channels in `platform/shared/channels/host-channels.ts`: six are already neutral (`pi:busy`, `pi:background-work`, `pi:awaiting-input`, `pi:handoff-pending`, `pi:held-results`, and the `hint:`/`mirror:` status prefixes in `platform/shared/channels/status-keys.ts`). Three name an owner: `spending:usage` (:10), `spending:totals` (:134), `session-limits:limits` (:178).
- `spending:totals` carries `SpendingTotals {main, sources, subscription}`; the footer derives "agents" spend with `agentsSpend` and the total with `sessionSpend` (`extensions/footer/ui/render.ts:91-125`). The consumer does the producer's arithmetic.
- `session-limits:limits` carries session-limits' raw settings (`Limits`, validated by `limitsSchema` from `platform/shared/handoff/handoff-limit.ts:4-10`). The footer recomputes the mark with `mainLimit` on every render (`extensions/footer/core/segments.ts:63-66`) and labels it with `WORKING_CONTEXT` (`extensions/footer/ui/render.ts:71`).
- The context window changes when the model changes. The adapter's `onModelSelect` skips restores (`platform/pi-adapter/runtime/host.ts:539-551`) and session-limits reads the window only at turn end (`extensions/session-limits/core/limits.ts:569-574`). No hook fires on every window change.
- Spending persists usage reports as `pi-spending:usage` entries and re-reads them with `parseUsageReport` (`extensions/spending/core/ledger.ts:59`). Stored entries carry `source: "agents"`. The usage payload shape and that label cannot change without a migration.
- The handoff seed persists `{from: "agent", id, link}` in child session files (`extensions/subagents/core/run-agent/runner.ts:500-507`); `platform/ui-kit/handoff-rows.ts:26-33` renders it.
- `platform/shared/agent-runs/agent-runs.ts` is subagents' run layout (`RUN_MANIFEST`, `RunManifest`, `RunCleanup`, `runsDir`, `sessionRunsDir`, `sessionStem`, `fallbackStemsRoot` with the literal `pi-subagents`). `common/session-prune/paths.ts` keeps its own copy; `test/session-prune.test.ts:22-58` pins the two together.
- Session-limits frames held subagent results with `HELD_HEADING = "Batch results…"` (`extensions/session-limits/core/handoff.ts:21-24`): one producer's vocabulary inside the consumer.
- `extensions/subagents/core/agent-setup/autosetup.ts:15` lists `"questionnaire"` among the words that mark a tool as user-asking.
- The adapter names its footer widget `"pi-footer"` (`platform/pi-adapter/ui/footer.ts:17`), the footer extension's namespace. Nothing reads the key back.
- A name scan of shipped extension files (tests and docs excluded) finds no other cross-name. Bare words collide: `"context"` is a diff kind, a receipt kind and a patch field, so a test cannot ban bare folder names.
- Each extension's default export is a `ManagedExtension`; `test/framework/extension-harness.ts:48-58` boots one alone on a fake host.

## 3. Decided design

The platform keeps the hold protocol, the busy and background-work signals, the `hint:`/`mirror:` status roles and the handoff library. Only extension vocabulary inside them goes. Contracts are channels with a parse function beside them, as today.

Rejected, with reasons:

- Owners publish their contracts through `index.ts`: makes the consumer import the producer, which breaks rule 1 and disabling.
- A composition root above the extensions: one place knowing everybody loses per-extension disabling and contradicts the manager being the upper level.
- A footprint declaration (each extension declaring channels, files, statuses): a mechanism the manager would have to enforce, for problems the tests in section 6 already catch.
- Publishing absolute token marks for the context budget: needs a republish on every window change, which no hook provides, so the footer would lag after a model switch.

Mechanisms I was tempted to add and did not: a footer-segment channel; a status-role API in the adapter; an adapter window-change hook; "interactive" metadata on tools; widget ordering; a last-value replay bus; a legacy reader for the seed.

## 4. Changes, relation by relation

### Subagents to spending: usage

- `spending:usage` becomes `pi:usage`. The constant keeps its name `USAGE_CHANNEL`; the payload `UsageReport {source, id, usage}` and `parseUsageReport` stay byte for byte, because spending persists them.
- The contract text in `platform/shared/channels/host-channels.ts` says: `source` is a display label; reports are cumulative per `(source, id)`; the latest one that is ahead wins.
- Producer `extensions/subagents/api/plugins/usage-report.ts:9` keeps `source: "agents"`. Consumer `extensions/spending/api/plugin.ts:27` is unchanged apart from the value.

### Spending to footer: session cost

- `spending:totals` becomes `pi:session-cost` (`SESSION_COST_CHANNEL`), payload `SessionCost = { total: Spend; parts: { label: string; cost: number; tokens: number }[]; subscription: boolean }`, parsed by `parseSessionCost`. `Spend` stays.
- `parts` is empty unless some source has cost above zero; otherwise it is `[{label: "main", …main}, …one per source]`. The total includes every part.
- Removed from the platform: `SpendingTotals`, `agentsSpend`, `parseTotals`, `TOTALS_CHANNEL`. `sessionSpend` moves into `extensions/spending/core/spending.ts`, which builds `SessionCost` at :90-100.
- Producer `extensions/spending/api/plugin.ts:24` publishes `SessionCost`. `extensions/spending/ui/footer-text.ts` renders from the same parts.
- Consumer: `extensions/footer/api/plugin.ts:24` watches `SESSION_COST_CHANNEL` with `parseSessionCost`; `FooterState.totals` (`extensions/footer/core/segments.ts:20`) becomes `cost: SessionCost | undefined`.
- Display unchanged: `extensions/footer/ui/render.ts` takes tokens from `total.tokens` and the total from `total.cost`. When `parts` is non-empty the split segment is each part as `$cost label` joined by the dot, with the total labelled " total", same drop order. With "agents" as the only source this prints exactly today's `$1.50 main · $0.50 agents · $2.00 total`.

### Session-limits to footer: context budget

- `session-limits:limits` becomes `pi:context-budget` (`CONTEXT_BUDGET_CHANNEL`), payload `ContextBudget = { label: string; warn: { ratio: number; tokens: number }; request: { ratio: number; tokens: number } }`, parsed by `parseContextBudget` (a plain guard like the others, not the settings schema). It keeps the bounds `parseLimits` has today: each ratio in (0, 1], each token count in (0, 1e8]; `extensions/footer/tests/footer.test.ts` expects an out-of-range ratio to be rejected.
- The contract defines each mark as `min(window × ratio, tokens)`. A neutral helper `budgetLimit(window, budget): HandoffLimit | undefined` in `platform/shared/handoff/handoff-limit.ts` replaces `mainLimit` and is the only copy of the formula.
- `Limits`, `limitsSchema` and `DEFAULT_LIMITS` move into `extensions/session-limits/core/settings.ts`; the settings file shape does not change. Session-limits maps its settings to a `ContextBudget` with label `WORKING_CONTEXT` and uses `budgetLimit` itself at `extensions/session-limits/core/limits.ts:119`, `:569-574` and `extensions/session-limits/ui/threshold-text.ts:20-22`. It publishes the budget where it published limits (`extensions/session-limits/api/plugin.ts:52-54`).
- Consumer: `extensions/footer/core/segments.ts:63-66` computes `budgetLimit(context.window, budget)` live and returns the budget's label with the base; `extensions/footer/ui/render.ts:71` prints that label instead of importing `WORKING_CONTEXT`. Output stays `working context 50.0k of 120k`.
- Owner decides: ratios in the payload keep the footer live across model switches. The alternative is absolute marks plus a new adapter hook for every window change.

### Level scale and `platform/ui-kit/context-limit.ts`

`HandoffLimit`, `LimitLevel`, `limitLevel`, `WORKING_CONTEXT` and `workingContextText` stay in the shared handoff library: they are handoff vocabulary that subagents, session-limits and the footer all render. `platform/ui-kit/context-limit.ts` keeps its code; `limitLine` having one caller today does not make it one extension's knowledge. Only its doc stops naming callers.

### Subagents to session-limits: the hold

The hold protocol stays. Subagents puts `HELD_HEADING` at the start of the text it publishes on `pi:held-results` (`extensions/subagents/api/plugins/run-agent.ts:61`); subagents joins heading and text with `"\n\n"` and does not trim the held text, and session-limits' `withLateResults` joins `[text.trim(), ...late]` with no heading of its own. Seed text is identical to what `withLateResults` builds today with one holder.

### Handoff seed

Keep `{from: "agent"}` and "handoff from agent X · link N". It is persisted in session files, "agent" is protocol vocabulary rather than an extension name, and renaming it would need a legacy reader. Owner confirms.

### Subagents to prune: run layout

- `RUN_MANIFEST`, `RunManifest`, `RunCleanup`, `sessionStem`, `runsDir`, `fallbackStemsRoot` and `sessionRunsDir` move into `extensions/subagents/core/model/paths.ts`, which already imports two of them. `platform/shared/agent-runs/` and `platform/shared/tests/agent-runs.test.ts` are deleted; `runRules` stays only in `common/session-prune/paths.ts`.
- The pin moves into a new test in subagents' tests/ folder. It imports `common/session-prune/index.ts` and compares its paths against what subagents actually writes through (`agentsDirFor`, `MANIFEST_FILE`), asserts equal paths and manifest name, and runs common's `runRules` over manifests written `satisfies RunManifest` against an expectation typed `Record<RunCleanup, boolean>`, so a new cleanup value fails typecheck. It must fail on a path change, a renamed manifest field and a new cleanup value.
- `test/session-prune.test.ts` drops only its run-layout pins; the handoff pin (`handoffRoot`/`handoffPath` against shared) and the days-rule tests stay. `extensions/prune/tests/support/session-layout.ts:3` imports from `common/session-prune/index.ts`.

### Subagents names questionnaire

Allowlisted, not changed: the word list in `extensions/subagents/core/agent-setup/autosetup.ts:15` describes tools that ask the user, from any source. Tool metadata would be a new mechanism for one word.

### Adapter footer key

`FOOTER_WIDGET_KEY` becomes `"pi-adapter:footer"` (`platform/pi-adapter/ui/footer.ts:17`; `platform/pi-adapter/tests/footer.test.ts` uses the constant). The fake host's own key in `test/framework/fake-host.ts:154` is test-only and stays.

## 5. Steps and commits

One branch, one PR. Each commit keeps `npm run check` green and updates, in the same commit, the docs it falsifies: among them `extensions/footer/ARCHITECTURE.md:7-8`, `extensions/session-limits/ARCHITECTURE.md:29,38`, `platform/shared/ARCHITECTURE.md:3,12`, `common/session-prune/ARCHITECTURE.md:60`, `platform/ui-kit/ARCHITECTURE.md:18`. All are `refactor` or `test`/`docs`; nothing is user-visible, so nothing is breaking.

1. `refactor(shared): name the usage channel pi:usage` — `platform/shared/channels/host-channels.ts`, `platform/shared/ARCHITECTURE.md`, spending's `ARCHITECTURE.md`. A few lines.
2. `refactor(spending): publish session cost as labelled parts` — `host-channels.ts`, `platform/shared/index.ts`, `platform/shared/tests/host-channels.test.ts`; spending core/spending.ts, api/plugin.ts, ui/footer-text.ts and both tests; footer api/plugin.ts, core/segments.ts, ui/render.ts and both tests. About 150 lines.
3. `refactor(session-limits): publish a context budget with its label` — `host-channels.ts`, `handoff-limit.ts`, `platform/shared/index.ts`, `platform/shared/tests/handoff-limit.test.ts`, `host-channels.test.ts`; session-limits api/extension.ts, api/plugin.ts, core/settings.ts, core/limits.ts, ui/threshold-text.ts, tests/publish.test.ts; footer core/segments.ts, ui/render.ts, both tests. About 150 lines.
4. `refactor(subagents): carry the held-results heading in the held text` — `run-agent.ts`, session-limits core/handoff.ts and their tests. About 20 lines.
5. `refactor(subagents): own the agent run layout` — `extensions/subagents/core/model/paths.ts`, core/agent-registry/registry.ts, core/model/agent-record.ts, a new pin test in subagents' tests; delete `platform/shared/agent-runs/` and its test; `platform/shared/index.ts`; `test/session-prune.test.ts`; `extensions/prune/tests/support/session-layout.ts`; `common/session-prune/ARCHITECTURE.md`. About 150 lines, mostly moved.
6. `refactor(pi-adapter): give the footer widget an adapter-owned key` — `platform/pi-adapter/ui/footer.ts`. One line.
7. `docs: drop extension names from platform docs` — section 7. Docs only, and only wording no code step falsified.
8. `test: enforce extension independence` — `test/architecture.test.ts`. About 100 lines. Last, because it fails until 1-7 land.

## 6. Enforcement tests

In `test/architecture.test.ts`, sharing one matcher. For every extension folder `y`: its namespace `pi-<y>` not followed by `[a-z-]`; a channel or entry prefix `<y>:` only at the start of a string literal (a quote or backtick, then `<y>:`), since a bare `<y>:` hits about 90 object keys such as `context:`; `}<y>` inside a template literal, so a key built as `${PREFIX}spending` is caught; a quoted string literal equal to `<y>`. The literal rule skips `context`, the one folder name that is also a common word in shipped code (diff kind, receipt kind, record field).

1. "never lets an extension name another extension": scans each extension's shipped files (everything outside tests/, minus `README.md` and `ARCHITECTURE.md`) for every other folder's patterns. Allowlist, each entry with its reason: `extensions/subagents/core/agent-setup/autosetup.ts` naming `questionnaire`.
2. "keeps platform code free of extension names": scans shipped `platform/` files for every folder's patterns, empty allowlist; and asserts every exported `*_CHANNEL` value in `platform/shared/channels/` starts with `pi:`.
3. "names every extension pi-<folder>": imports each folder's default from extensions/<y>/index.ts and asserts its namespace is `pi-<y>`, which makes the matcher's namespace rule complete.

No boot-each-extension-alone test: no extension imports another, so a missing counterpart only leaves a channel silent, and booting prune's default export would run a real sweep against real folders.

With the anchored rules, the hits on `823a71c1` are `extensions/subagents/core/agent-setup/autosetup.ts:15`, `platform/pi-adapter/ui/footer.ts:17`, `platform/shared/agent-runs/agent-runs.ts:18` and `platform/shared/channels/host-channels.ts:10,134,178`, plus any the template rule adds.

Not tested, on purpose: platform docs (bare names collide with words; section 7 fixes them by hand) and launcher copies of settings file names.

## 7. Docs

- `platform/shared/ARCHITECTURE.md`: remove the extension names (subagents, prune, session-limits, footer, notifications, mcp-import); describe each channel by capability and its invariants only (reports are cumulative per (source, id); the total includes every part; each mark is min(window × ratio, tokens)), not payload fields; drop the agent-runs section.
- `platform/ui-kit/ARCHITECTURE.md` and `platform/pi-adapter/ARCHITECTURE.md`: describe callers by role, not name.
- Root `ARCHITECTURE.md`: the codemap line on channels says capability contracts, no owners.
- `extensions/footer/ARCHITECTURE.md`, `extensions/spending/ARCHITECTURE.md` (lines 8-9), `extensions/session-limits/ARCHITECTURE.md` (lines 29, 38): the channel each publishes or reads, by contract.
- READMEs that say "if it is enabled" about another extension (spending tagline, `extensions/footer/README.md` lines 13 and 48, `extensions/session-limits/README.md` line 17, `extensions/transcript/README.md` line 39): user contract, so they may keep naming the companion; reword only where they state a dependency that no longer exists.
- `common/session-prune/ARCHITECTURE.md`: the run layout is pinned against subagents' copy.

## 8. Confirm by running

- `npm run check` after every commit.
- The footer's exact strings in `extensions/footer/tests/footer.test.ts` pass unchanged after steps 2 and 3; any edit there means the display changed.
- Spending's ledger test reloads a stored `pi-spending:usage` entry after step 1.
- Optional by hand: `pi` with only the footer enabled, then with footer, spending and session-limits, and switch models mid-session to see the budget follow.

## 9. Out of scope

- Launcher copies of settings file names (a drift test only if cheap).
- Replaying the last value to late subscribers.
- The footer showing no cost when spending is off: that is the contract with zero producers.
- Liveness markers.
- Widget order.

## 10. Checklist

Every extension audited; findings per extension:

- [x] [command-aliases](findings/command-aliases.md)
- [x] [composer](findings/composer.md)
- [x] [context](findings/context.md)
- [x] [footer](findings/footer.md)
- [x] [mcp-import](findings/mcp-import.md)
- [x] [model-default](findings/model-default.md)
- [x] [notifications](findings/notifications.md)
- [x] [prune](findings/prune.md)
- [x] [questionnaire](findings/questionnaire.md)
- [x] [session-limits](findings/session-limits.md)
- [x] [spending](findings/spending.md)
- [x] [style](findings/style.md)
- [x] [subagents](findings/subagents.md)
- [x] [transcript](findings/transcript.md)
- [x] [update-notice](findings/update-notice.md)
- [x] [working-indicator](findings/working-indicator.md)
- [x] [Platform audit](platform-audit.md)
