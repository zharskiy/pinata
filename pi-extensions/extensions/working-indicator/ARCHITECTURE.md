# working-indicator architecture

Replaces pi's working message with a rotating verb, the elapsed time of the prompt and the interrupt hint. `index.ts` re-exports `api/extension.ts`; the wiring is `api/plugin.ts`.

## Invariants

- The clock counts one prompt (one agent run), not a turn: only the first `Host.onAgentStart` of a run starts it, and the retries, compactions and continuations inside the run are ignored. It stops at the `idle` phase.
- The extension sets only pi's working message and its visibility, never the spinner, so pi keeps animating and colouring it with the editor's border colour.
- Visibility is called only on phase transitions into and out of `writing`, so a run that writes no text never toggles it. The tick keeps the message current while it is hidden.
- Only the main session drives it: child sessions run with a no-op working UI, and the extension listens to no channel.

## Depends on

- `setWorkingVisible(true)` re-shows pi's row at once only while pi is streaming, which is what makes the row return as soon as assistant text stops, in the same turn.
- pi draws the working row inside the editor's top rule when the editor embeds the working status (see the composer), not on a line above the editor; on a narrow terminal pi cuts the line.
- The interrupt key comes from pi's `app.interrupt` binding through `HostUi.keyText`, read once per run, so a rebound key shows correctly.
- pi resets the working message and the visibility flag itself on reload and session switch (`resetExtensionUI`), so shutdown only stops the interval and clears the message.
