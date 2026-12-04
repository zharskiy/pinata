# Simplification: overengineered parts and kept duplicates

Status: researched, nothing decided. Each item is the owner's decision and is looked at only after the duplication clean-up is done.

Source: a read-only review of the whole repo at commit `384844df` (2026-12-03). Line counts are the reviewers' estimates, not measurements. A few cited sites per area were checked against the code; the rest are claims to verify before acting. Duplication and bug findings from the same review are handled first, in code; only the duplicates that clean-up kept are listed here.

## What is not overengineered

The review compared the launcher with Docker Sandboxes (`sbx`), which has the same shape: a VM, a proxy on the host that every connection goes through, credentials injected there, placeholders inside. These parts match the standard or have no standard replacement, and stay:

- The proxy core: policy, the SNI-equals-CONNECT check, the private-range check at connect time, the token preamble through the relay, placeholder swaps only in headers.
- The hand-written ClientHello parser (`launcher/proxy/sni.ts`): a tunnel has to read SNI without terminating TLS.
- The CA through `openssl ca` (`launcher/proxy/tls-ca.ts`): Node cannot mint certificates.
- The no-follow tar writer (`launcher/container/archive.ts`): no standard tar refuses a link in every path component.
- The raw Docker Engine client (`launcher/engine/`): the clipboard bridge needs the raw exec stream, and Colima does not guarantee a docker CLI.
- The internal network with the relay, the local image build, the VM share safety rules, the file-cache watch.
- The pi adapter (`platform/pi-adapter/`): about 6.3k source lines, about 86% real logic. A thin re-export adapter would save about 10% and undo "a pi upgrade touches one folder".
- `common/session-prune` safety checks, the session-limits state machine, `common/mcp-migrate`.

## Root causes

Three choices generate most of the launcher's size. The items below are their consequences.

1. Pinata takes the name `pi` and mirrors the host's pi state into the sandbox: command interception, the shim and PATH edits, one image per host pi version, rendering, sync, write-back, the host sessions mount, MCP import. About 6-7k lines. Docker Sandboxes and Dev Containers let the sandbox own the agent's state.
2. One VM, agent volume, proxy, network and relay serve every launch, with no supervisor process: the launch registry, about ten lock kinds with nesting rules, refcounted teardown, the sweep. About 2k lines and most of the invariants list.
3. No runtime dependencies in the launcher, together with "works as on your Mac with zero config": hand-written parsers (YAML, INI, npmrc, Maven XML), a validator, a terminal UI, lock code. About 4-5k lines. What it buys is real: the host side holds every credential in memory.

A middle path for the third: allow dependencies only in `launcher/cli/`, never in `launcher/proxy/` or `launcher/hostpi/`. The proxy runs as its own process, so they would never load where the secrets live, and the architecture test could enforce it.

## Launcher items

Ranked by lines and concepts removed against risk.

### 1. The `pinata init` terminal UI

- Today: `launcher/cli/prompt/` is a hand-built widget library (`rich.ts` 838 lines, plus `keys.ts`, `frame.ts`, `line-editor.ts`, `complete.ts`, `style.ts`) for one wizard. `plain.ts` (256 lines) already asks every question. The setup code branches on rich or plain at about 45 sites in `launcher/cli/setup/`.
- Standard: plain `readline/promises` prompts, or `@clack/prompts`.
- Saves: 1.3-2k lines and the 45 branches.
- Tradeoff: no arrow-key lists or inline completion on first run, or one runtime dependency (its dependency tree was not checked).
- Confidence: high on the facts, medium on the remedy.

### 2. The config shape written three times

- Today: `CONFIG_SPEC` in `launcher/config/validate.ts` (880 lines) interpreted by `launcher/config/shape.ts`; hand-written types in `launcher/config/types.ts`; a hand-written 1,200-line `launcher/schema/sandbox-config.schema.json` for editors; and `launcher/tests/config/schema.test.ts` (622 lines), which exists to keep them in step. A second small schema language (`ValueSpec` in `launcher/config/write-back-table.ts`) runs beside the first.
- Standard: one schema as the source, with JSON Schema generated from it (zod 4 has `z.toJSONSchema`).
- Without a dependency: generate the JSON file from `CONFIG_SPEC` at build time (a generator of about 150 lines) and compile `ValueSpec` into the same spec type.
- Saves: about 1.5k lines. Cross-field checks stay as code either way.
- Tradeoff: a build step, or one dependency.
- Confidence: high.

### 3. Per-tool credential derivers

- Today: `launcher/hostpi/tools/` derives credentials for glab, npm, pip and Maven from host config, with parsers in `launcher/shared/` (`maven-xml.ts`, `ini.ts`, `npmrc.ts`, `tool-config.ts`). About 1.3k lines and 800 test lines, open-ended: one deriver per tool.
- Standard: declared per-service credentials. The generic mechanism already exists (`credentials.rules`), and the GitHub CLI is already a recipe in `launcher/CONFIGURATION.md`.
- Keep: what pi itself needs (auth, models, MCP OAuth).
- Tradeoff: glab, npm and Maven users add a recipe instead of getting zero config. Removes the accepted risk that host config widens egress.
- Overlaps with [launcher-no-bundled-tools](../launcher-no-bundled-tools/README.md), which already plans the glab part.
- Confidence: medium.

### 4. Two-way settings sync

- Today: the host `settings.json` replaces the volume copy at every launch, so keeping changes made inside needs a three-way merge with a baseline (`launcher/provision/write-back.ts`, 250 lines) and a security allowlist (`launcher/config/write-back-table.ts`).
- Standard: one-way. Dev Containers dotfiles and Docker Sandboxes files both flow in only.
- Shape: split keys by owner. The host owns packages, auth and host-only keys, which flow in. The sandbox owns preferences, which live in the volume and are never overwritten.
- Saves: about 650 lines, an architecture-test rule and the accepted risk "write-back ceiling is a deny list".
- Tradeoff: a preference changed in the sandbox does not reach a `pi --no-sandbox` session.
- Confidence: medium.

### 5. Locks and liveness

- Today: `launcher/shared/file-lock.ts`, `liveness.ts` and `process-start.ts` judge a holder by pid, boot time and `ps -o lstart=`, because Node has no `flock`. With the registry and the sweep this is about 1.8k lines, and it leaves the accepted gap "pid reused in the same second counts as live".
- Alternative without a dependency: each lock or launch holds a listening Unix socket; a refused connect means the holder is dead. Watch the 104-byte socket path limit on macOS.
- Larger version: the proxy daemon becomes the supervisor. Launches connect to it and it tears down shared resources when the last one disconnects. Removes the ground lock, part of the registry and the refcounting in the sweep.
- Saves: 400-800 lines.
- Tradeoff: invasive. 33 lock call sites and the lock-order invariants in `launcher/ARCHITECTURE.md`.
- Known race, found in review: in `launcher/shared/file-lock.ts` the takeover of a dead holder's guard renames that guard aside (`moveAside`). Two processes that both saw the dead guard can each move aside a guard that a third process has just created, so after several unlucky interleavings two holders can coexist. It predates the duplication clean-up; the fix is a takeover that never renames a path that may be live, and it belongs with this redesign.
- Confidence: medium.

### 6. Doctor

- Today: about 2.4k lines across `launcher/cli/commands/doctor*.ts` and `tls-probe.ts`. Most probes call the launch functions, which is right. The report layer is keyed by check-name strings matched across three files, so a misspelled name silently ungroups a check, and it rewrites text after rendering.
- Shape: a typed check id with layout and grouping attached; paths shortened where messages are built.
- Saves: about 60 lines for the cleanup; up to about 1k if the checks themselves are cut back to `brew doctor` depth, at the cost of less specific fix hints.
- Confidence: medium.

### 7. Smaller launcher items

- Image build context: built in memory, written to a temp folder, archived by the system `tar`, streamed, deleted (`launcher/image/context.ts`, `launcher/engine/images.ts`). The tar header writer in `launcher/container/archive.ts` can produce it in memory. Saves about 40 lines, the temp files, the `tar` binary and a documented xattr workaround. High confidence.
- `withSandbox` in `launcher/cli/core/launch.ts` takes four booleans that always change together and a 17-field bag; there are two callers. One `mode: "launch" | "probe"`. About 50 lines; it sits on the lock path.
- Parent-proxy CONNECT client written by hand (`launcher/proxy/parent.ts`); `http.request` with method CONNECT does it. About 60 lines; head limits and error mapping differ.
- Three caches over certificates and TLS contexts in the proxy; one in `tls-ca.ts` returning the `SecureContext`. About 35 lines.
- Volume seeding (`launcher/container/archive.ts`, `seed.ts`, about 660 lines): `setup` commands could fill a volume instead. Low confidence; users lose "copy a host folder into a volume".
- Host MCP routes and sign-in in the proxy (about 500 lines): off by default and the largest accepted risk in the threat model. Dropping them is a product decision.
- MCP import in `launcher/cli/pinata/` (about 300 lines): unrelated to sandboxing.

## Extension items

### Subagents

About 10.2k source lines; a spawn-and-return subagent tool is 300-500. Background batches, nesting, worktrees, skills narrowing, manifests and the views justify about 5-6k. The rest comes from these, all but the last in the README contract:

1. Handoff chains instead of pi's own compaction of child sessions. About 700 source lines, 1.1k test lines, and three hacks of its own (reply-as-handoff fallback, an extra grace turn, holding results while a handoff is pending). Dropping it breaks "a successor continues".
2. Stop grace period (`stopGraceSeconds`). About 120 source lines and 264 test lines. Simpler: stop aborts and keeps the partial output.
3. Three setup entry paths for three override fields: the form, the one-line `key=value` parser, the autosetup proposal tool. Keep the form; 115-370 lines.
4. The request payload viewer, with a hook that records the first provider request of every child session. About 160 lines.
5. The `agent_status` tool, which builds a fake agent record to reuse a renderer and whose own description says not to poll it. 70-295 lines. Not in the README.
6. The frontmatter field registry and load-time cycle detection, although the depth cap already bounds nesting. About 120 lines.

### Platform

- `platform/shared/text/front-matter.ts` (119 lines) parses a YAML subset; pi exports `parseFrontmatter` backed by a real YAML parser. Odd agent files may parse differently.
- `platform/pi-adapter/child/model-resolver.ts` (364 lines) duplicates pi's fuzzy model resolver, which pi does not export. Needs an upstream export; about 250 lines.
- The plugin dependency graph in `platform/extension-manager/` (ordering, `requires`, services) is used only by subagents; 15 of 16 extensions pass one plugin. It could move into subagents. About 110 lines moved, not removed.
- The adapter reaches into pi internals in several places (private editor fields, a widget mounted only to get the TUI reference, pi's prompt text copied word for word). Each needs a public hook upstream.

### Other extensions

- `extensions/transcript/core/word-spans.ts`: a 117-line hand-rolled word diff. jsdiff is already installed through pi; it would become a direct dependency.
- `extensions/mcp-import`: an args flow and an interactive flow for one job. 80-120 lines; the args flow works outside the TUI.

## Test items

- Two Docker fakes: `launcher/tests/support/fake-engine.ts` (1,024 lines, an HTTP server on a socket) and `fake-backend.ts` (735 lines, in memory, used by 54 files), with a conformance suite to keep them in step. One fake would save about 800 lines; 116 assertions read the in-memory fake's records.
- `test/architecture.test.ts` (1,120 lines) has its own import parser and regenerates a 51-override block in `biome.json`, then asserts the file equals it. dependency-cruiser as the single source would save about 500 lines for one dev dependency.
- Time is injected through three seams in launcher source (`Timers`, `Ticker`, `now` at about 25 sites) for four home-made clocks, while the launcher tests use vitest's fake timers once. Fake timers mix badly with the real sockets and child processes these tests use.

## Duplicates kept on purpose

Copies that look alike but were left apart. The rule is one way to do each thing, so each has a reason and a price here. Verdicts: keep (different things), merge with a decision (the owner's), merge freely (no behaviour change).

1. Package-source grammar: `classifySource` in `launcher/cli/intercept.ts`, `isRemoteSource` in `launcher/provision/package-source.ts`, the pin readers in `launcher/provision/host-packages.ts`.
   - Differs: the intercept refuses an odd npm spec and takes a git URL with a query or one path segment for a local path, which `isRemoteSource` counts as remote. The pin reader folds `www.` on hosted domains to name the checkout folder.
   - Price: one parser on the host-install gate that also names the `git/<host>/<path>` pin folders in the agent volume.
   - Merge with a decision: does the strict grammar rule everywhere, so a source it rejects is neither pinned nor counted as remote?
2. TCP forwarder: `RELAY_SCRIPT` in `launcher/engine/relay-script.ts` and `launcher/image/forwarder.mjs`.
   - Differs: they share only the two-way socket pipe. The relay also filters clients by subnet and writes the token preamble; it runs through `node -e` and its text is in the relay's input hash. The forwarder maps loopback ports to the services.
   - Price: the relay would load shared code from the image, so its hash would take the image id and the one relay all launches use would be replaced with each image, cutting running sandboxes' egress. It is the token path.
   - Keep: two programs in two containers.
3. URL userinfo and PEM: `withoutUserinfo` in `launcher/hostpi/endpoints.ts` and `withoutSourceCredential` in `launcher/provision/package-source.ts`; `PEM_BLOCK` in `launcher/vm/vm-trust.ts`, `pemCertificates` in `launcher/shared/pem.ts`, `pemOf` in `launcher/cli/commands/tls-probe.ts`.
   - Differs: the two URL functions strip alike but decide differently; the package rule keeps a bare `ssh://` user (the `git@` login) and handles the `git:` prefix. The VM's PEM pattern rejects non-base64 characters in a block, but it reads only the bundle pinata wrote from blocks `pemCertificates` found and Node parsed. `pemOf` gives the same text as `X509Certificate.toString()` (checked on Node's 121 root certificates).
   - Price: none; the VM marker hash stays.
   - Merge freely: one strip helper behind both rules, `pemCertificates` in the VM, `toString()` in the probe.
4. Readiness polling: `awaitReady` in `launcher/container/services.ts` and `pollUntil` in `helpers/promise.ts`.
   - Differs: `awaitReady` checks between tries that the service still runs and sleeps on the launch's abort signal; `pollUntil` has no signal. The running check fits in `pollUntil`'s check function.
   - Merge freely once `pollUntil` takes an optional `AbortSignal` for its sleep.
5. Volume hash: `configVolumeName` in `launcher/container/names.ts` cuts the hash to 8 characters, `shortHash` in `launcher/shared/hash.ts` to 12. The seed and MCP sign-in lock names in `launcher/shared/state-layout.ts` also cut to 8.
   - Price: `pinata-shared-*` volumes hold user data such as service databases and live until the VM is removed. A new length renames them: the next launch starts empty and the old volumes are orphaned. For the locks, only an old and a new pinata running at once stop excluding each other.
   - Keep the volume name, a persisted format that needs a migration; merge the lock names freely.
6. Control characters: `control` in `launcher/container/clipboard.ts` and `isControlChar` in `launcher/shared/terminal-text.ts`.
   - Differs: both reject C0 and C1; `isControlChar` also rejects bidi controls. The clipboard checks a host file path before typing it into the agent's input.
   - Price: ctrl-V on a file whose name holds a bidi mark (legal in Arabic and Hebrew names) would send a bare ctrl-V. A bidi mark forms no escape sequence; it only reorders how the path displays.
   - Merge with a decision: should the clipboard refuse a path with a bidi control?
7. Counts: `groupedCount` in `extensions/prune/ui/prune-report.ts` writes "1,234 sessions"; `counted` in `helpers/count.ts` and `paintedCount` in `extensions/transcript/ui/tool-look.ts` write "1234", the latter only adding colour.
   - Price: a visible change in /prune or in every other count.
   - Merge with a decision: group thousands in every count, or in none? `paintedCount` stays as the coloured form.
8. Image count: `dropImages` in `extensions/session-limits/core/limits.ts` writes "An image" or "N images" by hand; ``noun(count, "An image", `${count} images`)`` gives the same text. Merge freely.
9. Mode masks: `OWNER_ACCESS` in `launcher/provision/host-sessions.ts` and `FOLDER_OWNER_BITS` in `launcher/container/archive.ts` add the owner's rwx bits to an existing mode; `PRIVATE_DIR_MODE` in `helpers/fs.ts` is the whole mode of a new folder.
   - Differs: same value, different meaning, so `PRIVATE_DIR_MODE` stays apart. The two masks are copies, as are `PERMISSION_BITS` (0o777, three files and two bare literals) and `MODE_BITS` (0o7777, two files).
   - Merge the masks freely into `helpers/fs.ts`.
10. `GIB`: `1024 ** 3` in `launcher/cli/main.ts`, `launcher/cli/setup/detect.ts`, `launcher/engine/container-body.ts` and `launcher/vm/size.ts`. Merge freely into `helpers/`.

## Open questions

1. Does pinata keep the name `pi`? Most of root cause 1 follows from the answer.
2. Is the no-dependency rule absolute, or does it protect only the processes that hold secrets?
3. Which README contract features in subagents are used enough to keep?
4. Is a supervisor process acceptable on the host?
