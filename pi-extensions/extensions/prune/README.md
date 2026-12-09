<div align="center">

# prune

**Removes old pi sessions and what these extensions wrote for them.**

Part of [pinata](../../../README.md) · [Quick start](#quick-start) · [Settings](#settings) · [Development](#development)

</div>

## Why

Pi keeps every session file forever, and the extensions in this package add agent runs and handoff documents next to them. Over months that grows into gigabytes. This extension removes what nobody has touched for `days` days. It runs once per pi process, in the background after the session starts, and tells you in one line what it removed.

## What it removes and keeps

A session is old when its file was last written more than `days` days ago. With an old session go its agent runs and, once old too, its handoff folder in `<OS temp dir>/pi-handoff/`. Old agent runs and handoff folders whose session is gone go too. The sweep at start also clears empty handoff folders older than a day.

It keeps:

- Sessions open in a running pi that loads this extension, on the host or in a sandbox: that pi keeps their times, and their parent session's, within a day of now while it runs.
- Every session linked to a kept one through `parentSession`, in either direction and at any depth: a chain goes whole or not at all.
- Agent runs with a recent chain or a worktree or branch, and every worktree and branch.
- Session files without a readable header, and anything behind a symbolic link.

Only `<agent dir>/sessions/` is swept. A custom session dir or `--session <path>` is never touched. When pi is handed a session folder in `PI_CODING_AGENT_SESSION_DIR`, as in pinata's sandbox, the sweep covers it too. When something cannot be read, it removes nothing and the warning says why. The full rules are in [session-prune's Safety](../../../shared/common/session-prune/ARCHITECTURE.md#safety).

## Quick start

```bash
pi install npm:@zharskiy/pinata                    # the whole package
pi -e ./pinata/pi-extensions/extensions/prune/index.ts   # this extension alone, from a checkout
```

| Try | What you see |
|---|---|
| `/prune` → `Prune now` | One row per interval with what it would remove and its size. Pick one and confirm; it scans again and removes only what you confirmed that is still old. |
| `/prune` → `Auto-prune` | The same intervals and `Off`, your current `days` marked. Picking one saves it and removes nothing now. |
| Start pi with old sessions on disk | One line saying what was removed and how much was freed. |
| `pi --no-session -p "/prune sweep"` | The same sweep without a terminal or a model, and one line on stderr. A cron job or a daily command of pinata can run it. |

`/prune` without an argument needs the interactive terminal. Models never see it or its output.

## Settings

`~/.pi/agent/pi-prune.json`, read only from your user file so a file committed to a repository cannot remove your sessions. A project `.pi/pi-prune.json` is a settings error, which turns the sweep at start off until you delete it; `Prune now` works either way. `/prune` → `Auto-prune` writes this file for you; in the sandbox pinata copies the choice back to the host, but only the listed intervals and `Off`.

| Key | Default | Meaning |
|---|---|---|
| `days` | `180` | Age after which a session is removed. A whole number from 0 to 36500; `0` turns the sweep off, `/prune sweep` included. The sweep never removes anything younger than 7 days. |

## Before you rely on it

- Age is the file's modification time. Copying sessions without their times, or restoring an old backup, changes what counts as old.
- Only a pi that loads this extension keeps its idle session young. A pi started before the package was installed, a `pi -e` with other extensions only, or a pi on another machine sharing your agent dir holds its session only while it writes to it; removing an idle one makes it restart the file without its header. Pick a short interval only when no such pi runs.
- A pi on a machine asleep, or in a paused sandbox, for longer than `days` minus a day can lose the session it holds. So can a sandbox whose clock fell far behind the host's.
- An idle open session's time, and its parent's, is moved up to a day ago, so `pi --continue` can pick it, or after a fork its parent, over sessions older than that.
- Removal is permanent.

## Development

Commands and contribution rules are in the root README's [Development](../../../README.md#development) and [Contributing](../../../README.md#contributing-and-licence) sections; how it works is in [ARCHITECTURE.md](ARCHITECTURE.md).
