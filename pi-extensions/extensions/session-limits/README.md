<div align="center">

# session-limits

**Hands the main session over to a new session before its context fills up, so it can run indefinitely.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Settings](#settings) · [Development](#development)

</div>

## Why

A long session eventually fills the model's context window. Before that happens, this extension has the model save a handoff with a dedicated tool, and pi continues in a new session seeded with it. You keep typing, and a notice below the editor warns when the handoff is near.

What you can rely on:

- Background work such as subagents is not cut off: the switch waits for it, and results that arrive once a handoff is requested go into the new session's seed.
- Messages you send while a handoff is in flight are kept, not answered by the old session. After an automatic handoff the new session receives them as your own messages once it has read the handoff; after `/handoff` they wait in its editor; if no new session starts they come back to your editor.
- Images cannot go into an editor, so after `/handoff`, or when nothing switches, a notice asks you to attach them again.
- After an automatic handoff the new session carries on by itself; after `/handoff` it waits for you.
- The new session keeps your model and thinking level without changing pi's defaults, and spending carries its totals over.
- The previous session's transcript stays on screen above the new one, closed by a `handed off` rule, with its compaction summary at the top and earlier handoffs oldest first. It is display only: the model sees only the handoff, `/tree` and `/export` do not show it, and it disappears once the new session compacts.
- The thresholds are the same ones the footer's `context N of X` figure counts toward.

## What it looks like

```
 » handoff at 175k tokens · 142.3k used

 » handoff requested · 175k of 175k tokens

 ✓ handoff
   ↳ Saved ~/…

 » handoff from the previous session
   ↳ This session continues the previous session, which reached its context limit. (ctrl+o to expand)
```

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/pi-extensions/extensions/session-limits/index.ts   # this extension alone, from a checkout
```

| Try | What you see |
|---|---|
| Keep working until the context grows | A warning notice below the editor, then a switch to a new session started from the handoff. |
| `/handoff` | A "handoff requested" row; the model saves a handoff and pi switches. Press Esc while it writes to cancel. |
| `/handoff finish the login tests` | The same, with the text folded into the instruction and the new session's preface. |
| Type a message while the handoff is being written | It appears under a `handing off, messages below go to the new session` line and reaches the new session after the handoff. |
| Ask the model to save a handoff on its own | The `handoff` tool refuses unless a handoff was requested. |

If the model fails to save a valid handoff twice, the notice turns into `handoff failed · run /handoff`. Running `/handoff` while background work holds the switch switches at once.

## Settings

`pi-session-limits.json` in `~/.pi/agent/`, or in `.pi/` of a trusted project, which overrides the user file. Read at session start. Each threshold is `min(window × ratio, tokens)`, so the ratio decides on small windows and the cap on large ones.

| Key | Default | Meaning |
|---|---|---|
| `softRatio` | `0.45` | Share of the window at which the warning notice appears. Above 0, at most 1. |
| `softTokens` | `125000` | Token cap of the warning threshold. Above 0, at most 100,000,000. |
| `hardRatio` | `0.6` | Share of the window at which the handoff starts. Above 0, at most 1. |
| `hardTokens` | `175000` | Token cap of the handoff threshold. Above 0, at most 100,000,000. |

Active only in the terminal UI and RPC modes.

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
