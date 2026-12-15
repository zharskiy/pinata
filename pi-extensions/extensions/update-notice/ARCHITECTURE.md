# update-notice architecture

Shows the answer of the company's update check, which pinata sets as `PINATA_SESSION_NOTICE` and the user config's `env.set` maps to `PI_UPDATE_NOTICE_JSON`; its shape and statuses are pinata's `update.check` contract. The seen-id file and key are its own; pinata knows neither.

`index.ts` re-exports `api/extension.ts`; everything happens in one session-start handler in `api/plugin.ts`, and the seen changelog id lives in `core/settings.ts`. The adapter draws the blocks.

## Invariants

- The launcher (`launcher/cli/core/update-check.ts`) validates the check's output, drops unknown fields and strips control characters before setting the variable, so the extension trusts its shape: it only guards `JSON.parse` and a string `status`, and an empty, absent or malformed value shows nothing and never throws.
- The required line is set at every session start, because the adapter releases notices at every session shutdown, which `/new`, `/resume`, `/fork` and `/reload` include. The blocks show only when `SessionInfo.reason` is `startup`, once per pi process.
- A failed save of the seen id warns and the block still shows; it shows again at the next launch rather than never.
- In pinata's sandbox the seen id reaches the host only if the user config's `writeBack.add` lists `pi-update-notice.json` `changelogSeen`, as the rollout example's `examples/company/config.fragment.json` does (`test/write-back.test.ts` pins it). With write-back off the launcher drops `changelog`; with write-back on but the row missing, the changelog shows at every launch.

## Depends on

- The banner is an adapter custom entry tagged with a process-local nonce (`pi-extensions/platform/pi-adapter/ui/banner.ts`). A later process draws nothing for it, so `pi -r` shows no block; a chat rebuild in the same process (`/tree`, `/reload`, compaction) draws it again on purpose.
- Custom entries never enter the model's context.
- The adapter boots no extension in subagent sessions, and the handler returns outside `tui` mode, so print, json and rpc runs show nothing.
