# Simplification: what is decided

Status: decided on 2026-12-05, nothing scheduled. Each item under "Do" ships alone with docs and `npm run check` green.

Source: a read-only review of the whole repo at commit `384844df`, then a check of every claim against the code at `db2080f2`. Line counts are measured source lines without tests unless marked as an estimate. The review's first figures were mostly too high; the ones here are the checked ones.

## Root causes, and the answer to each

Three choices generate most of the launcher's size (35.4k source lines).

1. Pinata takes the name `pi` and mirrors the host's pi state into the sandbox: command interception, the shim and PATH edits, one image per host pi version, rendering, sync, write-back, the host sessions mount, MCP import. About 6.8k lines, 19% of the launcher. Kept: typing `pi` stays sandboxed with the Mac's packages, version and login, and no real token enters the container. A sandbox that owns its state would put tokens in the volume.
2. One VM, agent volume, proxy, network and relay serve every launch, with no supervisor process: 13 lock kinds, the launch registry, refcounted teardown, the sweep. About 1.3k lines. Kept without a supervisor; see "Keep".
3. Hand-written parsers, a validator, a terminal UI and lock code where a library would do. There is no no-dependency rule: the launcher already depends on `smol-toml` through `common/mcp-migrate`. A dependency in `launcher/cli/` would share a process with credentials, because the CLI process reads `auth.json` and the env secrets and hands them to the proxy; only `launcher/proxy/` is a process of its own. Each choice that would have added a dependency (a prompt library, a schema library) was declined.

## Do

### 1. Remove the per-tool credential derivers

- Today: each launch reads `~/.npmrc`, pip.conf, `~/.m2/settings.xml` and glab's config (`launcher/hostpi/tools/`), so private registries and glab work with zero config.
- After: no deriver for glab, npm, pip or Maven. `launcher/CONFIGURATION.md` gains one recipe per tool, as the GitHub CLI already has: the egress host, the `credentials.rules` entry and the `setup` line that writes the sandbox-side config with the placeholder.
- Stays: what pi itself needs (auth, models, MCP OAuth), the git identity, and the readers behind the `credentials.rules` file formats (`launcher/shared/tool-config.ts`, `launcher/shared/ini.ts`, the Maven server reader), which the recipes use.
- A recipe cannot do what a deriver did: find hosts in the host file, decode base64 `_auth`, add the registry to egress by itself, refuse to run glab from a sandbox-writable folder, print a notice when something is dropped. The recipes must say so where it matters.
- Saves about 1.0-1.1k source and 700 test lines, the accepted risk "Host config widens egress" for these tools and the glab confused-deputy entry in `launcher/THREAT-MODEL.md`. `GITLAB_TOKEN` and `GITLAB_HOST` stop being reserved names.
- Breaking: the first `npm install` from a private registry fails with 401 until the user adds the recipe.
- Covers the glab part of [launcher-no-bundled-tools](../launcher-no-bundled-tools/README.md); the image side of glab is planned there.
- `launcher/CONFIGURATION.md` has a size cap in `test/docs.test.ts`; four recipes may need a file of their own.

### 2. Config keys, in the same release as 1

An unknown key stops the launch, so every removed key gets an entry in `examples/company/config.removed-keys.json` or a deprecated shim.

- `credentials.derive.enabled` and `credentials.derive.hosts` become one key: `enabled: false` already equals `hosts: []`.
- The secret form `{file, pointer}` goes: it equals `{file, format: "json", key}`, and `format` defaults to `json`.
- `urlPassword: true` and `urlUsername: true` become one key with the value `password` or `username`.
- `resources.cpus` and `resources.memoryGiB` go: the VM size is the limit. Lost: capping one session when several share the VM.
- `env.allow` defaults to empty and the terminal variables are always forwarded outside the config. Not breaking; removes the only special merge rule.

### 3. Fix the lock takeover race

- The race is real: in `launcher/shared/file-lock.ts` a takeover renames a dead holder's guard aside. If a process died while holding a guard, two others that both saw it can each move aside a guard a third has just created, and two holders coexist. It needs a crash inside a takeover and three launches contending within milliseconds.
- Worst damage: two seeds writing one agent volume; a teardown under a live launch; `colima delete` during a VM start.
- Fix: a takeover never renames a path that may be live. Name the guard after the stale file's mark, so every rename targets a name only one takeover can hold. About 30 lines and a concurrency test; nothing removed.

### 4. Doctor: typed check ids

Check names are free strings matched across three files, so a misspelled name silently ungroups a check. One typed id with its layout and group attached; paths shortened where messages are built. About 60 lines. Every check and hint stays.

### 5. The prompt kit gets a front door

`launcher/cli/prompt/` stays where it is and stays hand-built. It is already a leaf: it imports one launcher file (`launcher/shared/terminal-text.ts`) and knows one product word (`PINATA_PLAIN`). It is not for `common/`: extensions cannot use it, since inside pi the terminal belongs to pi. It is not for `launcher/shared/`: only the CLI prompts.

- One `index.ts` is the only entry; 20 files reach into single files today.
- `launcher/cli/commands/init.ts` reads `PINATA_PLAIN` and passes a flag.
- The architecture test forbids the kit from importing any launcher block except `launcher/shared/`.
- A multi-select widget is added for item 6.

### 6. `pinata install` asks which MCP sources to import

- Today: install imports from every source it finds unless `--no-mcp-import` is passed.
- After: one checklist of the sources found on the Mac, in the order Claude Code, Cursor, Codex, then "nothing". Ticking none imports nothing.
- `pinata update` never asks and never imports. It does not today; a test must pin it.
- Open: what `--yes` and a non-terminal install do (import everything found, as today, or nothing).

### 7. Subagents: drop the one-line setup

`/agents setup planner model=… thinking=… skills=…` goes; the form and the autosetup proposal stay. About 140 source and 72 test lines. Lost: setting an agent up without the TUI.

### 8. Merge four kept duplicates

- Counts: thousands are grouped in every count ("1,500 lines"), as /prune does today. `groupedCount` in `extensions/prune/ui/prune-report.ts` and `counted` in `helpers/count.ts` become one; the coloured form in `extensions/transcript/ui/tool-look.ts` stays.
- VM certificates: `launcher/vm/vm-trust.ts` installs every block pinata writes to the bundle, using `pemCertificates` from `launcher/shared/pem.ts`. A company CA file with a stray character is trusted by the proxy and the image today and silently skipped by the VM. Price: the marker hash changes, so such a VM reinstalls its certificates and restarts once.
- Package sources: the strict grammar of `classifySource` in `launcher/cli/intercept.ts` rules everywhere, so a source it rejects (a git URL with a query, an odd npm spec) is neither pinned nor installed as remote by `launcher/provision/package-source.ts`.
- Clipboard: `launcher/container/clipboard.ts` uses `isControlChar` from `launcher/shared/terminal-text.ts`, so a path with a bidi control is refused. Price: ctrl-V on an image whose name holds a right-to-left mark sends a bare ctrl-V.

### 9. Launcher internals

Nothing a user sees. About 130 lines.

- `withSandbox` in `launcher/cli/core/launch.ts` takes one `mode: "launch" | "probe"` instead of four booleans that come in two combinations. It sits on the lock path.
- One cache in `launcher/proxy/tls-ca.ts` returning the `SecureContext`, instead of three. The denial page uses an ephemeral leaf; keep that apart.
- The image build context is produced in memory by the tar header writer in `launcher/container/archive.ts`, without the temp folder, the system `tar` and the xattr workaround. The header functions need exporting, and about ten test files fake the current `buildImage` signature.

### 10. pi's frontmatter parser

`platform/shared/text/front-matter.ts` goes; agent and style files are parsed by pi's `parseFrontmatter`, re-exported through `platform/pi-adapter/index.ts`. About 100 source and 50 test lines.

- pi's parser throws on invalid YAML. The agent loader, autosetup and the style loader must turn the throw into a load error; the style loader runs at startup, where an uncaught throw breaks every style.
- Visible: a file with `description: Use when: x` (an unquoted colon and space) stops loading until quoted; a trailing `# comment` is no longer part of the value; `null` is null, not a string. The shipped agent files load either way.

### 11. dependency-cruiser for the import graph

It replaces the import parser and the graph tests in `test/architecture.test.ts`. About 300-400 lines for one dev dependency.

- Biome stays: its import overrides give editor feedback, and the grit rules in `test/lint/` are not import rules. Never loosen `biome.json` for this.
- The sentence in `AGENTS.md` naming what enforces the layers changes with it.

## Keep

Looked at and kept, with the reason.

- Settings write-back, with `writeBack.add`: a model, theme or thinking level picked inside reaches `pi --no-sandbox`. One-way sync saves only 300-400 lines, because a per-key owner list is the same table in another shape.
- The lock design. A socket per lock does not fit: lock paths are about 122 bytes, over the 104-byte limit on macOS, and unlink-then-bind repeats the takeover race. A supervising proxy saves 300-450 lines, loses every launch's count when it crashes, and gives the process that holds credentials control of Docker and the VM.
- The rich `pinata init` wizard, with plain mode beside it.
- The config shape in three places (`launcher/config/validate.ts`, `launcher/config/types.ts`, `launcher/schema/sandbox-config.schema.json`). A generator saves 300-800 lines, not 1.5k: 82 descriptions and 72 patterns would first move into the spec, and the spec cannot express the schema's `not` and `if/then` rules.
- Every doctor check, including the probes inside the sandbox: they are what shows the security claims hold.
- `egress.hostMcp`, opt-in. MCP OAuth sign-in is a different feature, always on, and was never a candidate.
- Volume seeding (`source` in `mounts.volumes`): the only way to get a writable copy of a Mac folder into a volume.
- `vm.releaseFileCache`, `resources.openFiles`, `resources.shmMiB`.
- Subagents handoff chains (compaction is switched off for agents on purpose, and the main session shares the handoff code), the stop grace period, autosetup, `agent_status`, the request viewer. The hook that records an agent's first request must stay in any case: the live grants test reads it to prove nothing leaks into a bare agent.
- The `/mcp-import` picker.

## Duplicates kept on purpose

1. TCP forwarder: `RELAY_SCRIPT` in `launcher/engine/relay-script.ts` and `launcher/image/forwarder.mjs`. They share only the two-way socket pipe. The relay also filters clients by subnet and writes the token preamble, and its text is in the relay's input hash. Shared code would come from the image, so the one relay all launches use would be replaced with each image, cutting running sandboxes' egress.
2. Hash length: `shortHash` in `launcher/shared/hash.ts` cuts to 12 characters; `launcher/container/names.ts` and the seed and MCP sign-in lock names in `launcher/shared/state-layout.ts` pass 8. The `pinata-shared-*` volume names are a persisted format holding user data, so a new length needs a migration; the lock names stay so that two pinata versions running side by side still exclude each other.

## Not taken up

Found by the review, not put to a decision, left as they are.

- `extensions/transcript/core/word-spans.ts` against jsdiff: about 80 lines for a new direct dependency and shifted highlight boundaries.
- The hand-written CONNECT client in `launcher/proxy/parent.ts`: 40-60 lines; `http.request` changes the head limit, the timeouts and the error wording that tests pin.
- Two Docker fakes (`launcher/tests/support/fake-engine.ts`, `launcher/tests/support/fake-backend.ts`): the saving is unverified and 46 test files read the in-memory fake's records.
- Time injected through `Timers`, `Ticker` and `now`: fake timers mix badly with the real sockets and child processes these tests use.
- Load-time cycle detection for subagents: about 45 lines for an early error the depth cap would otherwise turn into wasted runs.
- The plugin dependency graph in `platform/extension-manager/`, used only by subagents: a move, not a removal.
- Needs pi upstream: an export of pi's fuzzy model resolver (`platform/pi-adapter/child/model-resolver.ts` duplicates it and adds suggestions), and public hooks for the private editor fields, the TUI reference and the prompt text the adapter reaches into.
- `mcpOAuth` in rules users write, and the `*.` form in `egress.deny`: small, low confidence.
