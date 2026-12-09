<div align="center">

# pinata

**Background agents, session awareness and a calmer terminal for the [pi coding agent](https://pi.dev).**

Extensions and skills in one pi package (`@zharskiy/pinata`), built on one small shared platform.

[![npm version](https://img.shields.io/npm/v/@zharskiy/pinata)](https://www.npmjs.com/package/@zharskiy/pinata)

[Quick start](#quick-start) · [Sandbox](#sandbox) · [Development](#development) · [Contributing and licence](#contributing-and-licence)

</div>

## Why

Pi is a lean, extensible coding agent. This package adds what a long working day needs on top of it. The main session delegates work to background agents and keeps its own context for judgement. It hands itself over to a fresh session before its context fills, and it shows what everything costs. The terminal stays quiet and readable while all of that runs.

## What it looks like

```
 ✓ read src/stats.py:5-14
   ↳ 10 lines

 ✗ 3 agents · 4m 2s · 35 calls · 64.7k tokens · $0.25
   ↳ ✓ scout  Map the auth module · model-a:low
       1m 5s · 4 calls · 12.3k tokens · $0.04
     ✗ worker  Fix the login redirect · model-a:low
       tests failed twice · 2m 10s · 31 calls · 52.4k tokens · $0.21

 ── ⠹ Pondering · 12s (esc to interrupt) ─────────────────────────────

 my-project on main · session-name                    model-name · thinking high
 context 13.0k of 163k · cache 73%                         851.3k tokens · $0.34
 shift+tab to cycle thinking · ← to list agents
```

Tool rows from [transcript](pi-extensions/extensions/transcript/README.md), an agent batch from [subagents](pi-extensions/extensions/subagents/README.md), the working line from [working-indicator](pi-extensions/extensions/working-indicator/README.md) and the status block from [footer](pi-extensions/extensions/footer/README.md).

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package, without the sandbox; pi update --extensions updates it
pi install ./pinata                                # from a local checkout; add -l for the current project only
pi -e ./pinata/pi-extensions/extensions/<name>/index.ts          # one extension for a single run, from a checkout; git pull, then /reload in pi
```

To run pi in the sandbox with them, install `pinata` too ([Sandbox](#sandbox)); it runs whatever pi and packages your Mac has.

The package installs two skills, `pinata-self-description` and `pinata-code-style` (the code style the [subagents](pi-extensions/extensions/subagents/README.md) implementer writes by, which pi lists for the main session too), and these extensions:

**Agents and tools**

- **[subagents](pi-extensions/extensions/subagents/README.md)**: background agents you run, watch, message and stop from the main session, optionally in their own git worktree, with MCP tools. A panel below the editor and an `/agents` overlay.
- **[questionnaire](pi-extensions/extensions/questionnaire/README.md)**: a tool the model uses to ask you a batch of multiple-choice questions in one inline form.
- **[style](pi-extensions/extensions/style/README.md)**: `/style concise` for short, result-first replies from the main session; `/style normal` turns it off.
- **[mcp-import](pi-extensions/extensions/mcp-import/README.md)**: `/mcp-import <claude|cursor|codex>` copies MCP servers into pi's `mcp.json`. A dry run unless you add `apply`.

**Session awareness**

- **[session-limits](pi-extensions/extensions/session-limits/README.md)**: hands the main session over to a new session before its context fills up.
- **[spending](pi-extensions/extensions/spending/README.md)**: the session's total spend in the footer, subagents at every depth included.
- **[context](pi-extensions/extensions/context/README.md)**: `/context` shows what fills the context window, per category, with cache hit rates.
- **[notifications](pi-extensions/extensions/notifications/README.md)**: one terminal notification when pi waits for your input or a dialog waits unanswered.
- **[prune](pi-extensions/extensions/prune/README.md)**: removes sessions, agent runs and handoff folders untouched for 180 days (`days`), keeping every session whose chain (sessions linked by parent, either way) holds an open or recent one; `/prune` shows what each interval would remove and asks before it removes, or sets the automatic interval.
- **[model-default](pi-extensions/extensions/model-default/README.md)**: the model and thinking level you last picked (Enter in the selector, `/model <name>`, cycling, Shift+Tab) become pi's saved defaults, as Ctrl+S does, and a model switch keeps your thinking level.
- **[update-notice](pi-extensions/extensions/update-notice/README.md)**: under pinata, the company update check's "Update Available" or "Update Required" block and its team changelog, shown once per entry, at session start.

**Look and feel**

- **[footer](pi-extensions/extensions/footer/README.md)**: a three-line status block: folder, branch, model, thinking level, context, cache, cost and a key-hint row.
- **[transcript](pi-extensions/extensions/transcript/README.md)**: tool calls as state rows: a glyph, a title and a one-line outcome you expand with `ctrl+o`.
- **[composer](pi-extensions/extensions/composer/README.md)**: the input drawn between two full-width rules, with pi's `›` cursor as the prompt.
- **[working-indicator](pi-extensions/extensions/working-indicator/README.md)**: a rotating verb and the elapsed time next to pi's spinner (`Pondering · 12s`).
- **[command-aliases](pi-extensions/extensions/command-aliases/README.md)**: friendlier names for built-in commands: `/continue`, `/clear`, `/exit`.

An extension with settings reads `~/.pi/agent/pi-<name>.json`, which `.pi/pi-<name>.json` overrides key by key in a trusted project; its README lists the keys. An invalid value is dropped and reported, and the file's other keys still apply. Settings are read at each session start, so `/reload` applies a change.

Ask pi how to use or configure any of them, or the sandbox: the `pinata-self-description` skill points it at these docs, and `/skill:pinata-self-description <question>` makes it look.

Start pi and try:

| Try | What you see |
|---|---|
| `/agents` | The agents menu: view running and finished agents, set up models, create a new agent. |
| `/context` | What fills the context window, with cache hit rates. |
| `/style concise` | Short, result-first replies from the main session; subagents are unaffected. |

<details>
<summary>Coming from another tool</summary>

- **Skills:** nothing to do when they live in `.agents/skills`. Pi reads `~/.agents/skills` and `.agents/skills` as well as its own `~/.pi/agent/skills` and `.pi/skills`.
- **Agent definitions and instruction files:** pi reads `AGENTS.md` and `CLAUDE.md` as they are. Rewrite agents by hand: `/agents create <name>` sets up a new agent (see [subagents](pi-extensions/extensions/subagents/README.md)), then copy the old prompt into its body.
- **MCP servers:** `/mcp-import claude`, `/mcp-import cursor` or `/mcp-import codex` (add `project` for the project's servers) shows what it would copy; add `apply` to write it, then `/reload`. OAuth sign-ins do not transfer: sign in again with `/mcp`.

</details>

## Sandbox

The package also ships pinata, a host-side command that runs pi in a per-repository Linux container on a Colima VM (macOS).
After `pinata install`, `cd repo && pi` starts pi with your providers, MCP servers, settings and packages.
The container holds placeholders instead of credentials, and its only network exit is a proxy on the host that allows a list of hosts and injects the real credentials there.
`pi --no-sandbox` runs host pi.

```bash
npm install -g --legacy-peer-deps @zharskiy/pinata@<version>   # macOS with pi, Homebrew and Node 22.19 or newer
pi install npm:@zharskiy/pinata@<version>                      # the extensions, if you want them in the sandbox too
pinata install
```

Pinata knows nothing of these extensions: without the [company kit](examples/company/README.md), merge `env`, `agentFiles`, `daily` and `writeBack` of its [config.fragment.json](examples/company/config.fragment.json) into `~/.pi/agent/pinata/config.json`, or their settings, agents and sandbox rules stay on your Mac and no daily prune runs there.

Pinata never installs, updates or removes pi or its packages itself. Install, update, uninstall and everyday use: the [pinata README](launcher/README.md). Settings: its [configuration reference](launcher/CONFIGURATION.md). What it guarantees: its [threat model](launcher/THREAT-MODEL.md).

Updating from pinata 1.6.0: follow [MIGRATION.md](MIGRATION.md) by hand.

## Development

```bash
npm install
npm run check                                     # typecheck, biome, knip, unit tests; no credentials, no network
npm run test                                      # unit tests only
PI_LIVE_MODEL=provider/id:low npm run test:live   # live tests with real agents, local only, costs money
PI_LIVE_MODEL=provider/id:low npm run evals       # prompt-quality evals with real agents, local only, costs money
```

`npm run check` is what CI runs. Live tests and evals never run in CI. Rules for coding agents are in [AGENTS.md](AGENTS.md); the evals are described in [test/evals/README.md](pi-extensions/test/evals/README.md).

<details>
<summary>How live tests and evals use your credentials</summary>

Both need `PI_LIVE_MODEL=provider/id[:thinking]` set to a model you have pi credentials for (in pi's agent dir, `~/.pi/agent/auth.json`, or the dir in `PI_CODING_AGENT_DIR`). The optional `PI_LIVE_CHORE_MODEL` puts the chore agents on a second model. Without it, or without credentials, they fail at once with a message saying what is missing.

Each suite links your `auth.json` (and copies `models.json`, if present) into a temporary agent dir and points pi at it. Your `AGENTS.md`, skills, extensions and MCP config stay out. A token pi refreshes during a run goes through the link into the real file, so it is not lost. Everything they create lives in temporary directories, except the evals' results in the gitignored `pi-extensions/test/evals/.results/`.

</details>

## Contributing and licence

Issues and pull requests are welcome. Run `npm run check` before you open one. Before changing code, read [ARCHITECTURE.md](ARCHITECTURE.md) and the changed unit's own `ARCHITECTURE.md`; the rules for code, docs and commits are in [AGENTS.md](AGENTS.md). Released under the [MIT licence](LICENSE).
