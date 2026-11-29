# mcp-migrate structure

- `index.ts`: the public surface; `MIGRATORS`, `findServers`, `planImport`, `needsSignIn` and the `Found`, `Migrator`, `Entry`, `Plan` and `Skipped` types.
- `migrator.ts`: the contract types (`Migrator`, `ConfigFile`, `Places`, `Scope`, `Conversion`, `Origin`, `Found`).
- `find.ts`: `findServers`, which reads a migrator's files, and `mcpServers`, the server table of a JSON file.
- `plan.ts`: `planImport`; merges converted servers into the target text without overwriting.
- `server.ts`: the conversion helpers the migrators share (`pick`, `mapStrings`, `escapeCommands`, `warnUnexpanded`, `dropUnknown`) and `needsSignIn`.
- `text.ts`: `errorText`, `parseJson` (errors by line and column) and `homeRelative`.
- `migrators/`: one file per application.
  - `claude.ts`: Claude Code, `~/.claude.json`, its local scope and `.mcp.json`.
  - `cursor.ts`: Cursor, `mcp.json` under `.cursor/` in the home directory or the project.
  - `codex.ts`: Codex, `config.toml` under `CODEX_HOME` (default `~/.codex`) or `.codex/` in the project.
- `tests/`: `claude.test.ts`, `cursor.test.ts` and `codex.test.ts` (the migrators), `find.test.ts` (`findServers`), `plan.test.ts` (`planImport`), `temp.ts` (the temporary folders they use).
