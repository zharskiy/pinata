<div align="center">

# transcript

**Tool calls as state rows: a glyph, a title and a one-line outcome you expand with `ctrl+o`.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Development](#development)

</div>

## Why

This extension draws each tool call as one row: a glyph that says how it went, a title, and the outcome on a `↳` line. The details stay folded until you expand them. User and assistant messages keep pi's own look, and the agent view draws the same rows.

## What it looks like

A turn in the main session's transcript:

```
 ∴ Thinking (ctrl+t to expand)

 ✓ read src/stats.py:5-14
   ↳ 10 lines

 [skill] tdd (ctrl+o to expand)

 ✓ bash npm test · 9s
   ↳ Tests  2 passed (2)

 ∴ Thinking (ctrl+t to expand)

 ── worked 42s ────────────────────────────────────────────

 The mean skipped the first value; both tests pass now.
```

- `ctrl+t` folds or shows the thinking, and pi remembers the choice.
- The `worked` rule sets the final answer apart from the steps before it and says how long the turn took. A turn that only answers, with no tool call, gets none.
- Background work such as subagents belongs to the same turn: replies given while agents still run get no rule, the answer to their last results does, and a prompt you type meanwhile joins the turn.
- Stopping with Esc ends the turn without a rule. A turn that ends on an error gets the rule under the error.
- An edit expands to its diff with the changed words marked, a command to its output, a codemode script to each of its calls with duration and cost.
- A command that times out shows `timed out after Ns` on its title.
- MCP tools are titled `server/tool`. A tool from another extension that draws itself keeps its own look.

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/pi-extensions/extensions/transcript/index.ts   # this extension alone, from a checkout
```

Give the model a task that touches files:

| Try | What you see |
|---|---|
| Let the model read, edit or run something | One row per call, its outcome on a `↳` line. |
| Press `ctrl+o` | The rows expand: the diff of an edit, the output of a command. |

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
