# Pi Roam: fact sheet

Researched 2026-12-26. Sources are URLs or paths in the public repository `earendil-works/pi` at commit `8af3093b` (2026-12-26), cited as `repo:<path>`; a sparse clone was read, not the whole tree. Local pi package docs are cited as `node_modules/@earendil-works/pi-coding-agent/docs/<file>`. "Inferred" marks a conclusion drawn from sources rather than stated by them.

There is one product of that name. No other "pi roam" candidate turned up (searched the web and the earendil-works org).

## Verdict on "I cannot simply wrap the pi CLI with pi roam"

Confirmed, with one caveat. Roam is not a front end for the `pi` CLI. It is a separate server with its own agent harness, built on `@earendil-works/pi-durable`. It does not depend on `@earendil-works/pi-coding-agent` or `pi-tui`, it does not start `pi`, and it does not load pi CLI extensions. There is no setting for a custom launch command. Sources are under Q2 and Q3.

The caveat: Roam has a browser terminal pane, a real PTY kept by pi-env's daemon on any machine Roam can reach. A person can type `pi` (or a wrapper launcher) there and use the full TUI from a browser or phone (inferred from `repo:apps/roam/plugins/terminals/README.md`). That is remote terminal access. It gives no integration with Roam's own sessions, transcript, roles or agents.

## 1. What Roam is

| Fact | Detail | Source |
| --- | --- | --- |
| Self-description | "a small operating system for agents". The docs say "an experimental agentic operating system and platform by Earendil Inc." | https://earendil.com/posts/pi-roam/ ; `repo:apps/roam/docs/pi-roam.md` |
| Form factor | One server per person ("a Pi") on a machine they control, used from a browser on desktop and phone. Desktop apps are thin wrappers around the same pages. Multiplayer: invited people get roles (Viewer, Participant, Editor, Admin). | https://earendil.com/posts/pi-roam/ ; `repo:apps/roam/docs/pi-roam.md` |
| Platforms | The Mac desktop app is primary. Windows is experimental ("Pi Roam on Windows is in progress (ERNDL-1059)"). Linux has no desktop app; it runs the server plus the web UI. Needs Node >= 26.15.1 and a browser with the Navigation API. | https://earendil.com/posts/pi-roam/ ; `repo:apps/roam/README.md` ; `repo:apps/roam/package.json` |
| Install | Mac app download (pi.dev/download). Shell installer `curl -fsSL https://pi.dev/roam/install.sh \| sh` (installs Node, pi-env and `pi-roam`; `--machine` installs only the pi-env daemon). npm package `@earendil-works/pi-roam`, binary `pi-roam`. The Mac app bundles its own Node and pi-roam under `Pi Roam.app/Contents/Resources/runtime`. | https://pi.dev/roam ; `repo:apps/roam/docs/install.md` ; `repo:apps/roam/docs/migrate.md` |
| Licence | MIT ("Copyright (c) 2026 Earendil Inc."), open source, in the pi monorepo at `apps/roam` (also `apps/roam-mac`, `apps/roam-windows`). | `repo:LICENSE` ; https://github.com/earendil-works/pi/tree/main/apps/roam |
| Maturity | Public alpha since 2026-12-21. The API is `/v1`, the data store was reset for the first release, and Durable is marked "Experimental. The API changes without notice between releases." | https://earendil.com/posts/pi-roam/ ; `repo:apps/roam/docs/migrate.md` ; `repo:packages/durable/README.md` |
| Releases | Versioned with the monorepo: v1.11.0 (2026-12-21, the launch) and v1.12.0 (2026-12-25, current). Roam's `package.json` says 1.12.0. | `gh release list -R earendil-works/pi` ; `repo:apps/roam/package.json` |
| Business | Free. Radius is the optional paid service (inference, relay for remote access, machines). Launched with a $25M seed round. | https://pi.dev/roam ; https://techcrunch.com/2026/12/21/earendil-releases-pi-roam-an-open-source-agentic-operating-system/ |
| Roadmap stated | Sandboxing ("Sandboxing is coming"), backups, scheduled tasks, a terminal interface ("Roam does not yet offer a good terminal interface, though we also want to provide that further down the line"), and Windows hardening. | https://earendil.com/posts/pi-roam/ ; `repo:apps/roam/README.md` |
| Relation to the CLI | "Roam does not replace the Pi CLI." The two "don't map perfectly onto each other yet." | https://earendil.com/posts/pi-roam/ |

## 2. Process model

- **Server:** `pi-roam` starts a background server, supervised and restarted after a crash, listening on 127.0.0.1:8799 for the default Pi. `--host 0.0.0.0` is for a reverse proxy. The CLI talks to it over a Unix socket in the data directory, not HTTP; the trust boundary is the OS user. Source: `repo:apps/roam/README.md`.
- **Session workers:** one Node process per session, forked by the server (`plugins/runner`) on the server's machine. It stops after 5 minutes idle and is restarted after a crash with backoff. Source: `repo:apps/roam/plugins/runner/README.md`.
- **Agent loop:** runs inside the session worker as a Durable `Harness` (`plugins/harness/runtime.ts` "opens Durable on the session's store"). Model requests go through pi-ai with `identity: { client: "pi-roam" }`. Source: `repo:apps/roam/docs/harness.md` "What runs where", "Models and environments".
- **Not the CLI:** Roam's dependencies are pi-ai, pi-durable, pi-codemode, pi-env, pi-mcp, pi-schema and chord. There is no `pi-coding-agent` and no `pi-tui`. Its only source references to `pi-coding-agent` are comments about copied code (terminal palette, code-mode model calls). Source: `repo:apps/roam/package.json`; grep over `repo:apps/roam`.
- **Durable is a separate harness:** it depends on pi-ai, chord, pi-codemode and others, not on pi-coding-agent. It has its own extension model (`defineExtension` with tools, sections, hooks, wraps and tasks), unrelated to the CLI's `ExtensionAPI`. Source: `repo:packages/durable/README.md` "Extensions"; `repo:packages/durable/package.json`.
- **Where tools run:** on a "machine": This device (the server's machine), an SSH host, or a Radius machine. On a remote machine, Roam deploys and talks to `pi-env`, a small Rust daemon that speaks a framed protocol over stdio and runs file operations and commands there. The agent loop, storage and credentials stay on the server. Source: `repo:apps/roam/plugins/environments/README.md`; `repo:apps/roam/plugins/ssh/README.md`; `repo:packages/env/README.md`.
- **Which pi binary:** none. Roam never runs a `pi` binary. The Mac app and the installer ship their own Node and pi-roam build. Source: `repo:apps/roam/docs/install.md`; `repo:apps/roam/docs/migrate.md`.
- **Custom command, wrapper, argv or env for the agent:** not found. No setting names a launch command for the agent; machines are This device, SSH hosts and Radius machines only. Inferred: a Docker container running sshd (or an enrolled pi-env) can be added as an SSH host or Radius machine, so Roam's own coding tools run inside it. The installer's machine mode targets "minimal containers" (`repo:apps/roam/docs/install.md` line 89).
- **Plugin machine kinds:** a third route needs no sshd. Plugins can add a machine kind by registering a `MachineConnector { kind, connect }` in the `MachineHosts` registry (`repo:apps/roam/plugins/environments/contract.server.ts`; the ssh plugin is one, `repo:apps/roam/plugins/ssh/connector.ts`). pi-env's `Connection({ command })` runs any command that starts pi-env over stdio (`repo:packages/env/README.md`). Inferred: `docker exec -i <container> pi-env` works as that command.
- **SSH limits:** jump hosts and proxies are allowed only with the owner's own SSH config. SSH hosts are not available on a Windows server. Source: `repo:apps/roam/plugins/ssh/README.md` "Rules".

## 3. Extensions and UI

- **pi CLI extensions are not loaded.** Roam has no `ExtensionAPI` and no `.pi/extensions`, `-e`, `pi install` or settings packages. Its prompt plugin says: "Not read: pi's `~/.pi/agent/skills` and `~/.pi/agent/prompts`, settings' paths, packages, ignore files." Sources: `repo:apps/roam/plugins/prompt/README.md` line 94; `repo:apps/roam/docs/target-api.md` around line 7010; grep for `ExtensionAPI` and `pi-coding-agent` over `repo:apps/roam` (no hits beyond comments).
- **Roam's equivalent is plugins.** A plugin is a folder with `plugin.json` and up to three facets:
  - `server.ts` runs "once per Pi as trusted code".
  - `worker.ts` runs per session and gives agent tools (`switchedTools`) and prompt parts (`thingHarness`) to Durable.
  - `web.tsx` runs per browser tab as React (Elanor UI kit).
  - Install with `pi-roam plugin install npm:|git:|<folder>` or by dropping it in `~/.config/pi/plugins`.
  - Sources: `repo:apps/roam/docs/plugins.md` §1; `repo:apps/roam/docs/pi-roam.md`; `repo:apps/roam/README.md`.
- **Mapping the CLI extension API to Roam** (inferred from the docs above and `repo:apps/roam/docs/harness.md`):

| CLI feature | In Roam |
| --- | --- |
| Tools | A worker facet's tools in a switchable set |
| Lifecycle events | Durable hooks (`beforeTool`, `afterRun` and so on) |
| Prompt sections | `thingHarness` parts |
| Slash commands | Partly covered: prompt templates via `/` in the composer, and a commands plugin with keybindings in a Roam `keybindings.json` (`repo:apps/roam/plugins/commands/README.md`) |
| `ctx.ui` dialogs, status, footer, widgets, overlays, pi-tui components, custom editor, message renderers | No equivalent API. UI is React web facets and page slots (`repo:apps/roam/docs/ui-extension-points.md`, `repo:apps/roam/docs/page.md`) |
| `ctx.hasUI` | Does not exist; there is no `ctx` of the CLI's kind |

- **Code can be ported, not reused.** A CLI extension's logic can be ported, but its registration, events, UI and state APIs all differ (inferred).
- **A Roam plugin could host a CLI process.** Because `server.ts` is trusted Node code, a Roam plugin could in principle spawn `pi --mode rpc` or `docker run ... pi --mode rpc`, or embed the pi SDK, and render its events and `extension_ui_request`s in a web facet. Nothing like this exists, and nothing in Roam's docs describes it (inferred).

## 4. State

| Item | Pi Roam | pi CLI 1.11 | Shared? |
| --- | --- | --- | --- |
| Config | `~/.config/pi/server/<name>/` (`pi.json`, `plugins/`, `models.json`, `mcp.json`, `keybindings.json`) | `~/.pi/agent` (`PI_CODING_AGENT_DIR`, `--agent-dir`) | No |
| Data, sessions, sign-ins | `~/Library/Application Support/Pi/pis/<name>` (macOS), `$XDG_DATA_HOME/pi/pis/<name>` (Linux); Durable store; vault for secrets | `~/.pi/agent/sessions`, `auth.json` | No. Sessions are different formats (Durable store versus JSONL); secrets live in Roam's vault (`pi.secrets`) |
| Agent files per machine | `~/.config/pi/AGENTS.md`, `~/.config/pi/mcp.json`, `~/.config/pi/skills/`, `~/.config/pi/prompts/`, also `~/.agents/skills` | `~/.pi/agent/...` | No: different user-level folder |
| Project files | `AGENTS.md`, `.pi/mcp.json` (off unless switched on), `.pi/skills/`, `.agents/skills`, `.pi/prompts/` | same names, after project trust | Same files read. Roam asks "no trust" for skills; it gates `.pi/mcp.json` with a switch instead |
| Project trust | Not used; roles and switches instead | `project_trust` | No |

Sources: `repo:apps/roam/README.md` path table; `repo:apps/roam/docs/pi-roam.md` "Sessions and agents"; `repo:apps/roam/plugins/prompt/README.md`; `repo:apps/roam/plugins/mcp/README.md` lines 17-19; `repo:apps/roam/plugins/providers/README.md` lines 114-116; `node_modules/@earendil-works/pi-coding-agent/docs/configuration.md`; `node_modules/@earendil-works/pi-coding-agent/docs/mcp.md`; `node_modules/@earendil-works/pi-coding-agent/docs/environment-variables.md`.

## 5. Session features

- **Sessions:** many sessions per Pi, each with its own worker. Sessions can be forked or duplicated, and resumed after a crash (Durable). Source: `repo:apps/roam/docs/sessions.md` lines 51, 107-164; `repo:packages/durable/README.md`.
- **Subagents:** a main agent plus subagents in the same worker as Durable conversations, with tool allowlists and one-shot replies. They are not child `pi` processes. Source: `repo:apps/roam/docs/harness.md` "Subagents' tools and one-shot replies".
- **Model and thinking:** chosen per conversation by people or by the agent (`pi__sessions__session__configure`, which takes a `thinking` level). Source: `repo:apps/roam/docs/sessions.md` "Models and locations".
- **Cost and usage:** the session header shows cache hit rate, context size and the session's cost (main conversation plus subagents), from Durable's usage ledger. Source: `repo:apps/roam/docs/sessions.md` lines 543-562.

## 6. Sandboxing and remote access

- **No sandbox.** "Agents run with full access to the machines they work on, the same yolo mode you know from the CLI." Roles govern Roam objects, not the shell. "Sandboxing is coming." Source: https://earendil.com/posts/pi-roam/.
- **Remote access** has three routes, all optional (Radius is not required):
  - your own reverse proxy or tunnel with `--host 0.0.0.0` and `--public-host`;
  - Radius's relay ("remote access");
  - Radius machines enrolled through pi-env.
  - Sources: `repo:apps/roam/README.md`; `repo:apps/roam/plugins/radius/README.md`; https://pi.dev/roam.
- **Sign-in:** owner links, invite links and Radius OAuth. The proxy-to-Pi hop carries sign-in tokens in clear text, so it must stay on a private network. Source: `repo:apps/roam/README.md`.

## 7. Extension points of Roam itself

- **Plugins** come from npm, git, a folder or `~/.config/pi/plugins`. The CLI has `pi-roam plugin new|check|install|...`. API exports are `@earendil-works/pi-roam/v1`, `/v1/server`, `/v1/worker`, `/v1/web` and `/v1/testing`. Source: `repo:apps/roam/package.json`; `repo:apps/roam/docs/writing-plugins.md`.
- **Admin controls:** device policy in `/etc/pi/pi.json` or macOS managed preferences can require, deny and restrict plugin sources. Source: `repo:apps/roam/README.md` "Config files".
- **Agents can write plugins** and apply them live with `pi__control__plugins__apply`. Source: `repo:apps/roam/docs/pi-roam.md`.
- **Protocol docs:** the browser-server protocol is Chord over a WebSocket (`/chord`). The full API reference is `repo:apps/roam/docs/target-api.md` (about 1.2 MB). Source: `repo:apps/roam/README.md`.
- **No launch setting:** no configurable launch command, external-agent adapter or harness-swap setting was found.

## 8. What the makers say about wrappers and what does not work

- **Stated limits:** no sandbox, no good terminal interface, Windows experimental, no Linux desktop app, no backups or scheduling yet, and the CLI and Roam "don't map perfectly onto each other yet". Source: https://earendil.com/posts/pi-roam/.
- **No guidance on wrapping:** nothing found about third-party harnesses, wrapping the CLI, or running CLI extensions under Roam. The setup docs page (https://docs.earendil.com/pi/latest/roam) is silent on it too.

## pi embedding surfaces (from the local pi-coding-agent 1.11 docs)

These are the official ways to host the pi CLI's own agent (the one pinata's extensions target). Any Roam integration of pinata would have to go through one of them, inside a Roam plugin or alongside Roam.

| Surface | Process boundary | Extension UI | Source |
| --- | --- | --- | --- |
| Interactive TUI | The terminal | Everything: `ctx.mode` is `"tui"`, `ctx.hasUI` is `true` | `node_modules/@earendil-works/pi-coding-agent/docs/extensions.md` "Mode Behavior" |
| RPC (`pi --mode rpc`) | Child process, JSONL on stdin and stdout | `ctx.mode` is `"rpc"`, `ctx.hasUI` is `true`. Dialogs and fire-and-forget calls cross the protocol; TUI-only calls are no-ops (details below) | `node_modules/@earendil-works/pi-coding-agent/docs/rpc.md`, `node_modules/@earendil-works/pi-coding-agent/docs/rpc-extension-ui.md` |
| JSON (`--mode json`) | Child process, one run's event stream | `ctx.hasUI` is `false`; UI methods are no-ops | `node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`, `node_modules/@earendil-works/pi-coding-agent/docs/json.md` |
| Print (`-p`) | Child process | `ctx.hasUI` is `false`; extensions run but cannot prompt | `node_modules/@earendil-works/pi-coding-agent/docs/extensions.md` |
| SDK (`createAgentSession`) | In process (Node or Bun) | The host binds `ExtensionBindings { uiContext?, mode?, commandContextActions?, abortHandler?, shutdownHandler?, onError? }` through `session.bindExtensions()`, so the host supplies its own `ExtensionUIContext` | `node_modules/@earendil-works/pi-coding-agent/docs/sdk.md` ; `node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session.d.ts` lines 168-175 |

RPC mode in detail:

- Normal CLI flags still apply (`--provider`, `--model`, `--session-dir`, `-e` and so on). `@file` arguments are rejected.
- Commands cover:
  - prompting: `prompt`, `steer`, `follow_up`, `abort`;
  - session: `new_session`, `switch_session`, `fork`, `clone`, `get_tree`, `export_html`, `get_session_stats`;
  - model and thinking: `set_model`, `set_thinking_level`;
  - other: `compact`, `bash`, and `get_commands`, which lists extension commands, prompt templates and skills.
- Extension commands run via `prompt` with a leading `/`. Built-in TUI commands (`/settings` and so on) are not available.
- `RpcClient` is the typed TypeScript client. Orderly shutdown is stdin EOF or SIGTERM.
- Sources: `node_modules/@earendil-works/pi-coding-agent/docs/rpc.md`; `node_modules/@earendil-works/pi-coding-agent/docs/rpc-commands.md`.

Extension UI over RPC:

- Dialogs block until the client answers with an `extension_ui_response`; they honour an optional `timeout`. Fire-and-forget calls are emitted for the client to show or ignore.
- No-ops or degraded under RPC:
  - `custom()` returns undefined;
  - `setFooter`, `setHeader`, `setEditorComponent`, `addAutocompleteProvider`, `onTerminalInput`, working indicators and themes do nothing;
  - `getEditorText()` returns `""`;
  - only string-array widgets work; component factories are ignored.
- The docs advise: "Use `ctx.mode === "tui"` to guard TUI-specific features."
- Source: `node_modules/@earendil-works/pi-coding-agent/docs/rpc-extension-ui.md`.

| Call | Kind | Client sends back |
| --- | --- | --- |
| `select` | Dialog | `value` or `cancelled: true` |
| `confirm` | Dialog | `confirmed` or `cancelled: true` |
| `input` | Dialog | `value` or `cancelled: true` |
| `editor` | Dialog | `value` or `cancelled: true` |
| `notify` | Fire-and-forget | nothing |
| `setStatus` | Fire-and-forget | nothing |
| `setWidget` | Fire-and-forget (string lines only; placement above or below the editor) | nothing |
| `setTitle` | Fire-and-forget | nothing |
| `set_editor_text` | Fire-and-forget | nothing |

The SDK in detail:

- `AgentSessionRuntime` adds `newSession`, `switchSession`, `fork` and `importFromJsonl`.
- `DefaultResourceLoader` discovers extensions, skills, templates and context files.
- SDK sessions do not load codemode, tool_search or MCP unless the host adds their factories.
- What a CLI extension sees when the host binds no `uiContext` and no `mode`: not found in the docs (unknown).
- Source: `node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`.

Containers: pi documents running the whole process in plain Docker, Docker Sandboxes or OpenShell, or keeping pi on the host with Gondolin tool isolation. Source: `node_modules/@earendil-works/pi-coding-agent/docs/containerization.md`.

What pi-ai and pi-mcp share between Roam and the CLI (inferred): both use pi-ai for providers and pi-mcp and pi-codemode for MCP and code mode. They share libraries, not the agent runtime.

## Unknowns

- Whether Earendil plans a bridge that runs the CLI agent, or CLI extensions, inside Roam. Nothing found.
- Whether Roam will ship a container sandbox, and of what shape. The only statement is "Sandboxing is coming".
- Whether a Roam plugin's server facet is allowed by policy or convention to spawn long-lived child processes such as `pi --mode rpc` or `docker`. It runs as trusted Node, but no doc covers this case.
- How well the pi TUI renders inside Roam's browser terminal (key handling, images, size). Not tested; Roam is not installed on this Mac.
- What an SDK-hosted pi extension's `ctx.hasUI` and `ctx.mode` are without bindings. Not documented.
- The rest of `repo:apps/roam/docs/target-api.md` and `repo:apps/roam/docs/things-decisions.md` were only searched with grep, not read.
