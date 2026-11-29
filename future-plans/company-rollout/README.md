# Company rollout: pinned versions, update notices and a team changelog

> Status: researched, revised after review. Date: 2026-11-28. Branch: `feat/pinata-skill` at `ef894f65`, pinata 1.2.1, pi 1.7.0. A design to decide from, with draft example scripts in [example/](example/README.md). Findings come from reading pinata's code and pi 1.7.0's `dist/`. The example scripts are drafts: they pass `bash -n` and `node --check` (`shellcheck` is not installed here). Only `lib/merge-config.mjs` (on temp files, with this checkout's `pinata config` as the validator) and `check-update.mjs` (against a local temp remote) were run (revised 2026-11-29: no check cache, config drift).

## Summary

Recommended, in five steps that each ship alone:

1. **Today, with no pinata change:** a company keeps one internal git repo, cloned outside the workspace root, with a version manifest and an idempotent `install.sh`. The script installs exact versions of pinata and pi with npm, removes pi's managed install (which would otherwise win over the npm pi), merges the company's keys into pinata's config and its defaults into pi's settings, and runs `pinata install`. `update.sh` fast-forwards the clone and runs `install.sh` again. The example in [example/](example/README.md) is this repo.
2. **Adapter:** a `showBanner` primitive that draws a block like pi's own "Update Available", as a custom session entry, plus the start reason on `SessionInfo`.
3. **`update.check`:** a config-only argv that pinata runs on the host at every interactive launch, right before the session starts and alongside sandbox preparation, with a timeout and failing open. It refuses the argv when it lies where a sandbox can write, and keeps no cache of the result. It reads a versioned JSON envelope (`current`, `available`, `required`) and hands the result to the session in one launcher-set environment variable bound to the launch. A new small extension, `update-notice`, draws it: a warning block on an interactive `startup`, and for `required` also a persistent one-line notice.
4. **`update.changelog`:** a markdown file on the host. Pinata keeps no changelog state: each interactive launch hands over the newest entries that fit, and the extension keeps the last-seen version in its own `pi-update-notice.json`, which write-back carries to the host. It shows the newer entries under a title that cannot be confused with pi's "What's New".
5. **`update.command`:** when set, `pinata update` runs it interactively instead of `npm install -g …@latest`, read leniently so it works with an otherwise broken config.

"Required" warns and does not block. Whether it should block is the owner's question (section 7).

## 1. The owner's request

A company rolls pinata out to its developers and wants:

- Every machine on the same pinata and pi, chosen by the company, not `@latest`.
- One command to install, the same command to update, and an uninstall.
- Inside the session, a notice when the company has moved to a newer version, and a stronger one when the version is required.
- The company's own changelog shown once after an update, the way pi shows "What's New".
- `pinata update` to do the company's update rather than npm's latest.

Research is in [research/](research/): [consumer-side-today.md](research/consumer-side-today.md), [launcher-lifecycle.md](research/launcher-lifecycle.md), [host-to-session-channels.md](research/host-to-session-channels.md), [session-notice-feasibility.md](research/session-notice-feasibility.md), [pi-update-and-changelog.md](research/pi-update-and-changelog.md), [sandbox-changelog-and-packages.md](research/sandbox-changelog-and-packages.md) and [industry.md](research/industry.md).

## 2. Findings

### What exists today

- `pinata update` takes no arguments and always installs `@latest`: `runQuietly(["npm","install","-g","--legacy-peer-deps","@zharskiy/pinata@latest"])`, then the new copy's `pinata install --yes` (`launcher/cli/pinata/update.ts:21-30`). It loads no config. The documented way to another version is the npm command with a version, then `pinata install` (`launcher/README.md:49`).
- There is no update check for pinata or pi anywhere in pinata ([launcher-lifecycle.md](research/launcher-lifecycle.md), "Not found"). In the sandbox pi's own check is off: `PI_SKIP_VERSION_CHECK: "1"` (`launcher/container/spec.ts:141`).
- The sandbox pi follows the host pi: the image is built at the host pi's version ([consumer-side-today.md](research/consumer-side-today.md) section 3). Pinning the host pi pins the sandbox pi, unless `image.reference` is set.
- The host pi is found as pi's managed install first, then the npm global (`launcher/cli/host-pi.ts:26-36`). No key or flag reverses that ([sandbox-changelog-and-packages.md](research/sandbox-changelog-and-packages.md) section 4).
- pi's installer has no version parameter. The only lever is a mirror at `PI_INSTALLER_API_BASE` that serves a pinned `latest`, which is untested ([sandbox-changelog-and-packages.md](research/sandbox-changelog-and-packages.md) section 6).
- Commands from config already run on the host: `credentials.rules[].secret.command` is an argv without a shell, 30 s timeout, output a token or `{token, expiresAt}`, cached 300 s (`launcher/proxy/secrets/command.ts:5-9`, `launcher/CONFIGURATION.md:586`). It is the precedent for `update.check`.
- No machine-readable version output: `pinata --version` prints only pinata's version, `pinata status` has no pi version, `pinata doctor` is human text ([sandbox-changelog-and-packages.md](research/sandbox-changelog-and-packages.md) section 5).
- The one compatibility check: `pinata doctor` warns when the host pi is older than the tested pi, the devDependency with its range operator stripped (`launcher/cli/versions.ts`, 1.7.0 today). Peer dependencies are `"*"`.
- `pinata install` registers `npm:@zharskiy/pinata@<version>` through `pi install` (`launcher/cli/pinata/install.ts:26-32`). pi replaces an existing same-name entry in place: `installAndPersist` calls `addSourceToSettings`, which matches on `npm:<name>` (pi `dist/core/package-manager.js:850-853,668-689,1246-1252`). So a version bump leaves no stale entry. [launcher-lifecycle.md](research/launcher-lifecycle.md) said otherwise; it is corrected in place.

### The session side

- An extension can draw a block that looks like pi's "Update Available" only as a custom session entry appended at `session_start` with its own renderer. `notify` forces a dim or "Warning: " prefix, a widget is pinned above the editor, `setHeader` removes pi's logo, `sendMessage` enters the model's context ([session-notice-feasibility.md](research/session-notice-feasibility.md) section 1).
- An entry appended in `session_start` at startup is drawn once by `renderInitialMessages`, below pi's "What's New" box. A custom entry never enters the model's context, and a session that never gets a prompt writes no file ([session-notice-feasibility.md](research/session-notice-feasibility.md) sections 2 and 3).
- The adapter cannot tell startup from reload or resume: it reduces the reason to `created = event.reason === "new" || event.reason === "fork"` (`platform/pi-adapter/runtime/host.ts:323`), and `SessionInfo` has no reason (`platform/pi-adapter/types/session.ts:9-21`).
- The adapter's entry bridge always returns a component (`paddedComponent`) and defaults to `previousSession = true` (`platform/pi-adapter/tools/entry-renderers.ts:101-121`). A renderer that must draw nothing for a stale entry has to be a raw pi renderer inside the adapter.
- `setNotice` already gives a one-line, keyed, persistent notice below the editor or in pinata's footer (`platform/pi-adapter/ui/notices.ts`). It is cleared at shutdown and must be set again at each `session_start`. session-limits uses it (`extensions/session-limits/core/limits.ts:225`).
- Pinata code never runs in subagent sessions (`insideChildSession()`), and UI exists only in `tui` mode ([session-notice-feasibility.md](research/session-notice-feasibility.md) section 5).

### Changelog in the sandbox

- pi's "What's New" and "Extension Updates" both record the seen version in `settings.json` (`lastChangelogVersion`, `extensionChangelogVersions`). The sandbox's `settings.json` is rebuilt from the host file on every launch, and neither key is on the write-back list ([sandbox-changelog-and-packages.md](research/sandbox-changelog-and-packages.md) section 1).
- "Extension Updates" is keyed on the package's source string, which pinata rewrites in the sandbox (`npm:x` becomes `npm:x@<host version>`, a git source gets `@<sha>`). In the sandbox a company pi package is therefore "first seen" on every update and its changelog never shows. On the host, with `--no-sandbox` or a plain pi, it works ([sandbox-changelog-and-packages.md](research/sandbox-changelog-and-packages.md) sections 1 to 3).
- Adjacent finding, outside this plan: pi's own "What's New" has the same defect in the sandbox. With the host key unset it never shows; with it set to an older version it shows on every launch until the host pi runs interactively once. Worth its own fix (a write-back of `lastChangelogVersion`, which the ceiling allows as `writeBack.add`, or shipping it by default).

### What the code contradicted or changed

Each of these changed a decision made before the code was read. The design below follows the code.

| Assumption | Code | Change |
|---|---|---|
| The check runs with the launcher's minimal environment | `minimalEnv` passes PATH, HOME, TMPDIR, USER, LOGNAME, LANG, LC_ALL, the Node and TLS variables, GLAB_CONFIG_DIR and XDG_CONFIG_HOME; no `SSH_AUTH_SOCK`, no proxy variables (`launcher/proxy/child-env.ts:3-36`) | The check gets the minimal list plus `SSH_AUTH_SOCK` and the proxy variables through `parentProxyEnv` and `helperProxyEnv` (`launcher/proxy/child-env.ts:38-69`), or a `git fetch` over ssh or through a corporate proxy fails |
| The check can use the CLI's `deps.runner` | That runner's base env is the whole `process.env` (`launcher/cli/main.ts:18`, `launcher/shared/command-runner.ts:59`), and on timeout it kills only the direct child (`command-runner.ts:77`) | A runner of its own, `createProcessRunner({ baseEnv })` as `launcher/proxy/daemon.ts:87-88` builds one, and a detached spawn whose process group is killed |
| `update.*` paths are safe because only the user's config names them | The workspace root is writable from the sandbox; a clone there lets the sandbox rewrite what pinata then runs on the host, the class `launcher/THREAT-MODEL.md:92` names. `resolveJobPi` already refuses an npm pi there (`outsideRoots` and `sandboxWriteRoots`, `launcher/cli/host-pi.ts:12-13,33-35`) | Pinata refuses `update.*` paths inside `sandboxWriteRoots`, and the example refuses a clone there (3.1) |
| Awaiting the check in `startPi` is free | `signal.stop()` runs right after preparation wins the race (`launcher/cli/launch.ts:711`), and run-pi installs its own listeners only later. A Ctrl-C between the two hits no handler | The check joins the existing `Promise.race` (3.2) |
| Pass the host pi's location kind | `HostPi` is `{command, hostJob, version, packageDir, location}` with no kind (`launcher/hostpi/types.ts:109-115`) | Add `kind: "managed" \| "npm"` to `HostPi`, set where `resolveJobPi` picks one (`launcher/cli/host-pi.ts:26-36`) |
| A file in the render dir is an alternative channel | One render dir for all launches (`launcher/shared/state-layout.ts:114`), rebuilt under `render.lock`, and `removeStale` deletes every file not in the current launch's tree (`launcher/provision/render.ts:261-269`) | A per-launch file there is deleted by a concurrent launch. The environment variable is the only sound channel of the two |
| `pinata update` with `update.command` keeps today's checks | `requireJobPi` comes before `preflight`, and `preflight` runs `brew install colima` when colima is missing (`launcher/cli/pinata/host.ts:35-55`) | The `update.command` branch skips `requireJobPi` and the colima install (the company script may be what installs pi); it keeps the checkout, root and busy refusals |
| The two research files agree on a stale pinata source | They disagreed; pi's code settles it (above) | No cleanup step for old pinata entries is needed |
| The check could live inside `withSandbox` unconditionally | `withSandbox` is also what `pinata doctor` uses to probe (`launcher/cli/launch.ts:633-746`) | The check starts in `launch()` and is passed to `withSandbox` as an option that doctor never sets |
| Pinata must keep the changelog's seen state | Write-back carries any `pi-<name>.json` the table names back to the host, three-way, at every launch start and end (`launcher/provision/sync.ts:85-160`) | The extension keeps it (3.5); pinata keeps no changelog state |

## 3. Recommended design

### 3.1 Config: a top-level `update` object

Three keys, all optional, read only from the user's config file (`<agent dir>/pinata/config.json`). Nothing in a project folder configures pinata today (`launcher/CONFIGURATION.md:7-9`), and these keys keep it that way: each names a program that runs on the host, as `credentials.rules[].secret.command` does (`launcher/config/validate.ts:285`).

```json
{
  "update": {
    "check": {
      "command": ["/opt/homebrew/bin/node", "/Users/me/.acme-pinata/check-update.mjs"],
      "timeoutSeconds": 5
    },
    "changelog": "/Users/me/.acme-pinata/CHANGELOG.md",
    "command": ["/bin/bash", "/Users/me/.acme-pinata/update.sh"]
  }
}
```

- `update.check.command`: an argv, run without a shell. Recommend requiring an absolute first item, since the check runs with a short PATH; the docs already ask for that of secret commands (`launcher/CONFIGURATION.md:718`). `timeoutSeconds`: whole seconds, 1 to 30, default 5.
- `update.changelog`: an absolute path to a markdown file on the host.
- `update.command`: an argv that `pinata update` runs instead of its npm step.
- **Outside what a sandbox can write.** Pinata runs these paths on the host, and a sandbox can write the workspace root and the other `sandboxWriteRoots` (`launcher/workspace/sandbox-reach.ts:35-37`). At every use pinata refuses an `update.*` path that lies inside one of them, checking the path and its real path, as `outsideRoots` does for the npm pi (`launcher/cli/host-pi.ts:12-13,33-35`). This covers each argv item that is an absolute path (the executable and the script files) and the changelog. It is a refusal with a reason, not a silent skip. The guard cannot see what a script sources or runs, nor the clone's `.git/config` (a `core.fsmonitor` or hook there runs on `git fetch`), so the clone's location is the real control: the example refuses a clone under the workspace root, `PINATA_ROOT` or the agent dir, and says why.
- **`update.command` is read leniently.** `pinata update` must work when the rest of the config is invalid, because a company update is often the fix. It reads the raw file, takes `update.command` when it is a valid argv, and ignores the rest. Rejected: validating the whole config first, which would strand a user on a broken config with no update path but npm's `@latest`.
- The keys go into `CONFIG_SPEC` (`launcher/config/validate.ts:752-814`), the schema file and its key-parity test, and `launcher/CONFIGURATION.md`.
- An unknown key stops the launch (`launcher/CONFIGURATION.md:15`). So a company script must not write `update` into the config of a pinata that does not know it; the example checks the installed pinata's schema for an `update` property first ([example/lib/merge-config.mjs](example/lib/merge-config.mjs)). It also has the installed pinata validate the merged file before it replaces the config (3.7, step 8).

### 3.2 The check contract

**How it runs.**

- On the host, without a shell, through a runner of its own: `createProcessRunner({ baseEnv })`, as the proxy daemon builds one (`launcher/proxy/daemon.ts:87-88`). The CLI's `deps.runner` is unsuitable, because its base env is the whole `process.env` (`launcher/cli/main.ts:18`, `launcher/shared/command-runner.ts:59`).
- Spawned detached, in its own process group, with stdin closed. On timeout pinata kills the whole group; today's runner kills only the direct child (`command-runner.ts:77`), which would leave a `git` or `ssh` grandchild running. The runner needs that option. Pinata owns the timeout.
- Working directory: the user's home, as host jobs use.
- Environment: `minimalEnv` (`launcher/proxy/child-env.ts:3-36`), `SSH_AUTH_SOCK`, and the proxy variables through the existing `parentProxyEnv` and `helperProxyEnv` (`:38-69`), plus these facts:

| Variable | Value | Source |
|---|---|---|
| `PINATA_UPDATE_PROTOCOL` | `1` | constant |
| `PINATA_VERSION` | pinata's version | `launcherVersion` (`launcher/cli/versions.ts`) |
| `PINATA_PI_VERSION` | host pi version | `HostPi.version` |
| `PINATA_PI_KIND` | `managed` or `npm` | new `HostPi.kind` |
| `PINATA_PI_TESTED_VERSION` | the pi this pinata is tested with | `testedPiVersion` (`launcher/cli/versions.ts`) |

**What it prints.** One JSON object on stdout; stderr is diagnostics and is never shown unless the check fails.

```json
{
  "version": 1,
  "status": "available",
  "title": "Acme pinata 1.3.0",
  "message": "Pinata 1.3.0 and pi 1.7.2 are the team's versions now.",
  "command": "pinata update"
}
```

- `version`: must be `1`. `status`: `current`, `available` or `required`. Everything else is optional.
- `title`: replaces the default title in the block ("Update Available" or "Update Required").
- `message`: markdown, shown as the block's body.
- `command`: the text after "Run ". The default is `pinata update`. Until step 5 ships, `pinata update` installs `@latest`, so a company check must set `command` (for example `~/.acme-pinata/update.sh`) or point users at the wrong update. Once `update.command` exists the default is right.
- Limits: stdout at most 64 KiB; `title` one line, at most 80 characters; `message` at most 8 KiB; `command` one line, at most 200 characters. Unknown keys are ignored, as git's credential protocol does; an unknown `version` or `status`, a missing `status` or a value of the wrong type is rejected.
- Control and escape characters are stripped from `title`, `message` and `command` (and from the changelog markdown), keeping only newline in the multi-line fields, so neither the check nor the file can drive the terminal.

**What the example check does for this.** It runs git with `GIT_TERMINAL_PROMPT=0` and `GIT_SSH_COMMAND="ssh -o BatchMode=yes"`, so a missing credential fails instead of prompting. Its fetch timeout is 3 s, well inside pinata's default 5 s. It fetches at every run. After a failed fetch it writes a stamp and, for the next 5 minutes, answers from the last fetched manifest without fetching, so an offline machine does not pay the 3 s at every launch. A pin is compared by exact string; only the `required` floor is ordered, on the numeric `x.y.z` core with a prerelease below its release, and a version it cannot parse never counts as older. A version newer than the pin is reported as "differs from the pinned version", not as an update.

**No cache.** Pinata keeps no copy of the result. It runs the check at every interactive launch and uses only that run's answer, so a team release reaches a machine at its next interactive launch once the check sees it, and an update through any path is seen at once. A company that wants fewer network calls throttles inside its own check, for example by answering from the last fetched manifest for a while; pinata does not. The cost is that the check's latency is paid at every interactive launch, not once an hour (see "When it runs").

**Failure is open.**

- Exit not 0, timeout, output over the cap, bad JSON or a rejected shape: the launch goes on without a notice and prints one host line through `writeOnce` (`launcher/cli/notices.ts:13-24`), for example `pinata: update.check failed: exit 1 (run it by hand to see why)`. `writeOnce` prints a given line once ever (it keeps hashes of the last 64 lines), so a check that stays broken for weeks is silent after the first launch. The user still sees it in the `pinata doctor` row below, which never goes through `writeOnce`.
- A rejected shape names what was wrong (`update.check printed status "outdated"; expected current, available or required`). This avoids the policyHelper mistake of applying nothing silently ([industry.md](research/industry.md), "Known mistakes").
- `pinata doctor` gets a row that runs the check once and prints the parsed result or the reason it was rejected.

**When it runs.**

- At every launch that is interactive, and only then: stdin and stdout are terminals, the same test as `isInteractive` (`launcher/container/run-pi.ts:48-49`). A scripted `pi -p` gets no check and no delay.
- The exact spot: in `launch()` (`launcher/cli/launch.ts:764-788`), right after `openContext`, which supplies the config and state dir. `launch()` starts the promise and passes it to `withSandbox` as a new option.
- Inside `withSandbox` it is awaited together with preparation, inside the existing `Promise.race` against `signal.received` (`:698-701`): the race's first arm becomes `Promise.all([preparation, check])`. A signal during either is handled as today, the check abandoned and its process group killed. Awaiting it later, in the `startPi` closure, would be wrong: `signal.stop()` runs at `:711`, right after the race, and run-pi installs its own listeners only when pi starts, so a Ctrl-C in that gap would hit no handler.
- The `--no-sandbox` branch (`:768-774`) has no such race. There the check is raced against a `firstSignal` of its own before `runHostPi`, abandoned on a signal, and the launch exits with the signal's code as `withSandbox` does.
- So the check runs alongside the host derivation (`:676`), VM start and the container (`prepareAll`, `:595-631`). The launch waits only for what is left of the timeout when preparation is done.
- `pinata doctor` calls `withSandbox` too (`launcher/cli/commands/doctor.ts:578`) and passes no check, so its probe never runs one.
- On a warm launch, where the VM and container are already up, the overlap is short, and with no cache every warm launch pays what is left of the check after it. How long that preparation takes was not measured (section 8). The example's check fetches at every run, so on a slow or unreachable git host a warm launch can wait up to its 3 s fetch timeout (once per 5 minutes when the fetch fails); how long a fetch from a reachable host takes was not measured either. This is the main cost of having no cache, and the reason a company check should keep its own work short or throttle itself.

**"Required" does not block.** It shows the stronger block and the persistent line, and pi starts. Industry offers two shapes for the owner's question (section 7):

- A floor that only constrains updates, Claude Code's `minimumVersion`.
- A gate that refuses to start, Claude Code's `requiredMinimumVersion`, which exits at startup while `update`, `install` and `doctor` still work. mise's `min_version = {soft, hard}` does the same with a warning and a failure.

A gate would also have to decide what happens on failure. Claude Code's policyHelper fails closed at startup, and its docs warn that this bricks a fleet on a flaky network ([industry.md](research/industry.md) sections 1 and 2, "Shapes worth borrowing" 1, 2 and 6).

### 3.3 Host to session: one environment variable

Recommended: `PINATA_SESSION_NOTICE`, JSON, set by the launcher on the pi process, for both the sandbox pi and the host pi.

```json
{
  "version": 1,
  "launchId": "…",
  "update": { "status": "required", "title": "Update Required", "message": "…", "command": "pinata update" },
  "changelog": { "title": "Acme pinata changes", "markdown": "## [1.3.0]\n…", "newest": "1.3.0", "file": "/Users/me/.acme-pinata/CHANGELOG.md" }
}
```

**Bound to the launch.** The record carries `launchId`, and the extension draws it only when that equals `PINATA_LAUNCH_ID`. The sandbox pi already gets that variable on its exec (`launcher/container/run-pi.ts:150`). The host pi gets none today (`runHostPi`, `launcher/cli/host-pi.ts:65-71`), so the `--no-sandbox` path sets a fresh id in both variables. A value left in the user's shell, or one a process sets for a pi it starts itself, then draws nothing unless it also guesses the pairing; it is a consistency check, not a secret. The extension strips control and escape characters again before drawing.

**Who can read it.** The entry the extension appends never enters the model's context. The variable itself is in the pi process's environment, so every child of that pi inherits it: the bash tool's commands, MCP servers started by pi, and through them the model if it runs `env`. Its content is the check's message and the team changelog, so the check must not put anything in it that the sandbox may not see.

Why the variable is sound:

- **The sandbox pi.** The env goes per exec: `execPi` sets `env: { ...input.env, PINATA_LAUNCH_ID: input.launchId }` on the one pi exec (`launcher/container/run-pi.ts:145-161`). The backend puts it in the engine API's exec body as `Env: ["NAME=VALUE", …]` in JSON (`launcher/backend/colima/exec-session.ts:26-36`, `envList` in `container-body.ts:64-65`), so no shell quoting and newlines are fine. Two concurrent launches in one container each get their own value. It is not set on `setup` commands or services.
- **The host pi.** `spawnHostJob` takes `options.env` (`launcher/cli/host-pi.ts:54-63`), and `runHostPi` passes only `{cwd}` today (`:65-71`). The runner merges `{...baseEnv, ...options.env}` (`launcher/shared/command-runner.ts:50-61`), so the user's shell env is inherited. Pinata must always set the variable, to an empty string when there is nothing, or a stale value from the user's shell would be shown.
- **The limit.** The only hard one is Linux's 128 KiB per environment string at `execve` (`MAX_ARG_STRLEN`; general knowledge, not checked in code). Cap the whole value at 32 KiB. The changelog is cut to the newest entries that fit, with a last line naming the file on the Mac. The check's own fields are capped smaller (3.2).

What `launcher/shared/pi-env.ts` needs: `PINATA_SESSION_NOTICE` added to `LAUNCHER_SET_VARIABLES` (`:13-45`), so `env.set` and `env.allow` refuse it (`launcher/config/validate.ts:94,102`) and `forwardedEnv` never passes a host value through (`launcher/container/spec.ts:149-170`). Both docs that list launcher-set names get the new one.

The render-dir file is rejected in section 4.

### 3.4 Rendering: an adapter banner and a new `update-notice` extension

**Adapter** (`platform/pi-adapter/`, the only place that may touch pi; tests in `platform/pi-adapter/tests/`). The shape is the one in [session-notice-feasibility.md](research/session-notice-feasibility.md) section 6:

- `SessionInfo` gains `reason: StartReason` (`"startup" | "reload" | "new" | "resume" | "fork"`), next to `ShutdownReason`, and `conversation: boolean` (any user or assistant message). Set at `runtime/host.ts:323`, where the reason is reduced to `created` today.
- `NoticeUi.showBanner(banner)`: a no-op outside `tui`. It appends a `pi-adapter:banner` custom entry with a process-local nonce. A raw pi entry renderer, registered once by the adapter with `previousSession` off, returns `undefined` for a nonce this process did not append, so a resumed old session draws nothing and leaves no blank line. Otherwise it builds the block inside `render` from the passed theme: border, bold title, span lines, Markdown body, optional link, border. A theme change recolours it.
- `Banner = { tone: "warning" | "plain", title, lines?, markdown?, link? }`. `warning` copies pi's "Update Available": warning-coloured borders and title, muted text, accent command. `plain` copies "What's New": `border`-coloured borders, bold accent title.

**Extension `update-notice`** (new, `extensions/update-notice/`). At `session_start` it reads `PINATA_SESSION_NOTICE`. Outside a pinata launch the variable is absent and it does nothing.

- **Update block:** only when `mode === "tui"`, `reason` is `startup`, and `conversation` is false. Not on `new`: the variable lives for the whole pi process, so a `/new` an hour later would repeat a stale block. `available` draws a warning block titled "Update Available", `required` one titled "Update Required". The body is "Run `<command>`" in pi's style, then the message.
- **Changelog block:** a `plain` banner, drawn under the same conditions (3.5).
- **Required line:** for `required`, also `setNotice("update-notice", …)` with "Update required · run pinata update" at every tui `session_start`, `new` and resumed sessions included, because `setNotice` is cleared at shutdown. That line covers "required" for the rest of the process.

Why not an existing extension:

- `notifications` tells the user through the terminal when pi waits for them; that is a different job with its own config file.
- `footer` draws the status block. `setNotice` already reaches the footer when the footer claims notices (`drawNoticesIn`, `platform/pi-adapter/ui/notices.ts:63-73`), and the banner is transcript content, not status. A user may turn the footer off.
- `session-limits` hands the session over before the context fills.

Putting this in any of them would couple pinata's launcher contract to an unrelated feature. The rule that extensions import each other only through `index.ts` would also make the changelog and update logic reach across them.

Residual differences from pi's own block, from reading pi 1.7.0's code, not from running it ([session-notice-feasibility.md](research/session-notice-feasibility.md) section 6):

- Once the user prompts, it is one `custom` line in the session file; pi's notice is never stored. That line is harmless to prune, transcript and the model.
- It survives `/reload` and shows again on `/resume` of that session in the same process; pi's is wiped.
- It lands right after the startup box, not whenever pi.dev answers.
- Pi's changelog Markdown transformers are not applied, and `collapseChangelog` is not reproduced.
- `codeBlockIndent` must be read from settings to match.
- On `pi -c` and other resumed startups there is no block, only the line.

Real-terminal checklist before shipping:

1. Order on a pi-upgrade start: header, resources, What's New, banner, trust warning.
2. Spacing and full-width borders identical to a real "Update Available": temporarily unset `PI_SKIP_VERSION_CHECK` on a host with an outdated pi.
3. A theme switch through `/settings` recolours border, title and body.
4. The OSC 8 link is clickable, with a plain fallback inside tmux.
5. Fullscreen and regular mode.
6. `/new` shows no block but keeps the required line, `/reload` keeps the block, and quitting without a prompt leaves no session file. A later `pi -r` of a chatted session shows no block and no stray blank line.
7. Narrow terminals wrap the span lines and the Markdown.
8. Nothing in `pi -p`, `--mode json`, rpc or subagent sessions.

The package then has sixteen extensions. That touches `package.json` `pi.extensions`, the CI pack count (`.github/workflows/ci.yml:27`, `= 15`), `test/architecture.test.ts:446` (`toHaveLength(15)`), `README.md:50` ("fifteen extensions") and `STRUCTURE.md:12`.

### 3.5 Changelog

Pinata keeps no changelog state. The extension keeps the last-seen version, in its own `pi-update-notice.json`, and write-back carries it to the host.

- **Reading.** At each interactive launch (stdin and stdout are terminals, as for the check), when `update.changelog` is set, the host reads the file (at most 1 MiB). Entries start at headings matching pi's own pattern, `/##\s+\[?(\d+)\.(\d+)\.(\d+)\]?/`; the example and its README use `## [x.y.z]`, with the date as the version (`## [2026.11.20]`). Text before the first such heading is not an entry; a `##` heading that does not match belongs to the entry above it.
- **Handing over.** Pinata puts the newest entries that fit the variable's budget into `PINATA_SESSION_NOTICE.changelog`, in file order, with `newest` (the highest version in the file) and `file` (the path on the Mac, for the entries that did not fit). It does not decide what was seen.
- **Seen state.** The extension keeps `{ "changelogSeen": "x.y.z" }` in `<agent dir>/pi-update-notice.json`. It draws the entries newer than `changelogSeen`, then records `newest`. It records only when it renders: in `tui` mode, on `startup`, with no conversation, the same conditions as the update block (3.4). Print mode, `--mode json`, rpc, resumed sessions and subagents neither show nor record, so a script running `pi -p` in a loop cannot use up the notice, and no list of pi flags is needed.
- **First sight records without showing.** With no `changelogSeen`, the extension records `newest` and draws nothing, as pi does for a fresh install (`getChangelogForDisplay`, pi `interactive-mode.js:1076-1100`). A new hire does not get the whole history on day one. pi too marks the version as seen when it decides to show, not after the user reads it (`interactive-mode.js:1095-1097`).
- **Order and odd headings.** Versions compare numerically on the three parts. Only entries above `changelogSeen` show, wherever they sit in the file, and `changelogSeen` never moves down: when `newest` is not above it (a heading removed or renumbered lower), nothing shows and nothing is recorded.
- **Title:** "Team changes" by default, or the first `# ` heading of the file when it has one, for example "Acme pinata changes". It must never be "What's New", which is pi's.

Why the file round-trips, from the code:

- **In the sandbox.** The sync copies every `pi-*.json` the write-back table names into the volume, writable, not through the read-only render dir (`launcher/ARCHITECTURE.md:148`). When the host lacks the file, the volume copy is removed and the baseline still gets an empty entry for it (`launcher/provision/sync.ts:222-252`), and a missing host file reads as `{}` (`:69-84`). So a file the extension creates inside is written back as a new host file (`:118`). It needs a `BUILT_IN_WRITE_BACK` entry, `pi-update-notice.json: { changelogSeen: text }` (`launcher/shared/write-back-table.ts`); without it the file stays in the volume.
- **When write-back runs.** At every launch start, after the container exists and before the sync, which recovers a session that was killed or crashed; at the end of a launch after pi exits (`writeBack: true` for launches, `launcher/cli/launch.ts:785`, under the agent lock, `:735-741`); and in `pinata doctor`.
- **Concurrent sessions.** The merge is three-way per key (`launcher/provision/write-back.ts:199-222`). Two sessions that record the same `newest` agree with the host and change nothing. If they differ, the first written wins and the second prints "changed on the host and in the sandbox; kept the host value"; the worst case is a changelog shown twice.
- **The host pi** (`--no-sandbox`) writes `<agent dir>/pi-update-notice.json` directly.
- **Where it fails.** With `writeBack.enabled: false`, or the file excluded, the value never reaches the host and the block would show on every start, so pinata hands over no changelog then. On the first launch after the write-back list changes, write-back is skipped for sessions started under the old list (`sync.ts:141-153`), so the changelog may show once more.

The host-side alternative, rejected in section 4, needed a list of pi's flags to guess a fresh start, and recorded seen before pi had shown anything.

Rejected for the changelog: a company pi package that relies on pi's native "Extension Updates" block (section 4).

### 3.6 `pinata update` with `update.command`

One branch in `launcher/cli/pinata/update.ts`:

1. Keep `isCheckout` (`:9-11`): a checkout updates through git.
2. Read `update.command` leniently from the raw user config file (3.1): a valid argv there is used even when other keys are invalid. When the file cannot be parsed at all, or `update.command` itself is invalid, fail with that error rather than fall back to `@latest`, which would undo the company's pin. Only when the key is absent does the npm path run, and that path keeps today's behaviour.
3. When `update.command` is set:
   - refuse root (from `preflight`, `launcher/cli/pinata/host.ts:35-55`);
   - `refuseBusy` (`:57-63`): the company script runs `pinata install --yes`, which refuses while sessions run;
   - skip `requireJobPi`, since the script may be what installs or repairs pi;
   - skip `preflight`'s Node, colima-install and colima-version steps. The script owns its prerequisites, and `pinata install --yes` checks them again;
   - refuse an argv path inside `sandboxWriteRoots` (3.1);
   - run `spawnInteractive(argv[0], argv.slice(1), {cwd: home})` with the full environment, because the script may need the user's npm, git and ssh setup, and return its exit code.
4. Otherwise do what it does today.

Recommended: include it. Without it a user who types `pinata update` silently leaves the company's versions. That is the one way today to break the pin by following pinata's own docs.

Open (section 7): what the intercepted bare `pi update` should do when `update.command` is set.

- Today it runs the host pi's own `pi update` (`launcher/cli/intercept.ts:228-235`), which moves an npm pi to the latest.
- pi offers `selfUpdateCommand` (a global setting, argv) and `PI_SELF_UPDATE_COMMAND`. Pinata lists both as launcher-owned or host-only (`launcher/shared/pi-env.ts:35`; `write-back-table.ts`).
- Per [pi-update-and-changelog.md](research/pi-update-and-changelog.md), pi runs that command only when pi.dev reports a newer version. A company pin that is behind pi.dev's latest would still trigger it, but a pin equal to latest would not, and offline it never runs. This was read, not run.
- The options:
  - leave `pi update` alone;
  - route it to `update.command`;
  - set `PI_SELF_UPDATE_COMMAND` to `update.command` for that one host job.

### 3.7 Bootstrap today, with no pinata change

What the example's `install.sh` does, in order. Every step is safe to rerun.

1. **Prerequisites:** refuse root; need Node 22.19 or newer and npm, git and colima; `pinata install` checks colima's version. Pinata's `preflight` would install colima through brew; the script stops and says so first rather than surprise the user.
2. **The clone's location.** Refuse a clone whose real path lies under the config's `workspaceRoot`, `PINATA_ROOT` or the agent dir. A sandbox can write there, and pinata runs the clone's scripts on the host (3.1). The script sees only these three roots; pinata's own guard on the `update.*` paths covers all of `sandboxWriteRoots`.
3. **Busy refusal**, before anything changes. `pinata install` refuses while sessions run (`refuseBusy`, `launcher/cli/pinata/host.ts:57-63`), but only after npm has already swapped the packages. There is no scriptable busy check, so the script reads the `Launches:` row of `pinata status`, which is human text and not a contract, and goes on with a warning when it cannot read it (3.8).
4. **npm prefix.** `npm config get prefix` must be writable by the user. A system Node needs `sudo` for `-g`, which the script refuses: it tells the user to set a user prefix. Under nvm, Volta or asdf the global prefix is per Node version, so a Node switch makes `pinata` vanish ([industry.md](research/industry.md), "Known mistakes"). The script records `node -p process.execPath` in the clone (`.state/node`) and warns when it changes. A `prefix` line in `~/.npmrc` breaks nvm.
5. **Auth placeholder.** One marked step, `company_auth_placeholder`, that the company fills in (registry login, `~/.npmrc`, an SSO helper). No secret is written into the repo.
6. **The managed-install trap.** pinata prefers pi's managed install over the npm pi (`launcher/cli/host-pi.ts:26-36`), and pi's installer cannot pin. With a managed install present the npm pin changes nothing: the sandbox and `pi --version` follow the managed pi. The script detects `<agent dir>/install/managed-install.json` and `<agent dir>/bin/pi` and stops with the command to remove them. It never deletes them without the user's yes (`--remove-managed-pi`). With it, it removes both and then `~/.local/bin/pi` when `readlink` shows that link pointing at `<agent dir>/bin/pi`. Left in place, that link dangles, and `pinata install` then throws "… is neither pinata's link nor pi's managed install …": `inspectShim` sees a link that is not pinata's, and `isManaged` cannot resolve it (`launcher/cli/pinata/shim.ts:36-49`). A link that points elsewhere is left alone.
7. **Exact pins:**
   - `npm install -g --legacy-peer-deps @zharskiy/pinata@<pinata>`
   - `npm install -g @earendil-works/pi-coding-agent@<pi>`
   - each only when `npm ls -g` shows another version.
8. **Config merge.** `lib/merge-config.mjs apply` merges the company's `config.fragment.json` into `<agent dir>/pinata/config.json`, never overwriting the file wholesale:
   - `update` is owned whole: dropped and written again, and only when the installed pinata's schema has it.
   - Objects are merged key by key; a scalar takes the company's value.
   - Arrays are unioned: an item with an `id` (a `credentials.rules` entry) replaces the user's item with that id, any other item (an `egress.allow` host) is added when missing.
   - What the company set is recorded in `<clone>/.state/merged.json`: each scalar with its value, and the array items it added. A host the user had listed before is not recorded.
   - **Keys the fragment drops.** On the next run, a recorded scalar or item that is no longer in the fragment is removed when the user's value still equals the recorded one; a value the user changed stays and is the user's from then on. Without this, a key the company stopped setting, or the old name of a key pinata renamed, would stay in every developer's file. `update` needs no record: it is dropped and written again whole.
   - **Validated before it is written.** The merged file is written to a draft next to `config.json`, and `PINATA_USER_CONFIG=<draft> pinata config` runs with the pinata just installed. `pinata config` loads and validates the file like a launch and starts nothing (`launcher/cli/commands/config.ts:39-43`, `openContext(deps, "host")` in `launcher/cli/context.ts:56-71`; the variable in `launcher/shared/paths.ts:76`). On exit 1 the draft is deleted, `config.json` is unchanged, and the script stops with pinata's message, for example `pinata: config: update is not a known key`. That includes a key of the user's own that the new pinata no longer knows. Run on temp files with this checkout's `launcher/bin/pinata-dev.js`.
   - The file is written as two-space JSON, so its indentation is normalised; its mode is kept (0600 when new). Node does the JSON, so no `jq` is needed. `{{node}}` is `node -p process.execPath`, not `command -v node`, which can be a version-manager shim.
9. **`pinata install`.** With a `workspaceRoot` in the config or a `PINATA_ROOT` the user set, `pinata install --yes`; the script never invents a root. With neither and a terminal, `pinata install`, so init asks. With neither and no terminal, it fails and says what to set. When both are set and differ, pinata itself throws "has another workspaceRoot than PINATA_ROOT" (`launcher/cli/setup/plan.ts:255-259`); `PINATA_ROOT` is not ignored.
10. **Settings defaults.** `lib/merge-config.mjs defaults` merges `settings.fragment.json` into pi's `<agent dir>/settings.json` as company defaults: a key is set only when the user's file lacks it, objects are filled key by key, and nothing the user set is overwritten. That also keeps it off the keys write-back moves from sandbox sessions to the host (`BUILT_IN_WRITE_BACK`, `launcher/shared/write-back-table.ts`), except where they are absent. It runs after `pinata install`, whose `pi install` rewrites the same file, and writes only when something changed. pi itself registers the pinata source through `pi install`, which replaces the old entry in place (section 2); a company pi package would be added the same way.
11. **Record** what npm reports as installed, not what the manifest asks for, in `.state/installed.json`.

Re-asserted on every update, because something else may have moved it:

- the two versions, which a user's `pinata update`, `pi update` or a Node switch can change;
- the absence of a managed pi, which pi's installer can bring back;
- the company keys in the config, which the user can edit;
- the `update.check` argv, whose Node path changes with the Node version;
- `pinata install --yes`, which repairs the `pi` link, shell blocks and git block.

Uninstall (`uninstall.sh`), in this order:

1. `pinata uninstall`. It refuses while sessions run, and it deletes the sandbox VM with its data (`colima delete --data`, `launcher/cli/pinata/uninstall.ts:57-60`) and the npm pinata (`:184`). The script says so before it runs. Running it first means a refusal leaves the company keys in place.
2. Remove the company keys: `update` whole, and each scalar and item that `.state/merged.json` records while the user's value still equals it. A host the user had before stays. It works from the record, not the current fragment, so a key an older fragment set goes too.
3. Remove `~/.local/bin/pi` when it is a dangling link to `<agent dir>/bin/pi`. `removeShim` puts back the link it recorded when it first replaced a managed pi's, even when the target is gone (`launcher/cli/pinata/shim.ts:77-104`).
4. `npm uninstall -g` for pi only with `--remove-pi`. The clone stays for the user to delete.

Left behind on purpose: pi's settings (the company defaults included, since they are now the user's), sessions, `auth.json`, the user's config keys, colima and Node. `pinata uninstall` prints its own kept list.

Files the scripts touch:

| Path | Script | Action | Owner afterwards |
|---|---|---|---|
| `<npm prefix>/lib/node_modules/@zharskiy/pinata`, `<npm prefix>/bin/pinata` | install, update | `npm install -g` exact version | npm |
| `<npm prefix>/lib/node_modules/@earendil-works/pi-coding-agent`, `<npm prefix>/bin/pi` | install, update; uninstall with `--remove-pi` | `npm install -g` exact version; `npm uninstall -g` | npm |
| `<agent dir>/install/`, `<agent dir>/bin/pi` | install with `--remove-managed-pi` | removed | gone |
| `~/.local/bin/pi` when it links to `<agent dir>/bin/pi` | install with `--remove-managed-pi`; uninstall when dangling | removed | gone, then pinata's link |
| `<agent dir>/pinata/config.json` | install, update, uninstall | company keys merged in or out, atomic, mode kept (0600 when new) | the user |
| `<agent dir>/settings.json` | install, update | company defaults where absent, atomic | the user and pi |
| `<agent dir>/npm/` | none directly; `pinata install` through `pi install` | the pinata source | pi |
| shell rc blocks, git config block, the `kern.maxfiles` boot job, `<agent dir>/pinata/state/` | none directly; `pinata install` and `pinata uninstall` | as `launcher/ARCHITECTURE.md` "Files written" lists | pinata |
| `<clone>/.state/` (`installed.json`, `node`, `merged.json`, `fetch-failed`) | install, update, uninstall, check | small state, ignored by git | the scripts |
| `<clone>` itself | update | `git pull --ff-only` | the company repo |

### 3.8 Smaller gaps

- **No machine-readable version output.** Recommend `pinata --version --json` printing `{"pinata","pi","piKind","piTested"}`. Until then the example reads versions with `npm ls -g --json`, which does not see a managed pi.
- **No declared pi compatibility range.** Peer dependencies are `"*"`, and only `doctor` compares against the tested version. Recommend a `pinata.pi` field in `package.json` (for example `{"tested":"1.7.0","supported":">=1.7.0 <1.8.0"}`) read by `doctor` and passed to the check as `PINATA_PI_SUPPORTED`. A company then pins inside the range. Not part of this plan's steps.
- **Managed-versus-npm precedence is not configurable.** Recommend no key: a company that pins uses npm and removes the managed install, as the example does. `doctor` could say which kind it found, once `HostPi.kind` exists.
- **Relation to [no-host-pi/](../no-host-pi/README.md).** If pinata someday brings its own pinned pi, the pi pin moves from the company's manifest to pinata's release, and the managed-install step goes away. The `update.*` contract does not change. That README is partly stale (it names `install.sh` and pi 1.5.2).
- **Checks happen at launch only.** A long session never learns of a new version. Accept it, as Claude Code does for `requiredMinimumVersion` ([industry.md](research/industry.md) section 1). The `required` line keeps showing in resumed sessions after the next launch.
- **No scriptable busy check.** `refuseBusy` is internal to `pinata install`, `update`, `uninstall` and `restart`, and comes after the npm step a company script runs first. `pinata status` prints the live launches as text (`launcher/cli/commands/status.ts:130-135`) and does not count other installs' sessions as `refuseBusy` does (`launcher/cli/busy.ts:7-21`). Recommend `pinata status --json`, or a `pinata busy` that exits 1 while sessions run. Until then the example parses the `Launches:` row.
- **No documented way to validate a config file.** The example validates its draft with `PINATA_USER_CONFIG=<draft> pinata config`. That works today, but it is a side effect of `pinata config` reading the variable, not a documented check, and the output on success is the whole effective config. Recommend either documenting it in `launcher/CONFIGURATION.md` as the way to check a file, or a `pinata config --check <file>` that prints nothing on success and pinata's usual message on failure. Pinata migrates no config keys: a renamed or removed key is refused as unknown (`launcher/config/shape.ts:109-116`), and the hints that once named a replacement were removed in `4e41b188`. So this check is what lets a company script find drift before a developer's launch does.

## 4. Rejected alternatives

| Alternative | Why not |
|---|---|
| A file in the render dir as the host-to-session channel | The render dir is one folder for every launch of the install (`launcher/shared/state-layout.ts:114`). It is rebuilt under `render.lock`, and `removeStale` deletes what the current launch did not render (`launcher/provision/render.ts:261-269`). A concurrent launch would delete or replace another launch's file. A per-launch subfolder would need a change to that pruning and a cleanup path. The env var needs neither |
| `env.set` in the company config to pass the notice | Static: it cannot carry the check's result. And it is the user's key |
| The check inside the sandbox | It would need the company repo and its credentials in the container, and egress to the git host; the host already has both. It would also run once per container, not once per launch |
| A company pi package relying on pi's "Extension Updates" block for the changelog | In the sandbox `settings.json` is rebuilt each launch, `extensionChangelogVersions` is not written back and cannot be (an object needs the `json` check, which `settings.json` refuses), and the key is the source string, which pinata rewrites on every update. It never shows in the sandbox. It does work on the host ([sandbox-changelog-and-packages.md](research/sandbox-changelog-and-packages.md) sections 1 and 3) |
| `ui.notify` or a widget for the update block | `notify` forces a dim or "Warning: " prefix and is wiped on reload; a widget is pinned above the editor and eats the viewport ([session-notice-feasibility.md](research/session-notice-feasibility.md) section 1) |
| `sendMessage` for the update block | It enters the model's context and the adapter's version starts a turn |
| Reaching into pi's private chat container for an ephemeral block | Private layout, lands above What's New, needs a timer. Fragile |
| Extending `notifications`, `footer` or `session-limits` | Section 3.4 |
| `update.*` keys honoured from a project's `.pi/` | A cloned repo could then run a program on the host at launch. Nothing in a project configures pinata, and these keys must not start |
| Blocking the launch on `required` by default | A flaky network or a broken check would stop every developer. Kept as an opt-in question (section 7) |
| `pinata update --version <x>` instead of `update.command` | It pins pinata but not pi, and not the company's config. The company script does all three |
| pi's installer with a pinned version | It has no version parameter. A `PI_INSTALLER_API_BASE` mirror serving a pinned `latest` is the only lever, and it is untested |
| Pinata keeping the changelog's seen state on the host | It would have to guess a fresh interactive start from pi's flags (missing, in the first draft, `-ne`/`--no-extensions`, help, version and `config -l`) and record before pi had drawn anything. The extension knows whether it rendered, and write-back carries its file (3.5) |
| Showing the update block on `new` too | The variable lives for the whole pi process, so a later `/new` would show a stale block; the persistent line covers it (3.4) |
| A pinata-side cache of the `update.check` result, with a `ttlSeconds` field in the envelope | The first draft kept `<state>/update/check.json` keyed on pinata version, pi version and argv, and reused a result for its `ttlSeconds` (default 3600, capped at 86400). Dropped at the owner's request: he wants the check right before every session, and the simpler design. Without it there is no cache file, no TTL field, no key and nothing for `pinata install` to clear. A company that wants fewer calls throttles inside its own check, as AWS leaves caching to the `credential_process` helper ([industry.md](research/industry.md) section 2, "Best contract shape for a check command"; that survey also lists a cached result among the usual notice mechanics, "Shapes worth borrowing" 7). The cost is the check's latency at every interactive launch (3.2) |
| Validating the whole config before `pinata update` runs `update.command` | A broken config would leave no company update path (3.1) |
| `launcher/examples/company/` for the shipped example | A `.mjs` there adds a folder to the fixed launcher graph (`test/architecture.test.ts:221-243`, `:419`), and a launcher asset that removes the managed pi and writes user config conflicts with `launcher/CONFIGURATION.md:9` (pinata writes the config only in `pinata init`), `launcher/THREAT-MODEL.md:67` and the Files-written rule. Section 7, question 8 |

## 5. Delivery order

Each step ships alone and is useful without the next.

| # | Step | Files | Rules triggered |
|---|---|---|---|
| 1 | The company example and its docs | Recommended: a root `examples/company/` (the scripts in [example/](example/README.md), reworked), added to `package.json` `files`; `launcher/README.md` (a "Rolling out to a team" section that links it), root `ARCHITECTURE.md` and `STRUCTURE.md` | A root folder is outside the docs-sync rule and the launcher folder graph, but the `launcher/README.md` section triggers docs-sync for all five docs. What the tools would do with it, read from their configs: biome's `includes` is `**` minus a few, so it lints and formats the `.mjs` and `.json` files; `tsc` does not see it (`tsconfig.json` includes only `launcher`, `platform`, `extensions`, `test`); knip's `project` is `.ts` only, so it ignores the `.mjs`; nothing checks the `.sh` files. The CI pack check (`.github/workflows/ci.yml:25-28`) rejects only test, fixture and snapshot paths, so a `files` entry ships it. A test that runs `bash -n` and `node --check` on the scripts is worth adding. Open question 8. `docs: …` or `feat: …` |
| 2 | Adapter: `SessionInfo.reason` and `conversation`, `NoticeUi.showBanner` | `platform/pi-adapter/types/session.ts`, `types/host-ui.ts`, `runtime/host.ts`, new `ui/banner.ts`, conformance tests in `platform/pi-adapter/tests/` | Only the adapter imports pi. Not docs-synced (not under `extensions/` or `launcher/`), but the root `ARCHITECTURE.md` describes the adapter surface. `feat(adapter): …` |
| 3 | `update.check` and the `update-notice` extension | `launcher/config/` (spec, types, schema, key parity), `launcher/hostpi/types.ts` (`kind`), `launcher/cli/host-pi.ts` (launch id and signal race on `--no-sandbox`), `launcher/cli/launch.ts` (the check inside the `Promise.race`), a new `launcher/cli/update-check.ts` (the sandbox-write guard, its own runner, sanitising), `launcher/shared/command-runner.ts` (detached spawn, process-group kill), `launcher/shared/pi-env.ts`, `launcher/container/run-pi.ts`, `launcher/cli/commands/doctor*.ts`; `extensions/update-notice/`; `package.json` `pi.extensions`; `.github/workflows/ci.yml` (16); `test/architecture.test.ts` (16) | Docs-sync for `launcher/` (five docs plus `CONFIGURATION.md` for the keys, and `THREAT-MODEL.md` rows for: a config key that runs a program on the host at every launch, refused inside `sandboxWriteRoots` but not guarding what it sources or the clone's `.git/config`, the class of `THREAT-MODEL.md:92`; the notice variable, readable by every child of the sandbox pi, bash tool and MCP servers included; and the check's output reaching the terminal only after control characters are stripped) and for `extensions/update-notice/` (its README, ARCHITECTURE, STRUCTURE). Pinata writes no file for the check, so "Files written" does not change. The launcher folder graph (`test/architecture.test.ts:25-50`) does not change if the code stays in `cli/`. No provider names in the extension. `README.md:50` and `STRUCTURE.md:12` count sixteen. `feat(launcher): …` |
| 4 | `update.changelog` | `launcher/config/`, `launcher/cli/update-check.ts` (or a sibling), `launcher/shared/write-back-table.ts` (`pi-update-notice.json: { changelogSeen }`), `extensions/update-notice/` | Docs-sync for both units. The extension writes `<agent dir>/pi-update-notice.json`, inside the agent dir as the root rule asks; pinata writes no new file. `feat(launcher): …` |
| 5 | `update.command` | `launcher/config/` (a lenient reader for this one key), `launcher/cli/pinata/update.ts`, `launcher/cli/pinata/host.ts` (split `preflight`), and the `pi update` intercept if the owner decides so | Docs-sync for `launcher/`. `launcher/README.md:49` changes. `THREAT-MODEL.md`: a config key that runs a program from `pinata update`, under the same sandbox-write refusal. `feat(launcher): …` |

Steps 2 and 3 can land in one PR. Step 3 without step 2 would have nothing to draw with.

## 6. The example

[example/](example/README.md) is laid out as the company's internal repo. The scripts are **drafts**: checked with `bash -n` and `node --check`; `shellcheck` was not available. Only `lib/merge-config.mjs` and `check-update.mjs` were run, on temp files (section 8). When shipped they move, by the recommendation of section 5 step 1, to a root `examples/company/` (open question 8).

| File | What it is | Works with today's pinata |
|---|---|---|
| `versions.json` | The manifest: `pinata`, `pi`, and the `required` floor | yes |
| `install.sh` | The idempotent converge; `update.sh` runs it | yes |
| `update.sh` | `git pull --ff-only`, then `install.sh` | yes |
| `uninstall.sh` | `pinata uninstall`, then removes the company keys and a dangling managed-pi link | yes |
| `config.fragment.json` | The company's config keys, `update` among them | yes, except `update` |
| `settings.fragment.json` | Company defaults for pi's `settings.json`, set only where absent | yes |
| `lib/merge-config.mjs` | `apply` and `remove` for the config fragment (writes `update` only when the installed pinata's schema knows it, records what it set and removes it once the fragment drops it, has the installed pinata validate the result first); `defaults` for the settings fragment | yes |
| `check-update.mjs` | The `update.check` program: fetches at every run (5-minute back-off after a failed fetch), compares the passed versions with the remote manifest, prints the envelope | needs step 3 |
| `CHANGELOG.md` | The team changelog for `update.changelog` | needs step 4 |

## 7. Open questions for the owner

1. **Should "required" block?** Recommended: no, warn only. If yes, the industry shapes are a floor (Claude Code's `minimumVersion`) or a gate (`requiredMinimumVersion`; mise's `min_version = {soft, hard}`). A gate needs three more decisions:
   - which commands still run (Claude Code keeps `update`, `install` and `doctor`; here `pinata update`, `pinata install` and `pinata doctor`);
   - whether a failed check blocks (recommended: never);
   - whether `--no-sandbox` is gated too.
2. **The intercepted bare `pi update`** when `update.command` is set: leave it, route it to `update.command`, or set `PI_SELF_UPDATE_COMMAND` for that job (section 3.6). pi's behaviour with `selfUpdateCommand` when the pin equals pi.dev's latest is unverified.
3. **A sixteenth extension.** `update-notice` as proposed, or a different name. The count is written in five places (section 3.4).
4. **The changelog title.** A default of "Team changes", the file's first `# ` heading when present, or a `title` key (which would make `update.changelog` an object rather than a path).
5. **The check's environment.** The minimal list plus `SSH_AUTH_SOCK` and the proxy variables (section 2), recommended. Or the user's full environment, like `update.command`, which is simpler but lets more of the shell into a program that runs at every launch.
6. **Pi's own "What's New" in the sandbox** (section 2): fix separately, by writing `lastChangelogVersion` back by default.
7. **Smaller gaps** (section 3.8): whether to add `pinata --version --json`, a scriptable busy check (`pinata status --json` or `pinata busy`) and a declared pi range now, or leave them until a company asks.
8. **The example's home.** Recommended: a root `examples/company/` added to `files`, which keeps a script that removes the managed pi and writes user config out of the launcher's own assets and folder graph (section 4). Or kept out of the package and only linked from the docs.
9. **Changelog with write-back off.** As designed, pinata hands over no changelog when `writeBack.enabled` is false or the file is excluded (3.5). The alternative is to show it on every start in that case.

## 8. Not verified

- No pi was run. Everything is from reading pinata's code at `ef894f65` and pi 1.7.0's `dist/`, except the two runs below.
- `PINATA_USER_CONFIG=<file> pinata config`, with this checkout's `launcher/bin/pinata-dev.js` and an empty temp agent dir: a file with an unknown key exits 1 with `pinata: config: bogus is not a known key` and `hint: fix <file>`, a valid one exits 0, and the agent dir stayed empty.
- `lib/merge-config.mjs apply` and `remove` on temp files with that validator: first merge, a rerun that leaves `config.json` untouched, a fragment that drops a scalar and a host, a scalar the user changed (kept), an `update` the pinata does not know (refused, file unchanged, no draft left), an edited `id` rule (kept), and uninstall.
- `check-update.mjs` against a local bare repo as its remote: current and required envelopes without `ttlSeconds`, a failed fetch that writes `.state/fetch-failed` and answers from the last fetched manifest, a run inside the 5-minute back-off that skips the fetch, and a later successful fetch that removes the stamp. Not over ssh or a network. The shell scripts were never executed. No real machine, npm prefix, node manager or company repo was involved.
- The 128 KiB per-string environment limit at `execve` is general Linux knowledge; not checked in code or measured through colima's engine API.
- How long a warm launch spends before pi starts, and therefore how much of a 5 s check stays hidden: not measured. With no cache this matters at every interactive launch, so it should be measured before step 3 ships, along with how long the example's `git fetch` takes against a reachable host.
- The banner's look and placement: from reading pi 1.7.0's interactive mode, not from a terminal (the checklist in section 3.4).
- `selfUpdateCommand` and `PI_SELF_UPDATE_COMMAND`, and when pi runs them: read, not run.
- pi's `pi install` replacing the old pinata source in place: read from pi's code, not run.
- What pi's installer does when `~/.local/bin/pi` is pinata's link: not run. That pi's installer links `~/.local/bin/pi` to exactly `<agent dir>/bin/pi`, the string the example's `readlink` test compares with: inferred from `isManaged`, not read in pi's installer.
- How the check behaves without a terminal and over ssh: that `BatchMode=yes` and `GIT_TERMINAL_PROMPT=0` stop every prompt with stdin closed and the process detached, and that killing the process group reaches `ssh`: not run. Neither is the example's parse of the `pinata status` text.
- What biome, tsc, knip and the pack check would do with the example files: read from their configs (section 5, step 1), not run. The example files are under `future-plans/`, which biome ignores today.
- A `PI_INSTALLER_API_BASE` mirror as a pin: untested.
- `PINATA_ROOT=… pinata install --yes` creating the VM without a prompt on a fresh machine: read from `launcher/cli/pinata/install.ts:35-41`, not run.
- The node-manager pitfalls (nvm, Volta, asdf) come from the industry survey's sources, not from trying them.
- `npm ls -g --json` output shape on npm versions other than the one documented: not checked.
- Hosts other than macOS: not considered; pinata is documented for macOS only.
