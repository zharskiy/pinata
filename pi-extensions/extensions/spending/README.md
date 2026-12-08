<div align="center">

# spending

**What the whole session has cost, in the footer, subagents at every depth included.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Development](#development)

</div>

## Why

Pi's own accounting covers the main session's messages. Background agents and other extensions spend money outside them, which that figure does not show. This extension adds the main session and everything other extensions spend on its behalf into one total.

Pi's own `/session` stats and built-in footer cost include the agent spend recorded in the current session file too, but not what a fork or handoff inherited beyond the entries pi copied, or agent spend from sessions saved by an older pinata.

Totals never go down, though sessions saved by an older pinata, and forks of them, lose their old agents total in the first release after 2027-01-05. It keeps that total across resume, fork and handoff, but a plain `/new` starts at zero. It counts the parent session's spend once, when the forked or handed-off session is created. When the parent session file cannot be read it warns `pi-spending: could not read the parent session <file>; totals cover this session only`.

## What it looks like

```
main $0.12 · agents $0.05 · total $0.17 (sub)
```

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/pi-extensions/extensions/spending/index.ts   # this extension alone, from a checkout
```

Start pi and try:

| Try | What you see |
|---|---|
| Work in the main session only | No segment yet: it stays hidden while no reporting source has spent anything. |
| Run a background agent with [subagents](../subagents/README.md) | `main $x · agents $y · total $z` in the footer, refreshed as the agent works. pi's default footer shows it as a status; the [footer](../footer/README.md) extension draws the same totals itself and hides that status. |
| Quit and resume the session | The same totals as before you quit. |

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
