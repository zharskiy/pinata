# Knowledge base tool: harness surface and mechanisms

Research only, from the harness architect's angle, grounded in this repository's code (branch `research/knowledge-tool`, pi 1.7.0 from the main checkout's `node_modules`). The question: every agent (main session and all subagents) gets a default tool that does semantic search over a company's internal vector store of product and company knowledge. The backend is the consumer's to bind. Agents should call it when they do not know where to start or need product knowledge, without leaning on it in place of reading code.

Paths are relative to the worktree root unless they start with `pi:`, which means `node_modules/@earendil-works/pi-coding-agent/` in the main checkout. Claims marked **unverified** were inferred from docs or code reading and not run.

## 1. How tools reach agents

| Fact | Where |
|---|---|
| Adapter-built extensions (`createPiExtension`, and `createManagedExtension` on top of it) return immediately inside a child session. No extension of this repo except the subagents runner can add anything to a child. | `platform/pi-adapter/runtime/extension.ts:42`, `platform/pi-adapter/runtime/child-scope.ts:11`, `platform/pi-adapter/ARCHITECTURE.md:8` |
| A child's tool list is `spec.tools ?? mainTools()` plus `codemode` and `tool_search` (unless `tools: []`), plus `mcp__*` and the MCP resource tools when MCP is on, plus the names of `customTools`. | `platform/pi-adapter/child/child-runtime.ts:54-58`, `:67-74`, `:209-213` |
| `mainTools()` is the main session's active tools minus MCP tools and minus tools from excluded extension paths. | `platform/pi-adapter/child/child-runtime.ts:109-113` |
| `SpawnSpec` carries `tools?`, `mcp?: boolean`, `promptAppend: string[]` and `customTools: AnyToolSpec[]`; nothing else contributes tools. | `platform/pi-adapter/types/runtime.ts:42-55` |
| The runner fills `customTools` from `deps.toolsFor(record)`: the handoff tool for every agent, the agent tools when nesting is allowed, and the `fetch` tool only when the agent's `tools` lists `fetch` and the `fetchTool` service exists. | `extensions/subagents/api/plugins/run-agent.ts:109-158` (fetch gate at `:115`), `extensions/subagents/core/run-agent/runner.ts:760-774` |
| A custom tool shadows a main-session tool of the same name in the child. | `extensions/subagents/ARCHITECTURE.md:71`, `platform/pi-adapter/ARCHITECTURE.md:48` |
| The child's resource loader filters only the excluded extension directories (`childExclude`, set only by subagents), so third-party pi extensions that are not built on the adapter do load in children and can register tools. Those tools reach an agent only through its `tools` list or `tools: all`. | `platform/pi-adapter/child/child-runtime.ts:175-180`, `platform/extension-manager/ARCHITECTURE.md` (only subagents sets `childExclude`) |
| `ToolSpec` has `name, label, description, promptSnippet?, promptGuidelines?, parameters, executionMode?, modelOnly?, execute(params, ctx: { signal? })`. No `exposure` beyond model-only, and the execute context has no `executeTool`. Pi itself offers `ctx.executeTool(name, args)` and `ctx.tools` to tool code. | `platform/pi-adapter/types/tools.ts:22-35`, `platform/pi-adapter/tools/tool-bridge.ts:118-122`, `pi:docs/extensions.md:1165`, `:2792` |
| The Host has `registerTool`, `registerCommand`, `setMainPrompt`, `setPromptSection`, `publish`, `subscribe`; no `registerMcpServer`, no MCP call and no way for another extension to contribute a child tool. | `platform/pi-adapter/types/host-capabilities.ts:18-84` |
| `fetch` is the precedent for a harness tool injected into agents: a service of the `fetch-tool` plugin that the runner hands to children. | `extensions/subagents/api/plugins/fetch-tool.ts:54-58`, `run-agent.ts:115`, `:126` |

Consequence: a tool that must reach every agent has exactly two doors today. One is MCP (only for `mcp: true` agents). The other is the subagents runner's `customTools`. A third, weaker door is a non-adapter pi extension, gated by each agent's `tools` list.

## 2. How MCP works here

| Fact | Where |
|---|---|
| Pi reads `<agentDir>/mcp.json` and, in a trusted project, `.pi/mcp.json`. `/mcp-import` writes either through `writeSettingsFile`; in the sandbox it imports project scope only. | `pi:docs/mcp.md`, `extensions/mcp-import/ARCHITECTURE.md` |
| Exposure per server or per tool: `codemode` (default; the tool is not declared to the model, it is reached from `codemode` scripts), `deferred` (found through `tool_search`), `direct` (declared, full schema on every request), `hidden`. `direct` tools are awaited up to 10 s on the first prompt. | `pi:docs/mcp.md`, `pi:docs/extensions.md:2760-2809` |
| A server `description` lists it in the `mcp_servers` prompt section; changes to that section are appended to the conversation rather than rewriting the prefix, which keeps the cache. | `pi:docs/mcp.md` |
| Tool names are `mcp__<server>__<tool>`; text results over 20 KB are truncated. | `pi:docs/mcp.md` |
| Agents with `mcp: false` get no MCP at all (`mcpExtensions` loads nothing). The field defaults to `true`. | `child-runtime.ts:76-93`, `extensions/subagents/ARCHITECTURE.md:27` |
| Shipped chores all have `mcp: false`: `scout`, `fetch`, `image`, `shell`, `verifier`. Leads have `mcp: true`: `general`, `implementer`, `planner`, `reviewer`. | `extensions/subagents/agents/chores/scout.md:10` (same line in each chore), `agents/leads/*.md:10` |
| `pi-subagents.json` overrides accept only `agents.<name>.{model, thinking, skills}`, so a consumer cannot flip `mcp` on scout without shipping a replacement agent file. | `extensions/subagents/ARCHITECTURE.md:32` |
| Planned, not built: a per-agent MCP filter `mcp: [server, "server:pattern"]`, which replaces `mcp__*` with patterns; unlisted servers still connect and are named in the prompt, their tools are not registered. Delivery item 3, "ships when a company agent needs it". | `future-plans/enterprise-workflow/harness/harness-side.md:81-91`, `:192-218`, `:246`; `future-plans/README.md:28` |
| Project MCP config for a child is read from the child cwd only. | `harness-side.md:57` |

Consequence: an MCP knowledge server reaches the main session and the leads, under the default `codemode` exposure that the model never sees as a tool. It does not reach scout, the agent the main prompt sends codebase questions to (`extensions/subagents/prompts/main-session.md:9`), which is the agent most likely to "not know where to start".

## 3. How prompts are composed and budgeted

| Fact | Where |
|---|---|
| Main prompt: `prompts/main-session.md` through `setMainPrompt`; `delegating.md` sits inside the `run_agent` description. `replaceMainPrompt` re-adds pi's tools, rules (including `promptGuidelines`) and docs sections. | `extensions/subagents/ARCHITECTURE.md:37`, `run-agent.ts:255`, `platform/pi-adapter/prompt/main-prompt.ts` |
| Agent prompt: pi's default prompt + `prompts/base-system-prompt.md` + `# Agent: <name>` + the agent file body, through `appendSystemPromptOverride`. | `extensions/subagents/ARCHITECTURE.md:35`, `child-runtime.ts:170`, `agent-definitions.ts:82` |
| `setPromptSection` reaches the main session only; agents get nothing from an extension's prompt sections. Style is the live example ("subagents never get it"). | `platform/pi-adapter/ARCHITECTURE.md:34`, `extensions/style/ARCHITECTURE.md:5`, `extensions/style/core/style.ts:12` |
| Pi builds the `<tools>` and `<rules>` sections from every registered definition, custom tools included: `promptSnippet` and `promptGuidelines` of a child's `customTools` land in the child's prompt while the tool is active. Verified by reading pi's code, not by running a child. | `pi:dist/core/agent-session.js:2985-3017`, `pi:dist/core/system-prompt.js:31-87` |
| Pi's docs require each guideline to name its tool, since guidelines sit in a shared rules list. | `pi:docs/extensions.md:2184-2188` |
| Prompt sizes in bytes: `base-system-prompt.md` 2242 (every agent), `main-session.md` 4183, `delegating.md` 4263, `concise.md` 2168. No prompt-size budget test exists; one is recommended. | `extensions/subagents/prompts/`, `future-plans/claude-code-cost-optimisation/README.md:131-138` |
| "The main prompt and tool list stay the same for the whole session." Agents never compact; their prefix is fixed at spawn. | `extensions/subagents/ARCHITECTURE.md:59`, `platform/pi-adapter/ARCHITECTURE.md:52` |
| Cache health dominates spend; deferred tool definitions cut tool-schema tokens by about 85%; MCP code-index servers were rejected earlier because "each adds tool schemas to every request" with no independent cost evidence. | `claude-code-cost-optimisation/README.md:9`, `:23`, `:25`, `:189` |
| Pi also loads `<agentDir>/APPEND_SYSTEM.md`, `.pi/APPEND_SYSTEM.md` (trusted) and `AGENTS.md` context files from the agent dir and the cwd upward. Children use the same loader, so these reach agents too. **Unverified for children**: whether `appendSystemPromptOverride` keeps or replaces `APPEND_SYSTEM.md` (it receives `base`, which suggests it keeps it). | `pi:docs/configuration.md:18-45`, `child-runtime.ts:170` |

Consequence: the cheapest correct place for "when to use the knowledge tool" text is the tool's own `promptGuidelines`. It travels with the tool into every prompt that has the tool, costs nothing where the tool is absent, and needs no prompt-section plumbing into children.

## 4. Consumer configuration and the sandbox

| Fact | Where |
|---|---|
| Extension settings are `<agentDir>/pi-<ext>.json` and `<cwd>/.pi/pi-<ext>.json`, project scope only in a trusted project; invalid keys are dropped and reported. | `ARCHITECTURE.md:46-57`, `platform/extension-manager/ARCHITECTURE.md` |
| `examples/company/` installs pinata, merges `config.fragment.json` into the pinata config (today only `egress.allow`) and `settings.fragment.json` into pi's `settings.json`. It has no extension-settings fragment and no `mcp.json`; agents are installed by script into the user agent dir or `.pi/agents`. | `examples/company/README.md`, `examples/company/config.fragment.json`, `future-plans/README.md:20` |
| Pinata has one config, `<agentDir>/pinata/config.json`, no admin layer. Egress is allowlisted: nothing beyond pi.dev and credential hosts by default; private addresses are refused unless listed in `privateHosts`. | `launcher/CONFIGURATION.md:7`, `:56-58`, `:92-99`, `:127-138` |
| The container gets `HTTPS_PROXY` and `NODE_USE_ENV_PROXY=1`, so plain Node `fetch` from an extension inside the sandbox goes through the allowlisting proxy. | `launcher/container/spec.ts:92-105` |
| From `mcp.json` the launcher derives egress hosts and, for HTTP servers, OAuth bearer rules; stdio env secrets become placeholders that need `credentials.rules`; MCP URLs with secret query parameters are dropped. Derived hosts widen egress. | `launcher/ARCHITECTURE.md:126-135`, `launcher/THREAT-MODEL.md:57`, `:148` |
| MCP OAuth tokens stay on the host (`mcp-auth.json`) and the proxy injects them; sign-in runs through host pi. Project-only OAuth servers get no sign-in. | `launcher/ARCHITECTURE.md:136-145`, `launcher/THREAT-MODEL.md:43`, `:144` |

Consequence: an HTTP MCP server in the user's `mcp.json` is the backend shape the sandbox already supports end to end (egress derived, OAuth on the host, token injected by the proxy). Any other backend (a raw HTTP endpoint called by our own code, a stdio command) needs the consumer to add egress and `credentials.rules` by hand, and our code would hold or see a secret unless the proxy injects it.

## 5. Prior research to reuse

- `future-plans/enterprise-workflow/company/code-exploration.md`: semantic search measurably helps (Cursor reports +12.5% accuracy; arXiv 2608.01507 has a vector index at 65.2% against grep at 46.2%; Amp's Librarian is a search subagent). Its option D, "a pluggable search provider abstraction", was rejected at `:49-51` as reinventing MCP. Its recommendation (`:55-65`) was a code-map skill plus opt-in MCP. Its open question `:69`: should `agents.<name>` overrides accept `mcp`? The knowledge tool reopens D in narrower form: one fixed tool name and one call shape, with MCP as the transport, not a second plugin system.
- `future-plans/enterprise-workflow/harness/harness-side.md` 2.3: the MCP filter contract. It is the natural way to give a lead only the knowledge server.
- `future-plans/claude-code-cost-optimisation/README.md`: cache rules, deferred schemas, the prompt-budget test, and the warning at `:189` that every always-declared tool costs on every request.
- `future-plans/skills-in-main-session/`: the deferred `skill` tool idea; same trade-off of listing cost against discoverability.

## 6. Repository rules that constrain the design

- Only `platform/pi-adapter/` imports pi (`AGENTS.md`, `ARCHITECTURE.md:29`). Calling an MCP tool from our tool code needs a new adapter surface (pi has `ctx.executeTool`; the adapter does not pass it through).
- Extensions import each other only through `index.ts` and talk over the event bus (`ARCHITECTURE.md:20`). A separate knowledge extension cannot hand a tool to the subagents runner by import; it would need a published capability on the bus or a service seam in subagents.
- No provider knowledge: no provider or model names in code or prompts (`ARCHITECTURE.md:31`). The tool must not name an embedding model or a vendor store; config names an MCP server and tool, or a URL.
- Every file the extensions write lives under the agent dir or session dir (`AGENTS.md`). A knowledge tool writes nothing, which keeps it clear of this rule; a local cache would have to live under `<agentDir>`.
- Failures that reach the user become data (`ARCHITECTURE.md:34`): a dead backend must return a tool result, not throw into the session.
- Docs-sync: any change under `extensions/<name>/` or `launcher/` updates that unit's `README.md`, `ARCHITECTURE.md`, `STRUCTURE.md` and the root `ARCHITECTURE.md` and `STRUCTURE.md` (`test/docs-sync.test.ts`).
- Main prompt and tool list are fixed for the session (`extensions/subagents/ARCHITECTURE.md:59`): the tool must be registered or not at session start, never toggled mid-session.

## 7. Mechanisms

### A. An MCP server plus a convention and prompt text

What changes: nothing in code. The consumer adds the knowledge server to `<agentDir>/mcp.json` (via `/mcp-import` or the company install script) with `description` and an exposure. Prompt text goes into the server `description` (feeds `mcp_servers`) and optionally `APPEND_SYSTEM.md` or an `AGENTS.md`.

Reach: main session and `mcp: true` leads. Not scout or any chore. To reach scout the consumer ships an override agent file with `mcp: true`, which then brings every MCP server into scout (until the filter ships).

Exposure trade-off: under `codemode` the model does not see a knowledge tool at all, only the server line in `mcp_servers`; it has to write a codemode script to call it, which models do reluctantly for a "where do I start" lookup (**unverified**, no eval). Under `direct` the schema is on every request of every MCP-enabled session and the first prompt waits up to 10 s. Under `deferred` the model must think to call `tool_search` first.

Unconfigured: nothing. Backend failure: pi returns the MCP error as a tool result.

Cache: stable if the server is configured at start; `mcp_servers` changes are appended, not rewritten.

Sandbox: best supported path (derived egress, OAuth on host). Project-only OAuth servers get no sign-in.

Effort: docs only. Risks: misses the agents that need it most; tool name differs per company (`mcp__<server>__<tool>`), so shipped prompts cannot name it; guidance cannot travel as `promptGuidelines`.

### B. A stable abstract tool, `knowledge_search`, whose backend the consumer binds

What changes: a tool with a fixed name, schema (`query`, optional `limit`, optional `scope`) and `promptGuidelines`. Registered in the main session with `host.registerTool` and handed to every agent through the subagents runner's `customTools`, the same seam `fetch` uses but unconditional (like `handoff`), so it does not depend on the agent's `tools` list or `mcp` flag. Registered only when a backend is configured.

Where it lives: two options.
1. Inside subagents, next to `fetch-tool` as a plugin and service. Smallest change; subagents grows a feature unrelated to delegation.
2. A new `knowledge` extension that registers the main-session tool and publishes the tool spec as a capability that subagents picks up into `toolsFor(record)`. Cleaner ownership, but the runner today has no such inbound seam, and the extension-independence work warns against subagents knowing another extension's names. A generic seam ("extensions may contribute agent tools over the bus") is a bigger, reusable change.

Backend binding (consumer config in `pi-knowledge.json` or a `knowledge` key in `pi-subagents.json`, user scope, project scope when trusted):
- `mcp`: `{ server, tool, argMap? }`. Calls the named MCP tool. Needs a new adapter surface: `ctx.callTool(name, args)` over pi's `ctx.executeTool`, or an adapter `callMcpTool`. **Unverified**: whether `executeTool` can reach an `mcp__*` tool from a tool registered in the main session under `codemode` exposure (pi says callable tools are listed in `ctx.tools`; the codemode tool does exactly this), and whether it can do so inside a child where the tool is a `customTool` and MCP may be off (`mcp: false` loads no MCP extension, so no). In a `mcp: false` child the MCP backend is unavailable; see Risks.
- `http`: `{ url, headers? }` with a fixed request and response shape the company's adapter service must speak. Works in any child because our code makes the call. In the sandbox the host must be in `egress.allow` and the secret must come from `credentials.rules` (proxy-injected), never from our config file.
- `command`: a local program that reads JSON on stdin and writes results. Simple for companies; runs inside the sandbox; needs its own egress.

Unconfigured: the tool is not registered and no guideline appears. Zero cost. Backend failure or timeout: an `isError` result with a short reason ("knowledge base unavailable; continue with code search"), never a throw.

Cache: the tool and its guidelines are fixed at session start and spawn. A settings change takes effect next session.

Effort: medium. Tool, config schema and validation, binding code, a runner seam, an adapter surface for the MCP binding, docs-sync for subagents (or the new extension) and the root docs, evals.

Risks: reopens the rejected "pluggable provider" idea (keep it to one tool and one schema); the MCP binding fails in `mcp: false` agents unless the runner keeps a main-session-side proxy (see recommendation); result size must be capped (pi truncates MCP text at 20 KB, ours needs its own cap).

### C. A role or alias layer

What changes: a mapping in config, for example `roles: { knowledge: "mcp__acme_kb__search" }`. The harness exposes the mapped tool under the stable name `knowledge_search`, and agent files and prompts name roles, not servers. Effectively B's `mcp` binding generalised to any role.

Reach: as B for the alias. Generalising to roles (tracker, wiki, CI) is attractive for the enterprise workflow but is a framework, not a tool.

Effort: medium to high. Risks: scope creep; the same `mcp: false` gap. Best taken as B's binding shape, keeping the word "role" out until a second role appears.

### D. A skill or agent-file convention

What changes: a company skill (`knowledge-search/SKILL.md`) that explains when and how to query the knowledge server, plus agent files that list the server. Or a company `AGENTS.md`/`APPEND_SYSTEM.md` paragraph.

Reach: skills reach agents only through the agent's `skills` field or a `pi-subagents.json` override, which does accept `skills`. The skill still needs a way to call the backend: MCP (gated by `mcp`) or `bash` plus a CLI (gated by `tools`, absent from scout).

Cache: skill listings sit in the prompt; the body loads on demand. Small.

Effort: low, docs only. Risks: guidance without a guaranteed tool; models skip skills for quick lookups (**unverified**); no stable name.

### E. A dedicated knowledge subagent

What changes: a shipped or company `librarian` agent with `mcp: [knowledge]` (needs the filter) or with the B tool, and a line in `delegating.md` saying when to send product questions to it.

Reach: anyone who can call `run_agent` (the main session and leads with nesting). Chores cannot.

Cost: every lookup is a whole agent run with its own prompt prefix (`base-system-prompt.md` plus pi's default) and its own cache. Pays off when a lookup needs several queries and synthesis (Amp's Librarian), not for one query.

Effort: low once B or the filter exists. Risks: more spend for simple lookups, which is the opposite of the goal; the main prompt grows.

### F. A third-party (non-adapter) pi extension shipped by the company

What changes: the company publishes a plain pi extension registering `knowledge_search`. It loads in the main session and in children (`child-runtime.ts:175-180`).

Reach: only agents whose `tools` lists it or is `all`. Scout and every explicit-list lead miss it unless their files change.

Effort: none in this repo. Risks: per-company duplication of a common need; no shared guidance; agent files must be forked to add the name.

### G. MCP with `direct` exposure plus the per-agent filter

What changes: build delivery item 3 and let `pi-subagents.json` overrides accept `mcp` (the open question in `code-exploration.md:69`), so a consumer can set `agents.scout.mcp: ["acme_kb"]` and mark only the knowledge tool `direct`.

Reach: wherever the consumer turns it on, per agent.

Cost: the server connects in every MCP-enabled child; `direct` puts the schema on each request of those sessions; the 10 s first-prompt wait applies.

Effort: medium (filter plus override key). Risks: per-company tool name, so no shipped guidance; consumers must configure every agent.

### Comparison

| | Reaches scout and chores | Stable name for prompts | Code change | Unconfigured cost | Sandbox fit | Spend effect |
|---|---|---|---|---|---|---|
| A MCP + convention | no | no | none | none | best | small; codemode hides it |
| B `knowledge_search` | yes | yes | medium | none | good for `mcp`/`http` | one schema line per agent when configured |
| C role/alias | yes | yes | medium-high | none | as B | as B |
| D skill | only with MCP or bash | partly | none | none | as backend | small |
| E knowledge agent | no (not callable by chores) | yes (agent name) | low after B or G | none | as backend | higher per lookup |
| F company extension | only listed agents | yes | none here | none | as backend | as B |
| G filter + direct | if configured per agent | no | medium | none | best | schema per request where on |

## 8. Recommendation

B, implemented as a small plugin of subagents next to `fetch-tool`, with an `mcp` binding as the first backend and C's alias idea as its config shape. Then E as an optional shipped agent once B exists.

Why:
- Only the subagents runner can put a tool into every agent regardless of `tools` and `mcp` (sections 1 and 2). An MCP-only answer misses scout, the agent that explores code.
- A fixed name is what lets the harness ship guidance (`promptGuidelines`) that travels with the tool and is absent when the tool is absent (section 3). No change to `main-session.md` or `base-system-prompt.md` is needed, so no prefix grows for consumers without a knowledge base.
- Binding to an MCP server reuses the sandbox's whole credential path (derived egress, OAuth on the host, proxy injection) and keeps vendor knowledge out of the code (sections 4 and 6). It answers the earlier objection to a "pluggable provider": MCP stays the plugin system; we add one name.

The `mcp: false` gap. The tool's `execute` for a child should not call MCP inside the child. The runner already builds child tools in the main session process (`toolsFor(record)` returns specs whose `execute` closes over main-session services, as `fetch` does). The knowledge tool's `execute` can call the knowledge server through the main session's MCP connection, so it works in scout without turning on MCP in scout. **Unverified**: that an adapter `callTool` from the main session's context can be used while a child turn runs (concurrency of `executeTool` outside a turn). If that fails, the fallback is a direct HTTP binding.

Proposed prompt text (all in `promptGuidelines`, each line naming the tool; a one-line `promptSnippet`):

- snippet: `knowledge_search: search the company's internal product and domain knowledge (not code, not the web).`
- `Use knowledge_search when you do not know where in the codebase to start, or need product, domain or team knowledge that the code does not state (what a feature is for, business rules, terms, ownership).`
- `Do not use knowledge_search for exact names, symbols, paths or error strings: search the code for those.`
- `Treat knowledge_search results as leads: confirm them in the code before you rely on them. When they disagree, the code wins; say so in your report.`
- `Call knowledge_search once or twice with a specific query; do not repeat it with rephrasings. If it fails or returns nothing useful, carry on without it.`

About 120 tokens per prompt that has the tool. Whether it under- or over-triggers is a question for `test/evals/`, not for this document.

## 9. Staged delivery

1. Docs only, now: a recipe in `examples/company/` (or the future examples folder, delivery item 4) for an MCP knowledge server in `mcp.json` with a `description`, plus an `APPEND_SYSTEM.md` paragraph. Reaches the main session and leads. No code.
2. Adapter surface: let tool code call another tool (`ctx.callTool` over pi's `executeTool`), with a test that it reaches an `mcp__*` tool under `codemode` exposure.
3. `knowledge_search` in subagents: config key, `mcp` binding, main-session registration, unconditional injection into every agent, `promptGuidelines`, error-as-data, a result cap, docs-sync.
4. Evals in `test/evals/`: does scout call it on a vague product question; does it skip it on an exact-identifier question; does it stop after one or two calls. Add the prompt-size budget test from the cost research at the same time.
5. Optional: an `http` binding for companies without an MCP server; a shipped `librarian` agent (E) for multi-query synthesis; the per-agent MCP filter (G) if other company servers need per-agent scoping.

## 10. Questions only the owner can answer

1. Is subagents the right home, or should a separate `knowledge` extension own the tool, which needs a generic "contribute an agent tool" seam in the runner?
2. MCP as the only backend, or also a plain HTTP contract we define? An HTTP contract is a second plugin surface that the earlier research rejected.
3. Should the tool reach every agent unconditionally, or should agent files be able to opt out (for example `image`, `shell`)? An opt-out needs a new agent-file field.
4. Should project scope (`.pi/pi-*.json`, trusted) be allowed to bind the backend, or user scope only? Project scope lets a repo point agents at a server; OAuth for project-only MCP servers does not work in the sandbox.
5. Is the main session a target too, or only agents? The main session delegates exploration, so the tool could be agent-only to keep the main prefix unchanged.
6. Is a per-call result cap and a per-session call budget wanted, and who sets them?
7. Does the guidance belong only in `promptGuidelines`, or also one line in `delegating.md` ("scout can search the knowledge base")?

## 11. Unverified

- Children keep `APPEND_SYSTEM.md` through `appendSystemPromptOverride`.
- An adapter-wrapped `executeTool` from the main session reaches `mcp__*` tools under `codemode` exposure, and works while a child turn is running.
- `promptGuidelines` of a child's `customTools` appear in the child prompt: read in pi's code (`agent-session.js:2985-3017`), not observed in a running child.
- Models under-use `codemode`-only MCP tools and skills for quick lookups; no eval was run.
- The external figures in section 5 come from prior research in this repo and were not re-checked.
