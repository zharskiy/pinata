# Findings: mcp-import

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: no coupling to another extension. mcp-import imports and names none and uses no channel. Its neighbours are `common/mcp-migrate/` (shared with the launcher, as intended), pi's own bundled MCP extension that owns `mcp.json`, and the launcher's rule that the sandbox's user `mcp.json` comes from the host, which it restates.

## Imports

`grep -rn 'from "' extensions/mcp-import --include='*.ts' | grep -v /tests/ | grep -v '"node:'` gives `common/mcp-migrate/index.ts`, `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/ui-kit/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from `extensions/*`. The `common/mcp-migrate` import goes through its `index.ts` (`api/plugin.ts:2`, `core/args.ts:1`, `core/import-flow.ts:9`, `ui/pick.ts:1`, `ui/report.ts:1`), which `AGENTS.md` allows.

## Strings, files, channels

- Namespaces and generic words: the name-and-words grep (every other `pi-<name>` namespace, plus footer, subagent, handoff, spending, limit, manifest, worktree, agents, usage, `hint:`, `mirror:`) on `extensions/mcp-import`, tests excluded, finds only its own words (`USAGE`, `submitHint: "add"` at `ui/pick.ts:77`, which is a ui-kit form option). None found for another extension.
- Files: it reads the other tools' configs through `common/mcp-migrate` and reads and writes the target `mcp.json` only through `settingsPath`, `readText` and `writeSettingsFile` (`core/import-flow.ts:53,58,82`). It builds no `.pi` path by hand. The writer of the other tools' files is Claude Code, Cursor or Codex, not an extension here.
- Who else reads or writes `mcp.json`: `grep -rn 'mcp\.json' extensions platform common launcher --include='*.ts' | grep -v /tests/` shows subagents' setup text (`extensions/subagents/ui/agent-setup/setup-render.ts:73`, `core/agent-setup/agent-template.ts:65`) which only names the file in prose, and many launcher files. The reader that loads it is pi's bundled MCP extension (`builtin:mcp`, `platform/pi-adapter/tools/tool-source.ts:6`), not a pinata extension.
- Bus: no `subscribe`, `publish` or service. The plugin is `Plugin<never, never, undefined>` (`api/plugin.ts:198`).

## Findings table

| # | What it knows | Where | Owner | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | Reading, converting and merging servers for Claude Code, Cursor and Codex | `common/mcp-migrate/` through its `index.ts` | `common/mcp-migrate/` (pi-free, also used by `launcher/cli/pinata/import-mcp.ts:3-9`) | ACCEPTABLE: the shared engine is meant for exactly these two users and is imported through `index.ts` | none | none |
| 2 | In the sandbox the user-scope `mcp.json` belongs to the host, so a user-scope run does nothing and points to `pinata install` | `api/plugin.ts:54-57,126-135`; `ui/report.ts:101-102` | the launcher: `launcher/shared/write-back-table.ts:25`, `launcher/ARCHITECTURE.md:204` | RISK: a restated launcher rule. If the launcher changes who writes the sandbox's `mcp.json`, this guard goes stale and nothing fails | none now; `launcher/ARCHITECTURE.md:68` names mcp-import | small |
| 3 | Pi's bundled MCP extension: the target file name `mcp.json`, the `/mcp` commands and `/reload` in its report text | `extensions/mcp-import/core/import-flow.ts:19`; `extensions/mcp-import/ui/report.ts:48,89` | pi (`builtin:mcp`) | RISK, small: with pi's MCP extension off, the file is still written and the hints name missing commands. Nothing here checks, though the adapter has `mcpBuiltinLoaded` (`platform/pi-adapter/runtime/extension.ts:13`) | none; accept | none |
| 4 | The sandbox environment contract `PINATA=1` and a session dir | `extensions/mcp-import/api/plugin.ts:201` calls `pinataSandbox()` | `platform/shared/pinata-sandbox.ts` | ACCEPTABLE: generic; prune and subagents use it the same way. Docs in `platform/shared/ARCHITECTURE.md:11,15` name mcp-import (kind E in docs only) | doc wording | tiny |

## Relations

| Other party | Direction | Data | Shape | Generic? |
|---|---|---|---|---|
| `common/mcp-migrate/` | mcp-import imports it | server readers and the merge plan | engine used by two hosts | generic: a library, names no extension in code; its ARCHITECTURE.md names `/mcp-import` (`common/mcp-migrate/ARCHITECTURE.md:19`) |
| pi's bundled MCP extension | mcp-import writes the file it reads | `mcp.json` | PROTOCOL by file only: pi reads it, mcp-import writes it; no channel | names pi's file, not an extension of this repo |
| launcher (`pinata install`) | restated rule | the sandbox's user `mcp.json` comes from the host | PROTOCOL: both must agree on who writes the user file | not generic: names `pinata install` in a message |
| subagents | none in code | its setup text names `mcp.json` in prose | none | n/a |

## Reverse direction

The grep for `mcp-import` over `extensions`, `platform`, `common` and `launcher` (own folder excluded) finds docs and a flag name only: `platform/shared/ARCHITECTURE.md:11,15`, `launcher/ARCHITECTURE.md:68,204`, `common/mcp-migrate/ARCHITECTURE.md:19`, and the launcher's own `--no-mcp-import` flag (`launcher/cli/pinata/install.ts:26`). No platform code holds its knowledge.

## With another extension disabled

- Any other extension disabled: no effect.
- Pi's MCP extension disabled: see row 3.
- mcp-import disabled: `/mcp-import` is gone; `pinata install` still imports user-scope servers at the host through the same engine (`launcher/cli/pinata/import-mcp.ts`).

## Not checked

- Whether `mcpBuiltinLoaded` could be exposed on `Host` so the report text adapts; mcp-import does not use it today.
- The launcher side of the sandbox rule, beyond the two lines cited.
