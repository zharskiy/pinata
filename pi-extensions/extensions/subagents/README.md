<div align="center">

# subagents

**Background agents the main session runs, watches, messages and stops, each with its own context.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Settings](#settings) · [Development](#development)

</div>

## Why

A long task fills the main session's context with searches, edits and test output. With `run_agent` the main session hands that work to agents that run in the background, each with its own context, and is woken once per batch with all results. You can watch, message and stop any agent while it runs.

Nine agents ship with the package: the leads `planner`, `implementer`, `reviewer` and `general`, which may start helpers, and the chores `scout`, `shell`, `fetch`, `image` and `verifier`.

Every change goes to the `reviewer` once (it also reviews a plan or document the task names); fixes after that review are not reviewed again and the main session tells you so. Then the `verifier` runs the project's checks, once more after a fix if they fail. Ask for the plan as a file and the planner writes it there.

The implementer writes by the `pinata-code-style` skill, and it and the reviewer treat tests by `pinata-tests`. The reviewer judges what a change, plan or document adds by `pinata-simplicity`. All three ship with the package; a skill of the same name in your own skill folders takes its place.

## What it looks like

```
 ✗ 3 agents · 4m 2s · 35 calls · 64.7k tokens · $0.25
   ↳ ✓ scout  Map the auth module · model-a:low
       1m 5s · 4 calls · 12.3k tokens · $0.04
     ✗ worker  Fix the login redirect · model-a:low
       tests failed twice · 2m 10s · 31 calls · 52.4k tokens · $0.21
     ⊘ reviewer  Review the diff of PR 5 · model-b:high
       Stopped · 3s · 0 calls
```

A panel below the editor lists running agents; `↓` selects one, `←` opens the full list.

## Quick start

```bash
pi install npm:@zharskiy/pinata                # the whole package
pi -e ./pinata/pi-extensions/extensions/subagents/index.ts   # this extension alone, from a checkout
```

| Try | What happens |
|---|---|
| Ask for work that splits well, like "find every place we parse dates and review them" | The main session calls `run_agent`, ends its turn and is woken with every result once the batch is done. |
| `/agents` | A menu: view running and finished agents, earlier runs of this session included, set up models and skills, have an agent suggest skills, or reset models or skills. In an agent's view, `r` expands the request sent to the model and `c` copies it. |
| `/agents setup` | A form for model and thinking level per agent and, for leads, skills. |
| `/agents suggest` | Starts the `general` agent, on its own model, to read the project and propose up to five skills per lead, and opens its live view while it works. Closing the view stops the agent and the agents it started; when its proposal is ready the view closes and the setup form opens pre-filled with it. Nothing enters the main session. |
| `/agents reset-models`, `/agents reset-skills` | After you confirm, removes the `model` and `thinking` (or `skills`) overrides from the `pi-subagents.json` files. `pi-subagents-defaults.json` is never changed, so its models apply again. |
| "stop the reviewer, I changed my mind" | The main session calls `stop_agent`; the agent stops at once and its partial output still arrives with its batch. |
| Esc in an empty prompt while agents run | Asks whether to stop them. While agents run, use `/tree` instead of double Esc. |

Letter keys (`x`, `shift+x`, `r`, `c`) also work in Russian, Ukrainian and Belarusian layouts. Over SSH, copying needs a terminal that accepts OSC 52; set `PI_CLIPBOARD_OSC52=1` for a remote tmux attach.

### Agent files

Only the shipped agents in `agents/leads/` and `agents/chores/` load; `~/.pi/agent/agents/` and `.pi/agents/` are not read. Change an agent's model, thinking and skills with `/agents setup` or `pi-subagents.json`. Agent files are Markdown with YAML frontmatter:

| Field | Default | Meaning |
|---|---|---|
| `name` | required | Letters, digits, `-`, `_`; what `run_agent` is called with. |
| `description` | required | When to use the agent. |
| `model` | `inherit` | `provider/id[:thinking]`, or `inherit[:thinking]` for the main session's model. |
| `limit` | required | Context limit in tokens, at least 5000; at the limit the agent writes a handoff and a successor continues. |
| `tools` | required | Tool names, `[]` or `all`: the tools active in the main session when the agent starts. Any tool also brings `codemode` and `tool_search`; `fetch` must be named. |
| `skills` | required | Skill names, `[]` or `all`: every skill of the agent's caller. An unavailable name warns and is skipped. |
| `subagents` | required | Agent names it may start, `[]` or `all`: every other agent, never itself. |
| `mcp` | `true` | `false` keeps MCP servers and tools out of the agent. |

The file body is the agent's role prompt, appended after `prompts/base-system-prompt.md`, which owns the result contract (`Status:` and its sections). Write the role, its rules and its sections in the body, and no output format of its own.

Without credentials for the shipped agents' models, pick yours per agent with `/agents setup`. Agents keep to pi's enabled models: a model outside them fails, `inherit` excepted.

### What you can rely on

- Agents never ask you anything: dialogs are denied and an agent that needs a decision says so in its result.
- An agent's handoff chain looks like one agent to its caller: one result, and any id of the chain reaches its live link.
- An agent that hands off while its own helpers run waits for them; its successor starts with their results.
- Results that arrive after session-limits asked for a handoff go into the new session's seed.
- An agent given a `cwd` in `run_agent` works in that folder and reads its `AGENTS.md`. Its `.pi/` extensions, MCP servers and prompt files, and for an agent with skills its project skills, load only when pi trusts both your project and that folder; your project's extensions and MCP servers do not load there.
- A save or reset in `/agents` reaches agents started afterwards; running agents keep their settings.
- The list keeps finished agents across `/reload` and resume, and a session started by a handoff, `/fork` or `/clone` also lists the previous session's agents. With [prune](../prune/README.md) on, old runs are removed with their sessions.

## Settings

`~/.pi/agent/pi-subagents.json`, overridden key by key by `.pi/pi-subagents.json` in a trusted project. Read at session start and after an `/agents` save or reset.

| Key | Default | Meaning |
|---|---|---|
| `maxConcurrent` | `12` | Agents running at once across the whole tree; waiting agents hold no slot. |
| `maxDepth` | `3` | Nesting depth, the main session being 1 (2 to 4). |
| `maxChildrenPerAgent` | `6` | Agents one agent may start per run; the main session is not capped. |
| `maxChainLength` | `3` | Links in one handoff chain. |
| `softContextRatio` | `0.8` | Share of an agent's limit at which its view warns. |
| `hardContextRatio` | `1.15` | Share of the limit past which an agent that has not handed off is stopped. |
| `reserveTokens` | `16384` | Tokens kept free below the model window. |
| `inlineResultChars` | `8000` | Result length shown inline; longer results point to a file. |
| `stopGraceSeconds` | `60` | Grace after your stop, for a last message; `0` stops at once. |
| `doneLingerMs`, `failedLingerMs` | `10000`, `30000` | How long finished and failed rows stay in the panel. |
| `renderThrottleMs` | `250` | Minimum time between redraws. |
| `fetchTimeoutSeconds`, `fetchMaxBytes`, `fetchMaxChars` | `20`, `5000000`, `40000` | Limits of the `fetch` tool. |
| `agents` | `{}` | Per-agent overrides `{ "<name>": { "model", "thinking", "skills" } }`. Never widens a skills grant: invalid names are dropped. |
| `disabledPlugins` | `[]` | User file only. Parts to switch off, such as `interrupt` or `agent-panel`. |
| `knowledgeTool` | unset | User file only. An MCP server name; the main session and agents with MCP are told to search it first. `~/.pi/agent/pi-subagents-knowledge.md` replaces the text, with `{{server}}` for the tool prefix. |

`~/.pi/agent/pi-subagents-defaults.json`, read from the user dir only, holds default agent models as `{ "agents": { "<name>": { "model", "thinking" } } }`; each field sits over the agent file and under both `pi-subagents.json` files. `/agents` never writes it.

Saving to the project creates `.pi/` when needed with a `.pi/.gitignore` of `*`; delete that file to track `.pi/`. In an untrusted project `/agents setup` saves to, and the resets change, only the user file.

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
