# Company knowledge tool: implementation plan

The design is settled in [README.md](README.md). This plan does not reopen it. It says where each piece goes. Paths are relative to the repo root. Line numbers are those of the commit this plan was written against (`3131e777`).

Kept as a record. What was built differs in these points, and [README.md](README.md) describes the result: the name is checked by pattern only (no lookup in `mcp.json`) and capped at 40 characters; the slot is filled with `replaceAll`, so `fillTemplate` did not move; the shipped text has no added "how to call" sentence; an agent with an empty `tools` list gets no text; the user may replace the text with `<agentDir>/pi-subagents-knowledge.md`, which the launcher copies into the sandbox; `knowledgeTool` is in the launcher's never-written keys; the eval has no "before delegating" criterion.

## Goal

When the user names one of their MCP servers in `knowledgeTool` in `<agentDir>/pi-subagents.json`, the subagents extension adds the shipped `prompts/knowledge.md`, with the server filled in, to the main session prompt and to the appended prompt of every agent that has MCP on. Nothing changes when the setting is absent. A bad value is reported once and leaves the section out.

## Findings

### Settings

- `extensions/subagents/core/model/settings.ts`
  - `Settings` type: 21-39.
  - `SETTINGS_FILE` (`pi-subagents.json`): 41.
  - `defaultSettings`: 43-61.
  - `settingsSchema`: 113-131.
  - `loadSettings`: 142-155. It already strips a user-only key, `disabledPlugins`, from the project patch and reports it (144-150), using the message `"<project path>: disabledPlugins is read from the user settings file only"`. `knowledgeTool` follows the same pattern.
  - `reloadSettings`: 160-173. It merges with `Object.assign(settings, loaded.settings)`, so a key the loaded object lacks keeps its stale value. The default must therefore carry `knowledgeTool: undefined` explicitly, so that removing the key from the file clears it on reload.
- `platform/shared/plugin/settings-files.ts`
  - Rules: number, list, choice and object (7-17). There is no string rule.
  - `isValid`: 29-39.
  - `expectation`: 41-59.
  - `parseSettings`: 61-95. It reads only the keys in the schema and ignores the rest without a word. A value that fails its rule produces `"<file>: <key> must be <expectation>"` and the key is dropped (78-81).
  - `readText`: 97.
  - `settingsPath`: 115-119.
  - `readSettingsFiles`: 166-176. Its `FileScope "user"` (142-164) applies to a whole file, not to one key, so it does not fit here.
- `platform/extension-manager/settings-errors.ts:7-17`: `createReport` keeps a `Set` of messages already shown and shows each one once per host, as `"<label> settings: <error>"`. That is the README's "told once". The settings reload runs before plugin session-start handlers (`platform/extension-manager/managed-extension.ts:71-84`).
- `extensions/subagents/api/extension.ts:10-22`: the settings are handed to `createManagedExtension` with `settings: { defaults, reload: reloadSettings }`.
- `extensions/subagents/core/agent-setup/write.ts:23-39`: `mergeChanges` keeps the other top-level keys, so `/agents setup` saving the user file does not drop `knowledgeTool`.

### Main session prompt

- `extensions/subagents/api/plugins/run-agent.ts`
  - 247-248: reads `main-session.md` and `main-session-agent-status.md` with `readPrompt(paths.root, …)`.
  - 253-256: in `host.onSessionStart`, sets `host.setMainPrompt(services.has("agentStatus") ? \`${mainPrompt}\n\n${statusPrompt}\` : mainPrompt)`.
- `platform/pi-adapter/runtime/host.ts`
  - 377-385: `before_agent_start` calls `replaceMainPrompt`.
  - 619-628: `setMainPrompt` and `setPromptSection`.
- `platform/pi-adapter/prompt/main-prompt.ts:64-74`: `replaceMainPrompt` keeps the existing `sections`, so pi's own `mcp_servers` section survives the replacement.
- `extensions/subagents/core/model/paths.ts:18-19`: `readPrompt(root, file)` reads a prompt file and trims it.
- `extensions/subagents/core/agent-setup/template.ts:1-2`: `fillTemplate(template, values)` replaces `{{key}}`.

### Agent prompt

- `extensions/subagents/api/plugins/agent-definitions.ts`
  - 15: `basePrompt` is read.
  - 43-69: `load(info)`.
  - 71-76: `reload` (calls `reloadSettings`, then `load`).
  - 78-84: the `definitions` service, with `promptAppend: (definition) => assemblePromptAppend(basePrompt, definition)` at 82.
  - 88: `host.onSessionStart(load)`.
- `extensions/subagents/core/agent-definitions/prompt.ts:3-9`: `assemblePromptAppend(basePrompt, definition): string[]` returns `[basePrompt, "# Agent: <name>\n\n<prompt>"]`.
- `extensions/subagents/core/model/agent-record.ts:172-177`: the `AgentDefinitions` type, with `promptAppend(definition): string[]`.
- `extensions/subagents/core/run-agent/runner.ts:760-774`: the single spawn call, used at every depth. It passes `customTools: deps.toolsFor(record)` (769), `mcp: definition.mcp ?? true` (771) and `promptAppend: deps.definitions.promptAppend(definition)` (772).
- `extensions/subagents/core/model/agent-schema.ts:26` declares `mcp?: boolean`, and `extensions/subagents/core/agent-definitions/fields.ts:57` parses it as a switch. Shipped `scout` has `mcp: false`. `general` and agents with no `mcp` line get MCP.
- `platform/pi-adapter/child/child-runtime.ts`
  - about line 170: `appendSystemPromptOverride: (base) => [...base, ...spec.promptAppend]`.
  - 76-93: `mcpExtensions` loads codemode, tool search and the MCP extension only when `spec.mcp` is on and pi's MCP built-in is loaded (`mcpDisabled`, from `platform/pi-adapter/runtime/extension.ts:13-14,65`).

### What pi does with MCP (pi 1.7.0)

These paths are under `node_modules/@earendil-works/`. The worktree has no `node_modules`; run `npm install` first.

- Server names are limited to `[A-Za-z0-9_-]` (`pi-coding-agent/docs/mcp.md:77`).
- Tool names are `mcp__<server>__<tool>` (`pi-mcp/dist/naming.js:15-16`).
- The namespace is `mcp__${server.replace(/-/g, "_")}` (`pi-mcp/dist/naming.js:26-27`). A server called `company-kb` shows up as `mcp__company_kb`.
- There are four exposures: `codemode` (the default), `deferred`, `direct` and `hidden` (`docs/mcp.md:193-206`).
- The `mcp_servers` prompt section is built in `pi-coding-agent/dist/extensions/mcp/index.js:77-130`.
  - It lists only enabled servers whose tools are codemode or deferred, each as `- mcp__<ns> (codemode|tool_search): <summary>`.
  - Its intro is "MCP servers whose tools are not declared to you. Call the tools of `codemode` servers from codemode scripts.", plus a sentence on `tool_search` when one is deferred.
  - The summary is the server's `description`, or else its instructions.
  - The section is set in `before_agent_start` (index.js:1031-1040).
- Under `direct`, the tools are declared as `mcp__<ns>__<tool>` and the server is not in the section. Under `hidden`, the model sees nothing.
- Pi exports no loader for `mcp.json`. `pi/dist/index.d.ts:32-33` exports only the `LoadedMcpConfig` type, and `pi.getMcpServers()` returns only servers registered by extensions. The adapter knows only `MCP_PREFIX` and `MCP_SOURCE_PATH` (`platform/pi-adapter/tools/tool-source.ts:6,8`) and `mcpBuiltinLoaded`.
- `contextFacts().tools` (`platform/pi-adapter/types/host-capabilities.ts:67`, `platform/pi-adapter/context/context-prompt.ts:36-57`) lists MCP tools only after the servers connect, so it cannot be relied on at session start.
- There is precedent for reading `mcp.json` outside the adapter: `extensions/mcp-import/core/import-flow.ts:19` (`MCP_FILE = "mcp.json"`), through `settingsPath` and `readText`. `common/mcp-migrate/plan.ts:15` has the same name pattern (`SERVER_NAME`, not exported).
- In pinata's sandbox, the agent dir's `mcp.json` is the derived copy (`launcher/provision/render.ts:220`).

### Tests and evals

- `extensions/subagents/tests/model/settings.test.ts`: `writeJson` and `dirs()` helpers (user and project files). Tests `loadSettings` and `reloadSettings`.
- `extensions/subagents/tests/plugins/run-agent/run-agent.test.ts`
  - 760-771: the "main session prompt" describe compares `host.mainPrompt` with the prompt files.
  - 397: asserts that `child.spec.promptAppend[1]` contains `# Agent: scout`.
- `extensions/subagents/tests/plugins/run-agent/mcp.test.ts`: checks `child.spec.mcp` for scout, general and a user agent. It uses `createHarness([agentRegistryPlugin, agentDefinitionsPlugin, runAgentPlugin, limitsPlugin])`, `writeUserAgent` and `harness.host.tool("run_agent").execute`.
- `extensions/subagents/tests/support/subagents-harness.ts`: `createHarness(plugins, { overrides })` and `pluginSettings(overrides)`. Settings are passed in directly, not loaded from files.
- `test/framework/fake-host.ts:474`: `host.mainPrompt`.
- `test/framework/live/fixture-mcp-server.ts`: an existing 45-line stdio MCP server with no dependencies.
  - It has one tool, `code`, which returns `argv[2]`.
  - Its path is exported as `fixtureMcpServerPath` from `test/framework/index.ts:19`.
  - It is a knip entry (`knip.json:8`).
  - `extensions/subagents/tests/live/grants.live.test.ts:62-69` starts it from a project `.pi/mcp.json`.
  - `grants.live.test.ts:21-26` has `codemodeCalls`, which reads the calls out of codemode results' `details.calls`.
- `test/framework/pi/live/pi-session.ts:18-99`: `openPiSession({ root, systemPrompt?, builtinTools?, customTools?, skillPaths?, extensions? })`. It uses `getAgentDir()` and `SettingsManager.inMemory({}, { projectTrusted: false })`, and it loads no MCP or codemode extension.
- `test/evals/subagents/routing/main-session-routing.eval.ts` uses `openPiSession` with `mainSessionPrompt()` and `recordingTools(calls)` from `extensions/subagents/tests/support/routing-session.ts`, together with `gradeRun`, `repeatRuns`, `expectPassRate` and `describeLive`.
- `PI_LIVE_MODEL` is **not set** in the environment this plan was written in.

### Lists and budgets

- Prompts ship through the `files` glob `extensions/*/prompts/**` (`package.json:49`). No list needs a new entry.
- No test budgets prompt size. For reference, `main-session.md` is 4183 bytes and `base-system-prompt.md` is 2242 bytes.
- `extensions/subagents/STRUCTURE.md` lists every prompt and test file by name.
- `launcher/shared/write-back-table.ts:85-102` lists the `pi-subagents.json` keys that are written back from the sandbox to the host.
- `test/docs-sync.test.ts` requires a code change under `extensions/subagents/` to come with changes to that extension's `README.md`, `ARCHITECTURE.md` and `STRUCTURE.md`, and to the root `ARCHITECTURE.md` and `STRUCTURE.md`.

## Decisions on the nine items

### 1. Settings

- Add `knowledgeTool: string | undefined` to `Settings` and `knowledgeTool: undefined` to `defaultSettings()`. Keeping the key explicit in the default is what lets `reloadSettings` clear it (`settings.ts:160-173`).
- Add one rule type to `platform/shared/plugin/settings-files.ts`: `PatternRule = { type: "pattern"; pattern: RegExp; of: string }`. A value is valid when it is a string that matches the pattern, and the error reads `must be <of>`. That is about six lines, and the existing errors cover a wrong type or pattern with no new code.
- The schema entry uses pi's own name rule with a length cap: `knowledgeTool: { type: "pattern", pattern: /^[A-Za-z0-9_-]{1,64}$/, of: "an MCP server name (letters, digits, _ and -)" }`. The cap keeps a pasted paragraph out of the prompt.
- The key is honoured only in the user file. `loadSettings` strips it from the project patch the way it strips `disabledPlugins`, with the error `"<project path>: knowledgeTool is read from the user settings file only"`.
- After the pattern check, `loadSettings` checks that the name is a configured server (item 2). If it is not, the value is set to `undefined` and an error is added.
- All of these errors reach the user once, through the existing `reportSettings` path (`settings-errors.ts:7-17`). No new reporting code is needed.

### 2. "Names a configured MCP server"

Read the `mcpServers` keys of the user's `<agentDir>/mcp.json`, and match the name exactly against an entry whose `enabled` is not `false`. The new helper sits in `core/model/settings.ts`, about twelve lines, and uses `readText` and `settingsPath` from `platform/shared`. It is the same reach `mcp-import` already has (`import-flow.ts:19`), so no adapter surface is added. In pinata's sandbox it reads the derived `mcp.json`, which is the one pi uses there.

The check does not see these cases, and the docs say so:

- servers that extensions register;
- servers that exist only in a project `.pi/mcp.json`;
- a project file that disables a user server;
- `--no-mcp`.

For the last two, the section names a server the model cannot reach. That is harmless: the text tells the model to go on without the server after a miss.

A file that is missing or unreadable counts as having no servers, so the error fires.

Error text: `knowledgeTool: no enabled MCP server "<name>" in <agentDir>/mcp.json; the company knowledge section is left out`.

Fallback if the owner rejects reading pi's file: keep the pattern check only, and document that a wrong name puts text about a missing server into the prompt.

### 3. Main-session injection

In `run-agent.ts` at 253-256, compose the prompt as `[mainPrompt, status?, knowledge?]` joined with a blank line, with knowledge last. The text comes from the `definitions` service (item 4), so the main session and agents share one rendering.

The prompt is computed in `onSessionStart`, after the settings reload, so it stays fixed for the session and the prompt cache is not broken. A mid-session `/agents setup` reload changes only agents spawned afterwards; the main session picks it up at its next session start. ARCHITECTURE documents this.

### 4. Agent injection

Extend `assemblePromptAppend(basePrompt, definition, knowledge?)`. It appends `knowledge` as a third entry when the text is set and `definition.mcp !== false`, which is the same default as `runner.ts:771` (`mcp ?? true`) and `agent-setup.ts:126`.

The definitions service gains `knowledge(): string | undefined`. `promptAppend` passes that value to `assemblePromptAppend`. Every spawn, at every depth, goes through `runner.ts:772`, so nested agents are covered with no further change. Scout (`mcp: false`) never gets the section.

When an agent's MCP is on but the host has `mcpDisabled`, the agent still gets the text without the tools. This is the same harmless miss as in item 2.

### 5. What the model sees, and the text

| Exposure | Where the server appears | Name the model sees |
|---|---|---|
| `codemode` (the default) | in `mcp_servers`, as `- mcp__<ns> (codemode): <summary>` | `mcp__<ns>` |
| `deferred` | in `mcp_servers`, as `- mcp__<ns> (tool_search): …` | `mcp__<ns>`, and after `tool_search` the tools `mcp__<ns>__<tool>` |
| `direct` | as declared tools, not in `mcp_servers` | `mcp__<ns>__<tool>` |
| `hidden` | nowhere | none (the setting is pointless; the docs say so) |

`<ns>` is the configured name with `-` turned into `_`. The draft's ``The `{{server}}` MCP server`` with the raw name would not match anything the model sees when the name has a dash.

Decision:

- Fill `{{server}}` with the namespace, `mcp__${name.replaceAll("-", "_")}`. This mirrors `pi-mcp/dist/naming.js:26-27`. Keep the slot name `{{server}}`.
- Add one sentence after the first paragraph: "Its tools are named `{{server}}__<tool>`; when they are not among your declared tools, call them the way your list of MCP servers says."
- The rest of the README text is unchanged.

`mcp_servers` already explains codemode and `tool_search`, so this single sentence covers all three reachable exposures. The recipe tells the user to give the server a `description`, which becomes the summary line.

## Change list

### `platform/shared/plugin/settings-files.ts` (about +8 lines)

```ts
type PatternRule = { type: "pattern"; pattern: RegExp; of: string };

type SettingsRule = NumberRule | ListRule | ChoiceRule | ObjectRule | PatternRule;
```

In `isValid`, before the last return:

```ts
  if (rule.type === "pattern") {
    return typeof value === "string" && rule.pattern.test(value);
  }
```

In `expectation`, treat `pattern` like `object`: `return rule.of` for pattern (no "an object of" prefix). One `if` block.

### `extensions/subagents/core/model/settings.ts` (about +30 lines)

- `Settings`: add `knowledgeTool: string | undefined;`.
- `defaultSettings`: add `knowledgeTool: undefined,`.
- `settingsSchema`: add the entry from item 1.
- New helpers, near `loadSettings`:

```ts
const MCP_FILE = "mcp.json";

const enabledMcpServers = (location: SettingsLocation): string[] => {
  const text = readText(settingsPath(location, "user", MCP_FILE));

  try {
    const servers = text === undefined ? undefined : JSON.parse(text).mcpServers;

    return isPlainObject(servers)
      ? Object.entries(servers).filter(([, entry]) => !isPlainObject(entry) || entry.enabled !== false).map(([name]) => name)
      : [];
  } catch {
    return [];
  }
};

const knowledgeServer = (location: SettingsLocation, name: string | undefined, errors: string[]) => {
  if (name === undefined || enabledMcpServers(location).includes(name)) {
    return name;
  }

  errors.push(
    `knowledgeTool: no enabled MCP server "${name}" in ${settingsPath(location, "user", MCP_FILE)}; the company knowledge section is left out`,
  );

  return undefined;
};
```

- `loadSettings`: destructure `knowledgeTool: projectKnowledge` out of the project patch as well, push the "read from the user settings file only" error when it is defined, and return `knowledgeTool: knowledgeServer(location, user.knowledgeTool, errors)` in the settings object.

### `extensions/subagents/prompts/knowledge.md` (new, about 1.3 KB)

The README's draft text, with the one added sentence from item 5. It has a single slot, `{{server}}`, and no other `{{`.

### `extensions/subagents/core/agent-definitions/prompt.ts` (about +12 lines)

```ts
export const knowledgeText = (template: string, server: string | undefined) =>
  server === undefined ? undefined : fillTemplate(template, { server: `mcp__${server.replaceAll("-", "_")}` });

export const assemblePromptAppend = (basePrompt: string, definition: AgentDefinition, knowledge?: string): string[] => {
  const agentSection = …unchanged…;

  return knowledge !== undefined && definition.mcp !== false
    ? [basePrompt, agentSection, knowledge]
    : [basePrompt, agentSection];
};
```

`fillTemplate` is imported from `../agent-setup/template.ts`. If that import crosses a boundary that `test/architecture.test.ts` rejects, move `fillTemplate` to `core/model/` and keep the old file re-exporting it. Verify with `npm run check`.

### `extensions/subagents/core/model/agent-record.ts` (+1 line)

Add `knowledge(): string | undefined;` to `AgentDefinitions` (172-177).

### `extensions/subagents/api/plugins/agent-definitions.ts` (about +4 lines)

```ts
    const knowledgeTemplate = readPrompt(paths.root, "knowledge.md");
    const knowledge = () => knowledgeText(knowledgeTemplate, settings.knowledgeTool);
```

In the service: `knowledge,` and `promptAppend: (definition) => assemblePromptAppend(basePrompt, definition, knowledge()),`. Because `settings` is the live object that `reloadSettings` mutates, a reload takes effect on the next spawn.

### `extensions/subagents/api/plugins/run-agent.ts` (about +3 lines)

Replace 253-256 with:

```ts
    host.onSessionStart(() => {
      registerRunAgent();

      const status = services.has("agentStatus") ? statusPrompt : undefined;

      host.setMainPrompt([mainPrompt, status, definitions.knowledge()].filter((part) => part !== undefined).join("\n\n"));
    });
```

`definitions` is already in scope (`run-agent.ts:46`).

### Not changed

- `platform/pi-adapter/`: no new surface.
- `runner.ts`: it already passes `promptAppend` and `mcp` from one place.
- `launcher/shared/write-back-table.ts`: see open points.

Total code: about 60 lines plus the prompt, in six files.

## Tests

`npm run check` (typecheck, biome, knip, unit tests) is the gate for correctness. The evals only probe whether the prompt makes the model behave, and they are run once by the owner.

### Unit tests

`extensions/subagents/tests/model/settings.test.ts`, in a new `describe("knowledgeTool")`, with the existing `writeJson` and `dirs()` plus an `mcp.json` in the user dir:

- `keeps a user knowledgeTool that names an enabled server in mcp.json`
- `ignores knowledgeTool in the project file with an error`
- `rejects a knowledgeTool that is not a server name` (`"a b"`, `42`, 65 characters)
- `drops a knowledgeTool missing from mcp.json with an error`
- `drops a knowledgeTool whose server is disabled`
- `drops knowledgeTool when mcp.json is missing or not JSON`
- `reloadSettings clears knowledgeTool removed from the file`

`extensions/subagents/tests/agent-definitions/prompt.test.ts` (new, or next to an existing core test of `prompt.ts` if there is one):

- `knowledgeText fills the namespace and leaves no slot` (`company-kb` gives `mcp__company_kb`, and the result has no `{{`)
- `knowledgeText is undefined without a server`
- `assemblePromptAppend appends knowledge only when MCP is on` (`mcp: undefined`, `true` and `false`)

`extensions/subagents/tests/plugins/run-agent/mcp.test.ts`, using `createHarness(..., { overrides: { knowledgeTool: "company-kb" } })`:

- `gives general and own agents the company knowledge section`: `child.spec.promptAppend` has three entries and the last one contains `mcp__company_kb`.
- `leaves the section out for scout`
- `leaves the section out without knowledgeTool`

`extensions/subagents/tests/plugins/run-agent/run-agent.test.ts`, in the "main session prompt" describe (760-771):

- `appends the company knowledge section last when knowledgeTool is set`
- `adds no section without knowledgeTool` (the existing equality test already covers this; keep it as it is)

`platform/shared/tests/settings-files.test.ts` (new; no file tests `settings-files.ts` directly today):

- `pattern rule accepts a matching string and reports others with its description`

Harness settings bypass `loadSettings` (`subagents-harness.ts`), so the plugin tests do not need an `mcp.json`.

### Evals (at most two cases, run once)

**Fake knowledge tool: option (b).** The canned function sits behind the existing stdio fixture `test/framework/live/fixture-mcp-server.ts`, which already exists, is 45 lines and has no dependencies. Option (b) is chosen because the main case asserts behaviour under the default `codemode` exposure. Option (a), a plain declared tool, is what the model would see under `direct`. It would test a different prompt than the one most users get, and it would not show whether the model connects `mcp__company_kb` in `mcp_servers` to the text.

Framework changes, about 25 lines in total, no new dependency:

- `fixture-mcp-server.ts` (+4 lines): take an optional tool name from `argv[3]` (default `code`) and description from `argv[4]`, so the eval can serve `search` ("Searches the company knowledge base.") with `inputSchema` `{ query: string }`. It still returns `argv[2]`, the canned answer. `grants.live.test.ts` keeps working unchanged.
- `test/framework/pi/live/pi-session.ts` (about +15 lines): a `mcpServers?: Record<string, { command: string; args: string[]; description?: string; exposure?: string }>` option. When it is set, add `createCodemodeExtension()` and `createMcpExtension({ loadConfig: () => ({ servers: entries, errors: [] }) })` from pi to `extensionFactories`. The entries are `{ name, config, source: "user" }` (`McpServerEntry`, pi `config.d.ts:34-58`). Nothing is written to the shared agent dir, so other evals do not see the server.
- Recording: the server process cannot record into the test. Calls are read from the session afterwards, the way `grants.live.test.ts:21-26` does it: codemode results' `details.calls` plus direct calls whose name starts with `mcp__company_kb__`. Move `codemodeCalls` into `test/framework/pi/` and reuse it from both places, so no third copy appears.

Risk: codemode under `openPiSession` has not been tried. If the first run shows the codemode or MCP extension does not load there, fall back to (a): a `recordingTools`-style stub named `mcp__company_kb__search` in `extensions/subagents/tests/support/routing-session.ts`, which returns the canned string and pushes into `calls`. That fallback tests the `direct` case only. To check the default exposure by hand:

1. Configure the real server in `~/.pi/agent/mcp.json` with no `exposure` and with a `description`.
2. Set `knowledgeTool`.
3. Ask pi one question that uses an internal product term.
4. Check that the session file has a `codemode` call whose script calls `mcp__<ns>`.

**The injected text** is the shipped file. Add `knowledgePrompt(server)` to `extensions/subagents/tests/support/routing-session.ts`. It calls the core `knowledgeText(readPrompt(PACKAGE_ROOT, "knowledge.md"), server)`. The eval's `systemPrompt` is `` `${mainSessionPrompt()}\n\n${knowledgePrompt("company-kb")}` ``, the same composition as `run-agent.ts`.

**File**: `test/evals/subagents/knowledge/knowledge-cases.ts` and `knowledge.eval.ts` (about 90 lines together), on the pattern of `main-session-routing.eval.ts`, with `builtinTools: PI_DEFAULT_TOOLS`, `recordingTools(calls)` for `run_agent`, and the fake server as `company-kb`.

- **Case `knowledge: unfamiliar product term`.** The project folder holds a few small source files that do not explain the term. The prompt is: "Why does Lantern sync drop orders for tenants on the legacy plan? Find where to start." The canned answer names the owning service and folder, with an invented code word. The case asserts three things:
  - the knowledge tool was called one or two times;
  - the first call came before any `run_agent` call;
  - a `run_agent` brief, if any was sent, contains the code word.
- **Case `knowledge: fully specified task`.** This is the exact rename request already used in the routing cases (file, old and new name given). The case asserts zero knowledge calls.

Command, run once by the owner:

```bash
PI_LIVE_MODEL=<provider/id[:thinking]> PI_EVAL_RUNS=1 npm run evals -- -t "knowledge"
```

Estimate: case 1 makes about 3-4 model requests (the codemode call, perhaps a read, and the brief or answer), and case 2 makes about 1-2. That is about 4-6 requests in all.

`PI_LIVE_MODEL` is not set in the environment where this plan was written, so the implementer cannot run the evals and must not try. The owner runs them.

Deferred:

- the paired on/off cost run;
- repeated runs and pass rates;
- stale-result, miss, prompt-injection and loop cases;
- agent-level evals (an agent with MCP getting the section in a real spawn);
- a live test through the real `run_agent`.

## Docs (item 7)

- `extensions/subagents/README.md`: a short row or paragraph under Quick start ("Company knowledge"), covering:
  - set `"knowledgeTool": "<server>"` in `~/.pi/agent/pi-subagents.json`;
  - give the server a `description`;
  - the user file only;
  - what is reported.
- `extensions/subagents/ARCHITECTURE.md`:
  - in Agent definitions and prompts (around line 34-37): the knowledge prompt, the namespace slot, injection last in the main prompt and third in `promptAppend` when `mcp !== false`, fixed per session for the main session;
  - in the settings bullet (line 32): user-only, the check against `mcp.json`, and its limits.
- `extensions/subagents/STRUCTURE.md`: `prompts/knowledge.md`, the new test files, and `knowledgePrompt` in `tests/support/routing-session.ts`.
- Root `ARCHITECTURE.md`: one clause where it names what the extensions read (subagents reads the user `mcp.json` to check `knowledgeTool`, read-only).
- Root `STRUCTURE.md`: the new eval subject under `test/evals/`.
- `platform/shared/ARCHITECTURE.md:19`: the pattern rule.
- `test/framework` docs (its STRUCTURE or ARCHITECTURE, wherever `fixture-mcp-server.ts` and `openPiSession` are described): the tool-name arguments, the `mcpServers` option and the shared `codemodeCalls`.
- `test/evals/README.md`: the `knowledge` subject and its run-once command.
- `examples/company/README.md`: a "Company knowledge" section with an example `mcp.json` server entry (`command`, `args`, `description`, no `exposure`) and the `pi-subagents.json` line. Leave credentials to the server's own docs, and state that `knowledgeTool` is read only from the user file.
- `future-plans/README.md`: once the work ships, remove the knowledge-tool row (finished topics are not tracked there). The owner decides whether `future-plans/knowledge-tool/` stays.

## Counts, lists, budgets and knip (item 8)

- `package.json` `files`: nothing to add (glob).
- No test budgets prompt size. The section adds about 1.3 KB to the main prompt and to every agent with MCP, and only when the setting is on.
- knip:
  - `fixture-mcp-server.ts` is already an entry (`knip.json:8`);
  - the new exports (`knowledgeText`, `knowledgePrompt`, the moved `codemodeCalls`) all have users;
  - `PatternRule` stays unexported.
- `test/architecture.test.ts`: no new folders. Check the `fillTemplate` import (see the change list).
- `test/docs-sync.test.ts`: satisfied by the docs list above.
- The shipped roster and the agent count do not change.

## Risks and what is left out

- The check reads pi's `mcp.json` format directly. If pi changes the file shape, the check fails closed: the section is left out and an error is shown. A unit test pins the shape we rely on.
- The namespace rule is copied from pi (`naming.js:26-27`). If pi changes it, the name in the text goes stale. The eval would catch it; a unit test cannot.
- Codemode under `openPiSession` has not been tried. The fallback is set out under Tests.
- Every agent with MCP gets an extra 1.3 KB. This is accepted by the design.
- Left out:
  - a project-level setting;
  - more than one server;
  - text tailored per exposure;
  - reading project or extension-registered servers;
  - any adapter API for configured MCP servers;
  - telemetry of knowledge calls;
  - the deferred evals.

## Order of work

1. `npm install` in the worktree.
2. Pattern rule and its test (`platform/shared`).
3. Settings: type, default, schema, user-only strip, `mcp.json` check, and the tests.
4. `knowledge.md`, `knowledgeText`, the `assemblePromptAppend` extension, and the tests.
5. The definitions service `knowledge()`, the `promptAppend` wiring and the `run-agent.ts` main prompt, with plugin tests.
6. The docs listed above. Then run `npm run check` until it is green.
7. Eval framework additions (fixture args, `mcpServers` on `openPiSession`, shared `codemodeCalls`), `knowledgePrompt`, and the eval files. Run `npm run check` again, and do not run the eval.
8. The `examples/company/README.md` recipe.
9. Hand over to the owner for the one eval run.

## Commits and PR (item 9)

One PR from `research/knowledge-tool`, with commits in this order (none is breaking):

1. `docs(future-plans): research a company knowledge tool` (the research folder, this plan, the `future-plans/README.md` row).
2. `feat(subagents): add company knowledge guidance for a configured MCP server` (steps 2-6; docs-sync needs the docs in the same commit).
3. `test(evals): check that the main session consults the knowledge server` (step 7).
4. `docs(examples): add a company knowledge recipe` (step 8).
5. After the owner's run, any prompt fix as `fix(subagents): …`, on top.

## Open points

1. Reading the user's `mcp.json` outside the adapter, as `mcp-import` already does. Is that acceptable? If not, use the pattern-only fallback (item 2).
2. Filling `{{server}}` with the namespace (`mcp__company_kb`) rather than the raw name, plus the one added sentence. This changes the README draft slightly.
3. Whether codemode loads under `openPiSession`. If it does not, use eval option (a) and the manual check.
4. `--no-mcp`, the host `mcpDisabled` and project-level server overrides are not detected, so the text names a server the model cannot reach. Accept it, or try to detect it later through `contextFacts().tools`?
5. After a mid-session settings reload, the main session keeps its old text until the next session start, while new agents get the new text. Accept and document?
6. `launcher/shared/write-back-table.ts:85-102`: `knowledgeTool` is not in the sandbox write-back list. A value set inside pinata's sandbox would not reach the host. Users set it on the host, so leaving it out keeps the change out of `launcher/`. Confirm. Also check that the host's `pi-subagents.json` reaches the sandbox in full.
7. What happens to `future-plans/knowledge-tool/` after shipping: keep it as a record, or delete it with the row?
8. The recipe's credentials line: should it point to the server's docs only, or show an env-var example?
