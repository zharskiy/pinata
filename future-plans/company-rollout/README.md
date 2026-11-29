# Company rollout: pinned versions, update notices and a team changelog

> Status: planned. Date: 2026-11-29. Read against pinata 1.2.1 and pi 1.7.0 (`node_modules/@earendil-works/pi-coding-agent/dist/`, below "pi"). Draft consumer scripts are in [example/](example/README.md).

## Goal

A company keeps every developer on the pinata and pi versions it chooses, not `@latest`:

1. A consumer-side install script with exact pins, from examples pinata ships.
2. Pinata runs a company-owned check; when an update is needed the session shows an "Update Required" block that looks like pi's own.
3. After an update the session shows the company's changelog once.
4. Optional: `pinata update` runs the company's update script.

No latency is added to a launch: the check runs in the background, and its result lands in this session or the next.

## 1. Facts the design uses

**Versions.**

- `pinata update` takes no arguments, loads no config and installs `@zharskiy/pinata@latest`, then runs the new copy's `pinata install --yes` (`launcher/cli/pinata/update.ts:8-31`).
- The host pi is pi's managed install first (`<agent dir>/install/managed-install.json`), the npm global pi only without one (`launcher/cli/host-pi.ts:26-36`, `launcher/hostpi/locate.ts:77-80`). No key or flag reverses that. pi's installer has no version parameter, so a pin means the npm pi and no managed install.
- The sandbox pi is built at the host pi's version (`launcher/image/Dockerfile:42-45`, `PI_VERSION`). Pinning the host pi pins the sandbox pi, unless `image.reference` is set.
- `pinata install` checks root, Node 22.19 and colima 0.9.0, installing colima with brew when it is missing (`preflight`, `launcher/cli/pinata/host.ts:35-55`), then refuses while sessions run (`refuseBusy`, `:57-63`). With a `workspaceRoot` in the config, or `--yes`, it asks nothing; without a root and without a terminal it fails with "has no workspaceRoot and PINATA_ROOT is not set" (`launcher/cli/pinata/install.ts:36-53`, `launcher/cli/setup/plan.ts:255-270`).
- `pinata uninstall` keeps the user config (`launcher/cli/pinata/uninstall.ts:187-191`). It puts back the managed pi link that `pinata install` replaced, even when its target is gone (`launcher/cli/pinata/shim.ts:77-104`), and a later `pinata install` refuses a `~/.local/bin/pi` that is neither pinata's link nor a live managed pi (`shim.ts:36-49`).
- An unknown config key stops every launch, and pinata migrates no keys (`launcher/CONFIGURATION.md:15`). `PINATA_USER_CONFIG=<file> pinata config` validates a file like a launch and starts nothing (`launcher/cli/commands/config.ts:39-40`, `launcher/shared/paths.ts:76`); run on this checkout, an unknown key exits 1 with `pinata: config: bogus is not a known key`.

**Running a program on the host.**

- `credentials.rules[].secret.command` is the precedent: an argv without a shell, 30 s timeout (`launcher/proxy/secrets/command.ts:5-9`).
- A sandbox can write the workspace root and the other `sandboxWriteRoots` (`launcher/workspace/sandbox-reach.ts:35-37`). `resolveJobPi` already refuses an npm pi there, checking the path and its real path (`outsideRoots`, `launcher/cli/host-pi.ts:12-13,33-35`).
- The CLI runner's base env is the whole `process.env`, and on timeout it kills only the direct child (`launcher/shared/command-runner.ts:50-80`).

**Where pi's environment is fixed.**

- Sandbox: `launch()` (`launcher/cli/launch.ts:764-788`) calls `withSandbox`, which races preparation against signals (`:698-701`), calls `signal.stop()` (`:711`) and awaits `use` (`:720`); its `finally` writes back and finishes the launch (`:721-745`). `use` is `startPi` (`:748-762`), which passes `env: sandbox.forwarded.env` (`:755`) to `runPi`. `execPi` sends `{ ...input.env, PINATA_LAUNCH_ID }` on the one pi exec (`launcher/container/run-pi.ts:150`). So a variable added in `startPi` reaches pi with no change to `run-pi.ts`.
- `--no-sandbox`: `runHostPi` passes only `{ cwd }` to `spawnHostJob` (`launcher/cli/host-pi.ts:65-71`); the runner merges `options.env` over the base env (`command-runner.ts:59`), so the user's shell env is inherited. Pinata has no signal listener on this path.
- `LAUNCHER_SET_VARIABLES` (`launcher/shared/pi-env.ts:13-42`) are refused in `env.set` and `env.allow` and never forwarded from the host.
- Interactive means stdin and stdout are terminals (`isTerminal`, `launcher/cli/deps.ts:57`; run-pi's own test, `run-pi.ts:48-49`).
- The render dir is one folder for the whole install (`launcher/shared/state-layout.ts:114`), rebuilt under `render.lock`, and its stale files are deleted by each launch (`launcher/provision/render.ts:261-269`).

**Session start in pi.**

- The reason is `"startup" | "reload" | "new" | "resume" | "fork"` (pi `core/extensions/types.d.ts:600-605`). Plain `pi`, `pi -c`, `pi -r` and `--session` all start with `startup` (pi `core/agent-session.js:230`, `main.js:368-382`); `/new`, `/resume`, `/fork` and `/reload` give the others (pi `core/agent-session-runtime.js:160,184,230`, `core/agent-session.js:3137`). So `startup` happens once per pi process.
- A custom entry appended at startup is drawn by `renderInitialMessages`, below restored history and pi's startup notices (pi `modes/interactive/interactive-mode.js:888-891`). It never enters the model's context.
- In a fresh session nothing is written until the first user message (pi `core/session-manager.js:800-820`). In a resumed session the file is already flushed, so an appended entry is written at once (`session-manager.js:681-693,808-826`).
- `notify` forces a dim or "Warning: " prefix, a widget is pinned above the editor, `setHeader` replaces pi's logo, and `sendMessage` enters the model's context (pi `interactive-mode.js:2461-2471, 2022-2055, 2149-2186`; `core/session-manager.js:179-183`). A custom entry with its own renderer is the only way to draw a block like pi's "Update Available".
- In the sandbox pi's own update check is off (`PI_SKIP_VERSION_CHECK: "1"`, `launcher/container/spec.ts:141`).

**The adapter today.**

- `SessionInfo` has no reason (`platform/pi-adapter/types/session.ts:9-19`); the adapter reduces it to `created = event.reason === "new" || event.reason === "fork"` (`platform/pi-adapter/runtime/host.ts:323`).
- The adapter's entry bridge always returns a component and defaults to `previousSession = true` (`platform/pi-adapter/tools/entry-renderers.ts:101-121`), so a renderer that must draw nothing has to be a raw pi renderer inside the adapter.
- `setNotice` gives a one-line keyed notice below the editor or in pinata's footer, cleared at shutdown (`platform/pi-adapter/ui/notices.ts`).

**Changelog state and write-back.**

- The sandbox's `settings.json` is rebuilt from the host file at every launch (`settingsFor`, `launcher/provision/sync.ts:170-190`), and the settings write-back list has neither `lastChangelogVersion` nor `extensionChangelogVersions` (`launcher/shared/write-back-table.ts:68-82`). pinata also rewrites package sources in the sandbox (`npm:x` becomes `npm:x@<host version>`), and pi keys "Extension Updates" on the source string. So pi's native package changelog never shows in the sandbox.
- A `pi-<name>.json` file named in `BUILT_IN_WRITE_BACK` is copied into the sandbox at each launch and written back three-way, key by key, at launch start and end (`launcher/shared/write-back-table.ts:22,68-105`, `launcher/provision/sync.ts:220-235`, `launcher/provision/write-back.ts:199-222`). A missing host file is created by the write-back.

## 2. Design

### 2.1 Config

```json
{
  "update": {
    "check": ["/opt/homebrew/bin/node", "/Users/me/.acme-pinata/check-update.mjs"],
    "command": ["/bin/bash", "/Users/me/.acme-pinata/update.sh"]
  }
}
```

- `update.check`: an argv run without a shell. Recommend an absolute first item. The timeout is fixed at 30 s, like a secret command.
- `update.command`: an argv that `pinata update` runs instead of its npm step (2.7).
- Both are read from the user config file only. Nothing in a project configures pinata (`launcher/CONFIGURATION.md:7-9`), and these keys run programs on the host.
- **Refused inside `sandboxWriteRoots`.** At every use pinata refuses an argv whose absolute items lie inside a sandbox-writable root, by path or real path, as `outsideRoots` does. Otherwise a sandboxed agent could rewrite what the next launch runs on the host. It is a refusal with a reason, not a silent skip. The guard cannot see what a script sources, nor the clone's `.git/config` (a hook or `core.fsmonitor` runs on `git fetch`), so the clone's location is the real control; the example refuses a clone under the workspace root, `PINATA_ROOT` or the agent dir.
- The keys go into `CONFIG_SPEC` (`launcher/config/validate.ts`), the schema file and its key-parity test, and `launcher/CONFIGURATION.md`.

### 2.2 The check

**How it runs.** New `launcher/cli/update-check.ts`.

- Only on an interactive launch, sandbox and `--no-sandbox` alike. `launch()` starts it right after `openContext`, and nothing awaits it.
- Spawned detached (its own process group), stdin ignored, stdout and stderr piped. It runs while pi owns the terminal, so it must never read or write it, and the terminal's Ctrl-C must not reach it.
- Working directory: the home folder.
- Environment: the launcher's `process.env` plus `PINATA_VERSION` (`launcherVersion`, `launcher/cli/versions.ts:22`) and `PINATA_PI_VERSION` (`HostPi.version`).
- On the 30 s timeout, and in a `finally` around both branches of `launch()`, `update-check.ts` kills the whole process group, so a `git` or `ssh` grandchild goes too. `launcher/shared/command-runner.ts` does not change.
- Accepted residual: on `--no-sandbox` a `SIGTERM`, `SIGHUP` or `SIGKILL` to pinata ends it without the `finally` (it has no listeners there), and so do a crash or a sandbox-path `SIGKILL`. The detached check then runs until it ends by itself. A company check should bound its own network calls; the example's fetch has a 3 s timeout.
- `pinata doctor` also calls `withSandbox` (`launcher/cli/commands/doctor.ts:578`) and never starts a check.

**What it prints.** One JSON value on stdout:

```json
{
  "status": "available",
  "message": "The team is on new versions. Run `~/.acme-pinata/update.sh`.",
  "changelog": { "id": "2026-11-20: pinata 1.2.1", "markdown": "## 2026-11-20: pinata 1.2.1\n\n- …" }
}
```

- `status`: `current`, `available` or `required`. `message`: markdown, the block's body. `changelog`: optional, independent of `status`.
- Unknown fields are ignored. A missing or unknown `status`, or a field of the wrong type, rejects the output.
- One cap: 32 KiB for the whole stdout. Control and escape characters are stripped from every string, keeping newlines, so the check cannot drive the terminal.
- Non-zero exit, timeout or invalid output: no notice from this run. When the failure lands before pi starts, pinata prints one stderr line (`pinata: update.check failed: exit 1 (run it by hand to see why)`). A later failure is dropped silently; pinata never writes over pi's screen.

### 2.3 The last result

`<state>/update/last-check.json` = `{ "pinata": "1.2.1", "pi": "1.7.0", "result": { … } }`.

- Written with `writeFileAtomic` (`launcher/shared/atomic-write.ts:30`) when a run settles with a valid result. Concurrent launches each write; the last writer wins. Nothing locks it.
- Read when pi's env is fixed, only when this launch's run has not settled by then, and only when both versions equal the installed ones. An unreadable or odd file counts as no file.
- So on a warm launch a new release usually shows one launch late; the first launch after an update shows nothing unless its own run lands in time.
- It needs a `launcher/ARCHITECTURE.md` "Files written" row and a `state-layout.ts` entry. `pinata uninstall` removes it with the state dir (`uninstall.ts:147`); `pinata restart` keeps it.

### 2.4 Host to session: `PINATA_SESSION_NOTICE`

- JSON, the envelope of 2.2, or an empty string when there is nothing. Always set, on both paths, so a stale value from the user's shell is never shown.
- Sandbox: `startPi` reads synchronously whether the run has settled and adds the variable to `env`; no await, so the gap between `signal.stop()` and run-pi's listeners stays as it is. `--no-sandbox`: `runHostPi` gains an `env` argument and passes it to `spawnHostJob`.
- Added to `LAUNCHER_SET_VARIABLES`, and to both docs that list launcher-set names.
- On the sandbox path, when the effective write-back table has no `pi-update-notice.json` `changelogSeen` (`writeBack.enabled: false`, or an exclude), the launcher drops `changelog`: the seen id could not reach the host, so the block would show at every launch. On `--no-sandbox` the extension writes the host file directly, so nothing is dropped.
- Every child of pi inherits the variable, the bash tool and MCP servers included. The check must not put anything in it that the sandbox may not see. The 32 KiB cap stays far below Linux's 128 KiB per environment string.

### 2.5 Adapter

In `platform/pi-adapter/`, tests in `platform/pi-adapter/tests/`.

- `SessionInfo.reason: StartReason` (`"startup" | "reload" | "new" | "resume" | "fork"`), set at `runtime/host.ts:323`.
- `showBanner({ tone, title, markdown })`, a no-op outside `tui`. It appends a `pi-adapter:banner` custom entry carrying a process-local nonce. A raw pi entry renderer, registered once with `previousSession` off, returns nothing for a nonce this process did not append, so a later process draws nothing and leaves no blank line. Otherwise it builds the block inside `render` from the passed theme: border, bold title, Markdown body, border. `tone: "warning"` copies "Update Available" (warning borders and title, muted body); `tone: "plain"` copies "What's New" (`border` colour, bold accent title).

### 2.6 Extension `update-notice`

The sixteenth extension, `extensions/update-notice/`. At `session_start`, when `mode` is `tui` and `reason` is `startup`, it reads `PINATA_SESSION_NOTICE`. Absent or empty: nothing.

- **Update block.** For `available` a warning banner titled "Update Available", for `required` one titled "Update Required"; the body is `message`. For `required` also `setNotice("update-notice", …)`, a persistent line for the rest of the process.
- **Changelog block.** When `changelog` is present and its `id` differs from the stored one (no stored id counts as different), a plain banner with a fixed title ("Team Changelog", open question 3) and the entry's markdown. It then stores the id in `<agent dir>/pi-update-notice.json` (`{ "changelogSeen": "<id>" }`). Shown once per id, whatever `status` is.
- `BUILT_IN_WRITE_BACK` gets `"pi-update-notice.json": { changelogSeen: text }`, so the id returns to the host. Two sessions that store different ids keep the host value; the worst case is a changelog shown twice.
- `startup` comes once per pi process, so no guard variable is needed, and `/new` or `/reload` never repeat a block.
- In a resumed session (`pi -c`) the entry goes into the existing session file at once, so one small line is added per launch while a notice or an unseen changelog is pending. It never enters the model's context, and later processes do not draw it. A fresh session that is quit without a prompt writes nothing.
- Pinata code never runs in subagent sessions (`insideChildSession()`), and print, json and rpc modes are not `tui`.

The package count moves from 15 to 16 in `package.json` `pi.extensions`, `.github/workflows/ci.yml:29`, `test/architecture.test.ts:501`, `README.md:50`, `STRUCTURE.md:13` and `STRUCTURE.md:52` (knip entries).

### 2.7 `pinata update` with `update.command`

Smallest branch in `launcher/cli/pinata/update.ts`:

1. Keep the `isCheckout` refusal.
2. Load the config through normal validation (`loadEffectiveConfig`, as `launcher/cli/host-pi.ts:16` does, without its `catch`). A broken config then stops `pinata update` with the usual `fix <file>` message. Today `pinata update` works with a broken config; falling back to `@latest` instead would undo the company's pin.
3. When `update.command` is set: refuse root, `refuseBusy`, apply the `sandboxWriteRoots` guard, then `deps.runner.spawnInteractive(argv[0], argv.slice(1), { cwd: home })` with the full env, and return its exit code. Skip `requireJobPi` and the rest of `preflight`: the script may be what installs pi, and its `pinata install` checks again. The root check is the first statement of `preflight`; move it into an exported `refuseRoot` that `preflight` calls.
4. Otherwise run today's path unchanged.

Not addressed: the intercepted bare `pi update` still runs the host pi's own update.

## 3. Do not

- Use the render dir as the channel: it is shared by every launch and each launch deletes the others' files (`render.ts:261-269`).
- Rely on pi's native package changelog in the sandbox: its seen state is not written back and its key changes with every update (section 1).
- Await the check before pi starts: the owner asked for no added latency.
- Push a late result into a running session: pi's env is fixed at start, and a second channel plus a watcher is not worth it for an update notice. A late result reaches the next launch.
- Put the company clone inside the workspace root, `PINATA_ROOT` or the agent dir: a sandbox could rewrite what pinata runs on the host.
- Draw the banner with `notify`, `sendMessage` or a widget: wrong look, model context, or pinned over the editor (section 1).
- Honour `update.*` from a project's `.pi/`: a cloned repo could run a program on the host.

## 4. Delivery order

Each step ships alone.

| # | Step | Files | Docs and tests |
|---|---|---|---|
| 1 | Shipped example and docs for the pin-by-hand flow | `examples/company/` (the scripts of [example/](example/README.md)), `package.json` `files`; `launcher/README.md` ("Rolling out to a team"); `launcher/CONFIGURATION.md` (document `PINATA_USER_CONFIG=<file> pinata config` as the way to validate a file) | Docs-sync for `launcher/`: its README, ARCHITECTURE, STRUCTURE and the root ARCHITECTURE and STRUCTURE. A test that runs `bash -n` and `node --check` on the scripts. biome lints the `.mjs` and `.json`; tsc and knip do not see them. `docs:` or `feat:` |
| 2 | Adapter: `SessionInfo.reason`, `showBanner` | `platform/pi-adapter/types/session.ts`, `types/host-ui.ts`, `runtime/host.ts`, new `ui/banner.ts`; conformance tests in `platform/pi-adapter/tests/` (entry not in context; drawn once at startup; a foreign nonce draws no row) | Root `ARCHITECTURE.md` (adapter surface). `feat(adapter):` |
| 3 | `update.check`, the last result, `PINATA_SESSION_NOTICE`, `update-notice` with the changelog block | `launcher/config/` (spec, types, schema, key parity), new `launcher/cli/update-check.ts` (guard, spawn, group kill, parse, strip, `last-check.json`), `launcher/cli/launch.ts` (start, `finally`, the read in `startPi`), `launcher/cli/host-pi.ts` (`env` on `runHostPi`), `launcher/shared/state-layout.ts`, `launcher/shared/pi-env.ts`, `launcher/shared/write-back-table.ts`; `extensions/update-notice/`; the count of 16 (2.6) | Docs-sync for `launcher/` and `extensions/update-notice/`. `CONFIGURATION.md` for the key. `THREAT-MODEL.md`: a key that runs a program on the host at every interactive launch, refused inside `sandboxWriteRoots` but blind to what it sources; the variable readable by every child of pi; control characters stripped. "Files written" row for `last-check.json`, and `pinata restart`'s kept list. `feat(launcher):` |
| 4 | `update.command` | `launcher/config/`, `launcher/cli/pinata/update.ts`, `launcher/cli/pinata/host.ts` (`refuseRoot`) | Docs-sync for `launcher/`; `launcher/README.md:50`; `THREAT-MODEL.md` row under the same guard. `feat(launcher):` |

Step 3 needs step 2; they can land in one PR.

## 5. The example

[example/](example/README.md) is laid out as the company's internal repo. When shipped it moves to `examples/company/` (open question 5).

| File | What it is | Needs |
|---|---|---|
| `versions.json` | `{ pinata, pi, required }` | today |
| `install.sh` | Refuses a sandbox-writable clone and running sessions; auth placeholder; stops with the removal commands when a managed pi exists; `npm install -g` of both pins; config merge; `pinata install` (`--yes` with a root); pi settings defaults | today |
| `update.sh` | `git pull --ff-only`, then `install.sh` | today |
| `uninstall.sh` | `pinata uninstall`, then a dangling `~/.local/bin/pi` link; keeps the config and pi | today |
| `config.fragment.json` | Company config keys. Carries no `update` block, because today's pinata refuses it; the example README shows the block to add once the pinned pinata knows the key | today |
| `config.removed-keys.json` | Dotted keys deleted from every user's file, for keys the pinned pinata no longer knows | today |
| `settings.fragment.json` | pi settings defaults, set only where absent | today |
| `lib/merge-config.mjs` | `apply`: deep merge, arrays unioned (same `id` replaces), `update` replaced whole, removed keys deleted, draft validated with the installed pinata before rename. `defaults` for pi settings | today |
| `check-update.mjs` | `git fetch` (3 s, no prompts), reads `@{upstream}:versions.json`, exact compare with `PINATA_VERSION` and `PINATA_PI_VERSION`, prints the envelope with the working tree's top `CHANGELOG.md` entry | step 3 |
| `CHANGELOG.md` | The team changelog; each `## ` heading is an entry's id | step 3 |

`install.sh` leaves Node, colima and root to `pinata install`'s `preflight`. Its busy check reads the `Launches:` row of `pinata status`, which is human text; `pinata install` refuses again, but only after npm has replaced the packages.

## 6. Open questions

1. **Should "required" block the launch?** Designed: warn only. A gate would need to decide which commands still run, whether a failed check blocks (recommended never: a flaky network would stop every developer) and whether `--no-sandbox` is gated.
2. **The sixteenth extension** and its name, `update-notice`.
3. **The changelog block's title.** Proposed: "Team Changelog". It must never be "What's New", which is pi's.
4. **pi's own "What's New" in the sandbox** never shows once after an upgrade, since `lastChangelogVersion` is not written back. Fix separately, by adding it to the default write-back list.
5. **Where shipped examples live.** Recommended: a root `examples/company/`, outside the launcher's fixed folder graph (`test/architecture.test.ts`) and its Files-written rule.
6. **A notice one launch late** on a warm launch. Recommended: accept it as the price of no added latency.

## 7. Deferred

- A `pinata doctor` row for the check.
- `pinata --version --json`.
- A scriptable busy check.
- A declared pi compatibility range.
- `pinata config --check`.

## 8. To verify during implementation

Run in this pass: `bash -n` on the three scripts, `node --check` on the two `.mjs`; `lib/merge-config.mjs` on temp files with this checkout's `launcher/bin/pinata-dev.js` as the validator (first install, idempotent rerun, removed keys, a rejected result that leaves the file untouched, today's pinata refusing `update`, pi settings defaults); `check-update.mjs` against a local bare remote (current, available, required, the top changelog entry after a pull, an unreachable remote answering from the last fetched manifest); `pinata status` with a temp agent dir, to see the `Launches:` row. No pi was run; the shell scripts were not executed.

Still to check:

- The banner's look and placement in a real terminal: order below pi's startup notices; borders and spacing next to a real "Update Available" (unset `PI_SKIP_VERSION_CHECK` on a host with an old pi); a theme switch recolours it; fullscreen and regular mode; narrow terminals; nothing in `pi -p`, `--mode json`, rpc or subagents; a later `pi -r` draws no block and no blank line.
- That `main.js:368-382` gives `startup` for `-c`, `-r` and `--session` in every case.
- That killing the process group reaches `ssh`, and that `BatchMode=yes` and `GIT_TERMINAL_PROMPT=0` stop every prompt with stdin closed.
- How often a warm launch's check settles before pi starts, to say in the docs how often a notice is one launch late.
- That `writeBackTableOf` (`launch.ts:677`) yields no `pi-update-notice.json` entry when `writeBack.enabled` is false.
- `install.sh`, `update.sh` and `uninstall.sh` on a real machine: npm prefix permissions, a node manager, a managed pi present, `PINATA_ROOT` with `--yes` on a fresh machine.
- What pi's installer does when `~/.local/bin/pi` is pinata's link.
