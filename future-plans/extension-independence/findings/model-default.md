# Findings: model-default

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: no coupling to another extension. model-default imports and names none and uses no channel or file of its own. Its correctness rests on the adapter, which drops the model and level that a handoff restores, so session-limits' handoff and model-default never meet directly.

## Imports

`grep -rn 'from "' extensions/model-default --include='*.ts' | grep -v /tests/ | grep -v '"node:'` gives `platform/pi-adapter/index.ts`, `platform/shared/index.ts` (`api/plugin.ts:1-2`), `platform/extension-manager/index.ts` and its own files. No import from `extensions/*`.

## Strings, files, channels

- The name-and-words grep (every other `pi-<name>` namespace, plus subagent, handoff, spending, footer, questionnaire, session-limits, prune, manifest, worktree, usage, limit) on `extensions/model-default`, tests excluded, finds only prose in docs: `ARCHITECTURE.md:10,12,16,17` and `README.md:15,39,45` mention handoff, subagents and "another extension's `setThinkingLevel`". No code names another extension.
- Files: the path grep from method step 4 on `extensions/model-default` (tests excluded): none found. The write is the adapter's `writeDefaultModel` and `writeDefaultThinkingLevel` (`platform/pi-adapter/runtime/default-model.ts:49,57`) through pi's `SettingsManager`, into pi's own global settings, which is pi's file, not an extension's.
- Bus: no `subscribe`, `publish` or service. The plugin is `Plugin<never, never, undefined>` (`api/plugin.ts:48`). Its only inputs are `host.onModelSelect` (`:11`) and `host.onThinkingSelect` (`:29`), and its only outputs `saveDefaultModel` (`:22`), `saveDefaultThinkingLevel` (`:37`) and `setThinkingLevel` (`:14`).
- Who else uses those hooks: `grep -rn 'onModelSelect\|onThinkingSelect\|saveDefaultModel\|saveDefaultThinkingLevel\|setThinkingLevel' extensions --include='*.ts' | grep -v /tests/` shows only model-default. No other extension calls `setThinkingLevel`, so the README's "another extension's `setThinkingLevel`" (`README.md:39`) is hypothetical today.

## Findings table

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | A handoff that keeps the model and level must save nothing. Session-limits asks with `keepSelection: true`; the adapter swallows the select events it causes | `extensions/session-limits/core/limits.ts:383`; `platform/pi-adapter/runtime/host.ts:538-585` | the adapter | ACCEPTABLE: a generic capability (`keepSelection`; select events mean the user chose); neither extension names the other and the guard is in the adapter. Only adapter tests guard the filter | none | none |
| 2 | Subagents' model and level must never reach the default. True because no extension boots inside a child session and children get their model at creation | `platform/pi-adapter/ARCHITECTURE.md:7`; `extensions/model-default/ARCHITECTURE.md:12`; subagents reads `defaultProvider` and the live level (`platform/pi-adapter/child/child-runtime.ts:107,423`), never writes them | the adapter | ACCEPTABLE: pi-side isolation held in the adapter | none | none |
| 3 | pi settings keys `defaultProvider`, `defaultModel`, `defaultThinkingLevel` that it writes through `SettingsManager`; the launcher lists the same keys for write-back from the sandbox | `platform/pi-adapter/runtime/default-model.ts:49-60`; `launcher/shared/write-back-table.ts:71-73` | pi | ACCEPTABLE: pi's own keys, not an extension's; the launcher copy is pi's list, not model-default's | none | none |

## Relations

| Other party | Direction | Data | Shape | Generic? |
|---|---|---|---|---|
| adapter, for session-limits' handoff | adapter filters events before model-default sees them | model and level restored by a kept selection | PROTOCOL between session-limits (asks to keep) and model-default (must not save), run by the adapter | generic: named after the capability, no extension named |
| subagents | none in code | n/a | none | n/a |

## Reverse direction

The grep for `model-default` over `extensions`, `platform`, `common` and `launcher` (own folder excluded) finds only `package.json` and the root README. Nothing in `platform/` or other extensions names it. The adapter capabilities `onModelSelect`, `onThinkingSelect`, `saveDefaultModel`, `saveDefaultThinkingLevel` exist only for model-default (grep above); they are pi settings and events under capability names, a lead for the platform audit rather than a naming leak.

## With another extension disabled

- session-limits disabled: no handoffs, so nothing is filtered; model-default saves user picks as before.
- subagents disabled: no effect.
- model-default disabled: picked models and levels are not saved; no other extension reads the saved default (subagents reads pi's `defaultProvider` live, `child-runtime.ts:107`, and gets whatever pi has).

## Not checked

- Whether pi exposes its `SettingsManager`, which the architecture doc lists as the reason for two known limits.
- Whether `launcher/shared/write-back-table.ts:71-73` stays equal to the keys the adapter writes; no test compares them.
