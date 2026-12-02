# Findings: context

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: no coupling to another extension. context imports and names none and uses no channel. It shares one generic helper with the footer (`sessionCacheHit`), and its data source in the adapter exists for it alone.

## Imports

`grep -rn 'from "' extensions/context --include='*.ts' | grep -v /tests/ | grep -v '"node:'` gives only `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/ui-kit/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from `extensions/*`.

## Strings, files, channels

- The name-and-words grep (every other `pi-<name>` namespace, plus footer, subagent, handoff, spending, limit, manifest, worktree) on `extensions/context`, tests excluded, finds one hit in docs: `extensions/context/ARCHITECTURE.md:17`, which says the footer also uses `sessionCacheHit`. The two `footer` hits in `ui/render.ts:128-129` are a local variable. None found in code.
- Files: `grep -n -E 'join\(|readdir|readFile|writeFile' -r extensions/context --include='*.ts' | grep -v /tests/` finds only string `join` calls on text (`ui/*.ts`). It reads and writes no file.
- Bus: no `subscribe`, `publish` or service in `api/plugin.ts`; the plugin is `Plugin<never, never, undefined>` (`api/plugin.ts:65`).
- Custom entry: it writes and reads its own `pi-context:snapshot` (`api/plugin.ts:14,38`). Other users of that string: `grep -rn 'pi-context' extensions platform common launcher --include='*.ts' --include='*.md' | grep -v 'extensions/context/'` finds only a temp-dir prefix in `platform/pi-adapter/tests/context-facts.test.ts:270`. None found otherwise.

## Findings table

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | Session cache hit rate: `sessionCacheHit(usage)` from `platform/shared/cache-hit.ts`; the footer calls it too (`extensions/footer/core/segments.ts:39`) so both show one number | `extensions/context/core/breakdown.ts:2`; `extensions/context/ARCHITECTURE.md:17` | `platform/shared/cache-hit.ts:5-14` | ACCEPTABLE: a pure formula over `PromptUsage`, no extension named; the colour in `platform/ui-kit/cache-tone.ts` is generic too. Each calls it on its own | none | none |
| 2 | `Host.contextFacts()` and `lastRequestUsage()` serve this one command (`mainRequestUsage()` is also read by the footer) | `extensions/context/api/plugin.ts:39,49`; `platform/pi-adapter/types/host-capabilities.ts:67-72` | the adapter | NOT COUPLING: grep `contextFacts` over `extensions` and `platform` (tests excluded) shows only context uses it. Pi knowledge under a capability name, but serving one extension: a lead for the platform audit | none for this extension | n/a |
| 3 | Shared look helpers from ui-kit: `MARKS`, `TITLE_COLUMN`, `EXPAND_BINDING`, `cachePercentText`, `countLine`, `markGlyph`, `NO_MODEL` | `extensions/context/ui/*.ts`, `api/plugin.ts:4` | `platform/ui-kit` | ACCEPTABLE: generic widgets also used by transcript, subagents and footer | none | none |
| 4 | `NO_MODEL` and the context-limit figure helpers live in `platform/ui-kit/context-limit.ts`, shared by footer, session-limits and the subagents agent view (`platform/ui-kit/ARCHITECTURE.md:18`) | `extensions/context/ui/summary.ts:2` uses only `NO_MODEL` | `platform/ui-kit` | NOT COUPLING for context. The rest of that file is outside this slice | none | none |

## Relations

| Other party | Direction | Data | Shape | Generic? |
|---|---|---|---|---|
| footer | both call the same platform helper | cache hit percent | neither queries the other; both compute from the same usage | generic: `platform/shared/cache-hit.ts` names no extension. Docs name the footer (`extensions/context/ARCHITECTURE.md:17`) |

## Reverse direction

`grep -rn -i '/context\|pi-context\|extensions/context' extensions platform common launcher --include='*.ts' --include='*.md' | grep -v 'extensions/context/'` finds only unrelated `cli/context.ts` in the launcher and pi-adapter file names. Nothing in `platform/` names context. The adapter's `context/` folder and `Host.contextFacts` serve only this extension (row 2).

## With another extension disabled

- footer disabled: no effect; context computes its own figure.
- subagents disabled: no effect. Agents' usage is never counted (`ARCHITECTURE.md:17`).
- context disabled: the footer still shows its cache figure; `/context` is gone and old `pi-context:snapshot` entries in a session draw nothing.

## Not checked

- Whether `platform/pi-adapter/context/` should count as one extension's knowledge in `platform-audit.md`.
