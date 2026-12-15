# ui-kit architecture

The theme-aware rendering pieces the extensions share: rows, marks, key hints, lists, tabs and forms. Every component is pure over `ThemeLike` and `KeyPress`, lines in and lines out, and takes no `Host`. `index.ts` is the only import surface.

## Invariants

- ui-kit imports only `pi-extensions/platform/pi-adapter/index.ts` and `pi-extensions/platform/shared/index.ts`, and an extension's `core/` never imports it, since `core/` paints nothing. Biome's import rules in `biome.json` enforce both.
- Rows follow pi's own tool-row look, and the row geometry (`PAD`, `CHILD_COLUMN`, `childLead`) comes from the adapter, which draws its rows on the same grid. Change the grid in the adapter, never here alone.
- A mark is read by shape first and colour second, one single-column glyph per state. A stopped or cancelled call is `muted`, not an error colour, because a call the user stopped needs no attention.
- Hints use pi's grammar, `key to verb` with pi's lower-case key names, and a hint whose key is unbound is left out rather than drawn without a key.
- In a row title the duration drops first and the arguments are cut before the target; a path target is cut at its start so the file name stays.
- Every extension that hands off registers the handoff request and seed renderers from `handoff-rows.ts` for the same custom types, so the rows are drawn whichever of them is on. With several on, the adapter keeps one registration, which draws the same thing.
- Letter keys in the multi-select (`a`, `n`) match on `KeyPress.shortcut`, so they also work in a non-Latin keyboard layout.
- The scrolled lists keep a fixed height whatever is hidden or filtered, a blank row standing in for a scroll count with nothing hidden, so a form's height never jumps.

## Non-obvious files

- `context-limit.ts`: the look of the context limit figure and the handoff notice, shared by every view that shows the main or an agent's context limit; the plain text lives in `pi-extensions/platform/shared`.
- `cache-tone.ts`: only the colour of the cache rate; the rate is computed in `pi-extensions/platform/shared/cache-hit.ts`.
