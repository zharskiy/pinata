# Findings: style

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: style imports and names no other extension and no other extension reads its data. The only outside knowledge of it is pinata's launcher, which copies its setting file name and key into the write-back table.

## Imports

`grep -rn 'from "' extensions/style --include='*.ts' | grep -v /tests/ | grep -v '"node:'` shows imports only from `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/ui-kit/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from `extensions/*`; its tests import none either (`grep -rn 'extensions/' extensions/style/tests | grep -v extensions/style`: none found).

## Strings, disk and runtime greps

- Other extensions' names and the hint words (method step 3, same grep as in the questionnaire file): only prose in `extensions/style/ARCHITECTURE.md:8` and `extensions/style/README.md:13`, `:43`, which say subagents keep their own prompt. That is a statement about the adapter (prompt sections reach the main session only), not a read of subagents' data.
- On-disk (step 4): `extensions/style/core/styles.ts:22-25` reads the `*.md` files of its own `prompts/` folder (`extensions/style/api/plugin.ts:88`, `paths.root`). `extensions/style/core/settings.ts:21`, `:28` read and write the user file `pi-style.json` and read the project file through `readSettingsFiles`/`writeSettingsFile` (generic helpers in `platform/shared`). It reads no file another extension wrote.
- Bus: no `subscribe`, no `publish`, no `services.require`, no `has`. Custom entries and status keys: none. It registers one command (`extensions/style/api/plugin.ts:60`) and one prompt section, `output_style` (`extensions/style/core/style.ts:4`, `:12`).

## Findings

| # | What it knows | Where | Owner of that knowledge | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | Nothing owned by another extension | `extensions/style/` | | NOT COUPLING | | |
| 2 | The prompt-section id `output_style` is style's own. Nobody else sets or reads it: `grep -rn 'output_style' platform common launcher extensions` finds only style and the adapter's own host test. | `extensions/style/core/style.ts:4` | style | NOT COUPLING | | |
| 3 | `setPromptSection` is a generic host call whose rule (sections reach the main session only, subagents not) lives in the adapter. | `extensions/style/core/style.ts:12` | `platform/pi-adapter/` | ACCEPTABLE, pi-adapter knowledge used as intended | | |

## Reverse direction

| Who | What | Where | Rating |
|---|---|---|---|
| launcher | The write-back table lists `"pi-style.json": jsonKeys(["style"])`: the file name and the one setting key, copied from `extensions/style/core/settings.ts:12`, `:14`, `:10`. The sandbox-config schema lists the same file name. | `launcher/shared/write-back-table.ts:103`, `launcher/schema/sandbox-config.schema.json:906` | REAL COUPLING (kind C, host side). The launcher may not import an extension, so this is a copy. Rename the key or file and write-back silently drops the pick. Same pattern for every extension's settings file; it belongs to the launcher pass. |
| launcher docs | `launcher/CONFIGURATION.md:215` names "style" among the extensions whose settings are copied back. | | Doc only. |
| platform | `grep -rn -i -E 'output_style\|pi-style' platform --include='*.ts' --include='*.md' \| grep -v /tests/`: none found. The adapter test names `output_style` as fixture (`platform/pi-adapter/tests/host.test.ts:1032` and following). | | NOT COUPLING |
| other extensions, platform, common | `grep -rn -E 'pi-style\|output_style\|/style' extensions platform common launcher --include='*.ts' --include='*.md' \| grep -v -E '^extensions/style/\|/tests/'` finds only `launcher/shared/write-back-table.ts:103` (above) and unrelated `prompt/style.ts` imports in the launcher. | | NOT COUPLING |

## Relations

| Other party | Direction | Data | Shape | Generic or names an extension |
|---|---|---|---|---|
| pi-adapter prompt sections | style publishes a section | `output_style` text | CONTRIBUTION (the adapter adds any section to the main prompt without understanding it) | Generic |
| launcher write-back | launcher reads style's file | `pi-style.json` key `style` | PROTOCOL (the sandbox copy and the host copy must agree on name and key) | Names the extension, in a launcher table |

## With another extension disabled

- Any other extension disabled: no effect, style relies on none.
- Style disabled: no `output_style` section, no `/style`. Nothing else notices. The file `pi-style.json` stays unread.
- Subagents enabled or not: their prompt never carries the style (adapter rule, not style's code).

## Not checked

- The launcher's write-back for `pi-style.json` in a running sandbox.
- Whether the `concise` text in `extensions/style/prompts/concise.md` repeats guidance another prompt gives; it names no extension.
