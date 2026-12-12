# mcp-import architecture

The `/mcp-import` command: dry run, `apply` and the interactive picker. Entry: `api/plugin.ts`; the flow is in `core/import-flow.ts`. Reading, converting and merging servers live in [`common/mcp-migrate/`](../../../shared/common/mcp-migrate/ARCHITECTURE.md), shared with `pinata install`; adding an app is a migrator there, not a change here.

## Invariants

- The only file written is the target, `<agentDir>/mcp.json` or `.pi/mcp.json` in a trusted project, plus `.pi/.gitignore` when that write creates `.pi/`. The path comes from `settingsPath` and the write goes through `writeSettingsFile`, never a hand-built `.pi` path (root AGENTS.md rule).
- An entry already in the target is never changed or replaced, and `/mcp-import` never probes a server. Finding a local server's streamable HTTP URL is `pinata install`'s job on the host, so a local legacy SSE server is skipped with a pointer to it.
- With `PI_MCP_IMPORT_USER_SCOPE=read-only`, which the kit's pinata config sets in the sandbox, a user-scope command reads and writes nothing, because the sandbox's user `mcp.json` comes from the host at launch and `pinata install` there is what fills it. Project scope works as on the host.
- A project write needs a trusted project, and the picker offers project pairs only in one.
- The environment is read for `CODEX_HOME` and `PI_MCP_IMPORT_USER_SCOPE` only.
