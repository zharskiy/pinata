# footer architecture

Replaces pi's footer with a status block below the editor. Entry: `api/plugin.ts`; `ui/render.ts` builds the lines and `ui/layout.ts` fits them to the width by drop priority.

## Invariants

- Cost and tokens come only from the `pi:session-cost` payload, drawn as published: the footer adds nothing up, so its total always equals the publisher's, and the split shows the payload's own labels. The money segments stay hidden until a publisher speaks.
- The footer has no threshold policy of its own. The context base, label and tone come from the published `pi:context-budget` through the shared `budgetLimit` and `limitLevel`, the same evaluator its publisher decides with, so the two never disagree. Without that payload the base is the model window and the figure is untoned.
- The footer knows only two status key prefixes, never another extension's key: `hint:` statuses join the hint row and `mirror:` statuses are left out because they repeat a figure the footer draws itself.
- A render reads only cheap live host values and the last channel payloads, because pi renders the footer often; the adapter memoises `context()` and `mainRequestUsage()`.
- The footer draws every `HostUi.setNotice` notice as its first lines, between the editor and the block. Notices are not statuses, so the status lines never repeat them.
- Hue marks state only: the context figure turns warning or error at the session-limits thresholds, the thinking level carries its level's colour, and nothing else is coloured.

## Depends on

- Pi draws its built-in footer whenever the footer slot is unset, so the adapter installs an empty component there and draws the block as a below-editor widget. The empty component also hands the adapter pi's `footerData` for the branch and statuses.
- Pi keeps below-editor widgets in first-set order and clears them all before every `session_start`. The footer sets its widget in its `session_start` handler, so its place under the editor and notices rests on that timing, not on load order.
