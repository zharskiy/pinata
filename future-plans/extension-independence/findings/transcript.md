# Findings: transcript

> Checked 2026-12-02 at `823a71c1`. Read from code only; no pi was started.

Verdict: transcript imports and names no other extension and reads no other extension's files. Its one cross-extension relation is a subscription to the generic `pi:background-work` channel, which today only subagents publishes. With that publisher off it works, and the only loss is the wait for background results. Its docs name subagents.

## Imports

`grep -rn 'from "' extensions/transcript --include='*.ts' | grep -v /tests/ | grep -v '"node:'` shows imports only from `platform/pi-adapter/index.ts`, `platform/shared/index.ts`, `platform/ui-kit/index.ts`, `platform/extension-manager/index.ts` and its own files. No import from `extensions/*`. Tests: `grep -rn 'extensions/' extensions/transcript/tests | grep -v extensions/transcript`: none found.

## Strings, disk and runtime greps

- Other extensions' names and hint words (method step 3, with `transcript` and `background` added): in code, only `extensions/transcript/api/plugin.ts:3`, `:82` (`BACKGROUND_WORK_CHANNEL`, `parseBackgroundWork`). In docs: `extensions/transcript/README.md:39` ("Background work such as subagents"), `extensions/transcript/ARCHITECTURE.md:8` (channel and "background agents"), `:13`, `:49` (the subagents agent pane), `:29` (MCP tool labels). The doc mentions are prose.
- Tool names: the table in `extensions/transcript/ui/tools.ts:164-194` lists `read`, `edit`, `write`, `bash`, `powershell`, `grep`, `find`, `ls`, `codemode`: pi's built-in tools and codemode, which `extensions/transcript/ARCHITECTURE.md:29` says the adapter marks as `builtin`. Any other tool gets `genericLook` (`extensions/transcript/ui/tools.ts:197`). No tool of another extension (`questionnaire`, subagents' tools, MCP) is named; `grep -rn -i -E 'questionnaire|run_agent|subagent|mcp' extensions/transcript --include='*.ts' | grep -v /tests/`: none found.
- On-disk (step 4): `grep -n -E 'join\(|readdir|readFile|writeFile|process\.env|\.pi' -r extensions/transcript --include='*.ts' | grep -v /tests/` finds only string `.join` calls and `homedir()` (`extensions/transcript/api/plugin.ts:1`, `:15`), used to shorten paths on rows. It reads no session file, no run folder and no manifest, and writes no file itself. The subagents run folder and session files are never touched.
- Custom entry: it appends `pi-transcript:answer` with `{ ms }` (`extensions/transcript/api/plugin.ts:13`, `:29`) and registers the renderer for it (`:34`). `grep -rn -E 'transcript:answer|pi-transcript' platform common launcher extensions | grep -v -E '^extensions/transcript/|/tests/'`: none found. Nobody else reads the entry.
- Bus (step 6): one `host.subscribe(BACKGROUND_WORK_CHANNEL, ...)` at `extensions/transcript/api/plugin.ts:82-94`, parsed by `parseBackgroundWork` (`platform/shared/channels/host-channels.ts:80`). No publish, no `services.require`, no `has`. It does not use `pi:busy` or `pi:awaiting-input`.

## Findings

| # | What it knows | Where | Owner of that knowledge | Rating | Proposed decoupling | Size |
|---|---|---|---|---|---|---|
| 1 | The channel `pi:background-work` and its payload `{ source, count }`: it keeps the last count per source and treats the turn as settled only when every count is 0 | `extensions/transcript/api/plugin.ts:16`, `:21`, `:82-94` | `platform/shared/channels/host-channels.ts:8`, `:22`, `:80`; semantics in `platform/shared/ARCHITECTURE.md:22`; sole publisher `extensions/subagents/api/plugins/run-agent.ts:49-51` | ACCEPTABLE. Named after a capability, no extension named; the `source` is data it never inspects. Whether a one-publisher channel belongs in `platform/shared` is README section 8, question 1. | none for transcript | none |
| 2 | A count that never returns to 0 keeps `waiting()` true, so the `worked` rule is not placed for that turn. The extension trusts every source to drop its count (`extensions/subagents/ARCHITECTURE.md:30` states the rule from the publisher's side). `pending` is not cleared at session start (`extensions/transcript/api/plugin.ts:36-46`). | `extensions/transcript/api/plugin.ts:21`, `:64`, `:77`, `:89` | the publisher | RISK, low. It fails soft: only the rule is missing. I did not check whether a subagents shutdown can leave a stage open (`extensions/subagents/core/run-agent/background-work.ts`, `extensions/subagents/core/run-agent/runner.ts:1118`). | An idle or session-start reset of `pending` in transcript | S |
| 3 | A restyled pi-shipped tool keeps its look only if its extension loads before transcript, because the resolver chain wraps ours | `extensions/transcript/ARCHITECTURE.md:20`, `platform/pi-adapter/tools/tool-rows.ts:244` | pi (`registerToolRenderer` order) | RISK, load-order assumption between transcript and any extension that restyles a built-in tool. `grep -rn 'registerToolRenderer' extensions` finds no such extension today. | none now | |
| 4 | Pi's tool names, the codemode `details.calls` record `{ name, args, status, durationMs, cost, error }`, the `Script completed` header and pi's `SKILL.md` rule | `extensions/transcript/ui/codemode.ts:16`, `:31-37`, `extensions/transcript/ui/tools.ts:164-194` | pi and pi's codemode; the skill rule follows `platform/pi-adapter/tools/skill-reads.ts` | ACCEPTABLE, pi's formats (README section 2) | | |
| 5 | The `app.thinking.toggle` binding and the hidden-thinking label | `extensions/transcript/api/plugin.ts:9`, `:43-45` | pi | ACCEPTABLE | | |

## Reverse direction

| Who | What | Where | Rating |
|---|---|---|---|
| subagents | Publishes the count the transcript reads, and its doc says "The transcript places its answer rule by this count, so it must never reach 0 between an agent closing and the model being woken." That is a requirement from one extension on another's behaviour, stated in prose. | `extensions/subagents/api/plugins/run-agent.ts:49-51`, `extensions/subagents/ARCHITECTURE.md:30` | The code is generic. The doc names transcript (README section 7, rule 7). Whether the "never 0 early" rule is a PROTOCOL the channel's own doc should carry: `platform/shared/ARCHITECTURE.md:22` already states it generically. |
| platform | `platform/pi-adapter/tools/tool-rows.ts` decides which tools get rows and which keep their own renderer; it names no extension (`:21`, `:32` are the MCP prefix and built-in test). `grep -rn -i 'transcript' platform --include='*.ts' \| grep -v /tests/` finds only the adapter's own transcript pane (`platform/pi-adapter/ui/create-ui.ts:11`, `platform/pi-adapter/tools/previous-session.ts:9`, `platform/pi-adapter/runtime/session-file.ts`), which is pi's session view, not this extension. `registerToolRows` and `registerEntryRenderer` are generic host calls (`platform/pi-adapter/types/host-capabilities.ts:55-56`). | | NOT COUPLING |
| launcher, common | `grep -rn -i 'pi-transcript' launcher common`: none found. | | NOT COUPLING |
| subagents agent pane | Child sessions bind in print mode, so the entry is not written there and the pane shows no rule (`extensions/transcript/ARCHITECTURE.md:15`, `:49`). This is a limitation, not a read of the extension. | | NOT COUPLING |

## Relations

| Other party | Direction | Data | Shape | Generic or names an extension |
|---|---|---|---|---|
| Any publisher of `pi:background-work` (today subagents) | publisher to transcript | `{ source, count }` | PROTOCOL: transcript must see the count, and the publisher must keep it above 0 until its results are answered, or the rule lands early or never. | Generic, named after a capability |
| pi tool renderers | transcript registers rows | rows for built-in tools and a generic look for the rest | CONTRIBUTION (other extensions' tools keep their own renderer or get the generic look) | Generic |

## With another extension disabled

- Subagents disabled: no `pi:background-work` message. `pending` stays empty, `waiting()` is false, and the rule is placed at the last assistant end or at idle as usual (`extensions/transcript/api/plugin.ts:64`, `:77`). Nothing breaks.
- Any other extension disabled: no effect.
- Transcript disabled: subagents still publishes the count with no listener. Tool calls render through pi's own rows or, for tools with their own renderer, as before. No `worked` rule. Nothing else reads the entry.

## Not checked

- Whether a subagents shutdown or `/new` can leave a count above 0 (row 2).
- Row rendering in a running pi.
