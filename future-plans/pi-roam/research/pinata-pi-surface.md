# Pinata: every dependency on pi

Fact sheet from a read-only pass over the repo. Paths are relative to the repo root. Pi installed here: `@earendil-works/pi-coding-agent` 1.11.0. Pi docs: `node_modules/@earendil-works/pi-coding-agent/docs/` (`rpc.md`, `rpc-extension-ui.md`, `sdk.md`, `extensions.md`, `json.md`). Items marked "not verified" were not exercised by running anything.

## 0. Shape

| Fact | Where |
| --- | --- |
| Pinata is one pi package: `package.json` `pi.extensions` (15 entries) and `pi.skills`; `bin.pinata` is `launcher/bin/pinata.js` | `package.json` |
| peerDependencies: `@earendil-works/pi-ai`, `pi-coding-agent`, `pi-tui`, `typebox` | `package.json` |
| Import counts of `@earendil-works/*` in source: pi-coding-agent 70, pi-tui 31, pi-ai 8 | grep |
| Only these may import pi: `pi-extensions/platform/pi-adapter/`, `pi-extensions/test/framework/pi/`, `launcher/hostpi/*.mjs` | `AGENTS.md`, `test/import-rules.ts` |
| Extensions never import pi; they use the adapter `Host`/`HostUi` interfaces | `pi-extensions/platform/pi-adapter/index.ts` |
| Pinata itself spawns no `pi` process from extension code. Subagents are in-process SDK sessions | `child/child-runtime.ts`, `extensions/subagents/ARCHITECTURE.md` |
| All `pi` child processes are spawned by the launcher (host side) or inside the container by the launcher | section 1 |

## 1. Launcher (host side)

### 1.1 Launch path

| Step | Fact | Where |
| --- | --- | --- |
| Entry | `pinata` command, and a `pi` shim (`sh` script in `~/.local/bin/pi`) that routes into pinata. `piArgs` = argv minus `--no-sandbox` | `launcher/cli/core/launch.ts` |
| `--no-sandbox` | runs host pi directly: `runHostPi`, `spawnInteractive`, cwd = current dir | `launcher/cli/core/launch.ts`, `host-pi.ts` |
| Pipeline | preparation lock, Colima VM, derive credentials + proxy + image (parallel), create container, seed volumes, setup, agent-files sync, run pi, write back, remove container, sweep | `launcher/cli/core/launch.ts` (`startPi` near line 836) |
| Run | Docker Engine exec API in a per-launch container (container is `sleep infinity`; pi is an exec) | `launcher/container/run-pi.ts` |
| Command | `sh -c 'echo $$ > /tmp/pinata-pi.pid; cd "$1" 2>/dev/null \|\| echo ... >&2; shift; exec "$@"' sh <cwd> pi <piArgs>` | `launcher/container/run-pi.ts` (`PI_SCRIPT`, `execPi`) |
| Workdir / env | exec workdir = repo root; env = forwarded terminal vars + `config.env.set` + `PINATA_SESSION_NOTICE` + `PINATA_LAUNCH_ID` | `run-pi.ts`, `launch.ts` |
| Forwarded terminal env | `TERM`, `COLORTERM`, `TERM_PROGRAM`, `TERM_PROGRAM_VERSION`, `LC_TERMINAL`, `LC_TERMINAL_VERSION`, `COLORFGBG`, `TMUX` (unless secret-shaped) | `launch.ts` |
| stdio | exec stdin/stdout/stderr = host terminal streams | `run-pi.ts` |
| TTY | `isInteractive` = stdin AND stdout are TTY. Only then: exec with `tty`, `size{columns,rows}`, `onResize`, host stdin `setRawMode(true)`. Otherwise a plain non-tty exec with pass-through streams | `run-pi.ts` |
| Clipboard bridges | only when interactive and a host clipboard exists: `copyTee` on stdout (reads OSC 52), `pasteBridge` on stdin (Ctrl+V file/PNG paste). Host side macOS only (`pbcopy`, `osascript`) | `launcher/container/clipboard.ts`, `launcher/cli/core/clipboard.ts` |
| Signals | SIGINT/SIGTERM/SIGHUP: `kill -TERM $(cat /tmp/pinata-pi.pid)` via a quiet exec, then after 5 s grace `stopContainer(id, 0)` | `run-pi.ts` |
| Exit code | the exec's exit code | `run-pi.ts` |
| After exit | write-back of settings, container removed, sweep | `launch.ts` |

### 1.2 How pi gets into the image

| Fact | Where |
| --- | --- |
| Pinata never installs pi on the host. It locates one and pins the sandbox to the same version (`PI_VERSION` build arg) | `launcher/hostpi/locate.ts`, `launcher/image/Dockerfile` |
| Image: `node:24-bookworm-slim`, user `pi` uid 1000, `HOME=/home/pi`, agent dir `/home/pi/.pi/agent` | `launcher/image/Dockerfile` |
| Install: `npm install --global @earendil-works/pi-coding-agent@${PI_VERSION}`, or from `/opt/pinata/lock` with pnpm `--frozen-lockfile`; `pi --version` must equal `PI_VERSION` | `Dockerfile`, `launcher/image/lockfile.ts` |
| Image env: `PI_SKIP_VERSION_CHECK=1`, `PI_TELEMETRY=0`, `PI_SELF_UPDATE_COMMAND=/usr/local/bin/pinata-self-update` (stub) | `Dockerfile` |
| A stub `/usr/local/bin/pinata` in the image tells the user to run pinata on the host | `Dockerfile` |
| `PI_PACKAGE = "@earendil-works/pi-coding-agent"` | `launcher/cli/core/versions.ts` |

### 1.3 Host-installed pi: lookup and what needs it

| Lookup order | Where |
| --- | --- |
| 1 pi installed beside pinata (project install, `locatePiBeside`/`lockedPi`); 2 managed install `<agentDir>/install/{managed-install.json,current-version,releases/<v>/node_modules/@earendil-works/pi-coding-agent}` with wrapper `<agentDir>/bin/pi`; 3 `npm root --global` run from home. Manifest needs `version` and `bin.pi`; command is `[process.execPath, entry]`; location must be outside sandbox-writable roots | `launcher/hostpi/locate.ts`, `launcher/cli/core/host-pi.ts` |

| Use of host pi | How | Where |
| --- | --- | --- |
| Image version | build arg `PI_VERSION` | `launcher/image/` |
| Provider facts | separate Node process `provider-hosts.mjs` imports host pi's `@earendil-works/pi-ai/providers/*`: builtin providers, hosts, env vars, `apiKey.resolve`; cached at `<state>/provider-hosts/v2-<pi version>.json` | `launcher/hostpi/provider-hosts.mjs` |
| Secrets | proxy runs `pi auth print-api-key --provider X` and `pi auth print-bearer-token --provider X --min-expiry 5m` (TTL 240 s, env `PI_CODING_AGENT_DIR`) | `launcher/proxy/secrets/pi-auth.ts` |
| MCP sign-in | `pi mcp login <server> --timeout 300` on host | `launcher/proxy/sign-in.ts`, `launcher/cli/core/mcp-sign-in.ts` |
| Daily commands, update check | host pi run with `PI_CODING_AGENT_DIR`; update check env `PINATA_VERSION`, `PINATA_PI_VERSION` | `launcher/cli/core/daily.ts` |
| Intercepted pi commands (run on host, not in sandbox) | see 1.5 | `launcher/cli/intercept.ts`, `host-routes.ts` |

### 1.4 What crosses between host and sandbox

| Direction | What | Where |
| --- | --- | --- |
| Host files read | `<agentDir>/auth.json`, `models.json`, `mcp.json`, `settings.json` | `launcher/hostpi/files.ts` |
| Host to sandbox (derived) | `auth.json` / `models.json` / `mcp.json` rendered with placeholders plus proxy credential rules; real secrets stay on host | `launcher/hostpi/derive*.ts` |
| Host to sandbox (copied) | `prompts`, `skills`, `themes`, `extensions`, `AGENTS.md`, `SYSTEM.md`, `keybindings.json`, `~/.agents/skills`, user `agentFiles`. Mounted read-only at `/opt/pinata/render`; `entrypoint.sh` symlinks into `/home/pi/.pi/agent`, copies `auth.json` 0444 | `launcher/config/agent-files.ts` (`PI_AGENT_ENTRIES`), `launcher/provision/render.ts` |
| Never copied | sessions, `pinata`, `bin`, `tools`, `trust.json`, `mcp-auth` | `render.ts` |
| Sandbox to host (write-back) | `settings.json` keys: `defaultProvider`, `defaultModel`, `defaultThinkingLevel`, `enabledModels`, `theme`, `hideThinkingBlock`, `quietStartup`, `collapseChangelog`, `lastChangelogVersion`, `doubleEscapeAction`, `treeFilterMode`, `steeringMode`, `followUpMode`; plus `pi-<name>.json` files per user config. Three-way merge, host wins | `launcher/config/write-back-table.ts` |
| Host-only settings, never copied back | `npmCommand`, `selfUpdateCommand`, `shellPath`, `shellCommandPrefix`, `externalEditor`, `httpProxy`, `sessionDir` | `write-back-table.ts` |
| Sessions | host dir `<agentDir>/sessions/<slug>` (slug = pi's `--path-with-dashes--` formula) is bind-mounted; `PI_CODING_AGENT_SESSION_DIR` points at it; writes retry ENOENT/EMFILE (virtiofs) | `launcher/workspace/pi-session-dir.ts`, `launcher/container/spec.ts` |
| Packages | in-container `timeout -k 10 60 pi list` (parsed by `parsePiList`), then `timeout -k 10 600 pi --help` to trigger pi's startup install of missing packages; npm/git sources pinned to host versions | `launcher/provision/package-install.ts` |
| Users may not set | `PI_CODING_AGENT_SESSION_DIR`, `PI_CODING_AGENT_DIR` via `env.set` | `launcher/shared/pi-env.ts` |

### 1.5 Pi commands the launcher intercepts (run with host pi, `PI_CODING_AGENT_DIR=<host agent dir>`)

| Invocation | Behaviour | Where |
| --- | --- | --- |
| `--version`, `-v` alone | prints host pi version | `launcher/cli/intercept.ts` |
| `--help`, `-h` alone; `--list-models [search]` | host pi in an empty temp dir with `--no-extensions --no-skills --no-prompt-templates --no-themes --offline` appended | `host-routes.ts` |
| `--export <file> [out]` | host pi in cwd | `host-routes.ts` |
| `auth ...`, `config` (not `-l`), subcommand `--help` for install/remove/uninstall/update/list/config/mcp | host pi in an empty dir | `host-routes.ts` |
| `install\|remove\|uninstall <source>` | host; local paths resolved and checked; some remote installs refused (`hostInstallRefusal`) | `host-routes.ts` |
| `mcp add\|remove` (cwd), `mcp login\|logout` (empty dir) | host | `host-routes.ts` |
| `update [target]` | host; self-update detected (`pi`/`self`/`--self`/no args); prints that the sandbox follows at next launch | `host-routes.ts` |
| `pi list`, `mcp list`, `config -l`, `install -l`, and everything else | stay in the sandbox | `host-routes.ts` |

### 1.6 Pi flags, subcommands and env vars the launcher touches

| Kind | Items |
| --- | --- |
| Flags | `--version`, `-v`, `--help`, `-h`, `--list-models`, `--export`, `--no-extensions`, `--no-skills`, `--no-prompt-templates`, `--no-themes`, `--offline`, `--local`/`-l`, `--extension`, `--extensions`, `--models`, `--self`, `--provider`, `--min-expiry`, `--timeout`. Pinata's own: `--no-sandbox` |
| Subcommands | `install`, `remove`, `uninstall`, `update`, `list`, `config`, `mcp {add,remove,login,logout,list}`, `auth {check,print-api-key,print-bearer-token}` |
| Env set by pinata | `PI_CODING_AGENT_DIR` (host jobs), `PI_CODING_AGENT_SESSION_DIR`, `PI_SKIP_VERSION_CHECK=1`, `PI_TELEMETRY=0`, `PI_CLIPBOARD_OSC52=1`, `PI_SELF_UPDATE_COMMAND` (image) |
| Env read | `PI_OFFLINE` in {1,true,yes}, or `--offline` flag (`isPiOffline`) |
| Env set by the adapter (in-process) | `PI_CODEMODE_MAX_WORKERS` = agents + 2 (`pi-extensions/platform/pi-adapter/child/codemode.ts`) |
| Env for extensions via user config | `PI_UPDATE_NOTICE_JSON` mapped from `PINATA_SESSION_NOTICE` by `config.env.set` (`examples/company/config.fragment.json`) |

### 1.7 Sandbox environment (not pi, but pi runs inside it)

| Fact | Where |
| --- | --- |
| Proxy: `HTTPS_PROXY`/`HTTP_PROXY`/`ALL_PROXY`/`NO_PROXY` (+lowercase), `NODE_USE_ENV_PROXY=1`; CA vars `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `CURL_CA_BUNDLE`, `REQUESTS_CA_BUNDLE`, `PIP_CERT`, `CARGO_HTTP_CAINFO`, `GIT_SSL_CAINFO`; `GIT_TERMINAL_PROMPT=0`; `TZ` | `launcher/container/spec.ts` (`sandboxEnv`) |
| `PINATA=1`, `PINATA_STATUS`, `PINATA_AWAIT_HANDOVER`, `PINATA_SERVICE_PORTS`, `PINATA_SERVICES_HOST` | `spec.ts`, `launcher/sandbox-contract/contract.ts` |
| Egress goes through a host proxy via a relay; credentials stay on host, pi sees placeholders | `launcher/ARCHITECTURE.md` |

### 1.8 Terminal assumptions in the launcher

| Fact | Where |
| --- | --- |
| `HostTerminal`: stdin/stdout `isTTY`, `setRawMode`, `columns`/`rows`, `onResize` | `launcher/container/run-pi.ts` |
| With non-TTY stdio the exec is non-tty and no bridges exist, so `pinata -p ...` style pass-through is structurally possible (not verified by running) | `run-pi.ts` |
| Clipboard integration and Ctrl+V paste are macOS-only host code | `launcher/cli/core/clipboard.ts` |
| Pinata's own prompts and forms are terminal widgets | `launcher/cli/prompt/`, `launcher/shared/terminal-text.ts` |
| The container ships `ncurses-term`; `TERM` and colour vars are forwarded | `Dockerfile`, `launch.ts` |

## 2. Adapter surface (`pi-extensions/platform/pi-adapter/`, about 6400 lines)

Legend. H = headless-capable: works in print/json/rpc or an in-process SDK session. T = needs `ctx.mode === "tui"` (pi-tui or a real terminal). R = works in rpc only through pi's extension-UI sub-protocol (dialogs and fire-and-forget); no-op in print/json. Source of the rpc limits: `docs/rpc-extension-ui.md` lines 12-25.

Mode facts: `ctx.mode` is `tui|rpc|print|json`; `ctx.hasUI` is true in tui and rpc, false in print and json (`docs/extensions.md` 1171-1177). In rpc, `custom()` returns undefined; `setFooter`, `setWidget` is supported (fire-and-forget) but `setWorkingMessage/Visible`, `setHiddenThinkingLabel`, `addAutocompleteProvider`, `setEditorComponent`, `setHeader` are no-ops; `getEditorText` returns `""`; themes unavailable.

### 2.1 Lifecycle and events

| Surface | Use | Class |
| --- | --- | --- |
| `createPiExtension(boot, {...})` returns an `ExtensionFactory`; returns early inside child scope (`insideChildSession`, AsyncLocalStorage) | `runtime/extension.ts` | H |
| `pi.on`: `session_start`, `session_shutdown`, `before_agent_start`, `agent_start`, `turn_start`, `turn_end`, `message_start/update/end`, `tool_execution_start/end`, `agent_end`, `agent_settled`, `input`, `session_compact`, `model_select`, `thinking_level_select` | `runtime/host.ts` | H |
| `ui_prompt_start` / `ui_prompt_end` (dialog open/close) | `runtime/host.ts`, used by notifications | H in rpc (dialogs exist there); not verified |
| `input` event `source` interactive\|rpc\|extension | `runtime/host.ts` | H |
| `pi.events.emit/on` (cross-extension bus used for `pi:busy`, `pi:usage`, `pi:session-cost`, `pi:context-budget`, `pi:awaiting-input`) | `runtime/host.ts` | H |
| `SessionInfo.mode` carries `ctx.mode`; `reason` startup/new/resume/fork/reload | `runtime/host.ts` | H |
| Known pi quirk recorded: `session_start` fires twice in rpc mode for fork/clone/new-with-parent | `pi-adapter/ARCHITECTURE.md`, `extensions/spending/ARCHITECTURE.md` | n/a |

### 2.2 Tools

| Surface | Use | Class |
| --- | --- | --- |
| `pi.registerTool` through `toPiTool`: name, label, description, promptSnippet, promptGuidelines, `Type.Unsafe` parameters, `executionMode`, `exposure: "model-only"`, `renderShell: "self"`, `execute(id, params, signal, onUpdate, ctx)`, `terminate: true` result | `tools/tool-bridge.ts` | H for execute; `renderCall`/`renderResult` are T |
| `pi.getActiveTools()`, `pi.getAllTools()` (`sourceInfo.path`, aliases) | `runtime/extension.ts`, `context/*` | H |
| `pi.registerToolRenderer((name,next)=>...)` for state rows | `tools/*` (transcript) | T |
| Tool source classification (`builtin:mcp`, `piShippedSource`, `FILE_SEARCH_TOOLS`) | `tools/tool-source.ts` | H |

### 2.3 Slash commands

| Surface | Use | Class |
| --- | --- | --- |
| `pi.registerCommand` | `runtime/host.ts` | H (rpc can run commands; print runs them without a model, drops notices) |
| `pi.getCommands()` | `runtime/extension.ts` | H |
| Command argument completion | via `addAutocompleteProvider` | T (no-op in rpc) |
| Built-in command aliasing (`onEditorSubmit`, `mapCommandCompletion`, `submitEditor`) | `editor/input.ts` | T |

### 2.4 UI

| Surface | Use | Class |
| --- | --- | --- |
| `ctx.ui.notify`, `setStatus` | passthrough in any mode | R |
| `setNotice` | belowEditor widget `pi-notices`; falls back to `setStatus` outside tui | T with R fallback (`ui/notices.ts`) |
| `confirm` | false when `!ctx.hasUI`, else `ctx.ui.confirm` | R |
| Footer: `ctx.ui.setFooter` with an empty component to read `footerData` (branch, extension statuses); real footer is a belowEditor widget | `ui/footer.ts` | T |
| Widgets: `setWidget` with aboveEditor/belowEditor | `ui/create-ui.ts` | T (rpc emits a widget request for string-array widgets; component widgets not verified) |
| Overlays: `ctx.ui.custom` with overlay options, `ScrollView`, mouse click/wheel, `tui.terminal.rows` | `ui/create-ui.ts`, `ui/custom-view.ts` | T |
| Inline forms: `ctx.ui.custom`, `tui.hasOverlay`, waits for overlays to clear | `ui/form.ts` | T (returns undefined outside tui) |
| Text input: pi-tui `Editor` instances | `ui/text-input.ts` | T |
| Terminal notifications: OSC 9 / OSC 777 (rxvt) / BEL written to `lastTui.terminal.write` or `process.stdout` | `ui/create-ui.ts` | T |
| Banner: `pi.registerEntryRenderer` with `DynamicBorder`, `Markdown`, `Text`, `Container`, `Spacer` | `ui/banner.ts` | T |
| Key handling: pi-tui `matchesKey`, `parseKey`, `decodePrintableKey`, `Key`; keybinding ids `app.tools.expand`, `app.interrupt`, `tui.editor.*`, `tui.input.submit`; `onTerminalInput`, `getKeybindings()` | `ui/key-events.ts`, `editor/input.ts` | T |
| `keyText(id)` for hint text | `ui/create-ui.ts` | T (needs keybinding manager) |
| Working row: `setWorkingMessage`, `setWorkingVisible`; `setHiddenThinkingLabel` | `ui/working-message.ts`, `ui/thinking-label.ts` | T (no-op in rpc) |
| Editor: `HostEditor extends CustomEditor` (`embedWorkingStatus`), `setEditorComponent`/`getEditorComponent`, frame/borders, key capture, empty-left/down/escape hooks, global input history | `editor/editor.ts` | T |
| Editor capture of the TUI instance via a throwaway `setWidget` | `editor/input.ts` (`captureTui`) | T |
| `getEditorText`/`setEditorText` passthrough | `ui/*` | R (`getEditorText` returns `""` in rpc) |
| Themes: `ctx.ui.theme.fg`, `Theme` `fg`/`bold`, `fitLines`, `style()` | `ui/theme-bridge.ts` | T |
| Clipboard: pi `copyToClipboard` | `ui/*` | T (writes OSC 52 / system clipboard; not verified in rpc) |

### 2.5 Message and entry rendering

| Surface | Use | Class |
| --- | --- | --- |
| `pi.registerMessageRenderer`, `pi.registerEntryRenderer` | `tools/entry-renderers.ts`, banner, context snapshot, session-limits | T for drawing; the entries themselves are H session data |
| Transcript pane component (`Container.prototype.handleMouse`) | `tools/transcript.ts` | T |
| Previous-session block, OSC 133 strip on `UserMessageComponent` | `tools/previous-session.ts` | T |
| Custom messages: `pi.sendMessage` (deliverAs followUp/nextTurn, triggerTurn), `pi.sendUserMessage`, `piCustom` | `runtime/host.ts`, `runtime/message-text.ts` | H |

### 2.6 Session and entries

| Surface | Use | Class |
| --- | --- | --- |
| `ctx.newSession({parentSession, setup, withSession})` | handoff in session-limits and subagents | H (rpc supports new session; behaviour with `fill` not verified) |
| `ctx.sessionManager.{getSessionId,getSessionFile,getHeader,getEntries,getLeafId,getSessionName}` | `runtime/host.ts` | H |
| `pi.appendEntry`, `pi.appendUsage` (custom entries and usage entries, kind `<namespace>:<kind>`) | `runtime/session-write.ts` | H |
| Direct reads of session JSONL: `parseSessionEntries`, `migrateSessionEntries`, `buildContextEntries`, `sessionEntryToContextMessages`; header 64 KiB | `runtime/session-file.ts` | H |
| Monkey-patch of private `SessionManager._persist` to retry ENOENT/EMFILE for 2 s (blocking) | `runtime/session-write.ts` | H (relies on pi internals) |
| `ctx.isIdle`, `ctx.hasPendingMessages`, `ctx.getContextUsage`, `ctx.cwd`, `ctx.isProjectTrusted` | `runtime/host.ts` | H |
| Marker entry so `model_select`/`thinking_level_select` after `/new` are not saved | `runtime/kept-selection.ts` | H |
| `pi.on("session_before_compact")` cancel (child only), `before_provider_request` payload record (child only) | `child/child-extension.ts` | H |

### 2.7 Model registry, usage, cost, settings

| Surface | Use | Class |
| --- | --- | --- |
| `ctx.model`, `ctx.scopedModels`, `pi.setModel`, `pi.setThinkingLevel`/`getThinkingLevel` | `runtime/kept-selection.ts`, `runtime/host.ts` | H |
| `ctx.modelRegistry.{isUsingOAuth,getProvider,getAll,hasConfiguredAuth}`; `getSupportedThinkingLevels` (pi-ai); `resolveModel` | `child/model-catalog.ts` | H |
| `SettingsManager.create(cwd, getAgentDir(), {projectTrusted})`: `setDefaultModelAndProvider`, `setDefaultThinkingLevel`, `setEnabledModels`, `getEnabledModels`, `flush`, `drainErrors`. Writes `<agentDir>/settings.json` | `runtime/default-model.ts` | H |
| `SettingsManager.fromStorage` read-only (skills), `pi.getSettings()` | `child/skills.ts`, `runtime/extension.ts`, `context/*` | H |
| Usage math over entries (`usageByKind`, `sumUsage`); cost from pi's usage figures | `context/*`, `UsageTotals` helpers | H |

### 2.8 System prompt

| Surface | Use | Class |
| --- | --- | --- |
| `before_agent_start` mutates `event.systemPromptOptions` (sections, `customPrompt`) | `prompt/main-prompt.ts` (`replaceMainPrompt`, `setMainPrompt`, `setPromptSection`) | H |
| `getReadmePath/getDocsPath/getExamplesPath` | `prompt/main-prompt.ts` | H |
| `ctx.getSystemPrompt()` and regex over `<name>...</name>` sections for `/context` | `context/*` | H |
| At most one extension may use `setMainPrompt` | `prompt/main-prompt.ts` | n/a |

### 2.9 MCP, codemode, tool search

| Surface | Use | Class |
| --- | --- | --- |
| `createMcpExtension`, `createCodemodeExtension`, `createToolSearchExtension` as inline factories in child sessions | `child/child-runtime.ts` | H |
| `MCP_SOURCE_PATH` (`builtin:mcp`), `MCP_PREFIX` for tool provenance | `tools/tool-source.ts` | H |
| `PI_CODEMODE_MAX_WORKERS` set in-process | `child/codemode.ts` | H |

### 2.10 Spawning child agents (in-process SDK, not subprocess)

| Surface | Use | Class |
| --- | --- | --- |
| `createAgentSession({cwd, agentDir, modelRuntime, model, thinkingLevel, resourceLoader, settingsManager, sessionManager, tools, customTools})` | `child/child-runtime.ts` | H (pi SDK) |
| `SettingsManager.inMemory(childSettings)` (compaction off, `cacheWarming: "off"`), `DefaultResourceLoader` (`noSkills`, `additionalSkillPaths`, `appendSystemPromptOverride`, `skillsOverride`, `extensionsOverride`, `extensionFactories`), `SessionManager.create(cwd, sessionDir, {parentSession})`, `ModelRuntime.create()` shared and disposed at shutdown | `child/child-runtime.ts` | H |
| `session.bindExtensions({mode:"print"})`, `subscribe`, `prompt`, `sendCustomMessage`, `steer`, `followUp`, `clearQueue`, `abort`, `dispose`, `extensionRunner.emit({type:"session_shutdown"})` | `child/child-runtime.ts` | H |
| Skills: `loadSkills`, `DefaultPackageManager`, `CONFIG_DIR_NAME` | `child/skills.ts` | H |

### 2.11 Other

| Surface | Use | Class |
| --- | --- | --- |
| `getAgentDir()` | `runtime/extension.ts` | H |
| `parseFrontmatter` (pi's) | `text/frontmatter.ts` | H |
| `formatReadLineRange` re-exported from pi | `index.ts` | H |
| `globalThis` records for state shared across extension instances (pi builds a new instance per session in one process) | `runtime/global-record.ts` | H |
| `piShippedSource`, `isBuiltinTool` | `tools/tool-source.ts` | H |

### 2.12 Counts

| Group | Number of rows above (not API calls) |
| --- | --- |
| Headless-capable (H) | 33 |
| TUI-dependent (T, or T with R fallback) | 19 |
| Works in rpc through the extension-UI sub-protocol (R) | 5 (`notify`, `setStatus`, `confirm`, editor text passthrough, `setWidget` strings) |

## 3. Per extension

Mode column: where the extension acts. "tui only" means it does nothing in print/json/rpc. Spawns pi subprocess: none of the 15 spawns one.

| Extension | What the user gets | Adapter surfaces | TUI-only value | Files |
| --- | --- | --- | --- | --- |
| command-aliases | `/continue`, `/clear`, `/exit` as second names for built-ins | `registerCommand`, `onSessionStart`, `onEditorSubmit`, `mapCommandCompletion`, `submitEditor`, `notify` | Yes; hooks are no-ops outside tui | `pi-command-aliases.json` if settings (user/project) |
| composer | input box between two rules with a `›` gutter | `setEditorFrame` (custom editor subclass, `embedWorkingStatus`) | Yes | settings only |
| context | `/context`: window usage by category, cache hit rate | `registerCommand`, `registerEntryRenderer`, `appendEntry`, `contextFacts`, `mainRequestUsage`, `keyText`, `notify` | Entry rendering is tui; outside tui prints a one-line summary via `notify` (`context/api/plugin.ts:55`) | custom entry `pi-context:snapshot` |
| footer | three-line status block under the editor (folder, branch, model, thinking, context, cache, cost, hints) | `setFooter`, belowEditor widget, `onSessionStart`, `onIdle`, `keyText`, channels `pi:session-cost`, `pi:context-budget` | Yes | settings only |
| model-default | last picked model and thinking level become pi defaults | `onModelSelect`, `onThinkingSelect`, `setThinkingLevel`, `saveDefaultModel`, `saveDefaultThinkingLevel`, `notify` | No; model switching events exist in any interactive mode | writes `<agentDir>/settings.json` via pi `SettingsManager` |
| notifications | OSC 9/777 terminal notification when pi waits | `terminalNotify`, `onKeyPress`, `onIdle`, `onDialog`, `onAgentStart`, `subscribe` (`pi:busy`, `pi:awaiting-input`) | Yes; active only in tui (`notifications/core/notifications.ts:93`) | `pi-notifications.json` |
| prune | removes old sessions and extension data; `/prune`, `/prune sweep` | `registerCommand`, `showForm`, `setWidget`, `confirm`, `notify`, `onSessionStart`; reads `PI_CODING_AGENT_SESSION_DIR` | `/prune sweep` works in print/json (writes to stderr; `pi --no-session -p "/prune sweep"`); the picker is tui (`prune/api/prune-command.ts:67,197`) | deletes session files, agent runs, handoff folders; reads `pi-prune.json` |
| questionnaire | `questionnaire` tool: batched multiple-choice form | `registerTool`, `showForm`, `session().mode`, channel `pi:awaiting-input` | Yes; outside tui returns an error result (`questionnaire/api/plugin.ts:15`) | none |
| session-limits | hands the main session over to a new one before context fills | `registerTool` (`handoff`), `registerMessageRenderer`, `registerEntryRenderer`, `onSessionStart`, `onInput`, `newSession`, `sendMessage`, channels | Core logic is mode-agnostic (CONVERSATIONAL = tui or rpc, `core/conversation-host.ts`, `core/limits.ts:555`); rendering and notice are tui | handoff docs under OS tmp `pi-handoff/<session id>/main-handoff.md`; custom entries |
| spending | session cost including agents, kept across resume/fork/handoff | `onTurnEnd`, `onSessionShutdown`, `onIdle`, `onCompact`, `appendUsage`, `setStatus`, channel `pi:usage` | No; entries are session data; display is via footer or `setStatus` | usage entries `pi-spending:<source>`, offset entries; legacy `pi-spending:usage` reader (delete after 2027-01-05) |
| style | `/style` picks an output style as a system prompt section | `registerCommand`, `setPromptSection`, `notify` | No | `pi-style.json` (user; trusted project wins), prompts in extension folder |
| subagents | background agents: `run_agent` tool, `/agents` panel, agent files | tools, commands, overlays, forms, editor key hooks, main prompt, hidden messages, SDK spawn, status, confirm | Panel and overlays are tui (`agent-panel.ts:126`, `agent-view.ts:147,174`, `agent-setup.ts:68`); the tool, spawning and wake loop are mode-agnostic | agent runs under `<session stem>/agents/` or `<agentDir>/pi-agent-runs/<id>/`, `<cwd>/.pi/pi-subagents.json` (on command), handoff docs |
| transcript | tool calls as state rows, expand with ctrl+o | `registerToolRows`, `registerEntryRenderer`, `setHiddenThinkingLabel`, `keyText`, `appendEntry`, `onAssistantStart/End`, `onAgentStart`, `onIdle` | Yes (`transcript/api/plugin.ts:37`) | custom entries |
| update-notice | company "Update Required" block and changelog at session start | `showBanner`, `setNotice`, `onSessionStart`, `notify` | Yes; returns outside tui (`update-notice/api/plugin.ts:26`) | `pi-update-notice.json` (`changelogSeen`); reads env `PI_UPDATE_NOTICE_JSON` |
| working-indicator | rotating verb and elapsed time beside the spinner | `setWorkingMessage`, `setWorkingVisible`, `onPhase`, `onAgentStart`, `keyText`, `style` | Yes (`working-indicator/api/plugin.ts:75`) | settings only |

Tally of tui-only value: command-aliases, composer, footer, notifications, questionnaire, transcript, update-notice, working-indicator (8). Partly tui: context, prune, session-limits, subagents (4). Mode-agnostic core: model-default, spending, style (3). The `style/api/plugin.ts:49` mode check is a notify-or-skip guard; not read in detail.

Extension manager: `pi-extensions/platform/extension-manager` boots plugins per extension; `pi-extensions/platform/shared` holds `writeSettingsFile`, `sessionCacheHit`, handoff template; `pi-extensions/platform/ui-kit` holds drawing helpers (`handoffNotice`).

## 4. Files and directories

| Location | Who | What | Where documented |
| --- | --- | --- | --- |
| `<agentDir>/pi-<extension>.json` | extensions | per-extension user settings (read/write through `writeSettingsFile`) | `ARCHITECTURE.md` Files written |
| `<cwd>/.pi/pi-<extension>.json` | extensions | project settings; read only if the project is trusted (`ctx.isProjectTrusted`); written only via `writeSettingsFile` | same |
| `<cwd>/.pi/.gitignore` (`*`) | subagents path | created only when a write creates `.pi/` | same |
| `<agentDir>/settings.json` | model-default (through pi `SettingsManager`) | `defaultProvider`, `defaultModel`, `enabledModels`, `defaultThinkingLevel` | `runtime/default-model.ts` |
| Pi session dir (`<agentDir>/sessions/<slug>/` or `PI_CODING_AGENT_SESSION_DIR`) | pi; extensions append custom/usage entries; prune deletes | session JSONL | `ARCHITECTURE.md`, `prune/core/sweep/ARCHITECTURE.md` |
| `<session stem>/agents/` or `<agentDir>/pi-agent-runs/<id>/` | subagents | agent run records | `extensions/subagents/ARCHITECTURE.md` |
| `<tmpdir>/pi-handoff/<session id>/{main,<agent id>}-handoff.md` | session-limits, subagents | handoff documents | `ARCHITECTURE.md` |
| Host `<agentDir>/pinata/{config.json,state/...}` | launcher | pinata config, state, caches (`provider-hosts/v2-<ver>.json`) | `launcher/ARCHITECTURE.md` Files written |
| Host `<agentDir>/sessions/<slug>/` | launcher bind mount | session share | `launcher/workspace/pi-session-dir.ts` |
| `~/.local/bin/pi`, `~/.local/bin/pinata` | launcher | shell shim scripts | `launcher/ARCHITECTURE.md` |
| `~/.zshrc`, `~/.bashrc`, `~/.bash_profile` | launcher | marked rc blocks (PATH) | same |
| `~/.colima/pinata`, git config block, Docker objects `pinata-*` | launcher | VM and engine objects | same |
| Container `/home/pi/.pi/agent` | entrypoint | symlinks into `/opt/pinata/render`, copied `auth.json` 0444, `~/.m2/settings.xml`, `~/.gitconfig` | `launcher/container/entrypoint.sh` |
| In-memory only | extensions | registries, ledgers, limit phases | `ARCHITECTURE.md` |

## 5. Tests

| Layer | How pi is faked or driven | Where |
| --- | --- | --- |
| Pi-free unit tests | `FakeHost`, `fake-agent-runtime`, `fake-form`, key-press builders, fake themes; no pi session | `pi-extensions/test/framework/*.ts` |
| Adapter-close unit tests | real pi in process: `startPiSession` builds `ModelRuntime`, `fauxProvider` (pi-ai) with provider `fake`, `SettingsManager`, `DefaultResourceLoader` with `noExtensions` plus the factory under test, `createAgentSession`, `SessionManager.inMemory`, then `session.bindExtensions({mode:"print"})`; `PI_CODING_AGENT_DIR` stubbed | `pi-extensions/test/framework/pi/offline-session.ts` |
| Runtime with sessions | `startPiRuntime` via `createAgentSessionServices`, `createAgentSessionFromServices` and `CreateAgentSessionRuntimeFactory`, optional UI overrides | `pi/offline-session.ts` |
| Render tests | real pi components for rows and entries (`createReadToolDefinition` etc., `UserMessageComponent`, `getMarkdownTheme`), offline themes | `pi/tool-row-rendering.ts`, `pi/entry-rendering.ts`, `pi/render-theme.ts`, `pi/overlay-api.ts` |
| Source parsing | calls private `DefaultPackageManager.prototype.parseSource` via `Reflect.get` | `pi/pi-package-source.ts` |
| Conformance | offline pins of pi behaviour the adapter relies on | `pi-extensions/platform/pi-adapter/tests/conformance.test.ts` |
| Live | real model via `PI_LIVE_MODEL`; `createAgentSession` with `bindExtensions({mode:"print"})`, optional MCP, codemode, tool-search; temp agent dir with linked `auth.json` | `pi/live/pi-session.ts`, `pi/live/live-extension.ts`, `pi-adapter/tests/live/wake.live.test.ts` |
| Evals | prompt quality with real agents | `pi-extensions/test/evals/` |
| Launcher live | real Colima, `PINATA_LIVE=1` | `launcher/tests/live/` |
| Launcher unit | no pi; fake runner and fake Docker backend | `launcher/tests/` |
| Docs and layering | `test/architecture.test.ts`, `test/import-rules.ts`, `test/docs.test.ts`, `test/deprecations.test.ts` | `test/` |

No test or code path drives pi in rpc, json or tui mode. Every in-repo pi session is bound with `mode: "print"`; the TUI classes are tested by rendering components offline (not verified for rpc).

## 6. Other assumptions that pi is the interactive terminal CLI

| Assumption | Where |
| --- | --- |
| `pi` on `PATH`: shim `~/.local/bin/pi`; in the sandbox pi is on `PATH` via npm global or `/opt/pinata/lock/node_modules/.bin` | `launcher/`, `Dockerfile` |
| Pinata is delivered as a pi package: `pi install npm:@zharskiy/pinata` (host), host `settings.json` `packages`; in the sandbox missing packages are installed by pi at startup (`pi --help`) | `launcher/provision/package-install.ts`, `examples/company/{install.sh,settings.fragment.json}` |
| Company rollout merges `settings.fragment.json` into `<agentDir>/settings.json` with `lib/merge-config.mjs`; `uninstall.sh` reverses | `examples/company/` |
| stdout is a terminal: OSC 9/777/BEL notifications written to stdout or the TUI terminal; OSC 133 strip; OSC 52 clipboard (`PI_CLIPBOARD_OSC52=1`) | `ui/create-ui.ts`, `launcher/container/clipboard.ts` |
| Terminal size: `tui.terminal.rows`, width-fit footer, frame `minWidth`, `onResize` forwarded by launcher | `ui/create-ui.ts`, `extensions/footer/ui/layout.ts`, `run-pi.ts` |
| Key input: pi-tui key parsing, Cyrillic-layout key handling, mouse click/wheel, editor submit interception | `ui/key-events.ts`, `editor/input.ts`, `test/framework/pi/typed-keys.ts` |
| Keybinding ids from pi (`app.*`, `tui.*`) and `keybindings.json` copied to the sandbox | `ui/key-events.ts`, `launcher/config/agent-files.ts` |
| Pi's own startup update notice and changelog are replaced or fed (`lastChangelogVersion` written; `PI_SKIP_VERSION_CHECK=1`) | `launcher/provision`, `Dockerfile` |
| `/new`, `/resume`, `/fork`, `/reload`, `/compact`, `/tree` are treated as user commands whose pi behaviour (teardown, `session_shutdown`, `agent_settled`) the extensions depend on | extension ARCHITECTURE.md files |
| Pi reads `systemPromptOptions.sections` at `before_agent_start`; below-editor widgets keep first-set order and are cleared before every `session_start` | `extensions/style/ARCHITECTURE.md`, `extensions/footer/ARCHITECTURE.md` |
| Dependence on pi internals: private `SessionManager._persist`, private `DefaultPackageManager.parseSource`, pi `Container.prototype.handleMouse`, `CustomEditor` subclassing, `renderTopBorder`/`renderBottomBorder` overrides | `runtime/session-write.ts`, `pi/pi-package-source.ts`, `tools/transcript.ts`, `editor/editor.ts` |
| Pi loads no extensions in agent sessions it spawns itself; main pi processes only run the sweep | `extensions/prune/ARCHITECTURE.md` |
