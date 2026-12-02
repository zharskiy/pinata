# spending architecture

Adds the main session's cost and what other extensions report spending on its behalf into one total, kept across resume, fork and handoff. Entry: `api/plugin.ts`; the offsets and lineage are in `core/spending.ts`, the per-report ledger in `core/ledger.ts`.

## How it fits

- Main cost is `sumUsage` over every entry of every branch of the session file, as priced by pi, plus the last `pi-spending:main-offset` entry.
- Other sources report on `pi:usage { source, id, usage }`. Subagents forwards each agent's own usage at any depth with `source: "agents"`.
- Each refresh publishes `pi:session-cost`, the total and its labelled parts (none until a source spent something), and sets the `mirror:spending` status for pi's default footer.

## Invariants

- Totals never go down. The ledger keeps the latest report per `(source, id)` and accepts a new one only when neither cost nor tokens fall and one rises, so reporters need no dedup of their own.
- Changed reports are persisted as `pi-spending:usage` entries at once when the session is idle, since agents mostly run then and a crash loses little; otherwise at the next idle and at shutdown.
- A session created from another, by `/fork`, `/clone` or a handoff switch, inherits once: it writes main cost and token offsets, a continuation marker and the parent's reports under ids prefixed with the parent file name, so new agent ids cannot collide. Restore ignores reports before the last marker, so chains of forks and handoffs keep their totals.
- Only the first `session_start` of an instance inherits. Pi's rpc mode rebinds extensions twice for fork, clone and new-with-parent, and a second inheritance would append a second marker after the absorbed reports, which a later resume would drop.
- A resumed or reloaded session with a parent header inherits nothing again. A plain `/new` starts at zero, while a handoff keeps the totals, since it continues the same work in a new session. Without a session file there is no parent, so a handoff starts at zero.
- A parent that cannot be read falls back to this session's own entries, with a warning.
- Main tokens carry over through `pi-spending:main-tokens-offset`. A parent forked before that entry existed has none, so tokens undercount its ancestors while cost stays right.

## Depends on

- Pi constructs every extension and runs its subscriptions before `session_start`, so every listener hears the first totals whatever the load order; there is no request channel.
- Compaction and `/tree` only append to the same session file, so `sumUsage` over all entries covers them.
- The `(sub)` mark follows pi's own footer check: OAuth for the main model with the provider's sign-in marked as a subscription.
