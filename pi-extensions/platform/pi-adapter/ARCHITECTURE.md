# pi-adapter architecture

The only shipped code that imports pi packages; everything else reaches it through `index.ts`. Each extension's default export is the factory `createPiExtension` (`runtime/extension.ts`) returns, which builds a `Host` over pi's `ExtensionAPI` and an `AgentRuntime` over pi's SDK.

## Invariants

- No extension boots inside an agent: the factory returns at once inside the child scope, an `AsyncLocalStorage` scope set while children load (`runtime/child-scope.ts`, `tests/child-scope.test.ts`). So a child's prompt carries only what its spawner passes on purpose, and `setPromptSection` reaches the main session only.
- Shared state lives in `globalThis` records keyed by owner (`runtime/global-record.ts`), because pi loads each extension with its own module cache and so each extension has its own adapter copy. The editor hooks, entry, message and tool-row renderers, thinking label, follow-up record and kept-selection marker live there; each copy removes only its own entries at `session_shutdown`.
- Every `session_shutdown` handler runs even if one throws; the context is dropped and the first error is rethrown so pi reports it (`tests/host.test.ts`). Outside a live session `Host.session()` throws and other context calls are no-ops, so code that can run after its own shutdown must not call `session()`.
- `AssistantEnd.final` is a heuristic: no tool calls, a `stop` stop, nothing in pi's queues and no custom follow-up an adapter host queued (`runtime/follow-ups.ts`). A follow-up queued by a third-party extension, or a continuation pi decides at a turn boundary, is not seen, so `final` can be true for a reply the run goes past.
- The kept-selection marker filters `model_select` and `thinking_level_select` by value, not timing (`runtime/kept-selection.ts`). Known gap: a level changed away and back within one microtask chain is not saved, which TUI keypresses never do.
- The codemode worker cap (`child/codemode.ts`) sets `PI_CODEMODE_MAX_WORKERS` to the agent count plus two spare workers, one for the main session and one for a cancelled worker that is still exiting, and never overrides a value it did not write. It recognises its own value through a `globalThis` marker, so `/reload` reapplies it instead of taking it for the user's (`tests/codemode.test.ts`).
- `setMainPrompt` (`prompt/main-prompt.ts`) replaces pi's default prompt in `before_agent_start` and re-adds the `tools`, `rules` and `docs` sections pi would otherwise drop. It replaces the whole prompt, so at most one extension may call it: a second would silently overwrite the first.
- `dispatchCommand` runs at once when idle, otherwise as a follow-up: pi counts a run as busy from its submission, yet still runs an extension command at once.
- While pi is busy without a run (a compaction), `sendMessage` holds its messages until idle; a run starting meanwhile takes them as follow-ups, and several sent in one pass go as next-turn messages behind the first, which starts one run for all.
- Custom entries never reach the model, so the previous-session block changes no request (`tests/previous-session.test.ts`).
- A child mirrors the custom messages it queued and re-queues them at settle, except after an abort or dispose, because the runner closes the agent after an abort (`child/child-runtime.ts`, `tests/child-runtime.test.ts`). The main session needs no mirror: the adapter never calls `clearQueue` there and pi's interactive loop drains its own queue.
- A child's `running` flag is set as soon as `start` or `send` issues a prompt, covering the gap before pi marks the session as streaming, so a message sent right after `start` joins the first turn instead of hitting pi's "already processing" error.
- In that gap a custom message goes as a next-turn message so it joins the starting run instead of starting a second.
- The child clears `running` before any subscriber runs, so a throwing subscriber cannot keep it set. A rejected prompt emits an error `assistant_message` and `settled` so the runner closes the agent instead of hanging.
- A child's reply comes only from its final run's texts (`runtime/message-text.ts`); any custom message, hidden or shown, starts a run like a user message, so a wake's run never lends the previous run's reply.
- A custom tool spec wins over a main-session tool of the same name in a child: tool names are merged as a set (`tests/child-runtime.test.ts`).

## Depends on

The offline pins are in `tests/conformance.test.ts` unless another test is named; a pi update that breaks one fails `npm run check`.

- pi builds a fresh extension instance and event bus for every session (`/new`, `/resume`, `/fork`, `/reload`), so state starts empty in each. `session_start` fires once per instance, except in RPC mode, where it fires twice.
- Extension `message_end` handlers run before pi draws and stores the message, so an entry appended there lands above it ("emits and stores an entry appended in an extension's message_end before that message").
- pi awaits extension `agent_settled` handlers before its session listeners, after the run's last `message_end`, so an entry appended in `onIdle` follows the run's last message. No conformance case pins this.
- pi sets the new model before it resets the thinking level and emits `model_select` after ("resets the thinking level inside a model switch …"). It awaits each `model_select` listener ("awaits the model_select listeners …") but does not await `thinking_level_select`; hence the kept-selection marker. `model_select` fires only on an actual change, never at startup, resume or in a child.
- `newSession`'s `fill` runs inside pi's `withSession`, after pi awaited the old session's shutdown handlers, so messages typed during the switch still arrive. pi awaits `session_start` handlers before `withSession`, so the seed's run starts on the kept model.
- pi awaits an extension's `session_shutdown` handlers one after another and goes past a failing one, so the children's shared model runtime is disposed after every plugin's own shutdown; its `dispose` waits for credential writes in flight, or quitting during an OAuth refresh would lose the rotated token ("disposes the children's model runtime …").
- Queued follow-ups are delivered one per turn, as separate user messages ("delivers follow-ups queued behind the seed's run as user messages in order, one turn each"). Template and skill expansion happens only when the whole text starts with `/name`.
- pi's `clearQueue` drops queued custom messages too, and `pendingMessageCount` counts only text ("drops the agent's queued custom messages on clearQueue …").
- A tool result with `terminate: true` ends the run after that tool batch with no further model call, unless another result lacks it or a message is steered in.
- pi's `input` event fires before template and skill expansion; extension commands never reach it.
- The previous-session block follows the branch (`buildContextEntries`), as pi shows on resume. A session's own previous-session entry is looked up on the whole leaf path, since a later compaction drops it from `buildContextEntries`.
- The previous-session renderer keeps one pane per link, because one pane would add a spacer before a link's opening user message. The agent view reads child files linearly, which is safe because children never compact or branch ("cancels every compaction attempt inside a child").
- pi draws an entry type with the first renderer registered for it, while the adapter's transcript pane takes the latest, so two hosts registering one type differently can draw it differently.
- Skill inventory (`child/skills.ts`): discovery writes nothing and installs no package, strips the `!` and `-` exclusions of the settings files so they hide skills from the main session only, and counts a project's skills only when the project is trusted ("skill inventory" cases). The scan runs in a `session_start` handler registered before the host's, so it ends before the definitions load.
- A discovered skill's scope comes from the resolved resource that holds it, since `loadSkills` with explicit paths marks most skills `temporary`.
- Children get no cache warming and never compact, so a child's prompt prefix is fixed at spawn ("gives children in-memory settings with compaction off, a reserve and no cache warming").
- pi's codemode worker cap is process-wide and shared by every in-process agent ("caps codemode workers through the setting …").
- pi gives custom entries no `outputPad`; the adapter takes the pad from the last tool render, so a change of the setting reaches entries only after the next tool render.
- pi wraps the hidden thinking label in italic and chalk reopens italic after an inner `\x1b[23m`, so the hint follows a full SGR reset (`ui/thinking-label.ts`).
- pi moves focus to an inline form even under an overlay, so `showForm` waits until no overlay is visible.
- Transcript panes and tool rows (`tools/`) rely on pi's rendering: a tool row whose render throws falls back to pi's own component; `OSC133_ZONE_PREFIX` strips the OSC 133 marks pi puts on `UserMessageComponent` lines ("messages and the thinking label"); the `read` and `bash` built-in renderers show their whole output when expanded ("transcript rows"); an MCP tool's `server/tool` label comes from `sourceInfo.path` `builtin:mcp` and `namespace.aliases` ("is seen through the /mcp command …").
- Entry and message renderers and a tool row's `body` must return a new array when their lines change. Padded entries, tool rows and transcript panes reuse their last output while the lines they draw from are unchanged, as pi's own containers do (pi's `docs/tui.md`), so lines changed in place inside an already returned array stay stale on screen.
- The codemode renderer comes from pi's codemode factory run against a stub with only `registerTool`: pi registers the tool before it subscribes to events, and the capture keeps it when the factory then throws (`tests/transcript.test.ts`).
- Under the main prompt's custom preamble pi still adds its `model` section (`tests/main-prompt.test.ts`).
- A click in a transcript pane is routed through `Container.prototype.handleMouse` by the child heights of the last render; no conformance case pins this.
- `appendUsage` writes through `pi.appendUsage` under the caller's `kind`, which pi keeps in the file so `sessionUsage` can sum per kind: pi's session stats count it, while the context and its size leave it out. It works in idle and `session_shutdown` handlers, and a fork copies it with the path ("appended usage" cases).
- A failed session append leaves pi's in-memory session unchanged (pi drops the entry and rethrows), so `appendEntry` and `appendUsage` can report a write into a vanished session folder as not done, with one warning per folder, and the caller can retry it. No conformance case pins this.
- Every append of a main or child session goes through pi's private, synchronous `SessionManager._persist`, so `keepSessionWrites` wraps it to retry ENOENT and EMFILE for 2 s, blocking, which a session folder on a virtiofs share needs after the VM hits its open-file limit; after a failed retry it tries once per write until one succeeds ("short folder outage" case).
- A session file's name need not carry its id (`--session <path>`), so `Host.sessionId(file)` reads the header.
- pi locks `auth.json` beside its resolved path, so pinata's container gives the guest a read-only copy, not a link into the read-only render dir (`tests/read-only-auth.test.ts`).
- A real child wake is checked by `tests/live/wake.live.test.ts` under `npm run test:live`.

## Non-obvious files

- `ui/key-layout.ts`: maps Cyrillic letters to the QWERTY key for `KeyPress.shortcut`; Ctrl and Alt combinations are a non-goal.
- `editor/history.ts`: the shared input history, which survives pi rebuilding the editor on `/reload` and `/new`.
- `child/model-resolver.ts`: pi-domain code with no pi import, kept here so extensions see one adapter surface.
