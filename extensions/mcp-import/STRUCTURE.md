# MCP-import structure

```
extensions/mcp-import/
├── index.ts                 entry: re-exports the default from api/extension.ts
├── api/
│   ├── extension.ts         createManagedExtension: namespace pi-mcp-import, mcpImportPlugin
│   └── plugin.ts            mcpImportPlugin, createMcpImport: /mcp-import command, dry run, apply, interactive pick, notices, project scope only in pinata's sandbox
├── core/
│   ├── args.ts              argument parsing, completion, usage: the tools and usage derived from `MIGRATORS` (the scope is the shared `SettingsScope`)
│   └── import-flow.ts       pairs of every migrator × given scope: prepare a pair, survey and scan all pairs, narrow to the picked servers, write the target (a new `.pi/` gets its `.gitignore`)
├── ui/
│   ├── pick.ts              source select form and server multi-select form (rows with transport, disabled, sign-in and notes markers)
│   └── report.ts            dry-run, applied, picked and nothing-to-import messages, the untrusted-project texts, the sandbox note
├── tests/
│   ├── args.test.ts         argument parsing, completion and the usage line
│   └── mcp-import.test.ts   the command on a fake host: dry run, apply, a given Codex home, interactive pick (keys carry `shortcut`), a local legacy SSE server added disabled, `.pi/.gitignore`, a `.pi` that is a file, the sandbox: user scope refused, project scope only
├── README.md                user guide
├── ARCHITECTURE.md          runtime behaviour
└── STRUCTURE.md             this file map
```

The readers, converters and merge are in `common/mcp-migrate/` (see the root [STRUCTURE.md](../../STRUCTURE.md)), with their tests.
