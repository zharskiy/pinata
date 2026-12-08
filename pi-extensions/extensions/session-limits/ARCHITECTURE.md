# session-limits architecture

Hands the main session over to a new session before its context fills up. Entry: `api/plugin.ts`; the state machine is `watchLimits` in `core/limits.ts`, the pure decisions are in `core/thresholds.ts`. The handoff template, tool and threshold math are shared with subagents and live in `pi-extensions/platform/shared/handoff/`.

## How it fits

1. A turn end at the hard level sends the handoff instruction as a displayed custom message; the `handoff` tool writes and validates the file and hands the result to the state machine.
2. At turn end or idle the machine looks at the last save: valid and no busy source means switch, invalid means one resend, then `stuck`.
3. The switch calls the adapter's `newSession` with a `fill` callback that composes the seed, the kept user messages and the editor text only once the new session is ready.

Phases: `watching`, `queued`, `requested`, `waiting`, `switching`, `stuck`. `handoffInFlight` (requested, waiting, switching) drives the pending signal and the input capture.

## Invariants

- The `handoff` tool is the only way to save. No file is read back, so a file written by hand is never picked up. It is registered in every mode but refuses outside `requested`, `waiting` and `stuck`; each agent binds its own.
- No user turn starts while a handoff is in flight: `Host.onInput` consumes every prompt whose source is not `extension`, so a valid save is never superseded by later activity and the switch uses it as it is.
- `queued` exists because pi's follow-up queue is not cleared by RPC `abort` or a mid-turn `/compact`. A `/handoff` while a run is active or pi is not idle (a compaction with no run, polled with `isIdle`) is held in memory instead, sent on a clean settle or once idle and dropped on an aborted one.
- Esc cancels only a manual request; an automatic one still gets its resend. No to the busy confirm of a manual switch goes to `waiting` until the work ends, and the new session still waits for the user.
- A switch whose `/handoff` dispatch never runs ends in `stuck` at the next idle, turn end or user message; that message goes through and the kept messages return to the editor. A second `/handoff` during a running switch is ignored.
- Kept messages go to the new session as ordinary user prompts, joined into as few as possible, because pi delivers each queued follow-up as its own message and turn. A message starting with `/` stays alone, because pi expands a prompt template or skill only when the whole text starts with `/name` and anything joined after it would become its arguments.
- After `/handoff` the kept messages go to the new session's editor instead, which holds no images, so their images are dropped with a warning.
- The kept-message and kept-rule entries are registered with `{ previousSession: false }`: the messages are re-sent into the new session and would otherwise appear twice under the previous-session block.
- The seed and kept messages are composed in `fill`, after the old session's shutdown handlers, so results and messages that arrive while pi tears the old session down still reach the new one.
- `continueWithSeed` is true after every automatic handoff whatever its Status, and false after `/handoff`, where the new session waits for the user.
- The instruction tells the model to end its turn without a reply after calling `handoff`, since the tool row already shows the save.
- The notice below the editor only warns: phases in progress add no text, since the transcript already shows the request, and it does not count kept messages. Its threshold line is ui-kit's `handoffNotice`, which the subagents agent view also uses, so the two notices cannot drift.
- Whether kept messages are drawn is decided by the mode of the last `onSessionStart`, so no live session is needed when a failed switch puts the messages back after shutdown. The closing `returned` rule is drawn whenever any kept message was drawn, images-only ones included, so the chat never claims they went on.
- All state is in memory per extension instance. A window of 0 or unknown token usage, as after a compaction, turns the extension off for that moment.
- Settings are read only at session start and published then as a context budget of ratios and token caps, not absolute marks, so a consumer follows a model switch; every reader turns it into marks with the shared `budgetLimit`, the same one session-limits decides with. The payload is current because the settings watcher registers its reload before the plugins.

## Channels

| Channel | Direction | Meaning |
|---|---|---|
| `pi:busy` | read | `{ source, busy }` from any extension. The automatic switch waits until all are idle; a switch with busy sources asks the user. |
| `pi:handoff-pending` | published | True from the request through the switch, re-sent at every session start. |
| `pi:held-results` | read | While pending is true, sources hold results that would start a run and publish everything they hold here; the switch appends them to the seed. |
| `pi:context-budget` | published | The settings as a labelled budget, at session start. |

## Depends on

- Extension commands such as `/handoff` never reach pi's `input` event, behind `Host.onInput`; prompt templates and skills such as `/skill:x` reach it unexpanded.
- The adapter's `newSession` restores the model and thinking level in the new session without touching pi's defaults, and draws the previous transcript as an entry never sent to the model; see [`pi-extensions/platform/pi-adapter/ARCHITECTURE.md`](../../platform/pi-adapter/ARCHITECTURE.md).
- Pi draws a custom entry at once, even mid-run above the live reply, stores it in the session file and never sends it to the model.
