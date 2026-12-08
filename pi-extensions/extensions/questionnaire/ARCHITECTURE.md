# questionnaire architecture

Registers the `questionnaire` tool, which shows a batch of multiple-choice questions as an inline form and returns the answers in one result. Entry: `api/plugin.ts`; the tool definition and call checks are in `core/questionnaire.ts`, the form is a pure reducer in `ui/form.ts`.

## Invariants

- `modelOnly: true`, so codemode scripts cannot call it, and `executionMode: "sequential"`, so two calls in one message never compete for the editor slot.
- Only the main session has the tool: no extension boots inside an agent, and an agent that inherits the name finds no tool behind it.
- `pi:awaiting-input` goes `true` as soon as the call starts waiting, before `showForm` waits for an open overlay such as `/agents` to close, and `false` exactly once however the wait ends; notifications reads this signal.
- Digits and Enter are ignored for a short time after the form opens, so text typed ahead into the editor does not answer it.
- The result's details hold the questions, answers and cancel flag, so the row draws from a session file alone. Nothing else is persisted.
- Outside tui, or for a call that cannot be shown, the tool returns an error result and shows nothing.
