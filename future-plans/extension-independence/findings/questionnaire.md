# Findings: questionnaire

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: questionnaire imports and names no other extension and works alone. It publishes one generic channel, `pi:awaiting-input`, that nobody needs. One other extension, subagents, spells the tool's name in a string list.

## Imports

`grep -rn 'from "' extensions/questionnaire --include='*.ts' | grep -v /tests/ | grep -v '"node:'` shows imports only from `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/ui-kit/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from `extensions/*`. Its tests import no other extension either (`grep -rn 'extensions/' extensions/questionnaire/tests | grep -v extensions/questionnaire`: none found).

## Strings, disk and runtime greps

- Other extensions' namespaces, folders, setting keys and the hint words of method step 3 (`grep -rn -i -E 'pi-(command-aliases|composer|...|subagents)|subagent|agents|manifest|handoff|worktree|spending|usage|footer|hint:|mirror:|session-limits|prune|limit\b' extensions/questionnaire`): only `extensions/questionnaire/ARCHITECTURE.md:9` (names notifications and `/agents`, prose) and `extensions/questionnaire/ui/render.ts:44` (`SUBMIT_HINT`, a key hint, not coupling).
- On-disk layouts (step 4): `grep -n -E 'join\(|readdir|readFile|writeFile|process\.env|homedir|\.pi' -r extensions/questionnaire --include='*.ts' | grep -v /tests/` finds only string `.join` calls. It reads and writes no file. Settings: none.
- Bus (step 6): no `subscribe`, no `services.require`, no `has`. One publish: `extensions/questionnaire/core/questionnaire.ts:105` sends `{ source: "pi-questionnaire", waiting, title: "questionnaire" }` on `AWAITING_INPUT_CHANNEL` (`platform/shared/channels/host-channels.ts:12`). It is called from `extensions/questionnaire/api/plugin.ts:23-25` and `:43` (`finally`), so `false` is sent once however the wait ends.
- Custom entry types, status keys, `Host.ui` slots: none used. It registers one tool (`extensions/questionnaire/api/plugin.ts:52`).

## Findings

| # | What it knows | Where | Owner of that knowledge | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | The channel name `pi:awaiting-input` and its payload shape, through `AWAITING_INPUT_CHANNEL` | `extensions/questionnaire/core/questionnaire.ts:2`, `:104-109` | `platform/shared/channels/host-channels.ts:12`, `:20`, `:94` (no owner: published by questionnaire and subagents, read by notifications) | ACCEPTABLE. A generic capability name, no extension named; the payload carries only the source and a title. Whether a many-writer channel may live in `platform/shared` is README section 8, question 1. | None for questionnaire. | none |
| 2 | Nothing else. The tool needs no other extension. | `extensions/questionnaire/api/plugin.ts` | | NOT COUPLING | | |

## Reverse direction

| Who | What | Where | Rating |
|---|---|---|---|
| subagents | Holds the string `"questionnaire"` in `INTERACTIVE_TERMS`, a list of words that mark a skill as one that needs the user (`AskUserQuestion`, `ask_user` and others sit beside it). The tool name is owned by `extensions/questionnaire/core/questionnaire.ts:82`. | `extensions/subagents/core/agent-setup/autosetup.ts:15` | REAL COUPLING, low harm: a copy of a tool name (kind C). Renaming the tool, or turning questionnaire off, changes nothing there except that the skill filter keeps matching a word. No import. |
| notifications | Subscribes to the channel and shows `pi needs your input: <title>`. Its docs name questionnaire as the example. Its tests use the source `"pi-questionnaire"` as fixture data. | `extensions/notifications/api/plugin.ts:28`, `extensions/notifications/ARCHITECTURE.md:17`, `extensions/notifications/tests/notifications.test.ts:371` | ACCEPTABLE for code (reads by capability, names no extension). The doc and test mention is prose and fixture only. |
| platform | `platform/shared/ARCHITECTURE.md:24` says `pi:awaiting-input` is "a source waiting for the user outside pi's own dialogs (see notifications)". It names notifications, not questionnaire. | | Doc names an extension (README section 7, rule 7). Not questionnaire's knowledge. |
| launcher, common | `grep -rn -i questionnaire launcher common platform` (without tests): none found. | | NOT COUPLING |

Grep behind the table: `grep -rn -i 'questionnaire' extensions/subagents launcher common platform --include='*' -I | grep -v -E 'node_modules|/tests/'` returns only `extensions/subagents/core/agent-setup/autosetup.ts:15`.

## Relations

| Other party | Direction | Data | Shape | Generic or names an extension |
|---|---|---|---|---|
| Whoever subscribes to `pi:awaiting-input` (today notifications) | questionnaire publishes | `{ source, waiting, title? }` | CONTRIBUTION (the subscriber shows or notifies without understanding the question) | Generic, named after a capability. The `source` is questionnaire's own namespace string, sent as data. |
| subagents' skill filter | subagents reads questionnaire's tool name | the word `questionnaire` | QUERY (it wants to know which tools ask the user), answered by a copied string | Names an extension's tool. |

## With another extension disabled

- Notifications disabled: the signal has no listener, the form still works.
- Subagents disabled: nothing changes for questionnaire.
- Questionnaire disabled: no `waiting` signal and no tool. Subagents' word list keeps its entry and does no harm. An agent that inherits the tool name finds no tool (`extensions/questionnaire/ARCHITECTURE.md:8`).
- No extension loaded besides questionnaire: it registers its tool and works, in tui mode only (`extensions/questionnaire/core/questionnaire.ts:95`).

## Not checked

- Whether `autosetup.ts:15` is better served by a published list of user-asking tools than by a copied name; that is for the subagents pass.
- Behaviour in a running pi.
