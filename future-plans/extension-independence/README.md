# Extension independence

Built on `refactor/extension-independence`: no extension names or knows another. What is left open is below, each with why it was left.

## Rules in force

- Extensions talk over capability channels named `pi:<capability>` in `platform/shared/channels/`; no extension owns a channel, and a missing producer only leaves a channel silent.
- Knowledge only one extension understands lives in that extension; a layout two units read lives in `common/` or `platform/shared/`.
- `test/architecture.test.ts` scans shipped extension and platform files for another extension's namespace, channel prefix or template-built name, checks every channel starts with `pi:`, and checks every namespace is `pi-<folder>`.

## Rejected

- Importing another extension's `index.ts`: pi loads each extension with its own module cache, so the import loads a second, stateless copy of the producer, and the extensions then name each other, which breaks disabling one.
- A composition root above the extensions: one pi entry that knows every extension loses per-extension disabling.

## Still open

- The launcher keeps unpinned copies of extensions' settings file names and keys: `launcher/shared/write-back-table.ts`, `launcher/schema/sandbox-config.schema.json`, `launcher/cli/launch.ts` (`pi-update-notice.json`) and `launcher/provision/render.ts` (`pi-subagents-knowledge.md`). Nothing compares them with the extensions; a drift test is worth adding only if cheap.
- pi's event bus has no replay, so a subscriber that joins late misses a state already published, such as `pi:busy` true on a reload with agents open; the idle notice could then fire while agents still work. Not fixed: a last-value replay is a new mechanism.
- With spending off and the footer on, the footer shows no cost, though pi's own footer did. Left: that is the contract with zero producers.
- mcp-import's report tells the user to run `/mcp` and `/reload` without checking that pi's bundled MCP extension is loaded; with it off, the file is still written and the hints name missing commands.
