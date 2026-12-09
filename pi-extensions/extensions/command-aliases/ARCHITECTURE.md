# command-aliases architecture

Gives three pi built-in commands a second name. `index.ts` re-exports `api/extension.ts`; the alias table is `core/aliases.ts` and the wiring `api/plugin.ts`.

## Invariants

- Every alias ends in pi's own built-in, never a reimplementation of it, by putting the target in the editor and letting pi submit it. Three paths cover the three ways an alias is reached:
  - typed: `HostUi.onEditorSubmit` swaps an editor text that is exactly an alias for its target on the submit key, before pi processes the key;
  - picked in the slash menu: `HostUi.mapCommandCompletion` makes the menu insert the target;
  - run as a registered command anyway: `HostUi.submitEditor` sets the target as editor text and feeds Enter to the focused component, and the command reports an error when no component takes input.
- The editor hooks are installed at every session start and are no-ops outside the interactive terminal.

## Depends on

- pi runs built-ins in the editor's submit path before extension commands, so the rewrite must happen in the terminal input listener, before the key reaches the editor. The adapter side is `pi-extensions/platform/pi-adapter/editor/input.ts`.
