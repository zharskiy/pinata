<div align="center">

# working-indicator

**A rotating verb and the elapsed time of the current prompt, in place of pi's plain `Working...`.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Development](#development)

</div>

## Why

Pi shows a plain `Working...` line while a prompt runs. This extension replaces it with a rotating verb and the time since the prompt started, next to pi's own spinner. A long run then shows that it is alive and how long it has taken.

## What it looks like

The working line, drawn inside the input's top line while a prompt runs:

```
── ⠹ Pondering · 12s (esc to interrupt) ──────────────────────────────────
```

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/pi-extensions/extensions/working-indicator/index.ts   # this extension alone, from a checkout
```

Send a prompt in the interactive TUI:

| Try | What you see |
|---|---|
| Send a prompt | A verb such as `Pondering`, the elapsed time and the interrupt hint, next to pi's spinner. |
| Wait while it runs | The time advances every second; the verb changes every 8 s. |
| Let the answer text stream in | The line hides, and comes back as soon as the text stops. |

The line appears only in pi's interactive terminal and only for the main session. The extension has no settings and writes no files.

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
