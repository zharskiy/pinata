# Findings: command-aliases

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: no coupling. command-aliases imports no other extension, names none, publishes and subscribes to no channel, reads and writes no file. It uses only adapter editor hooks.

## Imports

`grep -rn 'from "' extensions/command-aliases --include='*.ts' | grep -v /tests/ | grep -v '"node:'` gives only `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/extension-manager/index.ts` and its own files (`api/plugin.ts:1-3`, `api/extension.ts:2-3`). No import from `extensions/*`.

## Strings, files, channels (method steps 3, 4, 6)

- Other namespaces and generic words: `grep -rn -i -E 'pi-(composer|context|footer|mcp-import|model-default|notifications|prune|questionnaire|session-limits|spending|style|subagents|transcript|update-notice|working-indicator)|subagent|handoff|spending|footer|questionnaire|session-limits|prune|manifest|worktree|usage|limit' extensions/command-aliases --include='*.ts' --include='*.md' | grep -v /tests/` returns nothing but its own namespace line `api/extension.ts:6`. None found.
- Files: `grep -n -E 'join\(|readdir|readFile|writeFile|rm\(' -r extensions/command-aliases --include='*.ts' | grep -v /tests/`: none found. The README says it writes no files (`extensions/command-aliases/README.md:40`).
- Bus: `grep -n 'subscribe\|publish\|services' extensions/command-aliases/api/plugin.ts`: none found. The plugin is typed `Plugin<never, never, undefined>` (`api/plugin.ts:25`), so it requires and provides no service and has no settings.

## Findings table

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | Three alias pairs `/continue` to `/resume`, `/clear` to `/new`, `/exit` to `/quit` | `extensions/command-aliases/core/aliases.ts:1-5` | pi (its built-in commands) | ACCEPTABLE: pi's own names, reached through the adapter | none | none |
| 2 | Pi runs built-ins in the editor submit path before extension commands, so the rewrite sits in a terminal input listener | `extensions/command-aliases/ARCHITECTURE.md` "Depends on"; adapter side `platform/pi-adapter/editor/input.ts:44-75` | pi, adapter | ACCEPTABLE: pi behaviour held in the adapter | none | none |
| 3 | Alias names could collide with a command another extension registers | `grep -rn 'registerCommand(' extensions` lists `agents`, `context`, `style`, `prune`, `mcp-import`, and session-limits' `handoff` (`extensions/session-limits/core/handoff.ts:8`); `extensions/session-limits/core/conversation-host.ts:37` forwards names passed in by its callers (not resolved) | n/a | NOT COUPLING: no literal registered name is `continue`, `clear` or `exit` | none | none |

## Relations

| Other party | Direction | Data | Shape | Generic? |
|---|---|---|---|---|
| none | | | | |

The only neighbour is the adapter's editor hooks (`HostUi.onEditorSubmit`, `mapCommandCompletion`, `submitEditor`). Nobody else in `extensions/` or `platform/` calls them (`grep -rn 'onEditorSubmit\|mapCommandCompletion\|submitEditor' extensions platform --include='*.ts' | grep -v /tests/` shows only command-aliases and the adapter). They exist only for this extension, but they are pi-input knowledge, not another extension's.

## Reverse direction

`grep -rn -i 'command-aliases\|command_aliases' extensions platform common launcher --include='*.ts' --include='*.md' --include='*.json' | grep -v 'extensions/command-aliases/'` finds only `package.json` (the `pi.extensions` entry and the keyword list) and the root README's list. No other extension or platform file names it or holds its knowledge. None found otherwise.

## With another extension disabled

- Any other extension disabled: no effect.
- command-aliases disabled: the three alias names stop working; nothing else changes.

## Not checked

- Whether two extensions that both call `onEditorSubmit` would compose. Only command-aliases calls it today.
- The names that reach `conversation-host.ts:37` from session-limits' callers.
