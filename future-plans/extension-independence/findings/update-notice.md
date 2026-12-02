# Findings: update-notice

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: it knows no other extension. Its one counterpart is pinata's launcher, which hands it the update check's answer in the environment variable `PINATA_SESSION_NOTICE` and which copies its settings file name and key into the write-back table. That contract is documented on both sides but is not shared by any code.

## Imports

`grep -rn 'from "' extensions/update-notice --include='*.ts' | grep -v /tests/ | grep -v '"node:'` shows imports only from `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from `extensions/*` and none from `launcher/` (`grep -rn 'launcher' extensions/update-notice --include='*.ts'`: none found). Tests: none import another extension.

## Strings, disk and runtime greps

- Other extensions' names and hint words (method step 3): `grep -rn -i -E 'subagent|agents|manifest|handoff|spending|footer|session-limits|prune' extensions/update-notice --include='*.ts' --include='*.md' | grep -v /tests/` finds only `extensions/update-notice/ARCHITECTURE.md:16` ("the adapter boots no extension in subagent sessions"), which is an adapter fact, not subagents' data.
- On-disk (step 4): `extensions/update-notice/core/settings.ts:11` names the user file `pi-update-notice.json` and reads and writes the key `changelogSeen` (`:15`, `:25`) through `platform/shared` helpers. It writes only that file, its own. It reads no file another extension wrote. It reads one environment variable: `process.env.PINATA_SESSION_NOTICE` (`extensions/update-notice/api/plugin.ts:27`).
- Bus (step 6): `extensions/update-notice/api/plugin.ts` has no `subscribe`, `publish`, `services.require` or `has`. It uses `host.ui.setNotice("update-notice", ...)` (`:36`), `host.ui.showBanner` (`:46`, `:55`) and `host.ui.notify` (`:64`). The notice key `update-notice` is its own; the footer draws every notice without knowing the key (`extensions/footer/ARCHITECTURE.md:11`).

## Findings

| # | What it knows | Where | Owner of that knowledge | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | The shape of the launcher's notice JSON: `status` (`available`, `required`), `message`, `changelog { id, markdown, title }`, and the env name `PINATA_SESSION_NOTICE` | `extensions/update-notice/api/plugin.ts:7-11`, `:13`, `:27` | launcher: `launcher/cli/update-check.ts:22` (`changelog?: { id; markdown; title? }`), `:32`, `:208-215`; env name `launcher/shared/pi-env.ts:31`, `launcher/cli/launch.ts:788`, `:827` | REAL COUPLING in the sense of an unshared contract (kind C, extension and host side). The extension may not import `launcher/`, so the type is restated. The launcher validates and strips the value before it sets it (`extensions/update-notice/ARCHITECTURE.md:7`), and the extension guards `JSON.parse` and a string `status`, so a drift shows nothing and never throws. The env name is generic (named after a capability, not the extension). | A types-only contract in a shared place, or leave as a documented interface | S |
| 2 | The settings file `pi-update-notice.json` and key `changelogSeen`, which the launcher's write-back table also lists, and which `launch.ts` reads to decide whether the changelog may be sent | `extensions/update-notice/core/settings.ts:11`, `:15` | same file; copies at `launcher/shared/write-back-table.ts:107`, `launcher/cli/launch.ts:776`, `launcher/schema/sandbox-config.schema.json:910` | REAL COUPLING (kind C, protocol). If the key is renamed in one place, the sandbox never gets the seen id back to the host and the changelog shows at every launch. The launcher already drops `changelog` when the row is excluded (`extensions/update-notice/ARCHITECTURE.md:10`). The name is not generic: it names the extension. | Same as above | S |
| 3 | The `reason === "startup"` rule and the tui-only rule come from pi's session info | `extensions/update-notice/api/plugin.ts:29`, `:39` | pi, through the adapter | ACCEPTABLE | | |
| 4 | The banner, `setNotice` and `notify` calls | `extensions/update-notice/api/plugin.ts:36`, `:46`, `:64` | `platform/pi-adapter/` | ACCEPTABLE, generic host UI | | |

## Reverse direction

| Who | What | Where | Rating |
|---|---|---|---|
| launcher | Sets the variable, owns the check, lists the seen-id file in the write-back table and the schema. The launcher's docs name the extension. | `launcher/cli/launch.ts:776-788`, `:827`, `launcher/shared/write-back-table.ts:107`, `launcher/CONFIGURATION.md:215`, `:325` | Rows 1 and 2 above. The launcher side is host code, not a platform layer. |
| platform, common, other extensions | `grep -rn -E 'update-notice\|changelogSeen' extensions platform common --include='*.ts' --include='*.md' \| grep -v -E '^extensions/update-notice/\|/tests/'`: none found. The adapter's banner and notice code is generic (`platform/pi-adapter/ui/banner.ts:50`, `platform/pi-adapter/ui/notices.ts`). | | NOT COUPLING |
| root docs | `README.md:67`, `ARCHITECTURE.md:51` list the extension. | | Prose |

## Relations

| Other party | Direction | Data | Shape | Generic or names an extension |
|---|---|---|---|---|
| launcher update check | launcher sends, extension displays | `PINATA_SESSION_NOTICE` JSON: status, message, changelog | CONTRIBUTION (the launcher offers a notice, the extension shows it) | Generic variable name, no extension named |
| launcher write-back | extension writes, launcher copies to the host | `pi-update-notice.json` `changelogSeen` | PROTOCOL (the extension must write it and the launcher must copy it back, or the changelog repeats) | Names the extension, in a launcher table |
| the footer | extension sets a notice, footer draws it | text under key `update-notice` | CONTRIBUTION | Generic |

## With another extension disabled

- Any other extension disabled: no effect, it relies on none.
- Footer disabled: pi still draws the banner. The `required` notice line lives in the adapter's notice widget (`platform/pi-adapter/ui/notices.ts`), which the footer only places (`extensions/footer/ARCHITECTURE.md:11`); I did not check what shows without the footer.
- Update-notice disabled: the variable is set and ignored; no blocks show. The launcher still sets `PINATA_SESSION_NOTICE`, and the changelog is not marked seen. When the extension is enabled again later it shows the block once.
- Run outside pinata: the variable is empty or absent, so it shows nothing (`extensions/update-notice/api/plugin.ts:29`).

## Not checked

- What the footer-less notice looks like (the adapter's notice widget alone).
- A running sandbox where write-back is on.
