# Pinata and Pi Roam

Research date: 2026-12-26. Question: can pinata do everything it does today under Pi Roam, and how.

Roam facts are pinned to Pi Roam 1.12.0, `earendil-works/pi` commit `8af3093b` (2026-12-26), cited as `repo:<path>`. Pinata facts are pinned to `main` at `dfdf2298`. "Inference" marks a conclusion drawn from sources rather than stated by them.

- README.md (this file): verdict, feature map, options, safety, experiments, questions.
- research/roam.md: what Roam is, its process model, plugins, state and the pi embedding surfaces.
- research/pinata-pi-surface.md: every place pinata touches pi, and which extensions need the TUI.

## Verdict

Pinata cannot wrap the pi CLI with Roam, because Roam never runs the CLI. Roam is a server with its own agent harness (pi-durable, one worker process per session). It does not depend on `pi-coding-agent` or `pi-tui`, never starts a `pi` binary, loads no CLI extensions and has no setting for a launch command (research/roam.md Q2, Q3).

Pinata is two things the CLI provides a home for: 15 extensions on pi's `ExtensionAPI`, and a launcher that runs `pi` in a container. Roam has no place for either of them as they are.

What does carry over:

- About half of the extensions are redundant under Roam, because Roam does the same job natively.
- The sandbox can become a Roam machine, so Roam's own agent works inside pinata's container and behind its proxy.
- The rest can be small native Roam plugins.

A second pinata adapter for Roam is a structural mismatch, not a port. The cheapest stopgap is pinata's `pi` TUI in Roam's browser terminal, with no Roam integration at all.

## Feature map

Classes: `native in Roam` (pinata's feature is redundant there), `portable as plugin`, `needs Roam change`, `no place in Roam`, `unknown`. "Plugin part" names a facet (`server.ts`, `worker.ts`, `web.tsx`) and the Roam API seen in the source.

### Extensions

| Pinata feature | Roam 1.12 natively | Plugin could supply | Class |
| --- | --- | --- | --- |
| command-aliases (`/continue`, `/clear`, `/exit`) | Roam has no CLI commands to alias. New session and similar actions are in Cmd+K (`repo:apps/roam/plugins/coding/README.md`, `repo:apps/roam/plugins/commands/README.md`) | Nothing to alias. `web.tsx` `command` (`/v1/web`, `repo:apps/roam/docs/ui-extension-points.md`) adds Cmd+K commands | no place in Roam |
| composer (two-line input) | Roam's own composer | A restyle via `composerPart` or `SessionComposer` tokens (`/v1/web/transcript`, `repo:apps/roam/docs/ui-extension-points.md`). Not worth porting | no place in Roam |
| context (`/context`: categories, cache hit rates) | Context meter and cache hit rate in the session footer; the split into system prompt, tools and messages is "not shown" (`repo:apps/roam/docs/sessions.md` lines 539-562) | A `web.tsx` `sidePart` (`SessionParts`) could show the split, if usage per category is readable from the store. That read is not verified | portable as plugin (category split); rest native in Roam |
| footer (folder, branch, model, thinking, context, cache, cost) | Composer footer figures and pickers (`ComposerFooterView`, `repo:apps/roam/docs/ui-extension-points.md`; `repo:apps/roam/docs/sessions.md`) | `ComposerFooterView` replacement in `web.tsx` if the layout matters | native in Roam |
| model-default (last pick becomes the default) | Session defaults and per-conversation model and thinking (`pi__sessions__session__configure`, `repo:apps/roam/docs/sessions.md` "Models and locations") | Not needed | native in Roam |
| notifications (terminal bell, OSC when pi waits) | Inbox with a blue dot for waiting requests (`repo:apps/roam/plugins/coding/README.md` line 60). No OS or push notification found in the docs or `apps/roam-mac` (grep) | Browser `Notification` from a `web.tsx` `pageHold` is possible in principle (inference); no Roam API for it | unknown |
| prune (old sessions and extension files) | Sessions can be archived and removed (`AgentStore.remove`); no retention or age-based sweep found (`repo:apps/roam/docs/sessions.md`) | A `server.ts` job could remove old sessions through the sessions plugin, but the Durable store is not JSONL files, so prune's code does not apply | needs Roam change (retention API), else portable as plugin with new logic |
| questionnaire (multiple-choice batch tool) | `pi__things__workspace__ask({question, choices?, why?, to?})` asks people (`repo:apps/roam/docs/harness.md`); `requestForm` for forms (`repo:apps/roam/docs/recipes/rc-approvals/worker.ts`) | A batch form via `requestForm` in a `worker.ts` tool if one-question-at-a-time is not enough | native in Roam |
| session-limits (handoff before the context fills) | Handoff tool writing `pi.reset` (`repo:apps/roam/plugins/context/handoff.ts`), manual and automatic compaction (`HarnessSettings`, `repo:apps/roam/docs/harness.md`) | Not needed | native in Roam |
| spending (cost incl. subagents) | Session cost including subagents (`repo:apps/roam/docs/sessions.md` lines 543-562; upstream #13639 closed) | Not needed | native in Roam |
| style (switch output style) | Place instructions and prompt templates (`repo:apps/roam/plugins/prompt/README.md`) | A `worker.ts` harness part with a `prompt` section (`PromptSection {key, render}`, `repo:apps/roam/docs/harness.md`) read from a setting | portable as plugin |
| subagents (named agents, background, messaging, knowledge tool) | Ad hoc `spawn({name, task, context?, model?, location?, tools?, wait?, once?, schema?})`, cost included (`repo:apps/roam/plugins/subagents/README.md`). No agent files, no system-prompt append, needs code mode, no `contract.worker.ts` so plugins cannot spawn | Agent presets need a Roam change; see the agent files row | native in Roam (basics); needs Roam change (named agents) |
| transcript (tool calls as state rows) | Roam's transcript with tool cards and run lines | `toolCard(self, tool, card)` and `RunLine` (`/v1/web/transcript`, `repo:apps/roam/docs/ui-extension-points.md`) | native in Roam |
| update-notice (company "Update Required" and changelog) | Nothing for a company notice | A `web.tsx` `pageHold` or `homePart` showing text from a `server.ts` check (`repo:apps/roam/docs/ui-extension-points.md`) | portable as plugin |
| working-indicator (verb and elapsed time) | `WorkingMark` in the transcript (`repo:apps/roam/docs/ui-extension-points.md`) | Swap the `WorkingMark` token. Not worth porting | native in Roam |

### Launcher and cross-cutting features

| Pinata feature | Roam 1.12 natively | Plugin could supply | Class |
| --- | --- | --- | --- |
| VM and container sandbox (Colima, one container per launch) | None: "Sandboxing is coming" (https://earendil.com/posts/pi-roam/) | A `server.ts` machine kind: `MachineConnector {kind, connect}` in `MachineHosts` (`repo:apps/roam/plugins/environments/contract.server.ts`), over pi-env's `Connection({command})` with `docker exec` (`repo:packages/env/README.md`). Or sshd as an SSH host (`repo:apps/roam/plugins/ssh/connector.ts`) | portable as plugin |
| What enters the sandbox (workspaceRoot, seeding, no host secrets) | Machines get folders and files people and agents pick; uploads and Files cross to the machine (`repo:apps/roam/plugins/environments/README.md`) | Pinata's launcher keeps deciding mounts and seeds when it starts the container; the plugin only connects. Roam's Files and uploads are new paths into the container | portable as plugin (launcher keeps it); Roam paths need review |
| Credential proxy (placeholders, allow and deny, SNI, private ranges) | Model keys never reach the machine: requests are made from the server or worker (`repo:apps/roam/docs/harness.md` "Models and environments"). Tool egress from the machine is not governed | The pinata proxy keeps governing tool egress (git, npm, curl) if the container stays on its internal network. Model placeholders become moot for Roam's own agent | portable as plugin (proxy unchanged, outside Roam) |
| Image, packages, setup config | None for containers; machines are what you bring | Launcher builds the image as today | no place in Roam (stays in launcher) |
| Host-pi requirement and settings write-back | Roam never runs `pi`; its config is `~/.config/pi/server/<name>/` (research/roam.md section 4) | Irrelevant for Roam's agent. Write-back only matters for option (a) | no place in Roam |
| Session storage (pi JSONL, host-mounted) | Durable store under Roam's data dir; sessions are not JSONL (research/roam.md section 4) | None: a different format | native in Roam (different store) |
| `pinata doctor`, `pinata update` | `pi-roam` CLI and plugin checks (`pi-roam plugin check`, research/roam.md section 7) | A machine kind's status (`ready` or `unavailable`) shows connect failures (`repo:apps/roam/plugins/environments/README.md`); doctor itself stays a launcher command | no place in Roam (stays in launcher) |
| Company rollout config (`examples/company/`) | Device policy `/etc/pi/pi.json` or managed preferences can require, deny and restrict plugins (`repo:apps/roam/README.md` "Config files") | Require pinata's Roam plugins through device policy | native in Roam (plugin policy); company keys need design |
| Agent files with `model:` lines | None: subagents are ad hoc, model chosen per spawn (`repo:apps/roam/plugins/subagents/README.md`) | A harness part's `instructions` could tell the main agent the presets, but there is no API to make `spawn` load a preset (no subagents worker contract) | needs Roam change |
| Knowledge tool (search one MCP server first) | MCP server things on Pi's server with OAuth in Secrets (`repo:apps/roam/plugins/mcp/README.md`) | A `worker.ts` harness part `prompt` section saying "search it first" (`repo:apps/roam/docs/harness.md`); subagents inherit only if the part applies to them (not verified) | portable as plugin |
| Prune deletion safety rules | Nothing to delete by age | Only if a retention plugin is written; the rules must be restated for the Durable store | needs Roam change (or new plugin logic) |

Counts over the 26 rows (a row with two classes counted by its first): native in Roam 10, portable as plugin 7, needs Roam change 3, no place in Roam 5, unknown 1.

## Options

Sizes use non-test TypeScript lines under `pi-extensions/` (research/pinata-pi-surface.md section 3). The adapter (`pi-extensions/platform/pi-adapter/`) is 6,399 lines, the platform shared code 2,318, and the extensions 15,801: core 7,964, `ui/` 5,170, `api/` 2,667.

### (a) Pinata's `pi` TUI in Roam's terminal pane, unchanged

Roam's terminal is a PTY kept by pi-env on a machine, drawn with ghostty-wasm in the browser (`repo:apps/roam/plugins/terminals/README.md`). Run `pinata` there on a Mac that is This device or an SSH host.

- Kept: everything pinata does, including the sandbox and proxy, because nothing changes. Gained: access from a browser or phone.
- Lost: all Roam integration (sessions, transcript, roles, subagents in Roam). One size for everyone; watchers are read-only. No OSC 52 copy and no OSC 9 or 777 notifications found (grep over `repo:apps/roam`), so notifications and copy-to-clipboard degrade.
- Size: zero code.
- Risks: TUI rendering and keys in ghostty-wasm untested; Colima must run where the terminal runs; anyone with Use on the machine can type into the terminal.
- Prove first: experiment 1.

### (b) The sandbox container as a Roam machine

Roam's own agent works inside pinata's container. Two routes:

- **Plugin machine kind (preferred, inference):** a `server.ts` registers a `MachineConnector` in `MachineHosts`; `connect` returns a `MachineConnection` whose `host` comes from pi-env's `Connection({command: ["docker", "exec", "-i", <container>, "pi-env"]})`.
  - pi-env appends `serve --token <hex>` and speaks framed stdio, so no sshd and no open port.
  - `/v1/server` exports `Connection`, `RemoteExecutionEnv`, `connectionFetch`, `openProcess` and `openTerminal` (`repo:apps/roam/docs/target-api.md` line 155). The ssh plugin is the worked example (`repo:apps/roam/plugins/ssh/contract.ts` line 103).
  - Upstream #10846 ("pi-env: accept an injected daemon process") is open, so a supported injection path may change.
- **SSH host:** add sshd to the image, publish a port to the host only, add it as an SSH host. Works today with no plugin, at the cost of an sshd and a key in the container. Cubicle does this for its boxes (discussion #13453).

Kept: the VM, the image, what enters the sandbox, the proxy for tool egress (git, npm, curl), `workspaceRoot`. Model credentials stay on Roam's server and never enter the container, which is stronger than placeholders for model keys. Lost: pinata's extensions (Roam's agent is not pi's), placeholders for model keys (moot), host-pi lookup and write-back (moot). Tool credentials (git tokens) still need placeholders through the proxy.

- Size: one plugin of a few hundred lines (inference, from the ssh plugin's shape) plus a launcher mode that starts a long-lived container without `pi` and prints its name. The launcher's sandbox, proxy and image code is reused unchanged.
- Risks: container lifetime (Roam reconnects after a worker restart; pinata today ties the container to one launch); MCP `mcp.json` file servers run on the machine, so their tokens would transit the container (`repo:apps/roam/docs/harness.md` "Models and environments"); Roam's Files, uploads and port forwards are new ways in and out of the container; the machine is shared by every session working there.
- Prove first: experiments 2 and 3.

### (c) A second adapter: extensions ported to Roam plugins behind the adapter

Pinata's extensions see pi only through `Host` (`pi-extensions/platform/pi-adapter/types/host-capabilities.ts`): ToolHost, PromptHost, LifecycleHost, MessagingHost, EntryHost, SessionHost and `ui: HostUi`. A Roam adapter would implement `Host` on Durable and React.

Where `Host` fits Roam: `registerTool` maps to a switchable tool set; `setPromptSection` maps to a harness part's `prompt` section; `appendUsage` and `sessionUsage` map to Durable's usage ledger.

Where it does not (structural mismatch):

- LifecycleHost's 14 per-turn callbacks (`onTurnEnd`, `onAgentStart`, `onInput` and so on) have no counterpart. Durable gives hooks on tasks (`beforeTool`, `afterTool`, `beforeRequest`, `afterRun`, `onYield`; `repo:packages/durable/README.md` "Hooks") that run inside the harness, replay after crashes and must be deterministic.
- `appendEntry` and `readEntries` assume pi's JSONL session. Roam stores documents in the Durable store, and plugin entries draw through `entryRenderer` in a web facet.
- `HostUi` is a TUI: overlays, widgets, footer, editor key capture, `style` with terminal widths. Roam's UI is React in another process (the browser); nothing in `ui-kit` carries over.
- `registerCommand` and `dispatchCommand` have no plugin API. The only `/` handler is one `SlashRewrites` entry, owned by the prompt plugin ("a second reported", `repo:apps/roam/docs/target-api.md` lines 2352-2354).
- Tools run behind code mode with structured output unless `direct: true`; pinata's tools render with `renderCall` and `renderResult` for a terminal.
- `AgentRuntime.spawn` runs pi's SDK in-process; Roam has no plugin API to spawn subagents.

Kept: core logic that imports only types from the adapter. Prune core (833 lines) touches the platform in one file; subagents core is 4,911 lines, of which 17 files (3,148 lines) import the platform, 7 with values. Lost: every `ui/` folder (5,170 lines) and every `api/` folder (2,667 lines) need rewriting as `web.tsx` and `worker.ts`. Most extensions that would be ported are redundant under Roam anyway (feature map).

- Size: a new adapter of the same order as the current 6,399 lines, plus all UI rewritten; only core reused, and only where its pi assumptions (JSONL, ctx events) hold.
- Risks: two adapters drift; Durable is "Experimental. The API changes without notice between releases" (`repo:packages/durable/README.md`); porting redundant features.
- Prove first: nothing worth proving; see recommendation.

### (d) A Roam plugin hosting `pi --mode rpc` or the SDK, with a web part

A `server.ts` spawns `pinata`'s container running `pi --mode rpc` (or embeds the SDK) and a `web.tsx` renders its events and dialogs in its own app view (`appView`, `repo:apps/roam/docs/ui-extension-points.md`).

- Kept: pinata's sandbox and proxy unchanged, and the extensions' non-UI behaviour (tools, prompt sections, handoff, subagents, spending figures in entries).
- Lost: TUI-only extension parts are no-ops under RPC (research/roam.md "Extension UI over RPC"): footer, composer, working indicator, transcript rows, overlays. Only `select`, `confirm`, `input`, `editor`, `notify`, `setStatus`, string widgets and `setTitle` cross. The session is not a Roam session: no Roam transcript, sharing, mentions or Roam subagents.
- Size: a new web client for pi's RPC protocol (transcript, tool rows, dialogs, session switching) plus a process supervisor. Thousands of lines, all new (inference).
- Risks: long-lived child processes from `server.ts` are undocumented (research/roam.md Unknowns); two products' state side by side; it duplicates what Roam's own sessions do.
- Prove first: experiment 5, only if (a) and (b) leave a gap the owner cares about.

### (e) Wait for Roam's sandbox and upstream convergence

Earendil states "Sandboxing is coming" and that the CLI and Roam "don't map perfectly onto each other yet" (https://earendil.com/posts/pi-roam/). Open upstream issues that would close gaps: #13484 (plugins open a terminal running a command), #13482 (change a model request before it is sent), #13571 (call a model the session is not using), #10846 (inject a pi-env daemon process).

- Kept: everything, while waiting. Lost: time; a Roam sandbox may not have pinata's proxy model (placeholders, allow and deny).
- Size: none. Risks: the sandbox shape may not fit pinata's container, or may make (b) redundant.

### (f) Port only the gaps as small Roam plugins

Not a second adapter: a few native Roam plugins written against Roam's API directly, for what Roam lacks and the owner wants.

- Candidates: style (a prompt section and a setting), the knowledge-tool prompt section, update-notice (a page hold), the `/context` category split (a side part), and a retention sweep if Roam gets no retention.
- Size: each tens to a few hundred lines, all new; pinata's core logic reused only for prompt text.
- Risks: Durable and the `/v1` API change between alpha releases.

### Combinations

- (a) works with anything and costs nothing; it is the stopgap while others are built.
- (b) plus (f) is the full Roam-native path: Roam's agent, pinata's sandbox and proxy, Roam's native features in place of redundant extensions, small plugins for the gaps.
- (b) plus (e): build (b) as the plugin machine kind and drop it if Roam's sandbox covers the proxy rules.
- (c) and (d) exclude each other and both overlap (b) plus (f).

### Recommended order (my recommendation)

1. (a) terminal pane: zero cost, keeps every guarantee, tells the owner whether browser or phone access is what they want.
2. (b) container as a machine, through a plugin machine kind: keeps the sandbox and proxy for Roam's own agent, which is the one thing Roam lacks and pinata is for.
3. (f) gap plugins, starting with the knowledge-tool prompt section and style: small, and the redundant extensions need no port.
4. (e) in parallel: ask Earendil about the sandbox's shape and #10846 before (b) hardens.
5. (d) only if the owner needs pinata's extensions inside a Roam page; costly and loses the TUI parts.
6. (c) not recommended: structural mismatch, and it ports features Roam already has.

## Safety

| Rule | (a) terminal pane | (b) container as machine | (c), (d) | Roam today, no pinata |
| --- | --- | --- | --- | --- |
| What prune may delete (`pi-extensions/extensions/prune/core/sweep/ARCHITECTURE.md`) | Unchanged: prune runs in pi as today | Not applicable: Roam stores sessions in Durable, pinata's prune has nothing to sweep | (c): rules must be restated against the Durable store, none of the JSONL and symlink checks carry over. (d): unchanged inside the container | No age-based deletion; people remove sessions by hand |
| Secrets | Unchanged: placeholders in the container, real keys only in the proxy | Model keys stay on Roam's server, never on the machine (stronger). Tool keys still via proxy placeholders. MCP `mcp.json` file servers would put tokens in the container, unlike pinata's host-side MCP routes; use MCP server things instead | (d): unchanged. (c): as (b) if run on (b), else Roam's own | Model keys on the server; tool credentials are whatever the machine has |
| Proxy allow and deny | Unchanged | Unchanged for everything that runs on the machine, as long as the container stays on the internal network. Roam's port forwards and `connectionFetch` are new paths to check | (d): unchanged. (c): depends on the machine | None: full network from the machine |
| What enters the sandbox | Unchanged | Launcher still decides mounts and seeds. New: Roam's Files, uploads and agents' file tools write into the container, which is the point, but uploads come from any person with Use | (d): unchanged | No sandbox |

Roles change the threat model in every option where Roam reaches the container:

- A machine's Work tick lets a session's agents run commands, and is held from Viewer up (`repo:apps/roam/plugins/environments/README.md` lines 12-21). Anyone who can message an agent working on the container can make it run commands there. Inside pinata's container that is contained by the sandbox and the proxy, which is the case for (b). On This device without (b) it is the whole Mac.
- Use (Editor) gives terminals and every file on the machine. Under (a) an Editor of the place types into pinata's TUI.
- "Full access to machines" (https://earendil.com/posts/pi-roam/) means the container is the only boundary under (b). The proxy and the sandbox carry the whole safety load, as they do today; Roam adds people to whom it is exposed.
- Device policy can restrict machines and plugin sources (`repo:apps/roam/README.md` "Config files"), which is how a company would require the container machine and forbid This device (inference).

## Experiments

| # | Question | Spike | Confirms | Kills |
| --- | --- | --- | --- | --- |
| 1 | Does pinata's TUI work in Roam's terminal? | Install Roam on a Mac, open a terminal on This device, run `pinata`; try keys (ctrl+o, Esc, Shift+Enter), copy, resize, a phone browser | Usable on desktop and phone | Broken keys or rendering in ghostty-wasm: (a) out unless fixed upstream |
| 2 | Can a plugin machine kind reach a container over `docker exec` with pi-env? | A throwaway `server.ts` with a `MachineConnector` whose `connect` builds `Connection({command: ["docker","exec","-i",ctr,"pi-env"]})`; static pi-env in the image | A session works in the container: tools, Files, terminal | `Connection` cannot take a non-SSH command, or `MachineHost` needs more than `Connection` gives: fall back to sshd |
| 3 | Does the proxy still govern a Roam agent's egress? | Under spike 2, ask the agent to `curl` an allowed and a denied host, and `git clone` with a placeholder token | Allowed passes, denied refused, token swapped | Any path from the machine that skips the proxy (port forwards, `connectionFetch`) |
| 4 | Can a prompt section steer subagents too? | A `worker.ts` harness part with a `prompt` section naming the knowledge server; spawn a subagent and read its prompt | Subagents see the section | Main only: knowledge prompt for subagents needs a Roam change |
| 5 | Can `server.ts` keep `pi --mode rpc` alive in a container? | Spawn it from a plugin, send a prompt, restart Roam's server | Survives, events reach a web facet | Plugin processes killed or unsupported: (d) out |
| 6 | Is per-category context usage readable by a plugin? | Read Durable usage and request data from a `web.tsx` or `worker.ts` | System prompt, tools and messages sizes available | Not exposed: the `/context` split needs a Roam change |

## Open questions for the owner

- What is the goal: pinata in a browser and on a phone (option (a) does it), or Roam's own agent made safe with pinata's sandbox (option (b))?
- Will others use the Pi (roles)? If not, the role findings above matter less.
- Which redundant extensions would you miss under Roam's native features (footer layout, transcript rows, composer)?
- Are named agent files with `model:` lines a must? Roam has no presets and no plugin API to add them.
- Should the container under (b) live per session, per project or permanently?
- Is waiting for Roam's sandbox acceptable before building (b)?

## Unknowns

These only Earendil can answer.

- The shape of Roam's sandbox: container, VM or policy, and whether egress control is in scope ("Sandboxing is coming", https://earendil.com/posts/pi-roam/). No issue or discussion describes it; discussions #12766 (a wrapper giving pi a sandbox and secret hiding) and #11404 (Docker's sandbox images for pi) are third-party.
- Whether third-party machine kinds through `MachineHosts` are supported for plugins, and whether #10846 (inject a pi-env daemon) changes the route. Discussion #13453 asks how to list a third-party machine provider; it has no answer.
- Whether CLI extensions will ever run in Roam, or Roam plugins in the CLI. No issue or discussion on CLI-extension compatibility was found (searched `earendil-works/pi` issues and discussions); the blog says only that the two "don't map perfectly onto each other yet".
- Whether plugins will get a subagent API (presets, programmatic spawn) and a slash-command API beyond the prompt plugin's single `SlashRewrites` entry.
- How stable `/v1` and Durable are across alpha releases.
