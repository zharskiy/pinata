# mcp-migrate architecture

Pi-free code that reads the MCP server configs of other applications (`migrators/`, one file each, registered in `MIGRATORS` in `index.ts`) and merges them into pi's `mcp.json` text. `/mcp-import` (`pi-extensions/extensions/mcp-import/`) and `pinata install` (`launcher/cli/pinata/import-mcp.ts`) both use it through `index.ts`.

## Invariants

- No I/O beyond the config files `findServers` reads. `planImport` is text in, text out: the caller reads and writes the target, and does any network probing. The caller passes `Places` (`home`, `cwd`, `env`), so nothing here reads the process environment.
- The import only adds servers, keeping the target's other keys, existing servers and indentation. Its one edit to an existing entry is the loopback SSE repair below. The first origin to define a name wins, and two names that differ only by `-` against `_` count as the same server. A name with characters other than letters, digits, `_` and `-` is skipped with a reason.
- A missing source file is not a problem; an unreadable or malformed one is reported and the other files are still read.
- Imports are limited to `node:*`, package dependencies (`smol-toml`, for Codex) and the unit's own files; `biome.json` and `test/architecture.test.ts` enforce it.
- In Codex's user file, a stdio entry whose `command` starts with `./` or `../` and whose `cwd` is relative belongs to the Codex app: its paths point into a folder the app supplies, such as a bundled plugin's, so it is skipped. The project file keeps such entries, since there they are relative to the project.

### Legacy SSE

pi does not support the legacy SSE transport. `legacySse` (`server.ts`) treats an entry as SSE when its `type` is `sse`, or when it has no `type` and its url's last path segment is `sse`; an explicit `http` or `streamable-http` type is taken at its word.

- An SSE server is written at a sibling url the caller verified answers as an MCP server (`working`), or skipped with a reason. `sseSiblings` names the candidates: the path with its last `sse` segment replaced by `mcp`, or by `stream` (the JetBrains path).
- A target server on a loopback `/sse` url with a `working` sibling gets the new url and nothing else changes, `enabled` included.
- `/mcp-import` passes no `working`, so it tells the user to run `pinata install`; `pinata install` probes the loopback urls `loopbackSseUrls` lists and passes what answered.

### Output safety

Imported configs can hold secrets, and their text may be shown or committed.

- Parse errors give a line and column and never quote the file text.
- The Claude migrator rewrites `${VAR:-default}` to `${VAR}`; its note names the variable, never the default.
- An `env` or `headers` value starting with `!` is written as `$!…`, because pi would run it as a command. Codex values are literal, so its migrator writes `$` as `$$`, which pi would otherwise read as a variable.
- Keys pi has no field for are dropped, and a note names the keys, never their values.
- A server from Claude Code's private local scope gets a note that `.pi/mcp.json` may be committed.
