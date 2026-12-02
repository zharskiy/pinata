# Findings: composer

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: no coupling in code. composer imports and names no other extension and uses no channel or file. Its ARCHITECTURE.md names subagents once, and the shared editor in the adapter serves several extensions through one mechanism that names none.

## Imports

`grep -rn 'from "' extensions/composer --include='*.ts' | grep -v /tests/ | grep -v '"node:'` gives `platform/pi-adapter/index.ts`, `platform/ui-kit/index.ts` (`ui/frame.ts:1-2`), `platform/shared/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from `extensions/*`.

## Strings, files, channels

- The same name-and-words grep as for command-aliases, run on `extensions/composer` (every other `pi-<name>` namespace, plus subagent, handoff, spending, footer, questionnaire, session-limits, prune, manifest, worktree, usage, limit) finds one line, `extensions/composer/ARCHITECTURE.md:8`, which says the adapter's editor "is shared with subagents' empty-editor key hooks". Documentation only; no code names subagents.
- Files: `grep -n -E 'join\(|readdir|readFile|writeFile|rm\(' -r extensions/composer --include='*.ts' | grep -v /tests/`: none found. README: no settings, writes no files (`extensions/composer/README.md:41`).
- Bus: `grep -n 'subscribe\|publish\|services' extensions/composer/api/plugin.ts`: none found. The plugin is `Plugin<never, never, undefined>` (`api/plugin.ts:13`).

## Findings table

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | The shared editor: composer sets a frame, subagents sets key hooks, on one adapter-built editor | `extensions/composer/api/plugin.ts:9`; `platform/pi-adapter/editor/editor.ts:28-36,184-221`; subagents callers under the Relations table | the adapter (it owns the editor) | ACCEPTABLE: a generic slot named after a capability (`EditorFrame`, `onEmptyEditorLeft`); no extension named in code. Each side adds and removes only its own entry | none | none |
| 2 | Pi draws the working status inside the top rule because the adapter always passes `embedWorkingStatus: true` | `platform/pi-adapter/editor/editor.ts:55` | the adapter, pi | RISK, small: the status sits in the top rule whenever any extension installs the shared editor, also with composer off (subagents alone installs it). Composer's doc and working-indicator's doc (`extensions/working-indicator/ARCHITECTURE.md:15`) present it as composer's behaviour | doc wording only | tiny |
| 3 | Another extension's own editor wins: when `ctx.ui.getEditorComponent()` is not the adapter's, `ensureInstalled` returns and the frame is not drawn | `platform/pi-adapter/editor/editor.ts:190-193`; `extensions/composer/README.md:41` | pi / adapter | ACCEPTABLE: no extension named; the frame degrades to nothing | none | none |
| 4 | The `›` character comes from `MARKS.pointer` in ui-kit | `extensions/composer/ui/frame.ts:4` | `platform/ui-kit` | ACCEPTABLE: a generic shared glyph | none | none |

## Relations

| Other party | Direction | Data | Shape | Generic? |
|---|---|---|---|---|
| subagents (`extensions/subagents/api/plugins/agent-panel.ts:110,130`, `interrupt.ts:34`, `agent-view.ts:232`) | both write to the adapter's shared editor | frame (composer); empty-editor key handlers and key capture (subagents) | CONTRIBUTION: each side offers hooks to one editor, neither reads the other's | generic: named after editor capabilities in `HostUi`; only prose in composer's ARCHITECTURE.md names subagents |
| working-indicator | doc only | working row inside the top rule | none in code | doc names composer (`extensions/working-indicator/ARCHITECTURE.md:15`); that file is outside this slice |

## Reverse direction

`grep -rn -i 'composer' extensions platform common launcher --include='*.ts' --include='*.md' --include='*.json' | grep -v 'extensions/composer/'` finds `package.json`, the root README, and `extensions/working-indicator/ARCHITECTURE.md:15`. Nothing in `platform/` names composer. The adapter's editor module (`platform/pi-adapter/editor/editor.ts`) exists for several extensions, not for composer alone. No kind E leak found.

## With another extension disabled

- subagents disabled: composer still frames the editor; the empty-editor hooks are simply absent.
- composer disabled: subagents' key hooks still install the shared editor, with no frame; the working status still sits in the top rule (row 2).
- An extension that installs its own editor: composer's frame is not shown and nothing breaks.

## Not checked

- What pi does if `setEditorComponent` is called by two parties at session reload; only the adapter's own guard was read.
