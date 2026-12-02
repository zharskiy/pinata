# Platform audit

> Status: research, phase 2 of the plan in [README.md](README.md). Date: 2026-12-02. Checked at commit `823a71c1`. Rebuilt from the code; no row of the 2026-11-21 audit was taken on trust. Nothing was run. Users were found with `grep -rlw <export>` over shipped files (`tests/` left out) and then read, so a local name that matches an export was removed by hand. Paths in the tables are relative to the extension named in the same cell unless they start with `platform/`, `common/` or `launcher/`.

## The rule this audit applies

The owner's words: "platform/shared must be having something purely shareable, not something specific to an extensions".

How this audit reads it (interpretation, not the owner's words): code under `platform/` names no extension and encodes no format, layout, setting, channel or rule that one extension owns. A format that two or more extensions write, with no single owner, is a separate case. Its place is an open question for the owner (README section 8, question 1).

Ratings:

- **PURE**: generic. It names no extension and holds no extension's format. Stays.
- **SHARED FORMAT**: a format or protocol that two or more extensions write or answer, with no single owner. Stays only if the owner accepts this case (README section 8, question 1).
- **ONE EXTENSION'S**: a format, setting or name that one extension owns, and other extensions only read. Moves to its owner.
- **MIXED**: one file holding both. It is split.

One reader alone does not make a module ONE EXTENSION'S. The test is the content: a named format, a channel carrying one extension's data, its layout or its rule, against a mechanism any extension could use.

"Could be made generic" asks, for each non-PURE row: is there a contract named by capability, naming no extension and usable by any, that would make it purely shareable? Or is it one extension's knowledge that has to move to its owner?

## 1. `platform/shared`

Eighteen files, `index.ts` left out: 10 PURE, 5 SHARED FORMAT, 1 ONE EXTENSION'S, 2 MIXED. The two MIXED files are split into rows below.

| Module | What it holds | Writers and readers (layer) | Rating, owner | Could be made generic |
|---|---|---|---|---|
| `agent-runs/agent-runs.ts` | run manifest name and types (`:4-12`), run folder layout (`:14-20`), with `<agentDir>/pi-subagents` at `:18`, keep rule `runRules` (`:26`) | subagents `core/` only: `core/model/paths.ts:4`, `core/agent-registry/registry.ts:48`, `core/model/agent-record.ts:49`. Layout helpers and `runRules`: only `test/session-prune.test.ts:22-58` | ONE EXTENSION'S: subagents | No: layout and keep rule are subagents'. Only a types-only footprint declaration could be |
| `cache-hit.ts` | cache hit percentage from the adapter's `PromptTokens` (`:5-14`) | context `core/breakdown.ts`; footer `core/segments.ts` | PURE | |
| `channels/host-channels.ts`, signals | `pi:busy` (`:6`), `pi:background-work` (`:8`), `pi:awaiting-input` (`:12`), parsers (`:48`, `:80`, `:94`), `trackBusy` (`:56`) | inventory in section 5: subagents and questionnaire publish (`api/`, `core/`); session-limits, notifications, transcript subscribe | SHARED FORMAT, no owner | Yes, already: named by capability, every payload carries `source`, no extension named. Only the owner's acceptance (README section 8, question 1) is missing |
| `channels/host-channels.ts`, hold protocol | `pi:handoff-pending` (`:14`), `pi:held-results` (`:16`), parsers (`:110`, `:118`) | session-limits publishes pending (`core/limits.ts:131`), reads held results (`:554`); subagents the reverse (`api/plugins/run-agent.ts:61`, `:93`) | SHARED FORMAT, the handoff protocol | Yes: "a session switch is pending" and "text to carry into the next session" name no extension; only the word handoff ties it to the protocol |
| `channels/host-channels.ts`, usage | `spending:usage` (`:10`), `UsageReport` (`:28`), parser (`:126`) | subagents publishes (`api/plugins/usage-report.ts:9`); spending subscribes (`api/plugin.ts:27`), parses in `core/spending.ts:77` | ONE EXTENSION'S: spending's input, in its namespace | Yes: the payload is `{ source, id, usage }` over pi's `UsageTotals`, nothing of spending. Renamed to a `pi:` usage channel, any spender and any meter can use it |
| `channels/host-channels.ts`, totals | `spending:totals` (`:134`), `SpendingTotals` (`:140`), `agentsSpend`, `sessionSpend` (`:147-149`), parser (`:157`) | spending publishes (`api/plugin.ts:24`); footer reads in `api/plugin.ts:24`, `core/segments.ts:20`, `ui/render.ts:91-111` | ONE EXTENSION'S: spending's computed output | No: the main and sources split and the `subscription` flag are spending's result. Moves to spending; footer's `api/` passes values down |
| `channels/host-channels.ts`, limits | `session-limits:limits` (`:178`), `parseLimits` (`:180`) over session-limits' settings schema | session-limits publishes its settings (`api/plugin.ts:53`); footer reads (`api/plugin.ts:25`) and applies `mainLimit` (`core/segments.ts:64`) | ONE EXTENSION'S: session-limits | Yes: publish the computed `HandoffLimit` (`{ request, warn }` in tokens) under a capability name; footer then needs neither the settings nor `mainLimit` |
| `channels/status-keys.ts` | prefixes `hint:` (`:1`) and `mirror:` (`:3`) | subagents writes `hint:subagents` (`api/plugins/agent-panel.ts:17`); spending writes `mirror:spending` (`api/plugin.ts:10`); footer reads both (`core/segments.ts:55`, `:59`) | SHARED FORMAT: two writers, one reader | Yes: the code names no extension; only `platform/shared/ARCHITECTURE.md` ties the roles to footer. Worded as roles any status block may honour, it is generic |
| `guards.ts` | `isPlainObject`, `isStringArray` (not exported from `index.ts`), `isFiniteNumber` (`:1-8`) | context `core/snapshot.ts:2`; spending `core/spending.ts:3`; transcript `core/tool-kinds.ts:2`, `ui/codemode.ts:2`; subagents; settings files | PURE | |
| `handoff/handoff-document.ts` | sections (`:6`), entry types `pi-handoff-request` (`:14`), `pi-handoff-seed` (`:16`), parsers (`:22`, `:38`), `<tmp>/pi-handoff` root and paths (`:58-61`), `validateHandoff` (`:79`) | writers in section 5; paths: session-limits `core/handoff.ts:64`, subagents `core/model/paths.ts:12`; ui-kit `handoff-rows.ts` renders | SHARED FORMAT, the handoff protocol | Yes: names no extension, both writers use it. Neither can own it, as subagents needs it in `core/` |
| `handoff/handoff-file.ts` | write a file, once more if the folder vanished (`:9-19`) | subagents `core/run-agent/runner.ts:399`; `handoff-tool.ts:45` | PURE: generic despite its name | |
| `handoff/handoff-limit.ts`, level scale | `HandoffLimit` (`:17`), `LimitLevel`, `limitLevel` (`:30-32`), `workingContextText` (`:44-46`) | session-limits `core/limits.ts:574`; subagents `core/model/context-limit.ts:1`, `core/agent-status/snapshot.ts:5`; footer `ui/render.ts:17`; `platform/ui-kit/context-limit.ts:2` | SHARED FORMAT: drawn by both handoff writers and footer | Yes: a token budget with warn and request marks is generic; only the `Handoff` names tie it to the protocol |
| `handoff/handoff-limit.ts`, settings | `Limits` (`:4`), `limitsSchema` (`:10`), `mainLimit` (`:19`) | session-limits `api/extension.ts:12`, `core/limits.ts:119`, `ui/threshold-text.ts:20`; `host-channels.ts:181`; footer `core/segments.ts:64` | ONE EXTENSION'S: session-limits' settings | No: once the limits channel carries the computed limit, footer drops them and they move whole |
| `handoff/handoff-prompt.ts` and `handoff-prompt.md` | instruction template, `handoffInstruction` (`:34`), `handoffRetry` (`:53`), `seedText` (`:62`) | session-limits `core/limits.ts:110`, `:263`, `:372`, `core/handoff.ts`; subagents `core/model/handoff.ts:22`, `core/run-agent/task.ts:38` | SHARED FORMAT | Yes: it takes a `HandoffAudience` and names no extension; it goes wherever the handoff protocol goes |
| `handoff/handoff-seam.ts` | `seamLabel`, `LIMIT_SEAM` (`:3-5`) | session-limits `core/limits.ts:64`, `:384`; subagents `core/agent-view/source.ts:15` | SHARED FORMAT | Yes: a label helper; with the handoff protocol |
| `handoff/handoff-tool.ts` | the `handoff` tool, its deps injected (`:28`) | session-limits `api/plugin.ts:38`; subagents `api/plugins/run-agent.ts:117` | SHARED FORMAT | Yes: names no extension; with the handoff protocol |
| `pinata-sandbox.ts` | `pinataSandbox()` reads `PINATA`, `PI_CODING_AGENT_SESSION_DIR`, `PINATA_LAUNCH_ID` (`:7-19`) | written by `launcher/shared/pi-env.ts:26-28`, `launcher/container/run-pi.ts:150`; read by subagents `api/plugins.ts:24`, prune `api/extension.ts:20`, mcp-import `api/plugin.ts:201` | PURE: the launcher's contract, no extension's | |
| `plugin/plugin-contract.ts` | `Plugin`, `Bus`, `Services`, `ExtensionPaths` (`:3-36`) | all sixteen extensions, the manager | PURE | |
| `plugin/settings-files.ts` | settings load, read, write and paths; `settingsPath` (`:124-129`), `writeSettingsFile` (`:131`) | manager `managed-extension.ts`; `core/settings.ts` of prune, style, update-notice, notifications; subagents `core/model/settings.ts`, `core/agent-setup/write.ts`; mcp-import `core/import-flow.ts` | PURE | |
| `project-dir.ts` | `projectPath` (`:29`), `ensureProjectSubdir` (`:31`), `writeProjectFile` (`:45`, internal) | subagents `core/model/paths.ts:16`, `core/run-agent/worktree.ts:29`; `settings-files.ts:138` | PURE | |
| `text/format.ts`, `front-matter.ts`, `text-layout.ts` | number, path and cost formatting, front matter, `DOT` and line layout | ten extensions and ui-kit; `parseFrontmatter`: style `core/styles.ts`, subagents `core/agent-definitions/loader.ts` | PURE | |

`platform/shared/ARCHITECTURE.md` still names extensions: subagents 7 times, prune 5, session-limits 4, footer 2, notifications 2, mcp-import 2 (counted with `grep -o -i -w`, so plain uses of a word count too).

## 2. `platform/ui-kit`

Ten files, `index.ts` left out: 8 PURE, 2 SHARED FORMAT.

| Module | What it holds | Readers (layer) | Rating, owner | Could be made generic |
|---|---|---|---|---|
| `platform/ui-kit/context-limit.ts` | `NO_MODEL` (`:13`), `limitFigure` (`:15`), `limitTail` (`:22`), `limitLine` (`:25`), `handoffNotice` (`:28`), all painting the shared `LimitLevel` | footer `ui/render.ts:19`, `:65`, `:78`; subagents `ui/agent-view/view.ts`; session-limits `ui/threshold-text.ts`; context `ui/summary.ts:17` | SHARED FORMAT: draws the level scale | Yes: a figure toned by a budget level is a widget any extension can use; `handoffNotice` follows the handoff protocol |
| `platform/ui-kit/handoff-rows.ts` | rows for the handoff seed (`:49`), request (`:74`) and tool (`:85`) | session-limits `api/plugin.ts:30-31`, `:41`; subagents `api/plugins/run-agent.ts:124`, `:162-163` | SHARED FORMAT, the handoff protocol | Yes, with the handoff protocol |
| `platform/ui-kit/row.ts`, `glyphs.ts`, `key-hints.ts`, `list.ts`, `select.ts`, `multi-select.ts`, `tabs.ts`, `cache-tone.ts` | rows (`row.ts:243`), marks (`glyphs.ts:3`), hints (`key-hints.ts:68`), lists (`list.ts:23`), forms (`select.ts:24`, `multi-select.ts:147`), tabs (`tabs.ts:41`), cache colour (`cache-tone.ts:4`) | every extension with a `ui/`; some have one user (`groupedTabBar`: subagents; `multiSelectForm`: mcp-import) but encode none of its data | PURE | |

`platform/ui-kit/ARCHITECTURE.md` names session-limits twice, subagents twice and footer once.

## 3. `platform/pi-adapter`

The adapter is the only way to reach pi (`AGENTS.md`), so a pi capability lives here whoever uses it today; one user is expected. Nine rows: 8 PURE, 1 MIXED.

| Module | What it holds | Users (from the `Host` methods and exports) | Rating, owner | Could be made generic |
|---|---|---|---|---|
| `platform/pi-adapter/child/` | child sessions, model resolver (`child/model-resolver.ts`), skill inventory, codemode worker cap `PI_CODEMODE_MAX_WORKERS` (`child/codemode.ts:3`) | subagents (`resolveModel`, `AgentRuntime.spawn`) | PURE: pi's SDK | |
| `platform/pi-adapter/context/` | context snapshot, prompt sections (`context/context-prompt.ts:9`), usage math | context (`contextFacts`), footer, session-limits, subagents, transcript (`context()`), spending (`sessionUsage`) | PURE | |
| `platform/pi-adapter/editor/` | the shared editor, history, key capture widget `pi-editor-input` (`editor/input.ts:11`) | composer (`setEditorFrame`), command-aliases (`onEditorSubmit`, `mapCommandCompletion`), subagents (`captureEditorKeys`) | PURE | |
| `platform/pi-adapter/prompt/main-prompt.ts` | `setMainPrompt`, pi's tools, rules and docs sections | subagents only | PURE: pi's prompt | |
| `platform/pi-adapter/runtime/` | the host, the factory, global records (`runtime/global-record.ts:3`), follow-ups, kept-selection marker (`runtime/kept-selection.ts:5`), session files | every extension; `globalRecord` also prune `api/extension.ts:21` | PURE | |
| `platform/pi-adapter/tools/` | tool rows, entry and message renderers, transcript panes, previous-session block (`tools/previous-session.ts:11`) | transcript, subagents, session-limits (`showPrevious`), context | PURE | |
| `platform/pi-adapter/types/` | the `Host`, view, tool and session types | every extension | PURE | |
| `platform/pi-adapter/ui/`, except `ui/footer.ts` | create-ui, banner (`ui/banner.ts:13`), notices (`ui/notices.ts:8`), forms, overlays, thinking label, working message | update-notice (`showBanner`, `setNotice`), session-limits (`setNotice`), transcript (`setHiddenThinkingLabel`), working-indicator, most extensions with forms | PURE | |
| `platform/pi-adapter/ui/footer.ts` | the generic `setFooter` mechanism, mounted as a widget under `FOOTER_WIDGET_KEY = "pi-footer"` (`:17`) | footer `api/plugin.ts:30` calls `setFooter`; nobody reads the key | MIXED: generic mechanism, but the key is footer's namespace (`extensions/footer/api/extension.ts:6`) | Yes: rename the key to the adapter's own `pi-adapter:` prefix, as `ui/banner.ts:13` does |

`platform/pi-adapter/ARCHITECTURE.md` names subagents twice ("what subagents passes on purpose", "Only the subagents `run-agent` plugin calls it"); its four uses of transcript and two of context are the plain words.

## 4. `platform/extension-manager`

Four files, all PURE. Code and `platform/extension-manager/ARCHITECTURE.md` name no extension.

| Module | What it holds | Users | Rating |
|---|---|---|---|
| `platform/extension-manager/managed-extension.ts` | `createManagedExtension` | every `api/extension.ts` | PURE |
| `platform/extension-manager/extension-manager.ts` | plugin ordering, `requires`, disabling (`:90`, `:114`) | `managed-extension.ts`, test harnesses | PURE |
| `platform/extension-manager/bus.ts` | the in-extension plugin bus (`:5`) | `extension-manager.ts:75` | PURE |
| `platform/extension-manager/settings-errors.ts` | `reportSettingsErrors` (`:19`) | subagents `api/plugins/agent-definitions.ts:19`, style `api/plugin.ts:14` | PURE |

## 5. Channels, keys, entry types, globals and paths defined in `platform/`

Bus channels, all in `platform/shared/channels/host-channels.ts`:

| Channel | Defined | Publishers | Subscribers |
|---|---|---|---|
| `pi:busy` | `:6` | subagents `api/plugins/agent-registry.ts:19` | session-limits `core/limits.ts:528` (through `trackBusy`, `:93`); notifications `api/plugin.ts:20` (`core/notifications.ts:64`) |
| `pi:background-work` | `:8` | subagents `api/plugins/run-agent.ts:50` | transcript `api/plugin.ts:82` |
| `pi:awaiting-input` | `:12` | subagents `api/plugins/agent-setup.ts:247`; questionnaire `core/questionnaire.ts:105` | notifications `api/plugin.ts:28` (`core/notifications.ts:145`) |
| `pi:handoff-pending` | `:14` | session-limits `core/limits.ts:131` | subagents `api/plugins/run-agent.ts:93` |
| `pi:held-results` | `:16` | subagents `api/plugins/run-agent.ts:61` | session-limits `core/limits.ts:554` |
| `spending:usage` | `:10` | subagents `api/plugins/usage-report.ts:9` | spending `api/plugin.ts:27` |
| `spending:totals` | `:134` | spending `api/plugin.ts:24` | footer `api/plugin.ts:24` (`core/status.ts:11`) |
| `session-limits:limits` | `:178` | session-limits `api/plugin.ts:53` | footer `api/plugin.ts:25` (`core/status.ts:11`) |

Status key prefixes, in `platform/shared/channels/status-keys.ts`: `hint:` (`:1`), written as `hint:subagents` by subagents `api/plugins/agent-panel.ts:17`, `:61`, `:140`; `mirror:` (`:3`), written as `mirror:spending` by spending `api/plugin.ts:10`, `:23`. Footer reads both in `core/segments.ts:55`, `:59`.

Custom entry and message types:

| Type | Defined | Written by | Read or drawn by |
|---|---|---|---|
| `pi-handoff-request` | `platform/shared/handoff/handoff-document.ts:14` | session-limits `core/limits.ts:127`; subagents `api/plugins/limits.ts:34` | renderer registered by session-limits `api/plugin.ts:30` and subagents `api/plugins/run-agent.ts:162` |
| `pi-handoff-seed` | `platform/shared/handoff/handoff-document.ts:16` | session-limits `core/limits.ts:370`; subagents `core/run-agent/runner.ts:500` | session-limits `api/plugin.ts:31`; subagents `api/plugins/run-agent.ts:163` |
| `pi-adapter:previous-session` | `platform/pi-adapter/tools/previous-session.ts:11` | the adapter (`:55`) when an extension starts a new session with `showPrevious` (session-limits `core/limits.ts:384`) | the adapter (`:85`, `platform/pi-adapter/runtime/host.ts:203`) |
| `pi-adapter:banner` | `platform/pi-adapter/ui/banner.ts:13` | the adapter (`:58`) for `showBanner` (update-notice `api/plugin.ts:46`) | the adapter (`:50`) |
| `pi-adapter:kept-selection` | `platform/pi-adapter/runtime/kept-selection.ts:5` | the adapter, for `newSession` with `keepSelection` (session-limits) | the adapter (`:37`) |

Widget keys: `pi-footer` (`platform/pi-adapter/ui/footer.ts:17`, footer's namespace), `pi-notices` (`platform/pi-adapter/ui/notices.ts:8`), `pi-editor-input` (`platform/pi-adapter/editor/input.ts:11`). All three are written and read only by the adapter.

Global keys, each `Symbol.for("pinata.<name>")` through `platform/pi-adapter/runtime/global-record.ts:3`, written and read only by the adapter (paths below relative to `platform/pi-adapter/`):

- `notices` (`ui/notices.ts:14`), `thinking-label` (`ui/thinking-label.ts:12`), `banner` (`ui/banner.ts:17`), `tool-rows` (`tools/row-component.ts:9`), `message-renderers` (`tools/entry-renderers.ts:48`), `entry-renderers` (`:63`), `child-scope` (`runtime/child-scope.ts:7`), `follow-ups` (`runtime/follow-ups.ts:6`), `kept-selections`, `restored-selections` (`runtime/kept-selection.ts:13`, `:16`), `host-states` (`runtime/host.ts:154`), `editor-hooks` (`editor/editor.ts:29`).
- `pinata.codemode-workers` is set directly (`child/codemode.ts:7`).
- Prune adds its own, `pinata.prune` (`extensions/prune/api/extension.ts:21`).

On-disk paths and environment:

| Path or variable | Defined | Writers | Readers |
|---|---|---|---|
| `<tmp>/pi-handoff/<session>/main-handoff.md`, `<agent>-handoff.md` | `platform/shared/handoff/handoff-document.ts:58-61` | session-limits through `handoff-tool.ts:45`; subagents `core/run-agent/runner.ts:399` and the tool | the writers keep the text in memory; `common/session-prune` deletes (its own root, `paths.ts:13`) |
| `<stem>/agents/<id>/manifest.json`, `<agentDir>/pi-subagents/<session>/agents` | `platform/shared/agent-runs/agent-runs.ts:4-21` | subagents `core/agent-registry/registry.ts:50` | subagents `core/model/manifest.ts:9`; `common/session-prune/agent-runs.ts:28`, `:56`, `:66` (own copy) |
| `<cwd>/.pi/`, its `.gitignore` | `platform/shared/project-dir.ts:4`, `:12` | settings files; subagents worktrees (`core/run-agent/worktree.ts:29`) | settings files; subagents agent files (`core/model/paths.ts:16`) |
| `<agentDir>/<file>`, `<cwd>/.pi/<file>` settings | `platform/shared/plugin/settings-files.ts:129` | prune, style, update-notice, subagents, mcp-import | the manager and the same extensions |
| `PINATA`, `PI_CODING_AGENT_SESSION_DIR`, `PINATA_LAUNCH_ID` | `platform/shared/pinata-sandbox.ts:8-13` | `launcher/shared/pi-env.ts:26-28`, `launcher/cli/launch.ts:444` | subagents, prune, mcp-import (`api/`) |
| `PI_CODEMODE_MAX_WORKERS` | `platform/pi-adapter/child/codemode.ts:3` | the adapter | pi |

## 6. Where platform names an extension

Code, five places, all string literals: `platform/pi-adapter/ui/footer.ts:17` (`pi-footer`), `platform/shared/agent-runs/agent-runs.ts:18` (`pi-subagents`), `platform/shared/channels/host-channels.ts:10` (`spending:usage`), `:134` (`spending:totals`), `:178` (`session-limits:limits`). One identifier is named after an extension: `SpendingTotals` (`host-channels.ts:140`).

No other folder name or `pi-<name>` namespace appears in shipped platform code. Every folder name was grepped; common words such as footer, context and transcript were checked by hand and are pi's or generic.

Docs: 37 hits by `grep -o -i -w`, in `platform/shared/ARCHITECTURE.md` (22), `platform/ui-kit/ARCHITECTURE.md` (7, two of them the word context) and `platform/pi-adapter/ARCHITECTURE.md` (8, six of them plain words); none in `platform/extension-manager/ARCHITECTURE.md`.

## 7. `common/` and `launcher/`

Constraints: a `common/` unit imports only `node:*`, package dependencies and its own files (`biome.json:1132-1154`, `test/architecture.test.ts:386`), and others reach it only through its `index.ts` (`test/architecture.test.ts:396`). `launcher/` imports only `node:*`, its own files and a common unit's `index.ts` (`biome.json:1164-1191`, `test/architecture.test.ts:376`).

So neither can import an owner's knowledge from `platform/` or an extension; whatever they need they restate.

| Unit | What it restates | Owner | Pinned by |
|---|---|---|---|
| `common/session-prune/paths.ts` | `RUN_MANIFEST` (`:5`), `sessionStem` (`:7`), `runsDir` = `<stem>/agents` (`:9`), `fallbackStemsRoot` = `<agentDir>/pi-subagents` (`:11`), `runRules` with the worktree keep rule (`:15-25`) | subagents | `test/session-prune.test.ts:22-58`, against the `platform/shared` copy, not against subagents |
| `common/session-prune/paths.ts:13`, `handoff-scan.ts:29` | `handoffRoot` = `<tmp>/pi-handoff`, one folder per session id | the handoff protocol (session-limits and subagents) | `test/session-prune.test.ts:36-37` |
| `common/session-prune/sweep-scan.ts:70`, `session-header.ts` | pi's sessions folder and session header | pi (rule 1 puts it in the adapter, which `common/` may not import) | none |
| `common/session-prune/settings.ts:5-13`, `live-markers.ts:35`, `folder-markers.ts:7` | prune's namespace, settings file, `days` rule and marker folders | prune, which imports them from here (`extensions/prune/api/extension.ts:2`) | it is the source |
| `common/mcp-migrate/` | other applications' MCP configs and pi's `mcp.json`; no extension's knowledge | mcp-import and `pinata install` both call it | |
| `launcher/shared/write-back-table.ts:54`, `:85-107` | the write-back settings files and keys: `pi-subagents.json` (two never written, sixteen written), `pi-style.json`, `pi-notifications.json`, `pi-session-limits.json` (the four `Limits` keys), `pi-prune.json` (days `0, 7, 30, 60, 90, 180, 365`), `pi-update-notice.json` | the six extensions named by the files | none against the extensions' schemas. The prune days could come from `INTERVALS` in `common/session-prune/index.ts` |
| `launcher/cli/launch.ts:776` | update-notice's `changelogSeen` key | update-notice | none |
| `launcher/provision/render.ts:25`, `:33` | the `agents` folder and `pi-subagents-knowledge.md` it copies into the sandbox | subagents (`extensions/subagents/core/model/paths.ts:14`, `core/model/settings.ts:47`) | none |
| `launcher/cli/prune-sessions.ts:73` | nothing: it takes `handoffRoot` from `common/session-prune/index.ts` | | |

## 8. What the strict reading cannot do under today's rules

- A reader's `core/` or `ui/` may not import another extension (`biome.json:568`, and the same rule at `:612`, `:656`, `:706`, `:750`, `:794`). Footer uses `mainLimit` in `core/segments.ts:64`, `SpendingTotals` in `core/segments.ts:20`, and the spend helpers in `ui/render.ts:91-111`. If those move to their owners, footer's `api/` must import them and pass values down, or footer keeps a copy of the type. Publishing the computed limit (section 1, limits row) removes the `mainLimit` case.
- Subagents uses `handoffPath` in `core/model/paths.ts:12` and the run layout in `core/model/paths.ts:4`. The run layout can move into subagents' `core/` outright. The handoff protocol cannot move to session-limits, since subagents' `core/` could not import it: it is a real shared format.
- Each `index.ts` may only re-export from `./api/` (`test/architecture.test.ts:504`). A published format has to sit in, or be re-exported by, the owner's `api/`. Every extension's `index.ts` is still the one line re-exporting the default factory, so importing it loads the owner's whole `api/extension.ts` graph.
- `common/session-prune` and the launcher can never import an extension. Moving the run layout to subagents leaves `common/session-prune/paths.ts` as the only copy, pinned by nothing unless a test compares it with subagents.

## Changed since 2026-11-21

- `platform/shared/channels/status-keys.ts`: ONE EXTENSION'S (footer) became SHARED FORMAT. The code is unchanged; the reading changed: two extensions write the prefixes and they name no extension.
- `platform/ui-kit/context-limit.ts`: MIXED became SHARED FORMAT. The functions draw the shared level scale and hold no reader's data; one reader per function does not make them that reader's.
- `platform/pi-adapter/ui/footer.ts`: the `pi-footer` key was a note under a PURE adapter; it is now its own MIXED row, with the same fix.
- `platform/shared/agent-runs/agent-runs.ts`: `runRules`, `runsDir`, `sessionStem` and `fallbackStemsRoot` have no shipped reader any more; only subagents (`RUN_MANIFEST`, `sessionRunsDir`, the two types) and a test use the file.
- Users moved: `guards.ts` is no longer used by mcp-import or prune; `isStringArray` is no longer exported. `readSessionHeader` left the adapter's `index.ts`. The adapter gained `ui/banner.ts` and the `pi-adapter:banner` entry type (PURE).
- Docs: `platform/extension-manager/ARCHITECTURE.md` no longer names an extension, and the cut platform docs name extensions less (37 hits now).
- New sections: the inventory of channels, keys, entry types, globals and paths (section 5), and `common/` and `launcher/` (section 7), which show that the launcher restates six extensions' settings files and keys with no test pinning them.
