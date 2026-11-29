<div align="center">

# update-notice

**Your company's "Update Required" block and team changelog, drawn at session start like pi's own update notice.**

Part of [pinata](../../README.md) · [Quick start](#quick-start) · [Development](#development) · [Contributing](#contributing)

</div>

## Why

A company that pins pinata and pi wants developers to hear when the team moves to new versions, and to read what changed once they have updated. Pinata runs the company's `update.check` program in the background at each interactive launch and hands its answer to pi in `PINATA_SESSION_NOTICE`. This extension shows that answer in the session: a block for an available or required update, a line below the editor (the message's first line) while an update is required, and the team changelog once per entry. Without pinata, or without an `update.check`, it shows nothing.

## What it looks like

At startup, below pi's own startup notices:

```
────────────────────────────────────────
 Update Required

 The team is on new versions. Run `~/.acme-pinata/update.sh`.
────────────────────────────────────────

────────────────────────────────────────
 Acme Changelog

 ## 2026-11-20: pinata 1.2.1
 - …
────────────────────────────────────────
```

While an update is required, `Update required: <message>` stays below the editor, also after `/new`, `/resume`, `/fork` and `/reload`. The blocks show only when pi starts, never after those commands. The changelog shows once per entry: its id is stored in `<agentDir>/pi-update-notice.json`, and in the sandbox pinata writes it back to the host. The blocks never enter the model's context, and a later `pi -r` does not draw them again.

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/extensions/update-notice/index.ts   # this extension alone, from a checkout
```

Set `update.check` in pinata's config (the [launcher configuration](../../launcher/CONFIGURATION.md#update)), then start pinata in a terminal:

| Try | What you see |
|---|---|
| A check that prints `{"status":"required","message":"Run update.sh."}` | An "Update Required" block and the line below the editor. |
| A check that adds `"changelog":{"id":"1","markdown":"- new"}`, started twice | The "Team Changelog" block the first time only. |

## Development

```bash
npm run test -- extensions/update-notice   # this extension's unit tests
npm run check                              # typecheck, biome, knip, unit tests
```

The extension's name `pi-update-notice` is written once, as `NAMESPACE` in `api/plugin.ts`.

The full set of commands is in the root README's [Development](../../README.md#development) section; rules for coding agents are in [AGENTS.md](../../AGENTS.md).

## Contributing

Issues and pull requests at [github.com/zharskiy/pinata](https://github.com/zharskiy/pinata) are welcome. Before changing code, read [ARCHITECTURE.md](ARCHITECTURE.md) for how it works and [STRUCTURE.md](STRUCTURE.md) for where things are.
