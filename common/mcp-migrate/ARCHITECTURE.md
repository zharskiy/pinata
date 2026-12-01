# mcp-migrate architecture

Pi-free code that reads the MCP server configs of Claude Code, Cursor and Codex and converts them to the shape of pi's `mcp.json`. `/mcp-import` (`extensions/mcp-import/`) and `pinata install` (`launcher/cli/pinata/import-mcp.ts`) both use it through `index.ts`.

## Contract

`migrator.ts` holds the types. A `Migrator` is `{ id, name, files(scope, places), convert(raw, places) }`:

- `files` names the config files of one `Scope` (`user` or `project`) as `ConfigFile`s: a `label`, a `path`, an optional `parse` (JSON when absent), `servers(data)` (the server table, or an error text), an optional `note` and an optional `convert` that replaces the migrator's for that file.
- `convert` turns one raw server into a `Conversion`: `{ server, notes, sse? }` or `{ skip }` with the reason. `sse` is the source url when the entry uses the legacy SSE transport, which pi does not support: `legacySse` in `server.ts` says so for an explicit `type: "sse"` with a url and for a url whose last path segment is `sse` with no `type`; an explicit `http` or `streamable-http` type is taken at its word, whatever its path. Codex has no SSE type, so for Codex only the path counts. `pick` keeps a `type: "sse"` entry's url, with its `headers`, and drops its `type` and any `command` (so no stdio field reaches a url entry); an SSE entry without a url is skipped.
- `Places` is `{ home, cwd, env }`; the callers pass it in, so nothing here reads the process environment.
- `Found` is what `findServers` returns: the `origins`, the `checked` labels and the `problems`. An `Origin` is one config file that was read: its `label`, its `servers`, its `note` and the file's `convert`, else its migrator's.
- `MIGRATORS` in `index.ts` is the registry: Claude Code, Cursor, Codex.

## Flow

`findServers(migrator, scope, places)` reads each file the migrator names. A missing file is not a problem. A file that cannot be read or parsed, or whose server table has the wrong shape, goes to `problems`; the other files are still read.

`planImport(origins, target, places, working?)` is text in, text out. The caller reads the target `mcp.json` and passes `{ label, text }`; the caller writes the returned `text`. The plan holds `added` (name, origin, converted server, notes), `skipped` (name, origin, reason), `repaired` (name, old and new url, and `disabled: true` when the repaired entry stays disabled) and `error` when the target is not a JSON object with an `mcpServers` object. `text` is set only when something was added or repaired.

The module does no I/O beyond the files `findServers` reads; any probing is the caller's. `working` maps a local `/sse` url to a sibling url the caller verified as an MCP server. `sseSiblings(url)` names the two siblings to try, `<origin>/…/mcp` and `<origin>/…/stream` (the JetBrains path), replacing the last `sse` segment and dropping userinfo, query and hash; `loopbackSseUrls(origins, targetText)` lists the distinct local `/sse` urls of the sources' and the target's legacy SSE servers (none when the target is not valid JSON), which is what a caller probes. `/mcp-import` passes no `working`; `pinata install` probes and passes it.

`settleSse` settles a conversion that carries `sse`:

- a local url with a `working` sibling is written at that sibling, with the note `url <sse> became <sibling>, which answered as an MCP server`;
- a local url without one is added with `enabled: false` and a note that names both siblings: when `working` was given, that nothing answered there and to start the app that serves it and run `pinata install` again; without `working`, to run `pinata install`, which finds the url, or to set it by hand;
- any other url is added with `enabled: false` and a note to set its url to the server's streamable HTTP URL, often `<origin>/…/mcp`.

A source's own `enabled: false` (Codex) is kept in every case.

The import adds servers, and its one edit to an existing entry is the loopback-SSE repair: a target server without a `type` whose url is a local `/sse` url with a `working` sibling gets that url. Nothing but `url` and `enabled` changes: the entry loses `enabled: false` exactly when the source server of the same name (the one that wins the name) converts, at that sibling, to an enabled server; otherwise an `enabled: false` stays (a server the user disabled at its source, or one with no source), and the repair carries `disabled: true` so the caller can say so. The target's other keys, its existing servers and its indentation are kept, and the new servers come after the old ones. A candidate is skipped, with a reason, when:

- an earlier origin defines the same name (the first origin wins);
- the name has characters other than letters, digits, `_` and `-`;
- the target already has it, also under a name that differs only by `-` against `_` (those skips carry `present: true`);
- an entry added earlier in the same plan is the same server in that sense;
- it is not an object, or its migrator returns `{ skip }`.

An origin's `note` is added to the notes of each server it contributes.

Codex's user file has its own `convert`: a stdio entry whose `command` starts with `./` or `../` and whose `cwd` is relative belongs to the Codex app (its paths point into a folder the app supplies, such as a bundled plugin's) and is skipped. The project file keeps such entries, since there they are relative to the project.

`needsSignIn(server)` is true for an HTTP server without an `Authorization` header, unless it is disabled or its url is on `localhost`, `127.0.0.1` or `[::1]`.

## Imports

Files here import only `node:*`, the package's npm dependencies and their own unit. The one dependency used is `smol-toml`, in `migrators/codex.ts` only. They import no pi, `platform/`, `extensions/`, `launcher/` or `test/` code. Everything outside reaches the unit only through `index.ts`. `biome.json` (the `common/**` override and the launcher one) and `test/architecture.test.ts` (the `common/` import rules) enforce this.

## Output safety

- `parseJson` reports a JSON error as `invalid JSON at line L, column C`, and the Codex TOML reader as `invalid TOML at line L, column C`. Neither quotes the file text.
- The Claude migrator rewrites `${VAR:-default}` to `${VAR}` and its note names the variable, never the default.
- A string in `env` or `headers` that starts with `!` is written as `$!...` (Claude Code and Cursor), because pi would run it as a command; the Codex migrator writes `$` as `$$` in those fields for the same reason.
- Keys pi has no field for are dropped, and a note names the keys, not their values.
- A server from Claude Code's private local scope gets a note that `.pi/mcp.json` may be committed.

## Adding an application

Add one file in `migrators/` that exports a `Migrator`, one entry in `MIGRATORS`, and tests in `tests/`.
