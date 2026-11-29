# Company rollout: implementation plan

> Status: plan. Date: 2026-11-29. Implements [README.md](README.md); its section 6 is final. Read against pinata 1.2.1 and pi 1.7.0. "pi" below means `node_modules/@earendil-works/pi-coding-agent/dist/`.

Code style: no for loops, no comments, a blank line around each `if` and each call, variables declared just before use, short names. No new npm packages.

## Deviations

1. **The "required" line is set at every session start, not once.** `setNotice` notices are released at every `session_shutdown` (`platform/pi-adapter/ui/notices.ts`, `release`, called at `platform/pi-adapter/runtime/host.ts:359-364`). That includes `/new`, `/resume`, `/fork` and `/reload`, so a line set once at `startup` would disappear after `/new`.
   - While the status is `required`, the extension calls `setNotice` at every tui `session_start`.
   - The line stands alone: `Update required: <message>`, or `Update required` without a message.
   - Banners still show only at `startup`.
2. **A `changelog.id` over 512 characters drops the changelog.** The write-back skips values over `MAX_WRITE_BACK_CHARS` (`launcher/provision/write-back.ts:53-55`). Such an id would never reach the host, so the block would show at every launch. The parser drops only `changelog`; the rest of the result stays.
3. **`message` is optional.** `check-update.mjs` omits it for `current` (`example/check-update.mjs:37`). The parser, the banner and the notice all accept a missing message.
4. **The count of 16 has more places than README 2.6 lists.** Follow `.agents/skills/new-extension/SKILL.md` step 6 (`:124-142`) and its closing grep, with 15 and "Fifteen" in place of 14. The full set:
   - `package.json`: `pi.extensions` (`:61-77`), `keywords`, and one clause in `description`
   - `.github/workflows/ci.yml:29`
   - `test/architecture.test.ts:501`
   - `README.md`: `:7`, `:50`, and a bullet in the list near `:66`
   - `ARCHITECTURE.md`: `:3`, the "Who enforces what" bullets (`:39-43`), and the extension link list
   - `STRUCTURE.md`: `:13`, the extensions list (`:35`), and the `package.json` bullet (`:45`)
   - `skills/pinata/SKILL.md:3`: the description lists every extension. It is 585 characters now; `test/pinata-skill.test.ts` caps it at 1024.
   - `platform/extension-manager/ARCHITECTURE.md:17`: "Fourteen extensions pass one plugin" becomes "Fifteen".
5. **Step 1 does not trigger docs-sync.** `UNIT_PATH` in `test/docs-sync.test.ts` matches only `extensions/<name>/` and `launcher/`. Step 1 adds code only under root `examples/` and changes only docs under `launcher/`. Root `STRUCTURE.md` still gets one row for `examples/`.
6. **`examples/` is formatted by biome.** `biome.json` ignores `future-plans` but not `examples`, and `lib/merge-config.mjs` has lines over the 110-column `lineWidth`. Run `npx biome check --write examples/` once. tsc and knip do not see `examples/`.
7. **`startPi` has no write-back table.** The `allowlist` is local to `withSandbox` (`launcher/cli/launch.ts:677`). `startPi` recomputes it with `writeBackTableOf(context.effective.config.writeBack)`, which is pure (`launcher/cli/context.ts:17`).
8. **A required `SessionInfo.reason` breaks literals outside the adapter.** These need a reason:
   - `extensions/session-limits/tests/handoff.test.ts:16-25` (the `info` builder)
   - `test/framework/fake-host.ts:302-311` (the default `info`)
   - the second `sessionInfo` call at `platform/pi-adapter/runtime/host.ts:669`
9. **The settings layer has no string rule.** `SettingsRule` is number, list, choice or object (`platform/shared/plugin/settings-files.ts:7-17`). Read `changelogSeen` with `readText` (`:97`) and a guarded `JSON.parse`, and accept only a string.
10. **Merge tests set every key.** `COMPLETE_CONFIG` (`launcher/tests/config/merge.test.ts:11-52`) and "is a valid config that sets every key" (`:67-70`) need `update: { check, command }`.
11. **The reserved names are compared in order.** `launcher/tests/config/schema.test.ts:523-532` matches both schema enums against `LAUNCHER_SET_VARIABLES` with `toEqual`. Insert `PINATA_SESSION_NOTICE` at the same position in `launcher/shared/pi-env.ts:13-42` and in both enums: alphabetically, after `PINATA_SERVICES_HOST` (`:30`) and before `PINATA_STATUS` (`:31`).
12. **The guard sees only absolute items.** An argv item is checked only when it is an absolute path; there is no `PATH` lookup. The docs say the first item should be an absolute path.
13. **An existing example folder.** `launcher/examples/config.json` is cited at `launcher/STRUCTURE.md:14`, `launcher/README.md:259`, `launcher/CONFIGURATION.md:681` and `launcher/tests/config/load.test.ts`. Decision 5 stands; the rollout section links to both.

## Simplifications

1. **One variable for the reason.** Replace `let created = false` (`runtime/host.ts:180`, set at `:323`) with `let reason: StartReason = "startup"`. `sessionInfo(ctx, reason)` (`:62`) derives `created`, so code that reads `created` stays as it is.
2. **One nonce per process.** `globalRecord("banner", () => ({ nonce: randomUUID() }))`. Not the pid: the sandbox pi has the same pid in every container. A chat rebuild in the same process (`/tree`, `/reload`, compaction) draws the banner again on purpose, and no dedupe is added.
3. **One guard.** Export `refuseSandboxWritable(deps, config, key, argv)` beside `outsideRoots` (`launcher/cli/host-pi.ts:12-13`).
   - It takes the effective config the caller already holds and builds the reach as `sandboxReachOf` (`:15-24`) does, without loading the config again.
   - For each absolute item it checks the path and its real path against `sandboxWriteRoots`.
   - It throws `LauncherError("<key>: <item> is inside <root>, which a sandbox can write")`.
4. **The last result is read synchronously.** `notice()` reads `last-check.json` with `readFileSync`, and only when the run has not settled. `startPi` stays synchronous, so the gap after `signal.stop()` (`launch.ts:711`) does not grow.
5. **Reuse `signalGroup`.** `cli` may import `proxy` (`LAUNCHER_GRAPH`, `test/architecture.test.ts:26-50`). Export `signalGroup` from `launcher/proxy/sign-in.ts:79-89` through `launcher/proxy/index.ts`.
6. **Ship every example file in step 1**, `check-update.mjs` and `CHANGELOG.md` included. Pinata ignores them until step 3.
7. **The extension trusts the launcher's parse.** It does a guarded `JSON.parse` and checks that `status` is a string, so a hand-set variable cannot throw.
8. **Three source files in the extension.** `api/extension.ts`, `api/plugin.ts` and `core/settings.ts`, modelled on `extensions/model-default/` and `extensions/style/core/settings.ts:20-31`.
9. **Accepted:** an exit in the middle of `writeFileAtomic` can leave a `last-check.json.<pid>.<hex>.tmp` file (`launcher/shared/atomic-write.ts:30-48`). Nothing is added for it.

## Step 1: ship the example

**Add**
- `examples/company/`: the 11 files of `future-plans/company-rollout/example/`, moved with `git mv`. They are `versions.json`, `install.sh`, `update.sh`, `uninstall.sh`, `config.fragment.json`, `config.removed-keys.json`, `settings.fragment.json`, `lib/merge-config.mjs`, `check-update.mjs`, `CHANGELOG.md` and `README.md`.
- `test/examples.test.ts`, picked up by `test/*.test.ts` in `vitest.config.ts`:
  - `bash -n` on each `.sh`.
  - `node --check` on each `.mjs`.
  - A test of `lib/merge-config.mjs` on temp files. It runs `apply <config> <fragment> <removed> <repo> <node>` with no pinata argument, so the validator is skipped (`merge-config.mjs:54`), then `defaults <settings> <fragment>`. It asserts:
    - the merge
    - an idempotent second run
    - removed keys gone
    - pi settings set only where absent
- Shellcheck is not installed here and not in CI. It stays an optional local step.

**Change**
- `package.json` `files`: add `"examples"`.
- `launcher/README.md`: a "Rolling out to a team" section. It links `examples/company/README.md` and says `pinata update` installs `@latest` until step 4.
- `launcher/CONFIGURATION.md:15`: `PINATA_USER_CONFIG=<file> pinata config` validates a file (`launcher/cli/commands/config.ts:39-40`).
- `STRUCTURE.md`: a row for `examples/company/`.
- `future-plans/company-rollout/README.md`: re-point the `example/` links (`:3`, `:177-192`).
- `examples/company/README.md`:
  - fix its relative links after the move
  - say that a changelog heading (the `id`) must stay well under 512 characters

**Verify:** `npm run check`; `npm pack --dry-run | grep examples/company`.

## Step 2: adapter

**Add**
- `platform/pi-adapter/ui/banner.ts`: `createBanner(pi, state)` returns `{ show }`.
  - It calls `pi.registerEntryRenderer(BANNER_TYPE, render)` raw. Not through `tools/entry-renderers.ts:101-121`, which always pads and draws.
  - `render(entry, options, theme)` returns `undefined` for a foreign nonce, so pi adds no spacer (pi `components/custom-entry.js`; `interactive-mode.js:3304-3322`).
  - Otherwise it builds a `Container`. There is no spacer before the top border, since pi adds one above every entry.
    - `tone: "warning"`, as "Update Available" (pi `interactive-mode.js:4005-4024`): a warning `DynamicBorder`, a bold warning title (`Text(…, 1, 0)`), `Spacer(1)`, a muted `Markdown(markdown, 1, 0, getMarkdownTheme(), { color })`, and a warning border.
    - `tone: "plain"`, as "What's New" (`:650-686`): `DynamicBorder()`, a bold accent title, `Spacer(1)`, `Markdown`, `Spacer(1)`, `DynamicBorder()`.
    - Without `markdown`, the title and the spacer after it are left out.
  - The renderer gets the theme on every call, and `invalidate()` calls it again, so a theme switch recolours the block.
  - `show(banner)` does nothing outside `tuiContext(state)` (`ui/tui-context.ts`). Otherwise it calls `pi.appendEntry(BANNER_TYPE, { nonce, ...banner })`.
  - Imports: `DynamicBorder` and `getMarkdownTheme` from pi-coding-agent (`index.d.ts:37-38`); `Container`, `Markdown`, `Spacer` and `Text` from pi-tui.
- `platform/pi-adapter/tests/banner.test.ts`. `renderPiEntry` (`test/framework/pi/entry-rendering.ts:21-42`) goes through `entryHost`, the bridge the banner avoids. So the test captures the raw renderer instead:
  - It builds `createPiHost` on a stub `api` whose `registerEntryRenderer` records the renderer.
  - It calls the renderer with `livePiTheme` and `piKeyHints` after `initPiRenderTheme`.
  - Cases:
    - each tone draws border, title, body and border
    - a missing `markdown` leaves out the body
    - a foreign nonce gives `undefined`
    - `show` outside tui appends nothing

**Change**
- `platform/pi-adapter/types/session.ts:9-19`: add `StartReason` and `reason: StartReason` to `SessionInfo`.
- `platform/pi-adapter/types/host-ui.ts`: add `Banner { tone: "warning" | "plain"; title: string; markdown?: string }`, and `showBanner(banner)` in `NoticeUi`.
- `platform/pi-adapter/runtime/host.ts`:
  - `:62`: `sessionInfo(ctx, reason)`
  - `:180`: `let reason`
  - `:198`: `const banner = createBanner(pi, state)`
  - `:323`: `reason = event.reason`
  - `:609`: `ui: { ...createUi(…), showBanner: banner.show }`
  - `:669`: `sessionInfo(liveCtx(state), reason)`
- `platform/pi-adapter/index.ts:58-59`: export the `StartReason` and `Banner` types.
- `test/framework/fake-host.ts:302-311`:
  - default `reason: "startup"`
  - `start` accepts a reason
  - `ui.showBanner` pushes onto `host.banners`
- `extensions/session-limits/tests/handoff.test.ts:16-25`: `reason: "startup"`.
- `platform/pi-adapter/tests/host.test.ts:391`: also check `info.reason` for each pi reason.

**Docs:** `platform/pi-adapter/ARCHITECTURE.md` and `STRUCTURE.md`, and root `ARCHITECTURE.md` (the adapter surface). Docs-sync does not require these updates; they follow convention.

**Verify:** `npm run check`. The look itself is checked by hand (README section 8).

## Step 3: check, last result, variable, extension

**Add**
- `launcher/cli/update-check.ts`. `startUpdateCheck(deps, context, pi)` is async and returns `{ notice(changelog: boolean): string; failure(): string | undefined; stop(): void }`.
  - It awaits only two local steps:
    - `refuseSandboxWritable(deps, context.effective.config, "update.check", argv)`. A refusal becomes `failure()`, and nothing is spawned.
    - `launcherVersion()` (`launcher/cli/versions.ts:22`).
  - Then it spawns and returns without waiting. With no `update.check` it returns an empty handle.
  - The spawn uses `node:child_process` (a `spawn` parameter for tests, as at `proxy/start.ts:41,213`), with these options:
    - `detached: true`
    - `stdio: ["ignore", "pipe", "ignore"]`, so stderr can never block
    - `cwd: deps.home`
    - `env: { ...deps.env, PINATA_VERSION, PINATA_PI_VERSION: pi.version }`
  - Stdout is cut at 32 KiB. Past the cap, the group is killed and the run fails.
  - The 30 s timer is `unref`'d. The timer, the cap and `stop()` all call `signalGroup(pid, "SIGKILL")` (Simplification 5).
  - `parse(text)` works on stdout that is under the cap. It runs a guarded `JSON.parse`, then builds a fresh `{ status, message?, changelog?: { id, markdown, title? } }`:
    - `status` must be `current`, `available` or `required`.
    - `message` and `title` are optional strings; `id` and `markdown` are required strings in `changelog`.
    - A wrong type rejects the output, and unknown fields are dropped.
    - An `id` over `MAX_WRITE_BACK_CHARS` drops `changelog`.
    - Every string loses `[\u0000-\u0008\u000b-\u001f\u007f-\u009f]`, which keeps `\t` and `\n`.
  - On a valid result it keeps the fresh object and writes `writeFileAtomic(layout.update, JSON.stringify({ pinata, pi, result }))`. Errors are swallowed.
  - `notice(changelog)` returns `JSON.stringify` of the settled result. Before settling, it reads `last-check.json` when both versions match; a bad file counts as none. With `changelog` false it drops `changelog`. With nothing, it returns `""`.
  - `failure()` returns `update.check failed: <exit n | timed out | invalid output | refusal> (run it by hand to see why)` once failed, else `undefined`.
- `extensions/update-notice/`:
  - `index.ts`: `/** @public */ export { default } from "./api/extension.ts";`
  - `api/extension.ts`: `createManagedExtension({ namespace: NAMESPACE, root, plugins: [updateNotice] })`.
  - `api/plugin.ts`: `NAMESPACE = "pi-update-notice"`. `host.onSessionStart` is used as at `extensions/footer/api/plugin.ts:27`. It returns unless the mode is `tui`, then parses `PINATA_SESSION_NOTICE`:
    - `required`, at every start: `setNotice("update-notice", message ? \`Update required: ${message}\` : "Update required")`.
    - Only on `reason === "startup"`:
      - `available` or `required`: a warning banner, "Update Available" or "Update Required", with `markdown: message`.
      - A `changelog.id` other than the stored one: a plain banner titled `title ?? "Team Changelog"`, then `saveSeen(id)`. An error string from it goes to `notify`.
  - `core/settings.ts`:
    - `SETTINGS_FILE = "pi-update-notice.json"`
    - `readSeen(location)`: `readText(settingsPath(location, "user", SETTINGS_FILE))`, a guarded `JSON.parse`, and only a string `changelogSeen` (Deviation 9)
    - `saveSeen` uses `writeSettingsFile` in a `try` and returns an error string, as `extensions/style/core/settings.ts:26-31` does
  - `README.md`, `ARCHITECTURE.md` and `STRUCTURE.md`. ARCHITECTURE states the on-purpose redraw of Simplification 2.
  - `tests/update-notice.test.ts`, with `createFakeHost()`. Cases:
    - empty or absent variable
    - `available`, with and without a message
    - `required`: the notice on `new` and `reload` with no second banner
    - the changelog shown once, then stored
    - a stored id that matches
    - not tui
    - a malformed variable: nothing shown, no throw
    - a seen file with a non-string `changelogSeen`: treated as unseen
- `launcher/tests/cli/update-check.test.ts`. Real scripts run through `process.execPath`, as in `launcher/tests/cli/host-pi.test.ts`. Cases:
  - valid output settles and writes `last-check.json`
  - `{"status":"current"}` is valid
  - exit 1, invalid JSON, a wrong type and more than 32 KiB each fail
  - unknown fields are not carried
  - control characters are stripped and `\t` and `\n` kept
  - an id over 512 drops the changelog
  - a short injected timeout kills a `sleep` grandchild
  - an absolute argv item inside the workspace root is refused and not spawned
  - the file is read only on matching versions
  - `notice(false)` drops the changelog

**Change, config**
- `launcher/config/validate.ts`:
  - In `CONFIG_SPEC` (`:752-815`) add `update: shape({ check: argv, command: argv })`.
  - `argv` is `{ type: "array", items: text(withoutNul), check: command }`, the `ListCheck` at `:193-199`.
  - Both keys go in now, so step 4 adds no schema change.
- `launcher/config/types.ts:116-131,133-151`: `update?: { check?: string[]; command?: string[] }`.
- `launcher/schema/sandbox-config.schema.json`:
  - an `update` object near `setup` (`~:495`)
  - `pi-update-notice.json` in the `writeBack.exclude` enum (`~:878-885`)
  - the new reserved name in the `env.allow` and `env.set` enums (Deviation 11)
- Tests:
  - `launcher/tests/config/merge.test.ts:11-52,67-70` (Deviation 10)
  - `launcher/tests/config/schema.test.ts`: `:139-143` (key parity), `:523-532`, `:534-581`
  - validation cases: an empty argv, a NUL, a non-array

**Change, launch**
- `launcher/shared/state-layout.ts:105-140`: `update: join(stateDir, "update", "last-check.json")`.
- `launcher/shared/pi-env.ts:13-42`: `"PINATA_SESSION_NOTICE"` after `PINATA_SERVICES_HOST`.
- `launcher/shared/write-back-table.ts:68-105`: `"pi-update-notice.json": { changelogSeen: text }`.
- `launcher/proxy/sign-in.ts:79-89` and `launcher/proxy/index.ts`: export `signalGroup`.
- `launcher/cli/host-pi.ts`:
  - export `refuseSandboxWritable` (Simplification 3)
  - `runHostPi(…, env)` (`:65-71`) passes `{ cwd, env }` to `spawnHostJob`, which already takes `env` (`:54-63`)
- `launcher/cli/launch.ts`, `launch()` (`:764-788`):
  - An interactive launch is one where `isTerminal` (`deps.ts:57`) holds for both `deps.terminal.stdin` and `stdout`. Then `const check = await startUpdateCheck(deps, context, pi)`; otherwise an empty handle.
  - On the host branch, the check starts after `checkHostRoot`. On the sandbox branch, after `openContext`.
  - Each branch runs inside `try { … } finally { check.stop() }`.
  - Host branch: `writeNotices(deps, failures)`, then `runHostPi(…, { PINATA_SESSION_NOTICE: check.notice(true) })`.
- `launcher/cli/launch.ts`, `startPi` (`:748-762`):
  - It gains `check`.
  - `const seen = writeBackTableOf(context.effective.config.writeBack)["pi-update-notice.json"]?.changelogSeen !== undefined`
  - it adds `check.failure()` to the `writeNotices` list
  - `env: { ...sandbox.forwarded.env, PINATA_SESSION_NOTICE: check.notice(seen) }`
  - `doctor.ts:578` stays as it is.
- Tests:
  - `launcher/tests/cli/launch-wiring.test.ts`:
    - the variable is always set (`""` without a check)
    - no spawn without a TTY
    - a refusal printed before pi starts
    - `writeBack.enabled: false` drops the changelog
    - `stop` on a pi failure
  - `launcher/tests/cli/host-pi.test.ts`: `env` passed, and the guard on a path and on a real path.
  - The write-back row:
    - `launcher/tests/config/write-back.test.ts:20-27`
    - `launcher/tests/provision/sync.test.ts:250-257,535-541`
    - `launcher/tests/provision/write-back.test.ts:69-75` (its title moves from "five" to "six")

**Change, 16 extensions:** Deviation 4, then the grep from the skill and `npm pack --dry-run`.

**Docs**
- `launcher/README.md`: the rollout section gains `update.check`.
- `launcher/CONFIGURATION.md`:
  - an `update` section covering the envelope (`message` optional), 30 s, 32 KiB and the strip
  - the guard on absolute items only, with the first item absolute
  - an `id` well under 512 characters
  - the variable (`:489`) and the write-back file (`:405-407`)
- `launcher/ARCHITECTURE.md`:
  - the launch step and the variable (`:166`)
  - the write-back row (`:279`)
  - a "Files written" row (`:246-264`) for `<state>/update/last-check.json`. It is written when a check settles valid. `pinata restart` keeps it, since `launcher/cli/commands/restart.ts:15` removes only render, sync and `image.json`. `pinata uninstall` removes it with the state dir.
- `launcher/THREAT-MODEL.md`:
  - a host program at every interactive launch, guarded on absolute items only and blind to what it sources or to a `PATH` lookup
  - the variable readable by every child of pi
  - the strip
  - the write-back row (`:85`)
- `launcher/STRUCTURE.md`: `cli/update-check.ts`, and the write-back mention at `:328`.
- Root `ARCHITECTURE.md` and `STRUCTURE.md`.

**Verify:** `npm run check`. By hand:
- a launch with a stub check printing `required` and a changelog, in the sandbox and with `--no-sandbox`
- then `pi -r`: no block and no blank line

## Step 4: `update.command`

**Change**
- `launcher/cli/pinata/host.ts:35-55`: move the root check (`:36-38`) into an exported `refuseRoot()`, called first in `preflight`.
- `launcher/cli/pinata/update.ts:8-31`. After `isCheckout`, load the effective config with `loadEffectiveConfig({ env: deps.env, home: deps.home })`, with no `catch`, and take `argv` from `update.command`. When `argv` is set:
  1. `refuseRoot()`
  2. `await refuseBusy(deps)`
  3. `await refuseSandboxWritable(deps, effective.config, "update.command", argv)`
  4. `return deps.runner.spawnInteractive(argv[0], argv.slice(1), { cwd: deps.home })`

  Otherwise today's lines run unchanged.
- `launcher/tests/cli/pinata/` (the update test). Cases:
  - the command runs in home, and its exit code is returned
  - no npm call
  - a broken config is refused
  - a busy sandbox is refused
  - a writable path is refused
  - without a command, the npm path is kept

**Docs**
- `launcher/README.md:50` and the rollout section.
- `launcher/CONFIGURATION.md`: `update.command`, with its first item absolute.
- `launcher/ARCHITECTURE.md`: `:43-45`, and the `pinata update` line under "Files written".
- `launcher/THREAT-MODEL.md`: the same guard row.
- `launcher/STRUCTURE.md`, and root `ARCHITECTURE.md` and `STRUCTURE.md` (docs-sync).

**Verify:** `npm run check`. By hand, `pinata update` with an `update.command` that echoes.

## Order and commits

One commit per step, in this order. Steps 2 and 3 may share a PR.

1. `feat(examples): ship a company rollout example with pinned versions`
2. `feat(adapter): expose the session start reason and a banner block`
3. `feat(launcher): run a company update check and show its notice in the session`. This one commit includes the extension and the count of 16.
4. `feat(launcher): let pinata update run the company's update command`

A later fix is a new commit with its own subject.

## Out of scope

- README section 7: a doctor row, `--version --json`, a scriptable busy check, a pi range, `pinata config --check`.
- pi's "What's New" in the sandbox (decision 4).
- Pushing a late result into a running session.
- The intercepted bare `pi update`.
- Changes to `launcher/shared/command-runner.ts`, `container/run-pi.ts` or `launcher/examples/config.json`.
- Stubbed dry runs of `install.sh`, `update.sh` and `uninstall.sh`. Running the scripts on a real machine and the visual checks of README section 8 are manual.
