# composer architecture

Frames pi's input editor between two full-width rules with a `›` gutter. `index.ts` re-exports `api/extension.ts`; the frame is `createFrame` in `ui/frame.ts`, a pure function over the lines pi's editor already rendered. There is no `core/`.

## How it fits

- The plugin hands the frame to `HostUi.setEditorFrame` at session start. It never subclasses pi's editor itself.
- The editor subclass lives in the adapter (`pi-extensions/platform/pi-adapter/editor/editor.ts`) and is shared with subagents' empty-editor key hooks; see the adapter's architecture for how it is installed and shared.
- The adapter renders pi's editor `chrome` columns narrower, then calls `decorate` with the lines, the layout and the editor's live border paint. Below `minWidth` it shows the plain editor.

## Invariants

- The frame paints with the editor's own border colour, never a theme token of its own, so the rules and the `›` follow the thinking level and bash mode as pi's border does.
- `decorate` only adds columns: it never rewrites what pi drew, so pi's cursor, scrolling hints and autocomplete keep working. Mouse events are shifted by `chrome` before pi's editor sees them, so a click lands on the clicked character.
- When another extension has installed its own editor, the adapter leaves it in place and the frame is not shown.

## Depends on

- The adapter builds the editor with pi's `embedWorkingStatus`, so pi draws the working, compaction and retry status inside the top rule. The frame extends the top rule in front of pi's text, which puts that status to the right of the gutter.
- The layout (`bottom`, `scrolled`) comes from the adapter's overrides of pi's `renderTopBorder` and `renderBottomBorder`, not from parsing lines. When scrolled, pi's top rule is an `↑ N more` hint and the first input line is not the first line of text, so the `›` is left out.
- Lines below the bottom rule are pi's autocomplete; they get the margin only, so pi's `→` sits under the `›`.
