# spending architecture

Adds the main session's cost and what other extensions report spending on its behalf into one total, kept across resume, fork and handoff.

## How it fits

- Other sources report on `pi:usage { source, id, usage, model }`. Subagents forwards each agent's own usage at any depth with `source: "agents"`.
- The session file is the only store. A changed report is written as a pi usage entry of kind `pi-spending:<source>` on the report's model, carrying the increase since the figure last written for that `(source, id)` in this process. Pi's `/session` stats and footer sum all usage entries, so they include it.

## Invariants

- Totals never go down. The ledger keeps the latest report per `(source, id)` and accepts a new one only when neither cost nor tokens fall and one rises, so reporters need no dedup of their own. A plain per-field increase can be negative in one field; the entries still add up to the latest report.
- Changes are written at once when the session is idle, since agents mostly run then and a crash loses little; otherwise at the next idle and at shutdown. An increase gathered while busy goes to the latest report's model. A write that throws or is not done stays pending for the next persist; after one that is not done the others are still tried, after one that throws they wait.
- The ledger starts empty in each process: agents end at session shutdown, so no id reports again after a resume.
- A session created from another, by `/fork`, `/clone` or a handoff switch, inherits once: it writes offsets per label, the parent's total including the parent's offsets, minus what pi copied into the new file. Pi copies a fork's path, usage and offset entries included, and nothing on a handoff; the last offset entry wins, so a copied one is never counted.
- Only the first `session_start` of an instance inherits. Pi's rpc mode rebinds extensions twice for fork, clone and new-with-parent, and a second inheritance would count the parent twice.
- A resumed or reloaded session with a parent header inherits nothing again. A plain `/new` starts at zero, while a handoff keeps the totals, since it continues the same work in a new session. Without a session file there is no parent, so a handoff starts at zero.
- A parent that cannot be read falls back to this session's own entries, with a warning.
- Main tokens carry over through `pi-spending:main-tokens-offset`. A parent forked before that entry existed has none, so tokens undercount its ancestors while cost stays right.
- Sessions written before pi usage entries hold `pi-spending:usage` ledger entries; `core/legacy-ledger.ts` is to be deleted after 2027-01-05; from the release that deletes it, such sessions, forks and handoffs an older pinata made included, lose their old agents figure, and a fork made from one later loses the part pi copied. Pi's own figures never include that old spend.

## Depends on

- Pi constructs every extension and runs its subscriptions before `session_start`, so every listener hears the first totals whatever the load order; there is no request channel.
- Compaction and `/tree` only append to the same session file, so summing all entries covers them.
- The `(sub)` mark follows pi's own footer check: OAuth for the main model with the provider's sign-in marked as a subscription.
