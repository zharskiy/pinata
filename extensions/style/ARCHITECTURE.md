# style architecture

Puts the chosen output style into the main session's system prompt as its own section. `index.ts` re-exports `api/extension.ts`; a style is a markdown file in `prompts/`, its `description:` front matter shown in the picker, and `normal` means no section.

## Invariants

- The style is a separate prompt section (`Host.setPromptSection`), never an edit of pi's prompt, so pi's prompt and the user's own additions stay as they are.
- Subagents never get the style: the adapter applies prompt sections to the main session only, and agents keep the prompt their agent file gives them.
- `/style` saves to the user file only. A trusted project's `.pi/pi-style.json` wins at the next session start, so a pick made while a project file sets a style applies now and warns that it will not last.
- The plugin reads its settings itself rather than through the manager's `settings` option, because it needs the user and project values apart to give that warning.
- A failed save warns and the style still applies for this session.

## Depends on

- pi reads `systemPromptOptions.sections` at `before_agent_start`, so a change takes effect from the next run; a run in flight finishes under the old style.
- pi diffs prompt sections against what the model already has and sends one system patch with only the changed section, so switching style does not replay the whole prompt.
- pi's autocomplete treats a `null` completion and an empty list alike (no list shown), so `/style` returns `null` when no name matches.
