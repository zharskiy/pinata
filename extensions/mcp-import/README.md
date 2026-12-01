<div align="center">

# mcp-import

**Copies MCP servers from Claude Code, Cursor or Codex into pi's `mcp.json`.**

Part of [pinata](../../README.md) · [Quick start](#quick-start) · [Development](#development) · [Contributing](#contributing)

</div>

## Why

Pi reads MCP servers from its own `mcp.json`, not from Claude Code's, Cursor's or Codex's files. This extension reads them from any of the three, at user or project scope. It converts them to pi's shape and adds them. It never overwrites a server you already have. For Claude Code at project scope it also finds the project under its real path when the working directory is a symlink.

## What it looks like

```
pi-mcp-import: dry run of /mcp-import claude, nothing written
read: ~/.claude.json (user scope)
target: ~/.pi/agent/mcp.json

would add 1 server:
{
  "mcpServers": {
    "github": {
      "command": "gh",
      "args": [
        "mcp",
        "serve"
      ]
    }
  }
}

run /mcp-import claude apply to write them
```

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/extensions/mcp-import/index.ts   # this extension alone, from a checkout
```

Start with a dry run, then write:

| Try | What you see |
|---|---|
| `/mcp-import` | A pick of the source, then the servers. Enter writes the checked ones. In the server list `a` checks all and `n` none, also on the same keys in a Cyrillic layout. |
| `/mcp-import claude` | A dry run like the one above. Nothing is written. |
| `/mcp-import claude apply` | The servers are written. Run `/reload`, then `/mcp` to check them. |

<details>
<summary>What you need</summary>

- Claude Code: `~/.claude.json`. For a project, its entry in `~/.claude.json` and `<cwd>/.mcp.json`.
- Cursor: `~/.cursor/mcp.json`. For a project, `<cwd>/.cursor/mcp.json`.
- Codex: `config.toml` in `$CODEX_HOME` (`~/.codex` when unset). For a project, `<cwd>/.codex/config.toml`, the working directory only. Profiles and plugins are not read.

The readers and converters live in `common/mcp-migrate/`, shared with pinata. `pinata install` imports the same user-scope servers into `~/.pi/agent/mcp.json`; `/mcp-import` adds project scope, Claude's local scope, the picker and the dry run.

From Codex it converts `command`, `args`, `cwd`, `env`, `url`, `http_headers`, `env_http_headers` and `bearer_token_env_var` (as `Authorization: Bearer ${NAME}`), `enabled = false`, `tool_timeout_sec`, `enabled_tools` and `disabled_tools` (as `toolExposure`) and the OAuth `client_id`, `callback_port` and `scopes`. Codex leaves out an `env_http_headers` header while its variable is unset, but pi fails to connect, so set the variables. A `$` or leading `!` in an `env` or header value is escaped, since Codex reads them as literal text and pi does not. Every other field, `env_vars` and the OAuth client secret among them, is dropped with a note. A server on the legacy SSE transport, which pi does not support (a `type: "sse"` entry, or a url ending in `/sse` such as a JetBrains IDE's `http://localhost:64342/sse`), is added disabled with a note. For one on your own machine the note points to `pinata install` on your Mac, which finds the server's streamable HTTP URL and fixes the entry; for any other, it names the likely `/mcp` URL to set by hand. `/mcp-import` itself never probes a server, and never changes an entry already in `mcp.json`. In the picker such a server's row says `disabled`, and the sign-in hint leaves out local and disabled servers. A server whose `env` sets a variable starting with `CODEX_` is Codex's own helper and is skipped, and so is a server in the user file whose `command` starts with `./` or `../` and whose `cwd` is relative, which belongs to the Codex app; to use one anyway, add it to `mcp.json` by hand.

In pinata's sandbox user scope belongs to the host: a user-scope command reads and writes nothing and says to exit pinata's sessions and run `pinata install` on the host, whose servers arrive at the next launch. `/mcp-import <claude|cursor|codex> project` works as on the host, and the picker shows the same note, then offers project scope only, in a trusted project.

A user write goes to `~/.pi/agent/mcp.json`, a project write to `.pi/mcp.json`, the files pi reads. A project write creates `.pi/` when needed, with a `.pi/.gitignore` (`*`) that keeps it out of git; delete that file to track `.pi/`. A `.pi/` that already exists is left as it is.

</details>

## Development

```bash
npm run test -- extensions/mcp-import   # this extension's unit tests
npm run check                           # typecheck, biome, knip, unit tests
```

The full set of commands is in the root README's [Development](../../README.md#development) section; rules for coding agents are in [AGENTS.md](../../AGENTS.md).

## Contributing

Issues and pull requests at [github.com/zharskiy/pinata](https://github.com/zharskiy/pinata) are welcome. Before changing code, read [ARCHITECTURE.md](ARCHITECTURE.md) for how it works and [STRUCTURE.md](STRUCTURE.md) for where things are.
