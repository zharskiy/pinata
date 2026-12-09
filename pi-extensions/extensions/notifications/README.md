<div align="center">

# notifications

**Tells you, through your terminal, when pi is waiting for you.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Settings](#settings) · [Development](#development)

</div>

## Why

When the main session finishes its work or a dialog waits for an answer, pi is waiting for you. You may be looking at another window. This extension tells you so through your terminal, once per wait. It holds back while background agents run, or while any other extension reports busy work, and counts the wait from when the last of them ends.

## What it looks like

A desktop notification from your terminal, after a finished run or while a dialog waits:

```
pi is waiting for your input
pi needs your input: <dialog title>
```

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/pi-extensions/extensions/notifications/index.ts   # this extension alone, from a checkout
```

Run pi in a terminal that shows desktop notifications, such as iTerm2, WezTerm, Ghostty or kitty:

| Try | What you see |
|---|---|
| Let the main session finish and leave the keyboard for 20 seconds | `pi is waiting for your input`, once per finished run. |
| Leave a confirmation, choice or text field unanswered for 6 seconds | `pi needs your input: <dialog title>`. |
| Press a key or start a new run first | Nothing. The notification is cancelled. |

Notifications appear only in pi's interactive terminal, never in print or RPC mode.

## Settings

`<agent dir>/pi-notifications.json`, overridden key by key by `.pi/pi-notifications.json` in a trusted project. Read at every session start; an invalid value is reported once and its default used.

| Key | Default | Meaning |
|---|---|---|
| `channel` | `"auto"` | `"auto"` sends a desktop notification, `"bell"` rings the terminal bell, `"off"` sends nothing. |
| `idleDelayMs` | `20000` | How long pi must sit idle after a run, with no key pressed, before it tells you. 0 to 600000. |
| `dialogDelayMs` | `6000` | How long a dialog must wait unanswered, counted from its opening or your last key. 0 to 600000. |

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
