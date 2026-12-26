# pinata architecture

Pinata is the host side that runs pi in one container per launch on a Colima VM and keeps credentials and network access on the host. It ships two commands: `pi` and `pinata`.

Users read [README.md](README.md); keys are in [CONFIGURATION.md](CONFIGURATION.md), threats and accepted risks in [THREAT-MODEL.md](THREAT-MODEL.md).

## How it fits

1. `cli/intercept.ts` and `cli/host-routes.ts` run host jobs (`install`, `update`, `mcp login`, `auth`, help, `--version`, ...) with the host pi and stop.
2. `cli/core/context.ts` finds the folder, loads the one user config and checks `workspaceRoot` and the git dirs before any VM work.
3. The launch registers under the folder's preparation lock, so stop, restart and uninstall count it while it prepares.
4. `cli/core/vm.ts` builds the share list and reconciles the VM's shares and size in at most one restart.
5. `cli/core/derive.ts` turns the host pi files into placeholder copies and credential rules, reads the git identity, and collects the CAs.
6. The proxy and the image are ensured in parallel with the render dir; the install's network, relay and services follow under the ground lock.
7. The container is created under the agent lock, volumes are handed to `pi`, seeded, and `setup` runs.
8. The agent files sync: write-back to the host first, then host settings into the volume, then missing extensions install.
9. `container/run-pi.ts` runs pi through exec with the clipboard bridges.
10. The end prints blocked hosts, writes back, removes the container and runs the sweep.

## Blocks

Each top-level folder is a block that others reach only through its `index.ts`; `bin/` reaches only `cli/main.ts`. A block imports lower-row blocks and `../shared/helpers/index.ts`, never a block of its own row:

```
bin
cli
image   container   provision   proxy
workspace   hostpi
config   grants   launches   vm   engine
shared
sandbox-contract
```

`vm/` and `engine/` never meet: `vm/` hands over the socket, host alias and hints, and `cli/core/backend.ts` joins the two.

| Block | Code goes here when it decides | Owns alone | Knows nothing of |
| --- | --- | --- | --- |
| `sandbox-contract/` | a variable pinata sets in the sandbox | the sandbox variables, the update notice's shape | the rest |
| `shared/` | a format or primitive that decides nothing and that blocks of different rows use (`settle.ts` serves `cli/` alone) | errors, paths and the state layout | any other block |
| `config/` | what the user may set and what may flow back from the sandbox; it decides, never acts | loading, validating and defaulting the user config, `vm.*` keys included; the home folders no mount target enters, overlapping the mount guard's; `write-back-table.ts`, the ceiling on what may flow back | Colima, launches; of the engine only the separators its mount syntax reads |
| `grants/` | which hosts a repository may reach | the grant store | launches |
| `launches/` | which launches are live | the launch registry and its lock | grants |
| `vm/` | anything Colima or Lima | the VM's start, shares, size, trust store and file cache, the profile, every Colima command and sentence | the engine API; it may name the engine's socket and services inside the VM |
| `engine/` | a Docker Engine API call over a socket it is handed | the engine client, its calls for containers, exec, images, networks and volumes, the relay, labels, the install id and the network, relay and services-alias names | Colima |
| `workspace/` | which host paths enter the sandbox | launch folder discovery, `workspaceRoot`, the sandbox-writable roots, the mount guard of host paths | the engine API, though it guards the user's `DOCKER_HOST` socket as a host path; of `vm/` it uses only the share rules |
| `hostpi/` | how host pi files become placeholders and rules | finding the host pi, the derivers, the git identity | `vm/`, the engine |
| `image/` | the sandbox image | the Dockerfile and its context, build, image trust and prune | `vm/` |
| `container/` | one agent container and the pi run in it | spec, creating and seeding the volumes, services, clipboard bridges, the pi exec | `vm/` |
| `provision/` | that the render dir and the agent volume match the host | render, the files inside the agent volume, write-back, package pinning and install | `vm/` |
| `proxy/` | the egress proxy daemon | policy, TLS interception, secret sources, host MCP routes and sign-in, idle stop | `vm/`, the engine |
| `cli/prompt/` | a terminal widget or text form; reached only through `index.ts` | prompts, line editing, terminal style | the rest of `cli/`, blocks but `shared/`, `PINATA_*` variables |
| `cli/core/` | a launch step, or an operation two commands share | the launch pipeline, locks with their waiting lines, the sweep, the ground teardown, the composer `backend.ts` | any command, `setup/`, `pinata/` |
| `cli/` surface | a command a user types: entry files and host jobs, `commands/` (sandbox commands), `setup/` (`pinata init`), `pinata/` (install, update, uninstall) | parsing and output of each command | - |

| Rule | Checked by |
| --- | --- |
| Each block and each `cli/` node imports exactly the edges `LAUNCHER_GRAPH` and `CLI_GRAPH` list, and each block edge points to a lower row of `LAUNCHER_ROWS` | `test/architecture.test.ts` |
| Shipped code imports only by a plain string literal, outside `hostpi/*.mjs` | `test/architecture.test.ts` |
| Only `vm/` holds Colima knowledge, apart from `.colima` among the protected home folders; the rest prints what `vm/` exports | `test/architecture.test.ts`; lint in TS and JS, by `test/lint/launcher-vm.grit` |
| Only `engine/` holds Docker Engine API names | `test/architecture.test.ts`; lint in TS and JS, by `test/lint/launcher-engine.grit` |
| The sandbox variables are named only in `sandbox-contract/`, which no extension imports; an extension's `PI_<EXTENSION>_*` names appear only in that extension | `test/architecture.test.ts`, `test/sandbox-settings.test.ts`; lint by `test/lint/sandbox-contract.grit` in TS and JS and in `launcher/`, `pi-extensions/platform/` and `shared/` by `test/lint/extension-variables.grit` |
| No extension name or key appears in launcher code or schema; the user config declares them, as the rollout example's `examples/company/config.fragment.json` does, matched to each extension's settings | `test/architecture.test.ts`, `test/write-back.test.ts`; lint in TS and JS, by `test/lint/launcher-extension-names.grit` |

## Non-obvious files

| File | Job |
| --- | --- |
| `cli/core/ground.ts` | the ground lock and the install-wide teardown |
| `cli/core/release.ts` | what the uninstall and restart release under the preparation, ground and registry locks |
| `cli/core/busy.ts` | `busyLaunches` (this state dir) versus `vmSessions` (adds other installs' running agents) |
| `cli/core/prepare.ts` | the preparation and agent locks, and the `setup` commands |
| `cli/commands/tls-probe.ts` | a script run as its own Node process on the host and inside the container |
| `cli/pinata/shim.ts` | `~/.local/bin/pi`, the script, and the pi link it may replace and restore |
| `vm/vm-decision.ts` | the one VM decision shared by a launch and `pinata init` |
| `workspace/sandbox-reach.ts` | `sandboxWriteRoots` and `hostLinkGuard` |
| `hostpi/provider-hosts.mjs` | runs against the host pi's own packages; nothing imports it |
| `shared/process-group.ts` | `signalGroup`, which signals a whole process group |
| `shared/pi-env.ts` | pi variables pinata sets, refused in `env.set` |

## Invariants

- No real secret enters the container: derivers and renderers take placeholders (`pinata-` plus a salted hash; keeps `sk-ant-oat` or `sk-` and JWT claims pi reads), the proxy never substitutes in a query or body, scrubs secrets from response headers; `tests/support/expect-no-leak.ts` checks specs, argv, env, stdin and render files.
- The container's only way out is the install's proxy through the relay, on an internal network with an isolated gateway; the SNI check and the private-range deny are always on.
- `workspaceRoot` is never the home or above it, holds no protected path, and holds the git dir and common dir of every launch folder. It is mounted read-write whole, since a file bind is bypassed by letter case.
- Host executables and inputs (host pi, git, the `update.check` and `daily` argvs, `mcp.json`) must lie outside the sandbox-writable roots by path and by real path. A local `pi install` source inside them only gets a warning.
- Intercepted host jobs that load settings run in an empty `<state>/mcp-login-<random>/` folder, so a project's `.pi/settings.json` (`npmCommand`) never runs on the host. `pi list`, `mcp list`, `config -l` and `install -l` stay in the sandbox for the same reason.
- Liveness is pid and process start time, never a timer, so a sleeping Mac or a stopped pinata keeps its sandbox. The start time is `ps -o lstart=` in UTC on macOS, so neither a clock step nor a time-zone change touches it.
- Locks nest in one order: preparation, ground, registry, or preparation, agent, sync or render. The VM lock and the seed locks are leaves, and the ground teardown only tries the build lock; the registry lock holds nothing else except in the uninstall and restart, which take ground, registry, then VM around `colima delete` so no launch registers meanwhile.
- The preparation, ground and agent locks have no timeout, since `setup` and the extension install may take as long as they need; the preparation lock keeps two sessions from running `setup` against one repository's volumes at once.
- Every removal re-checks liveness under its lock; the sweep and other opportunistic removals take a lock only when it is free and never wait on a preparing launch.
- `ensureRunning` checks the engine only under `vm.lock`, so a launch that registers while another launch or `pinata init` restarts the VM waits for that restart instead of building on a VM that is going down.
- The entrypoint makes `auth.json` a 0444 copy because pi locks it through its resolved path, which would land in the read-only render dir. It places links by atomic rename with retries because containers of one install start concurrently.
- Root execs send `ROOT_EXEC_ENV`, which empties the loader variables, because the engine merges the container's env (an `LD_PRELOAD` from `env.set`) into every exec.
- The engine creates volume roots root:root 0755, so the agent container and the pod hand them to `1000:1000` with `CHOWN`; without that neither could write. `PINATA_AWAIT_HANDOVER` makes the entrypoint wait for the hand-over, since it may link a tool file into a folder that holds a volume (`~/.m2/settings.xml` beside `~/.m2/repository`).
- The sandbox environment is the table in `sandbox-contract/`: what every container gets, the launch id (16 hex) on pi's exec and the setup exec, and the update notice on pi's exec. An extension ignores a value it cannot use.
- An extension reads `PINATA*` never; `env.set` copies `PINATA_LAUNCH_ID` or `PINATA_SESSION_NOTICE` into its own variable (`$NAME`), so pinata names no extension variable. Extensions of earlier releases also read the `PINATA_*` names directly.
- Pinata never installs, updates or removes pi or its packages. The install kind is a file check: a checkout holds `.git`, a project install lies under a `node_modules` beside a `package.json`, else `npm install -g`. A project install runs the pi Node resolves from its real folder, so no other pi replaces it, and a refused one stops the launch; otherwise pi's managed install, else the `npm install -g` pi. Never a `PATH` or `npm link`ed pi, nor a checkout's own.
- A project install's `pi` script, `pinata` link and git include use `<project>/node_modules/@zharskiy/pinata`: pnpm deletes the real, versioned folder at the next bump.
- `pinata init` is the only writer of `config.json`, only on the user's command, only its owned keys, and it re-reads the file before writing.
- A pod is never restarted while a service may use it, since removing it ends every service's network namespace.
- With `update.check` set, each sync writes the host pi version as `lastChangelogVersion` into the volume's `settings.json`, so pi in the sandbox does not show its changelog at every launch.
- The update check runs in its own process group, which is not signalled once the check has closed, since the group id may be reused. Its timer and kill end with the launcher, so a launcher killed by a signal leaves the check running until it exits.
- `~/.local/bin/pi` is a `sh` script, not a link: when a Node version manager removed the Node that held the launcher, the shell skipped a dangling link and ran another `pi` on `PATH`.
- The git block keeps a host `git status` from rewriting `.git/index` while git in the sandbox works on it (`core.checkStat=minimal`, `core.trustctime=false`). It goes at the start of the global config so the user's later values win.
- Shell rc files are read and written as latin1 so their bytes stay as they are.
- `install-failed.json` holds the SHA-256 of each source, not the source, so no credential in a source URL lands there.

### VM and Colima

- Colima never starts without the share list, since colima with no mounts shares the home; no hint ever says a bare `colima start`, which would create the profile with colima's defaults (size, VM type, no mounts) that `pinata init` never revisits. Every `colima` command that touches the profile runs with `COLIMA_HOME` set to `~/.colima`; only the install's `colima version`, `docker --version` (colima's docker runtime needs it on `PATH`) and their `brew install` run in the user's environment.
- A share that colima mounts at another path in the VM counts as different from the list, so that VM is restarted to the list.
- A size-only restart passes no `--mount`, so the shares in `colima.yaml` stay. `vm.memoryGiB` is bounded by the host's memory less 2 GiB at launch, init and doctor, while the static validator keeps fixed bounds, since the same file may be valid on another Mac.
- `tls.extraCa` certificates go into the VM trust store so the engine can pull through an inspecting proxy. That restarts `containerd` and `docker`, which ends every container in the VM, so it runs only when no other launch is live. Certificates and the marker reach the VM on stdin, never in a command line.
- The trust-store marker in the VM is written after the engine restart: a failure before it leaves no marker, so the next launch retries, while an engine still down after the wait stops the launch with the marker in place.

### Host pi lookup

- `npm root --global` runs from the home folder, so no project `.npmrc` sets the prefix. The check that the host pi lies outside the sandbox-writable roots runs at lookup, not again when the proxy reruns `HostPi.command`.
- Nothing records which pi was picked, only what it was used for (the image's pi version, the proxy input's pi command), so a host pi update rebuilds the image at the next launch and restarts the proxy only at the next launch that is alone in the repository.

### Proxy

- The proxy token travels as a raw-socket preamble written by the relay, never as `Proxy-Authorization`. It never enters the agent container, and the relay script deletes its env var at start.
- The relay serves only clients inside the install network's subnet, so a container on the default bridge cannot use it.
- The proxy answers `/healthz` and `/denials` as plain requests and refuses every other one, so the agent can read the denial list through the relay and nothing more. `NO_PROXY` includes `pinata-proxy` so clients ask those routes without proxying to the proxy.
- Nothing bounds a response once the handshake is done, since LLM streams run long.
- The CA and leaves are dated an hour back to absorb VM clock lag; a leaf lasts 397 days. A leaf's key is written briefly under the state dir for openssl to sign and kept in memory after.
- Host MCP routes take their target only from the route and strip `Origin`, `Referer` and forwarding headers.
- A secret source answers from its cache until the upstream returns `401`, which drops the cached value. A host sign-in state (signed out, sign-in running) is never cached, so a sign-in finished on the host serves the next request.

### Image build

The Dockerfile is ordered for the engine's layer cache, from what changes least to what changes most:

- `tls.extraCa` certificates come first, so the build trusts them from the first HTTPS download on.
- `ARG PI_VERSION` is declared right before the pi install, so a pi update re-runs the build from there.
- Pinata's CA comes after the pi install, because a new install draws a new CA and pi need not be downloaded again for it.
- `trust-jdk.sh` is copied before the user's `image.dockerfile` lines, so they can call it.
- A parent proxy with credentials is never passed to the build, since build arguments would bake them into the image; a build re-pulls its base images and falls back to the local ones, so it still succeeds while the steps it reaches are cached. A loopback parent proxy host is rewritten to `host.lima.internal`.
- `image.json` is written only after a build or reuse succeeds, so a failed build keeps the last image current.
- `image.lockfile` is scanned before the build, since `pnpm install --frozen-lockfile` installs a package without integrity unchecked: in each document known top-level keys, plain `packages` lines, and each `resolution` exactly a sha512 `integrity` with at most an `https` tarball.
- The lockfile's pnpm comes from `npm pack`, so npm's registry and proxy apply; it must match `packageManager`'s sha512 and declare no dependencies, which that hash would not cover.

### Agent files sync

- Write-back runs only in the host process, inside the allowlist and a ceiling the code owns. It is a three-way merge in which the host wins; a change of the effective table invalidates the baseline.
- Write-back goes first to recover changes left by a killed session or by another live session sharing the volume; `pinata doctor` writes back before its own sync for the same reason.
- A volume file that is missing, unreadable or not a JSON object is skipped, so a lost volume never deletes host keys.
- `theme` is checked as `fileName`, since host pi joins it into a path. `add` files are copied in even with write-back off, since an extension needs its settings either way; then nothing returns, so the sandbox notice drops its changelog, whose seen id could not come back.
- Pi's own start-up install handles only missing packages and npm packages whose installed version does not satisfy the source, and never refreshes a git checkout. So the sync pins npm and git sources to the host's installed versions and removes outdated git checkouts.
- A git source is pinned only to a commit that is the value of an `origin` ref or a tag, because the sandbox clones fresh; a host commit not on the remote leaves the source unpinned. Removal of a git checkout is deferred while another launch is live.
- `pi list` shows the old version's folder as installed, so an npm package whose pin changed counts as missing. The install runs `pi --help`, whose start installs what is missing.
- A local package in `image.lockfile`'s `node_modules` maps to the image's copy; pi loads it in place, never installing into it.
- Packages of a project's `.pi/settings.json` and installs a running pi makes on `/reload` or `pi install` take no pinata lock and are not covered.

### Seeding and clipboard

- Seeding opens every path with `O_NOFOLLOW_ANY`, so a link in any component fails the open, extracts as `pi`, and writes the marker last with `dd conv=excl`, which fails rather than follow a link that appears at the name.
- GNU tar runs without `--overwrite` or `--keep-directory-symlink`, so it removes an existing file or link at a member's name and replaces a link to a folder; a link planted in the volume cannot redirect the extraction.
- Ctrl+V reads file URLs through AppKit, since AppleScript's `clipboard info` sees only the first item and Finder offers the file icon as an image.
- A visible path holding a C0 or C1 control character or DEL is not pasted; the key passes instead, since such a path could end the bracketed paste and type keys into pi.

## Depends on

### Docker

- Docker Engine 28 or later: older engines ignore the isolated gateway mode, so the network refuses to start on them.
- The engine refuses a hostname, DNS, ports and links on a container that joins another's network namespace, so service specs set none.
- The engine leaves its predefined proxy build arguments out of the layer cache, so a proxy change does not rebuild.

### Colima and Lima

- Colima 0.9.0 or later, the first with `colima delete --data`. Colima cannot shrink a disk, so `vm.diskGiB` only grows.
- virtiofs holds a host file descriptor per cached inode, purged by Apple only at 90% of `kern.maxfilesperproc`. So each launch installs a service in the VM that checks every second and runs `drop_caches` at a quarter of the Mac's limit, since each open file holds a second descriptor and agents cache thousands of files between two checks; nothing on the Mac counts or releases. Pinata never raises `kern.maxfilesperproc`; that only delays a harder failure.

### pi

- Pi reads project settings only from `<cwd>/.pi/settings.json`, and loads all resources for top-level `--help` and `--list-models`, which therefore get `--no-extensions` and the other `--no-*` flags.
- Pi exports before it loads any settings resource or extension, so `--export` runs in the cwd.

### Node, npm and macOS

- Node refuses type stripping under `node_modules`, so the published bins run the `tsconfig.build.json` output in `dist/`.
- `npm install -g --omit=peer` still installs peers into a global install; `--legacy-peer-deps` does not.
- `O_NOFOLLOW_ANY` exists only on macOS and Node does not export it, so seeding runs only on macOS.
- bookworm's glibc ships only `C.UTF-8`, hence `LANG=C.UTF-8` in the image.

## Host sessions

The container binds the whole sessions share, the one exception to never mounting under `~/.pi`; pi finds its folder by `PI_CODING_AGENT_SESSION_DIR`.
At the VM's open-file limit virtiofs loses the guest's nodes: a bind of a share's subfolder stays ENOENT, one of the share survives and paths in it return within a second, so the writer retries.
The slug is pi's formula, copied because pinata may not import pi.

## Lifecycle and sweep

- Any failure after registration ends a launch like a normal exit.
- The last live launch of a repository removes that repository's agent containers and checks its host session folder under the preparation lock, re-counting inside it. When another launch holds that lock, the end waits unless another launch of the repository is registered, which then owns the cleanup.
- The install's network, relay, proxy, token and services stay after a launch; the ground teardown removes them only when no launch of the state dir is live, counted under the ground lock, then collects images. It runs even when the sweep of the repositories failed, so it is the only proxy stop `pinata stop` needs.
- The Colima VM keeps running after the last session ends: a cold start is slow, so the next launch should not pay for it. Only `pinata stop`, `restart`, `uninstall` or a reboot stop it.
- The proxy checks the registry every 30 s and exits after two empty checks.
- A hard-killed launcher runs no cleanup: its containers, and the relay and network when no other launch is live, stay until the next `pi` launch, `pinata stop` or a doctor that starts a sandbox sweeps them.
- `sweepOrphans` runs at every launch start and end and at `pinata stop`. It removes containers of dead launches, drops a dead launch's record once the engine shows none of its containers, forgets a repository whose folder is gone, and keeps a missing root while its recorded mount point is unmounted.
- Once a day (`gc.json`, written only when the engine answered) the sweep removes unused images and a killed pinata's leftovers in `<state>`. Pinata prunes no sessions; a `daily` command can.
- Image prune removes, from images that are unused, over an hour old, not current and of this install or of no install, only pinata's tags (`pinata-sandbox:`, and older versions' `pinata-base:local` and `pinata-layer:*`), and an untagged one by id. An image with another tag (one the user built `FROM` a pinata image inherits its labels) keeps that tag and stays.
- The daily collection also takes untagged images over three days old that no container uses and no kept image builds on, one by one without force or parents, as containerd deletes parents with children. It is the one collection not scoped to the install.
- `pinata stop`, `restart` and `uninstall` refuse while `vmSessions` counts a session.
- `pinata restart` validates and plans the new VM before deleting anything, and keeps settings, grants, the CA, the salt and repository records. When creating the VM fails after the delete, the user must run `pinata restart` again, since a launch never creates a missing VM.
- Pinata neither waits for nor kills a `colima` command a signal interrupts; the next `pinata init` or pi start finishes the step. Colima does not redo its Docker provisioning after a cut-off `colima start`, so until then pinata reports an unreachable engine.
- Signals are taken before the preparation lock. A first aborts an image build, service readiness wait, volume seeding or setup command, else stops at the next step, and ends waits for the preparation, ground, agent, seed and build locks; in the session's end it only ends lock waits, leaving what needed the lock to the next sweep.
- The second stops waiting for the step in flight, runs the cleanup without lock waits, then returns the signal's code, or exits with it 15 s after the signal if the cleanup still runs. The next sweep takes the rest, such as a container created after the cleanup listed them. A third is left to the default handler.

## Files written

`<state>` is `<agent dir>/pinata/state/`, or `PINATA_STATE_DIR` resolved to its real path. Both follow `PI_CODING_AGENT_DIR`. Atomic writes use a sibling `<file>.<pid>.<hex>.tmp` and locks a `<lock>.draft.*` or `<lock>.stale.*`, each renamed or removed at once; the daily sweep removes ones over an hour old. `<h>` is a repository hash, `<h12>` its first 12 hex.

| Path | When |
| --- | --- |
| `<agent dir>/pinata/config.json` | the user; `pinata init` on Apply or when it applies without asking, owned keys only |
| `<state>/repos/<h>/repo.json` | every launch |
| `<state>/launches/<id>.json` | launch start; removed at its end |
| `<state>/vm/` | a launch or `pinata init`, when missing |
| `<state>/vm/agent/` (render dir) | every launch; removed by restart |
| `<state>/sync/baseline.json`, `packages.json`, `install-failed.json` | each sync and extension install check; removed by restart |
| `<state>/seen.json` | a notice shown once |
| `<state>/update/last-check.json` | an `update.check` that settles valid |
| `<state>/daily/daily.log`, `last-run.json` | the `daily` run |
| `<state>/proxy/proxy.json`, `egress.json`, `token`, `proxy.log*`, `access.log*` | proxy start; `egress.json` each launch; `proxy.json` removed at stop, `token` at ground teardown |
| `<state>/salt`, `grants.json`, `grants.json.lock`, `image.json`, `gc.json`, `mcp-login.json` | as named; `image.json` removed by restart |
| `<state>/provider-hosts/v2-<pi version>.json` | first launch under that pi version; others go after 4 weeks |
| `<state>/ca/` (`ca-cert.pem`, `ca-key.pem`, `ca.lock`, `extra.pem`, temporary `new-*`, `work-*`, swept after an hour) | first launch |
| `<state>/locks/*.lock` (launches, ground, vm, build, render, agent, sync, daily, `prepare-<h>`, `seed-<hash>`, `mcp-login-*`) and `<lock>.takeover`, one more `.takeover` per dead guard | while held |
| `<state>/mcp-login-<random>/` | empty cwd of a host job; removed after use, else by the sweep after a day |
| `<state>/replaced-pi-link` | install, when it replaces pi's managed link; read by uninstall |
| `<agent dir>/sessions/` (0700) | a launch or `pinata init`, when missing |
| `<agent dir>/sessions/<slug>/` | host sessions: creation, a share probe, the sweep's `.rejected-<random>` renames and its deletion of links and special files |
| `<agent dir>/settings.json` and `pi-*.json` the table names | allowlisted keys written back at launch start and end; a missing `pi-*.json` created only from the volume copy |
| `trust.json` in the agent volume: workspace root `true` | each sync |
| `~/.colima/pinata/`, colima's `_lima` files and image cache `~/Library/Caches/colima/` (uninstall keeps it), Docker context `colima-pinata` while the VM runs | `pinata init` creates the profile; restarts for shares or size only when no other launch is live |
| Homebrew's colima and docker | `pinata install` runs `brew install` of each when missing |
| `~/.local/bin/` (created when missing), `~/.local/bin/pi` (0755 script), `~/.local/bin/pinata` (checkout only) | `pinata install`; removed by uninstall, which restores pi's link |
| marked block in `~/.zshrc` (created when missing), `~/.bashrc` and `~/.bash_profile` (only when they exist) | `pinata install`; removed by uninstall |
| git block at the start of the global git config | `pinata install`; cut from the other global git files; removed by uninstall |
| `/etc/pinata/file-cache.sh`, `/etc/systemd/system/pinata-file-cache.service` in the VM | each launch but a probe |
| npm's global packages | `pinata update` (`npm install -g`) and uninstall (`npm uninstall -g`), outside a checkout |
| `<state>` and an empty `<agent dir>/pinata/` | removed by uninstall, refused for a link or a folder that is not a state dir |
| inside a seeded volume: the copy and `<target>/.pinata-seeded` | first launch with that `source` |
| `/tmp/pi-paste/<uuid>.<ext>` in the container tmpfs | a pasted image path or Ctrl+V image |
| engine: `pinata-<h12>-<launch id>` agent containers | each launch; removed at its end or by the sweep |
| engine: `pinata-pod-*`, `pinata-service-*`, `pinata-relay-*`, `pinata-network-*` | per install; removed by the ground teardown, restart and uninstall |
| engine: `pinata-agent-<install id>`, `pinata-shared-*` volumes; `pinata-sandbox:<12 hex>` images | removed only with the VM (restart, uninstall); images also by prune |
| `colima delete --profile pinata --force --data` | restart and uninstall |

Host pi, not pinata, writes `<agent dir>/mcp-auth.json` during the `pi mcp login` pinata starts. `pinata update` with `update.command` writes nothing itself.

## Working on it

- `node launcher/bin/pinata-dev.js install` installs from a checkout and links `~/.local/bin/pinata` to it; `pinata update` refuses in a checkout (`git pull`, then install again).
- `node launcher/bin/pi-dev.js` runs a checkout's sources.
- `npm run build:launcher` writes `launcher/dist/`; CI runs the compiled `pinata --version`.
- `PINATA_LIVE=1 npm run test:live` tests against real Colima; with `PI_LIVE_MODEL` also whether a real model follows the default `AGENTS.md`.

## Alternatives rejected

- A published image pulled by digest: every image is built locally, since the sandbox runs the host's pi version.
- A base image plus a generated layer: replaced by one static Dockerfile.
- The token in the container as `Proxy-Authorization`: JVMs and other clients send none on CONNECT.
- One proxy, relay and network per repository: the one config holds every repository's rules, and one network lets one service set serve every session.
- Guarding git per repository (read-only hooks, file binds for `.git/config`): file binds are bypassed by letter case on a case-insensitive volume.
- The engine's archive endpoint for seeding: extracting with `tar` as `pi` gives `1000:1000` ownership without another capability.
- Docker Desktop, a second engine, or a host process under Seatbelt: Colima is the one engine, and a container keeps credentials out of reach by construction.
