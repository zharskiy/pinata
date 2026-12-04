# spending architecture

Adds the main session's cost and what other extensions report spending on its behalf into one total, kept across resume, fork and handoff. Entry: `api/plugin.ts`; the offsets and lineage are in `core/spending.ts`, the per-report ledger in `core/ledger.ts`.

## How it fits

- Main cost is `sumUsage` over every entry of every branch of the session file, as priced by pi, plus the last `pi-spending:main-offset` entry. `sumUsage` skips the usage this extension mirrors into pi, since the ledger already counts it.
- Other sources report on `pi:usage { source, id, usage }`. Subagents forwards each agent's own usage at any depth with `source: "agents"`.
- Each refresh publishes `pi:session-cost`, the total and its labelled parts (none until a source spent something), and sets the `mirror:spending` status for pi's default footer.

## Invariants

- Totals never go down. The ledger keeps the latest report per `(source, id)` and accepts a new one only when neither cost nor tokens fall and one rises, so reporters need no dedup of their own.
- Changed reports are persisted as `pi-spending:usage` entries at once when the session is idle, since agents mostly run then and a crash loses little; otherwise at the next idle and at shutdown.
- A session created from another, by `/fork`, `/clone` or a handoff switch, inherits once: it writes main cost and token offsets, a continuation marker and the parent's reports under ids prefixed with the parent file name, so new agent ids cannot collide. Restore ignores reports before the last marker, so chains of forks and handoffs keep their totals.
- Only the first `session_start` of an instance inherits. Pi's rpc mode rebinds extensions twice for fork, clone and new-with-parent, and a second inheritance would append a second marker after the absorbed reports, which a later resume would drop.
- A resumed or reloaded session with a parent header inherits nothing again. A plain `/new` starts at zero, while a handoff keeps the totals, since it continues the same work in a new session. Without a session file there is no parent, so a handoff starts at zero.
- A parent that cannot be read falls back to this session's own entries, with a warning.
- The ledger is the only source of the figures pinata shows. Persisting a changed report also mirrors it into pi with `mirrorUsage`, so pi's `/session` stats and its footer include agent spend. The mirror carries only the increase over that `(source, id)`'s last persisted report, written right after the ledger entry: a crash between the two loses that increase from pi's figure, never adds it twice, and ours stays right.
- An increase gathered while the main session is busy goes to the latest report's model, so pi's per-model split can be off while its totals are right.
- Restored and inherited reports are never mirrored, and a session from before the mirror is not back-filled, so pi's figures cover spend reported since then. Pi copies a fork's path, mirrored usage included, but does no lineage, so its figures can differ from ours after a fork, a handoff or for old sessions.
- Main tokens carry over through `pi-spending:main-tokens-offset`. A parent forked before that entry existed has none, so tokens undercount its ancestors while cost stays right.

## Depends on

- Pi constructs every extension and runs its subscriptions before `session_start`, so every listener hears the first totals whatever the load order; there is no request channel.
- Compaction and `/tree` only append to the same session file, so `sumUsage` over all entries covers them.
- The `(sub)` mark follows pi's own footer check: OAuth for the main model with the provider's sign-in marked as a subscription.
