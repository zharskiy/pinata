---
name: new-extension
description: Add a new pi extension to this repository under pi-extensions/extensions/<name>/, from the folder skeleton through registration, docs and a green `npm run check`. Use it whenever the user asks to add, create, scaffold or start an extension, wants a new slash command, tool, footer segment, widget, overlay, notification or prompt section that no existing extension owns, or describes a feature and it is not clear which extension it belongs to (deciding that is the first step here). Also use it when a user wants to split part of an existing extension out into its own, because the same registration and checks apply. The outcome is a branch with the new folder, every list in the repo updated, a README written (and an ARCHITECTURE.md only if the extension has something the code cannot say), and the checks passing.
---

# New extension

An extension here is one folder under `pi-extensions/extensions/`, booted by `createManagedExtension`, that reaches pi only through the adapter and sits behind biome's import rules, `test/architecture.test.ts`, `test/docs.test.ts` and knip.
The globs already cover `pi-extensions/extensions/*/`, so a new extension needs no new config, no biome override and no vitest entry.
What it does need is to be shaped exactly like its siblings, to be listed where the siblings are listed, and to come with its README. This skill is mostly about those three things.

Done means: the folder exists in the shape below, pi loads it, `npm run check` is green, every place named in step 6 is updated, and the work sits on a branch off `main`.

## 1. Decide what it is before writing code

Three questions decide most of the shape, so answer them first and keep the answers for the docs.

- **Does it belong in an existing extension?** Read the extension list in the root `README.md` (Quick start) and the one-line pitches. A feature that extends what an existing extension already shows or owns (another footer line, another transcript row kind, another limit) goes there, because users get one settings file and one README per concern. A new extension is for a new concern.
- **Name.** The folder name is lowercase letters and hyphens only (`/^[a-z-]+$/`, enforced by the architecture test), one or two words that say what the user gets: `footer`, `session-limits`, `command-aliases`. The name fixes three more identifiers: the namespace `pi-<name>`, the settings file `pi-<name>.json` and custom session entries `pi-<name>:<kind>`.
- **Which host capabilities it needs.** The adapter's `Host` is the whole surface an extension has: read `pi-extensions/platform/pi-adapter/types/host-capabilities.ts` and `types/host-ui.ts`.
  `SessionInfo` carries only a few facts about the session; anything else (when it started, what happened in it) the extension tracks itself from the lifecycle hooks or reads back from its own session entries.
  If the feature needs something pi has and the adapter does not expose, the adapter grows first, never the extension importing pi.

Say which of these the feature uses, in one paragraph, before scaffolding.

## 2. Orient

Start from a clean tree on a branch off `main` named `feat/<name>`, unless the environment already put you on a working branch. Then read, in this order, because every rule below is visible in them:

- the layer rules in the root `ARCHITECTURE.md` (what `core/`, `ui/` and `api/` may import);
- `pi-extensions/extensions/command-aliases/`, the smallest extension. The snippets in step 3 are copied from it; what the folder adds is the test and the README;
- the sibling closest to the new feature: `notifications` for settings read through the manager, `style` for a command with a picker and `prompts/`, `footer` for a `ui/` folder that renders with a theme, `spending` for session entries and publishing on the bus, `context` for an entry renderer, `subagents` for tools and overlays;
- the export list of `pi-extensions/platform/shared/index.ts` before writing any helper: durations, token counts, money, paths, plural nouns, settings parsing and the channel payloads are already there, and a second copy fails review.

Read the sibling you need rather than all of them; the point is to copy a living pattern, not to invent one.

## 3. Scaffold

The folder may contain only `index.ts`, `api/`, `core/`, `ui/`, `tests/`, `prompts/`, `agents/`, `README.md` and `ARCHITECTURE.md`, with source at most three folders deep (`core/a/b/file.ts` is the limit). Leave out `core/` or `ui/` when there is nothing to put in them; `composer` has no `core/`, `command-aliases` no `ui/`.

```
pi-extensions/extensions/<name>/
├── index.ts              # the pi entry, re-exports only
├── api/
│   ├── extension.ts      # createManagedExtension
│   └── plugin.ts         # <name>Plugin, and the wiring it enables
├── core/                 # logic: pure where possible, no ui, no manager, no other extension
├── ui/                   # rendering: theme-aware lines, forms, frames; may use ui-kit
├── tests/                # *.test.ts, flat; tests/live/ for *.live.test.ts; tests/support/ for helpers
├── README.md             # for users
├── ARCHITECTURE.md       # only if the code cannot say something
```

`index.ts` is checked statement by statement: after block comments are stripped and the file is split on `;`, every statement must match `export … from "./api/…"`. So it is exactly this, with no line comment, no import and double quotes:

```ts
/** @public */
export { default } from "./api/extension.ts";
```

`api/extension.ts` is the composition root and the only place that names the manager:

```ts
import { resolve } from "node:path";
import { createManagedExtension } from "../../../platform/extension-manager/index.ts";
import { <name>Plugin } from "./plugin.ts";

export default createManagedExtension({
  namespace: "pi-<name>",
  root: resolve(import.meta.dirname, ".."),
  plugins: [<name>Plugin],
});
```

`api/plugin.ts` holds the `Plugin` the manager enables and the wiring function it calls:

```ts
import type { Host } from "../../../platform/pi-adapter/index.ts";
import type { Plugin } from "../../../platform/shared/index.ts";

const create<Name> = (host: Host) => {
  host.registerCommand("<cmd>", { description: "…", run: async (args) => { /* … */ } });

  host.onSessionStart((info) => {
    // anything that needs info.cwd, info.mode or info.agentDir, or sets a widget or footer
  });
};

export const <name>Plugin: Plugin<never, never, undefined> = {
  id: "<name>",
  enable({ host }) {
    create<Name>(host);

    return undefined;
  },
};
```

Export `create<Name>` only when a test imports it to wire a fake host without booting (as `command-aliases` does); otherwise knip fails on the unused export.
Code that needs the session's `info` waits for `onSessionStart`, and `enable` itself stays synchronous and cheap. `enable` may return a function to undo its wiring; the manager runs those on shutdown.
`enable` also receives `paths.root`, which is how `prompts/` files are found (as `style` does). The generics are `Plugin<Events, Services, Settings>`; `never, never, undefined` is right until the extension has settings.

Rules that bite while writing the code, all enforced by `npm run check`:

- Imports carry the `.ts` extension and use `import type` for types; no enums or namespaces; relative paths are normalised (`../x`, never `./../x`).
- The layer rules are in the root `ARCHITECTURE.md`. Extensions talk over the bus: add a channel with a parser to `pi-extensions/platform/shared/channels/host-channels.ts` when the new extension publishes something others may want.
- Write an export when its consumer exists, not before; knip fails on unused ones.
- No provider or model names anywhere, in code, prompts or docs.
- Failures become data: a bad setting is a warning and a default, a tool misuse is an error result, an exception never reaches the user.
- Code that only makes sense in the terminal checks `host.session().mode === "tui"` (see `working-indicator`), because extensions also load in print and child sessions where there is no screen.

`npm run format` applies biome's formatting (two spaces, 110 columns), so run it before reading lint output.

## 4. Settings, if the extension has any

Put the type, the file name, the defaults and the schema in `core/settings.ts`, exactly as `pi-extensions/extensions/notifications/core/settings.ts` does, and pass `settings: { defaults: () => defaults, schema, file: SETTINGS_FILE }` to `createManagedExtension`.
Type the plugin `Plugin<never, never, <Name>Settings>`. The manager fills `settings` at each session start from defaults, then `<agentDir>/pi-<name>.json`, then `<cwd>/.pi/pi-<name>.json` when the project is trusted, dropping invalid keys with one warning.
Read `settings.x` at use time, not at enable time, because the object is patched in place.

Only when the user and project values must be told apart (as `style` needs, to warn that the project file wins) read them yourself with `readSettingsFiles` and `reportSettingsErrors`. Document every key, its default and its effect in the README's Settings table, the only settings reference.

## 5. Tests

A new extension ships with unit tests in `tests/<name>.test.ts` (one file per unit as it grows: `render.test.ts` beside `ui/render.ts`). `pi-extensions/test/framework/index.ts` has what they need, in two styles; pick one per test file and let the `create<Name>` export follow (step 3):

- **Wire a fake host directly**: `createFakeHost(...)`, then `create<Name>(host)`, then `host.start()`, then assert on what the host recorded. Read `pi-extensions/test/framework/fake-host.ts` for the field a test needs. `pi-extensions/extensions/command-aliases/tests/command-aliases.test.ts` is this style.
- **Boot the real extension** through the manager with `startExtension`, which proves the wiring and the settings (`pi-extensions/extensions/footer/tests/footer.test.ts`; with a settings file, `pi-extensions/extensions/notifications/tests/notifications.test.ts`).

`plainTheme`, `plainText` and `visibleWidth` are for anything rendered. Anything that reads the clock uses vitest's `vi.useFakeTimers()`, `vi.setSystemTime` and `vi.advanceTimersByTime` (again `notifications`); `flushTimers` and `waitUntil` are for promises and microtasks, not for wall-clock logic.

Test behaviour the user sees (the lines, the notice text, the command's effect), not the shape of internal calls, so that refactors keep the tests. A live test (`tests/live/<x>.live.test.ts`, wrapped in `describeLive` from `pi-extensions/test/framework/pi/live/index.ts`) is for behaviour that only a real pi run shows; small extensions do not need one.

Run each case past the `tests` skill (`.agents/skills/tests/SKILL.md`) first: settings rules, painting and key handling are the platform's to test, and the extension keeps one wiring case for each.

## 6. Register it everywhere the siblings are listed

Nothing here is discovered automatically:

| Where | What |
|---|---|
| `package.json` | add `./pi-extensions/extensions/<name>/index.ts` to `pi.extensions`; add `<name>` to `keywords`; add one clause for it to the single-sentence `description` |
| `test/architecture.test.ts` | the `toHaveLength` count of `pi.extensions` entries |
| `.github/workflows/ci.yml` | the pack check's count of `pi-extensions/extensions/*/index.ts` files |
| root `README.md` | a bullet in the right Quick start group, `- **[<name>](pi-extensions/extensions/<name>/README.md)**: <lowercase one-line pitch>.`; a try row only if a first-time user should try it |
| root `ARCHITECTURE.md` | a line in the alphabetical extensions list of the Codemap |
| `pi-extensions/skills/pinata/self-description/SKILL.md` | `<name>` in the `description` extension list, and its command if it has one; `pi-extensions/test/pinata-skill.test.ts` fails without the name |

Then run `npm run check`: the architecture test and the pinata skill test fail on a missed count or name. `knip.json`, `biome.json`, `vitest.config.ts`, `tsconfig.json` and the `files` list in `package.json` are glob-based. The one exception is an `agents/` folder: `files` names `pi-extensions/extensions/subagents/agents` explicitly.

## 7. The docs

- **README.md**: required. Use the `readme` skill (`.agents/skills/readme/SKILL.md`); it fixes the shape, including the Settings table.
- **ARCHITECTURE.md**: only if the extension has something the code cannot say: why it works this way, an invariant that spans files, pi behaviour it relies on. Use the headings of a sibling's file and keep it short; `test/docs.test.ts` caps its size. Do not narrate the code, list files or restate settings.

## 8. Verify and hand over

`npm run check` must pass; it is what CI runs. It does not run CI's pack check, so confirm that one by hand, and then load the extension once in the real binary, because unit tests boot on a fake host:

```sh
npm pack --dry-run 2>&1 | grep -c 'pi-extensions/extensions/[a-z-]*/index.ts'   # must print the new count
pi -e ./pi-extensions/extensions/<name>/index.ts
```

Try the feature, watch for a load error or a warning, and quit. If pi loads this repo as a package (`packages` in `~/.pi/agent/settings.json`), plain `pi` loads the new extension too, so a broken one shows up in the user's daily session.

Commit on the branch in the repo's convention, `feat(<name>): <what the user gets>`, with the scaffold, tests, registration and docs in one commit. Do not push or open a pull request unless asked.

Close with a report in this shape:

```
pi-extensions/extensions/<name>: <one-line pitch>
Host surface: <commands, hooks, ui calls used>
Settings: pi-<name>.json (<keys>) | none
Talks to others: <channels published/subscribed, entries> | none
Registered: package.json, architecture test, ci.yml, README, ARCHITECTURE.md codemap, pi-extensions/skills/pinata/self-description/SKILL.md
Docs: pi-extensions/extensions/<name>/README.md | + ARCHITECTURE.md
Checks: check ✓, pack count ✓, pi -e ✓ | skipped (<why>)
Branch: <name>, <n> commit
```
