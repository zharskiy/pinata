# Host to session channels (read-only fact-finding)

All paths relative to /Volumes/Projects/pinata. Facts only.

## 1. Configuration surface

- One JSON file, read by `launcher/config/load.ts:20-31` (`loadEffectiveConfig`: `readJsonFile`, `validateConfigFile`, merge with `defaultConfig()`).
- Location: `launcher/shared/paths.ts:70-78`: `PINATA_USER_CONFIG` or `<agentDir>/pinata/config.json`; state dir `PINATA_STATE_DIR` or `<agentDir>/pinata/state`. Agent dir is `PI_CODING_AGENT_DIR` or `~/.pi/agent` (`paths.ts:39-49`).
- No project, org or system layer, no `--config` flag found. `launcher/CONFIGURATION.md:7` ("no other config file and no setting above yours"), `:44-50` (nothing in the project folder configures the sandbox). `launcher/THREAT-MODEL.md:39,153`: no administrator layer, a shared file is a starting point, not enforced.
- Merge: `launcher/config/merge.ts:12-32`, per-leaf-key replacement over defaults; arrays replace, except `EXTENDING_KEYS = {"env.allow"}`. `sources` map records default/config/default+config.
- Validation: hand-written `CONFIG_SPEC` `launcher/config/validate.ts:756-815`, unknown keys rejected; `leafKeys` `:877`. Types `launcher/config/types.ts:116-151`; defaults `launcher/config/defaults.ts:19-33`.
- Schema `launcher/schema/sandbox-config.schema.json`; `launcher/tests/config/schema.test.ts:143` asserts schema keys equal `configKeys()`; `launcher/tests/config/merge.test.ts:54`; `launcher/ARCHITECTURE.md:86`.
- Adding a key: `CONFIG_SPEC` entry, `types.ts`, `defaults.ts`, JSON schema, `CONFIGURATION.md` "All keys" table (`:52-85`), launcher docs, tests.
- Only `pinata init` writes the config (`workspaceRoot`, `vm.*`, `writeBack.enabled`) (`launcher/ARCHITECTURE.md:98`).
- Company fragment: `CONFIGURATION.md:679-695` ("Sharing one config across a team"): same file copied by hand to the user config path; user can change it. Template `launcher/examples/config.json`. No merge of a fragment exists.
- Env vars pinata reads: `CONFIGURATION.md:839-853`.

## 2. Commands run from config

- `setup` (`string[][]`, `validate.ts:811`): in the container every launch, after container up, before pi. `launcher/cli/prepare.ts:64-88` (`runCommand`, `runSetup`), called from `launcher/cli/launch.ts` (`setupContainer`) under `withPrepareLock`. Env: forwarded env + `PINATA_LAUNCH_ID`; cwd repo root; output to terminal; no stdin/pty; Ctrl-C aborts. Non-zero exit: `LauncherError("setup: <cmd> exited with code N, so pi did not start", ...)`. No timeout found. Docs `CONFIGURATION.md:279-300`; `THREAT-MODEL.md:83`; `launcher/ARCHITECTURE.md` step 9.
- Precedent for a HOST executable named in config: `credentials.rules[].secret.command` (`launcher/config/types.ts:9-12`), run by the proxy daemon, `launcher/proxy/secrets/command.ts:55-92`; `COMMAND_TIMEOUT_MS = 30_000` (`:9`); stdout is a token or JSON `{token, expiresAt}`; cached 300 s; failure gives "secret unavailable"; lazy (first use). Minimal env `launcher/proxy/child-env.ts:1-20`; runner `createProcessRunner({baseEnv: childEnv})` `launcher/proxy/daemon.ts:88`. Gap noted `THREAT-MODEL.md:150`.
- `services[].command`, `services[].ready.command`: in service containers (`launcher/container/services.ts:83-97,150,185`); ready `timeoutSeconds` default 60.
- `image.dockerfile`: root at build (`THREAT-MODEL.md:62`). Host pi `!command` values in `models.json`/`mcp.json` run on host (`THREAT-MODEL.md:63`). `vm.releaseFileCache` runs fixed host commands (`THREAT-MODEL.md:91`).
- Trust: config file is the user's, unreachable from the container (`THREAT-MODEL.md:67`); commands are config-only, never from a project file.
- Host runner: `launcher/shared/command-runner.ts:90-175` (`CommandRunner`, `run` with `timeoutMs`, SIGKILL on expiry, exit code 124; stdin ignored unless `input`).

## 3. Launch sequence and notices

- `launcher/cli/main.ts:57-71`; `launcher/cli/run.ts:8-12` (`--no-sandbox` skips `intercept`); errors `renderFailure` `run.ts:14-28`.
- `launcher/cli/launch.ts:762-788` `launch()`: `requireJobPi`; `--no-sandbox` branch; else `openContext`, `writeOnce(maxFilesNotice)`, `withSandbox(startPi)`.
- `withSandbox`: `beginLaunch`; `prepareAll` = `prepareVm`, `prepareHost` (derive, sweep, `writeNotices`, host sessions, MCP sign-in), `trustVm`, `prepareSandbox` (proxy + image parallel with `prepareFiles`; then under prepare lock `prepareContainer`, `seedContainerVolumes`, `setupContainer`); `prepareAgentFolder` under agent lock (sync, package install; failure is a warning); `startPi` = `writeNotices(forwarded.notices)` then `runPi`.
- Candidate places for a check: start of `launch()` or `prepareHost` (parallel with VM start). Latency-sensitive: VM start, image, proxy, prepare lock (other sessions wait), serial `setup`.
- Already shown before pi: stderr `pinata:` lines (build progress, setup echo, lock waits, derive/sync/package notices, forwarded-env, hostPath and skill-link notices); `--no-sandbox` prints `pinata: warning: running <pi> on the host, outside the sandbox` (`launcher/cli/host-pi.ts:66`).
- `launcher/cli/notices.ts:13-25` `writeOnce`: dedup by first 16 hex of sha256 per line in `<state>/seen.json` (64 kept), writes unseen lines to `deps.stderr`.
- `launcher/cli/launch-notices.ts:8-77`: `proxyDetail`, `hostPathNotices`, `projectSkillLinkNotices`.
- `launcher/cli/deps.ts:52-58` `writeNotices`: `pinata: <notice>` to stderr, dedup per run. These never enter the session. Pi is started by `runPi` (`launcher/container/run-pi.ts:130-161`): `sh -c ... exec pi <args>`, env = forwarded env + `PINATA_LAUNCH_ID`, TTY bridge. No in-pi rendering path for launcher notices exists today.

## 4. Host to sandbox channels

- Env: `launcher/container/spec.ts:127-143` `sandboxEnv`: proxy vars, `toolEnv`, `PI_CODING_AGENT_SESSION_DIR`, CA vars, `GIT_TERMINAL_PROMPT=0`, `PINATA=1`, `PINATA_STATUS=/opt/pinata/render/tools/status.json`, `PI_SKIP_VERSION_CHECK=1`, `PI_TELEMETRY=0`, `PI_CLIPBOARD_OSC52=1`, `config.env.set`, `PINATA_SERVICE_PORTS`. Exec env adds `env.allow` vars (`forwardedEnv` `spec.ts`, secret-shaped refused) and `PINATA_LAUNCH_ID`. Reserved names `launcher/shared/pi-env.ts:13-42`. Image sets `PI_SELF_UPDATE_COMMAND=/usr/local/bin/pinata-self-update` (stub) and stubs `pinata` (`launcher/image/Dockerfile:56-61`).
- Render dir: `launcher/provision/render.ts:24-33,214-237,293-310`; read-only bind `/opt/pinata/render`; `launcher/image/entrypoint.sh` symlinks entries into `~/.pi/agent`. Host `agents`, `prompts`, `skills`, `themes`, `extensions`, `AGENTS.md`, `SYSTEM.md`, `keybindings.json` plus derived `auth.json`, `models.json`, `mcp.json`, `tools/status.json`. Extensions in host `<agentDir>/extensions/` therefore run in the sandbox.
- Status file `launcher/provision/status.ts:7-19`: version 1, config-derived only (proxy URLs, resources, volumes, binds, setup, services); nothing per launch. Readable via `PINATA_STATUS`. Docs `CONFIGURATION.md:673-677`.
- Settings sync: `launcher/provision/sync.ts:111-125,134-141,250-300`; `merge-settings.ts:93-185`; host-only keys dropped `launcher/shared/write-back-table.ts:26-34`; host `pi-*.json` copied (`BUILT_IN_EXTENSION_FILES`). Packages pinned `launcher/provision/host-packages.ts`, installed in-container `package-install.ts` before pi starts (this is how pinata's extensions reach the sandbox).
- Write-back (container to host): `write-back-table.ts:52-105`; allowlisted settings keys (incl. `quietStartup`, `collapseChangelog`), pi-*.json keys; at launch start and end on the host; `writeBack.add` within a ceiling.
- Other mounts: workspace root rw, host session dir rw, `mounts.volumes`, `mounts.binds` (ro), tmpfs.
- Extensions' sandbox awareness: grep for `PINATA` in `extensions/`, `platform/`, `skills/` found no hits. No extension reads `PINATA`, `PINATA_STATUS` or `/opt/pinata`.

## 5. Extension home for a session notice

- Adapter API (`platform/pi-adapter/types/host-capabilities.ts`, `host-ui.ts`): `onSessionStart`, `sendHiddenMessage`, `sendMessage`, `publish/subscribe`, `registerEntryRenderer`, `appendEntry`, `registerMessageRenderer`, `setMainPrompt`, `setPromptSection`, `ui.notify`, `setStatus`, `setNotice`, `confirm`, `terminalNotify`, `setWidget`, `setFooter`, `showForm`, `openOverlay`. Runtime `session_start` handler `platform/pi-adapter/runtime/host.ts:306-330`; `onSessionStart` `host.ts:623`.
- `setNotice` board: `platform/pi-adapter/ui/notices.ts:1-125` (`NOTICE_WIDGET_KEY="pi-notices"`, keyed, sorted lines; below-editor widget when no footer; `footer.ts:34` prepends `noticeLines()` to footer block; falls back to `setStatus` without TUI). Only user today: session-limits `extensions/session-limits/core/limits.ts:225`. Closest to a persistent banner. `extensions/footer/ARCHITECTURE.md` documents the placement.
- notifications (`extensions/notifications/api/plugin.ts`): desktop `terminalNotify` after idle only; nothing at start but `notifier.start`.
- footer (`extensions/footer/api/plugin.ts:27-33`): installs the footer at session start, draws notices first.
- context (`extensions/context/api/plugin.ts`): `/context` command and snapshot renderer only.
- style (`extensions/style/api/plugin.ts:16-24`): prompt section at start, no visible output.
- Extension manager `platform/extension-manager/extension-manager.ts:112-119` notifies a warning at start for skipped plugins; prune, subagents, style use `ui.notify` at start.
- No existing "banner", "message from host" or changelog concept in extensions or platform. 15 extensions, each via `createManagedExtension`.

## 6. Constraining rules

- `AGENTS.md`: pi imports only in `platform/pi-adapter` (+ test helpers, `launcher/hostpi/*.mjs`); extensions import each other via `index.ts`; no provider/model names; files written whitelist (pi agent/session dir etc.; `.pi/` only via `writeSettingsFile`/`ensureProjectSubdir`); launcher host side writes only what `launcher/ARCHITECTURE.md#files-written` lists (`:246-282`) and may not import `platform/shared`; Conventional Commits; no hand edit of CHANGELOG/version/manifest; `npm run check` before finishing.
- `launcher/ARCHITECTURE.md:5-30`: no pi or platform/extension imports, only `node:*`, no npm deps, `index.ts` per folder, only `cli/` writes to the terminal, external processes through `CommandRunner`, expected failures are `LauncherError`.
- Folder graph asserted by `test/architecture.test.ts` (`LAUNCHER_GRAPH`, lines ~35-60): shared:[]; config:shared; workspace:shared; backend:shared; grants:shared; hostpi:config,shared; proxy:config,grants,shared; container:backend,config,shared,workspace; image:backend,config,shared; provision:backend,hostpi,shared; cli: all but bin; bin:cli. Test also checks pi-package references (`PI_PACKAGE_REFERENCE`), depth (`MAX_DEPTH = 3`), extension entries (`EXTENSION_ENTRIES`).
- `test/docs-sync.test.ts`: diff against merge-base with `origin/main` (or `DOCS_SYNC_BASE`), includes untracked files. A changed non-test, non-doc file under `extensions/<name>/` or `launcher/` requires that unit's `README.md`, `ARCHITECTURE.md`, `STRUCTURE.md` and the root `ARCHITECTURE.md`, `STRUCTURE.md` in the diff. `launcher/THREAT-MODEL.md` and `CONFIGURATION.md` count as docs for launcher.
- New launcher feature touches: code, tests, config files if config (see Q1), `launcher/{README,ARCHITECTURE,STRUCTURE}.md`, root `ARCHITECTURE.md`/`STRUCTURE.md`, "Files written" if it writes. Extension change: its three docs plus root two. `package.json` `pi.extensions` lists the 15 extension entry points (a new extension must be added there); `files` ships `launcher`, `platform`, `extensions/*`, `skills`.

## 7. `--no-sandbox`

- `launcher/cli/host-pi.ts:10,65-71`: prints warning, `sweepForHostPi`, `spawnHostJob(deps, pi, piArgs, {cwd})`. Needs host pi (`resolveJobPi` `:26-36`). Mounts nothing, no `PINATA=1`, no env injection, no render, sync or setup. `run.ts:9` skips intercept.
- Extensions on host come from `pinata install` (`pi install` of the package into host `settings.json` `packages`, `launcher/ARCHITECTURE.md`), the same settings the sandbox sync uses, so the same extensions run in both.
- An extension-internal notice (e.g. `setNotice`) works in both; any host-to-session data (env, status file, render dir) exists only in the sandbox path.

## Not found / uncertain

- No `--config` flag, org/managed layer or config fragment merge found.
- No timeout found for `setup` commands (not checked in the backend exec layer).
- No extension reads `PINATA*` env; how `platform/shared` reads env was not checked.
- Pi's own changelog and update internals, and `pinata install`/`update` internals, left to other agents.
- Exact timing of extension loading inside the sandbox relative to `session_start` was not traced.
- Line numbers marked `~` in my notes are approximate; I did not re-verify every citation after reading.
- `test/architecture.test.ts` was read only to line 80; full rule list not enumerated.
