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

- The launcher holds extension settings file names and keys only in `launcher/config/write-back-table.ts` and the schema enum pinned to it; `test/write-back.test.ts` compares them with each extension's exported settings, and by source text where an extension exports none (pi-style, pi-subagents' file names). Value types are compared only for pi-prune's `days`; the other extension keys are written back as any JSON or text, so the extension's own parser checks them.
- pi's event bus has no replay, so a subscriber that joins late misses a state already published, such as `pi:busy` true on a reload with agents open; the idle notice could then fire while agents still work. Not fixed: a last-value replay is a new mechanism.
- With spending off and the footer on, the footer shows no cost, though pi's own footer did. Left: that is the contract with zero producers.
- mcp-import's report tells the user to run `/mcp` and `/reload` without checking that pi's bundled MCP extension is loaded; with it off, the file is still written and the hints name missing commands.
