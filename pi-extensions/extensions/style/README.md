<div align="center">

# style

**Switches the output style of the main session with one command.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Settings](#settings) · [Development](#development)

</div>

## Why

This extension switches the output style of the main session. Subagents are unaffected: they keep the prompt their agent file gives them. The shipped `concise` style is on by default.

It asks for short, result-first replies in Simplified Technical English (ASD-STE100): short sentences, simple words, active voice, and no future-tense announcements of the next step. The engineering work stays as thorough as usual. The style is its own section of the system prompt, so pi's prompt and your own additions stay as they are.

## What it looks like

The list `/style` opens in place of the editor, the current style marked `✓` and selected:

```
──────────────────────────────────────────────────────────────
 Output style

 › 1. concise ✓  short, result-first replies
   2. normal  no style, pi's default replies

 ↑↓ to select · 1-9 to pick · enter to choose · esc to cancel
──────────────────────────────────────────────────────────────
```

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/pi-extensions/extensions/style/index.ts   # this extension alone, from a checkout
```

Pick a style in the interactive TUI:

| Try | What you see |
|---|---|
| Start pi | The main session answers in `concise` style until you pick another. Subagents are unaffected. |
| `/style` | The list of styles in place of the editor. Outside the interactive TUI it names the current and the available styles. |
| `/style normal` | The style is removed and pi's default replies return, in this and later sessions. |
| `/style concise` | The short, result-first replies return from the next run, in this and later sessions. |

A new style takes effect from the next run; a reply already running finishes in the old one.

## Settings

`<agent dir>/pi-style.json`, which `/style` writes for you. A `.pi/pi-style.json` in a trusted project wins over it at every session start; picking a style while one is set applies it until the next session start and warns.

| Key | Default | Meaning |
|---|---|---|
| `style` | `"concise"` | The style of the main session: a shipped style name or `"normal"` for none. An unknown name is reported and ignored. |

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
