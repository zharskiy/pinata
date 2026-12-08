# transcript architecture

Draws pi's tool calls as one-line state rows, sets the hidden-thinking label and puts a `worked` rule above the final answer of a turn that used tools. User and assistant messages are pi's own: no pi component is patched.

## How it fits

- Rows: `ui/tools.ts` hands `transcriptRows` to `Host.registerToolRows`. Which tools get rows, and which keep their own renderer, is set in `pi-extensions/platform/pi-adapter/tools/tool-rows.ts`. `core/` classifies without a theme, `ui/` paints.
- Turn: the first `onAgentStart` or `onAssistantStart` while no turn is open opens one; `onAssistantEnd` adds tool calls. The last `pi:background-work` count per source says whether background agents are still pending.
- Settle: at a `final` assistant end with nothing pending, else at `onIdle` with nothing pending, else at the background report that brings the last count to 0 while no run is active. Settling appends the session entry `pi-transcript:answer` with `{ ms }` when at least one tool ran.

## Invariants

- A turn spans the wait for background agents and the runs their results start, so a reply given while agents still run gets no rule and the reply that answers the last results does. A prompt typed meanwhile joins the turn.
- An aborted run closes the turn without a rule, even with work pending: the user cut it short and pi already marks the stop. A result that arrives later opens a new turn.
- The entry is written only in a tui session. Print, json and rpc runs and child agent sessions, which bind in print mode, must not get UI entries in their session files. This is also why the agent pane shows no rule.
- Nothing on a row changes while it runs, so durations never tick. A changing row above the viewport forces pi's regular-mode renderer to clear and replay the scrollback.
- A turn that ends on an `error` or `length` stop is never `final`, because pi may retry it; it settles at `onIdle` and the rule lands at the end, under the error.
- A turn whose length is not finite settles no rule, so it never reads `worked` with nothing after it. Shell rows drop pi's timing line, since the title carries the duration.
- When `ThemeLike.panels` is false the diff falls back to pi's own look with foreground colours and `inverse`, because every panel background would be the terminal default.
- A tool that brings its own renderer keeps its look. An extension that restyles a pi-shipped tool through `registerToolRenderer` keeps it only when it loads before transcript, since its resolver then wraps ours.

## Depends on

How `final` is computed and why an entry appended in `message_end` lands above the message are specified in [the adapter's `ARCHITECTURE.md`](../../platform/pi-adapter/ARCHITECTURE.md). The pi internals below are pinned by cases in `pi-extensions/platform/pi-adapter/tests/conformance.test.ts` (case name in brackets).

- `AssistantMessageComponent` takes the hidden-thinking label as its fourth argument and draws it in `italic` and `thinkingText`; `setHiddenThinkingLabel` exists ("messages and the thinking label").
- Pi runs extension `message_end` handlers before its own listeners draw and store the message, so the rule sits above the answer in the chat and the file ("emits and stores an entry appended in an extension's message_end before that message"). A custom follow-up queued during a run starts after the reply that would end it ("starts a custom follow-up queued during a run after the reply that would end it").
- `ToolExecutionComponent.updateDisplay` calls `renderCall` before `renderResult` in one pass, both with `durationMs`; `durationMs` is stored on `ToolResultMessage`, so resumed and agent-pane rows have it ("draws the call before the result").
- `getAllTools()` marks pi's built-in tools and `codemode` with source `builtin` and a third-party tool without it ("marks pi's own tools, codemode among them"); an MCP tool has source path `builtin:mcp` and a `namespace` ("is seen through the /mcp command").
- `registerToolRenderer`, `registerMessageRenderer`, `getSettings().outputPad` (unset means 1), `Theme.getBgAnsi`, `italic`, `inverse` ("gives extensions the API and UI methods"); `truncateToWidth` with `"..."` keeps the width ("cuts with the ASCII ellipsis").
- The theme colours `toolSuccessBg`, `toolErrorBg`, `toolDiffAdded`, `toolDiffRemoved`, `userMessageBg`, `customMessageLabel`, `customMessageText`, `Theme.style` with a background and pi-tui's `mixColors` ("transcript rows", "has the theme colours, background style and colour mixing"); `Theme.colors` resolves tokens set to the terminal default ("gives concrete colours for tokens set to the terminal default").
- `Theme.fg` closes with `\x1b[39m` or `\x1b[22;39m`, never a full reset, so a coloured `+`/`-` keeps the line background ("transcript rows").
- An edit's `details.diff` uses `+NN`, `-NN`, ` NN` lines and a blank-numbered `...` between hunks ("transcript rows"; `tests/pi.test.ts` parses pi's real output with `parseDiff`). Pi's `edit` renderer shows the diff when its call was never drawn, which is the fallback when the rows cannot parse it.
- Pi's codemode renderer drops the `Script completed`/`failed`, `Wall time`, `Output:` header, and the rows strip the same header before counting ("pi's codemode renderer drops the … header").

Not pinned; unit tests use fixtures in pi's current shape, so check these by hand when pi changes:

- `addCustomEntryToChat` inserts before pi's `streamingComponent` while one exists and appends otherwise; a resume draws entries in file order.
- A codemode result's `details.calls` records are `{ name, args, status, durationMs, cost, error }`.
- `markExecutionStarted()` is called only from the live `tool_execution_start`; a resume, `/reload`, compaction, an aborted turn and the agent pane give a call its result without it, so the adapter counts a call as started once it has a result.
- There is no abort flag: the adapter matches pi's abort texts (`abortedText` in `pi-extensions/platform/pi-adapter/tools/row-component.ts`).
- The shell status lines (`Command exited with code N`, `Command timed out after N seconds`, with or without pi's background-process suffix), the `Took`/`Elapsed` timing line and the empty-result texts of `grep`, `find` and `ls`.
- Pi's `SKILL.md` rule (`getCompactReadClassification` in `read.js`), which `pi-extensions/platform/pi-adapter/tools/skill-reads.ts` follows.
- `getBgAnsi("toolSuccessBg")` returns a bare `\x1b[49m` when the theme leaves panels to the terminal; that is when `panels` is false.
- The binding ids `app.tools.expand` and `app.thinking.toggle` whose keys the hints name.

## Alternatives rejected

- A rule in the subagents agent pane: child sessions write no entries, so the pane would have to rebuild it from messages.
- A separate "denied" state: the adapter never sees another extension's block decision, so a blocked call is `✗` with its reason.
- A per-run thinking duration: pi has one hidden-thinking label for every message.
