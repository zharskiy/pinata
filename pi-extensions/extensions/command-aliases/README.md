<div align="center">

# command-aliases

**Friendlier names for built-in commands: `/continue`, `/clear` and `/exit`.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Development](#development)

</div>

## Why

This extension gives three of pi's built-in commands a second name: `/continue` for `/resume`, `/clear` for `/new` and `/exit` for `/quit`. Typing an alias, picking it in the slash menu or running it as a command all end in the built-in.

## What it looks like

The slash menu after typing `/`, pi's own commands left out:

```
→ clear       Alias for /new
  continue    Alias for /resume
  exit        Alias for /quit
```

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/pi-extensions/extensions/command-aliases/index.ts   # this extension alone, from a checkout
```

Type an alias in the interactive TUI:

| Try | What you see |
|---|---|
| `/continue` | pi's `/resume` runs. |
| `/clear` | pi's `/new` runs. |
| Type `/` | The aliases in the slash menu, each marked `Alias for` its target. |

The extension has no settings and writes no files.

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
