# Findings: working-indicator

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: no coupling. It imports and names no other extension, uses no bus channel, reads and writes no file, and no other extension, `platform/`, `common/` or `launcher/` file names it. It works the same whatever else is on or off.

## Imports

`grep -rn 'from "' extensions/working-indicator --include='*.ts' | grep -v /tests/ | grep -v '"node:'` shows imports only from `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/extension-manager/index.ts` and its own files (`api/plugin.ts:1-4`, `core/indicator-state.ts:1`). No import from `extensions/*`. Tests: `grep -rn 'extensions/' extensions/working-indicator/tests | grep -v extensions/working-indicator`: none found.

## Strings, disk and runtime greps

- Other extensions' names and hint words (method step 3): `grep -rn -i -E 'busy|awaiting|background-work|notifications|footer|subagent|session-limits|spending|prune|composer|mcp' extensions/working-indicator --include='*.ts' --include='*.md' | grep -v /tests/` finds only `extensions/working-indicator/ARCHITECTURE.md:15`, which says pi draws the working row inside the editor's top rule "when the editor embeds the working status (see the composer)". That is a pointer in prose to another extension's behaviour; the code does nothing about it.
- On-disk (step 4): `grep -n -E 'join\(|readdir|readFile|writeFile|process\.env|homedir|\.pi' -r extensions/working-indicator --include='*.ts' | grep -v /tests/`: none found. No settings, no files.
- Bus (step 6): `extensions/working-indicator/api/plugin.ts` has no `subscribe`, `publish`, `services.require` or `has`. `extensions/working-indicator/ARCHITECTURE.md:10` says it "listens to no channel". It does not use `pi:busy`: that channel means agents are open and is published by subagents (`extensions/subagents/api/plugins/agent-registry.ts:19`); the indicator follows pi's own agent and phase events instead (`extensions/working-indicator/api/plugin.ts:74-93`).
- Host calls it uses: `onAgentStart`, `onPhase`, `onSessionShutdown`, `ui.setWorkingMessage`, `ui.setWorkingVisible`, `ui.keyText("app.interrupt")`, `ui.style`. All are adapter calls (`platform/pi-adapter/types/host-ui.ts:37-38`). It sets no status key and no custom entry.

## Findings

| # | What it knows | Where | Owner of that knowledge | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | The interrupt key binding id `app.interrupt` | `extensions/working-indicator/api/plugin.ts:6`, `:46` | pi | ACCEPTABLE, pi's own binding read through `HostUi.keyText` | | |
| 2 | That the working row sits in the editor's top rule when the editor embeds it | `extensions/working-indicator/ARCHITECTURE.md:15` | pi (the composer only configures the editor) | NOT COUPLING in code; the doc names the composer. Under README section 7, rule 7 it would say "if it is enabled" or drop the name. | edit the sentence | 1 line |

## Reverse direction

`grep -rn -i -E 'working-indicator|working indicator|setWorkingMessage|setWorkingVisible' extensions platform common launcher --include='*.ts' --include='*.md' --include='*.json' | grep -v -E '^extensions/working-indicator/|/tests/'` finds only the adapter's generic definitions of `setWorkingMessage` and `setWorkingVisible` (`platform/pi-adapter/ui/working-message.ts:6-11`, `platform/pi-adapter/types/host-ui.ts:37-38`). They name no extension and serve any caller. Outside those folders the extension is named only in the root docs (`README.md:74`, `ARCHITECTURE.md:52`, `README.md:38`) and the `pi.extensions` list (`package.json:65`).

## Relations

None. The only counterpart is pi's working row, reached through the adapter (generic, names no extension).

## With another extension disabled

- Any other extension disabled: no effect, it relies on none.
- Working-indicator disabled: pi shows its plain working line. No other extension reads the indicator.
- Child sessions get a no-op working UI, so only the main session runs it (`extensions/working-indicator/ARCHITECTURE.md:10`).

## Not checked

- Whether the composer's editor and this indicator behave well together in a running pi; that is pi behaviour, not coupling.
