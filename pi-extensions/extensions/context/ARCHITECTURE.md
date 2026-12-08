# context architecture

`/context` builds a snapshot of what fills the main session's window and appends it as a `pi-context:snapshot` custom entry, which its entry renderer draws. Entry: `api/plugin.ts`. The facts come from `Host.contextFacts()` in `pi-extensions/platform/pi-adapter/context/`.

## How it fits

1. `Host.contextFacts()` gives the system prompt sections, tools with their source and the session's messages.
2. `core/buckets.ts` splits them into categories as chars/4 estimates; `core/breakdown.ts` fits the estimates to pi's measured total.
3. The snapshot is stored with its figures frozen; `ui/render.ts` draws it now and on resume.

## Invariants

- The snapshot freezes the figures and shortens memory file paths when the command runs, so a resumed session redraws the same block. `core/snapshot.ts` validates a stored entry field by field and draws nothing for one it cannot read.
- The legend always adds up to the header. Messages get the rest of pi's total after the fixed categories; when the estimates exceed the total, the fixed categories are scaled down by largest remainder and Messages is 0.
- When pi does not know the total, as after a compaction, the sum of the estimates is shown, marked `~` and estimated.
- Tools loaded on demand count 0 tokens; only the MCP ones are listed, as loaded on demand.
- The session cache figure is `sessionCacheHit` in `pi-extensions/platform/shared/cache-hit.ts`, which the footer also uses, so both show the same number. It counts only assistant messages of the main session file, leaving out cache-warming, compaction, branch-summary and tool-result usage, so it can differ slightly from pi's `/session`. Agents' usage lives in their own session files and is never counted.
- Nothing about the cache is shown until the session reported a cache read or write.
- Category colours are pi's thinking-level tokens, so they follow the theme and red only ever means a failure. The grid uses three shapes so it reads the same in monochrome.
- Outside tui the command prints a one-line summary through `notify`, since no entry renderer runs there.

## Depends on

- Pi writes the first `role: "system"` message only when a run starts, so before the first request the adapter falls back to `ctx.getSystemPrompt()` and the active tools.
- Pi normalises the four prompt usage buckets so they do not overlap; hit rate is `cacheRead / (input + cacheRead + cacheWrite)`, the formula of pi's `/session`.
- The compaction reserve is pi's `reserveTokens` while compaction is on, else 0.
- A tool's source comes from `getAllTools()` `sourceInfo.path`: `builtin:mcp` is pi's bundled MCP extension.
