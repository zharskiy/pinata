# subagents architecture

Background agents the main session starts with `run_agent`, each an in-process pi session with its own context. `index.ts` re-exports `api/extension.ts`, which boots the plugins of `api/plugins.ts` through `pi-extensions/platform/extension-manager`.

## How it fits

1. `runner.startBatch` (`core/run-agent/runner.ts`) checks every item of a `run_agent` call: agent names, the caller's grant, depth, spawn cap, skills and models. Any error starts nothing.
2. The tool returns at once; every batch runs in the background. Each agent waits for a slot, optionally gets a worktree, and is spawned through `AgentRuntime.spawn`.
3. On `settled` an agent either goes idle (it has open batches or undelivered wakes) or closes `done`, `failed`, `stopped` or `handoff`.
4. When every record of the batch is closed and every worktree cleanup is done, `batch:settled` fires and the batch text goes to the caller's outbox (`core/run-agent/outbox.ts`).
5. The outbox wakes the caller once per batch with a hidden `pi-subagents:wake` message: the main session through `Host.sendHiddenMessage`, an agent through `ChildSession.send` with `hidden`.

## Invariants

- Agents are in-process sessions, not subprocesses, and bind no UI, like pi's print mode: dialogs resolve to their denials and `ctx.hasUI` is false. Only the main session is interactive, so an agent that needs a decision reports it in its result.
- An agent caller's `run_agent` result sets `terminate`, so its turn ends in code and it cannot answer before the wake. The main session's does not, because it may still reply to the user.
- `maxConcurrent` slots are shared by the whole tree. An idle agent, or one whose handoff waits for its batches, holds no slot, so a tree of waiting callers cannot deadlock.
- Depth and the spawn cap are one rule: `grantedSubagents` and `canNest` (`core/model/agent-record.ts`) decide both which agent tools a child gets and what `startBatch` refuses, so a child never sees a tool the runner would refuse. The cap counts per handoff-chain root over all its batches; the main session is not capped.
- Skills only narrow down the tree. A caller passes only skills of its own effective set, and `all` is resolved to that set before it is stored on the record and passed to the spawn, never forwarded as `all`. Passing skills needs the agent's tools to include `read`.
- Overrides in `pi-subagents.json` never widen a grant: an invalid or unavailable skill is dropped and an override left with nothing gives no skills, never the agent file's grant.
- `startBatch` reads each definition once and keeps it in the agent's launch slot, so a queued agent and every handoff successor run on the definition of the call even if a reload changed it.
- A result comes from the last text of the final run that carries a `Status:` line near its top, else the run's last text (`pickResult` in `core/run-agent/result.ts`). There is no extra turn to ask for a result, and texts of earlier runs are never used.
- A throw while launching or while handling `settled` closes the agent `failed` (`startLaunch`, `failRun`) and frees its slot, so the caller is always woken instead of waiting on an agent stuck `queued` or `running`.
- Handoff chains are invisible to the caller: one wake, one section with a `Chain:` line, and any id of a chain resolves to its last link for status, messages and stop.
- A valid `partial` handoff while the agent's own batches are open is held, not stopped (`heldHandoff`, `releaseHold`): the successor starts after the last batch settles, with every held batch text in its seed. A hard-limit abort after a saved valid handoff is held the same way, since the limit is what the handoff answers; a user stop is not.
- The first turn after a handoff request is a grace turn that the hard limit does not abort, so a single huge tool result that crossed the hard line at once still leaves the agent a turn to hand off.
- When an agent at its limit called no `handoff` tool but its whole final reply validates as a handoff, the runner writes that reply as the handoff document. The prompt does not mention this fallback.
- Each agent's `handoff` tool shadows a main-session tool of the same name, such as session-limits' `handoff`: tool names are merged as a set and the custom spec is what the child binds, so read-only agents need no general write tool.
- Restored manifests can contain cycles, since they may be damaged or hand-edited. Every chain walk (`chainTerminal`, `chainLinks`) carries a visited set, and `registry.restore` runs `repairLinks` (`core/model/manifest.ts`) so links agree at both ends. A damaged manifest then yields a shorter chain instead of a stack overflow; the runner links only fresh ids.
- The background-work count (`core/run-agent/background-work.ts`) keeps a main-session batch from `batch:started` until the first assistant reply starts after its wake. The transcript places its answer rule by this count, so it must never reach 0 between an agent closing and the model being woken.
- While session-limits reports a main-session handoff as pending, wakes are held and published on `pi:held-results` for the new session's seed. They go out as one wake if the handoff is cancelled or fails.
- `pi:busy` means agents are open; `pi:background-work` means results the main session has not answered yet. A settled batch awaiting its answer is the second but not the first.
- `knowledgeTool` and `disabledPlugins` are read from the user settings file only; a trusted project's value is ignored and reported (`core/model/settings.ts`). A `knowledgeTool` name is capped at 40 characters since pi shortens longer MCP tool names.
- Custom message and entry types are built from `NAMESPACE` (`core/model/paths.ts`) and stored in session files, where the agent view reads the `pi-subagents:prompt-record` entry back. Keep the names stable so saved sessions still render.
- Worktree cleanup never uses `--force` and deletes the branch only if it still points at the base sha, so an agent's commits and uncommitted work survive. A batch settles only after every member's cleanup, so results show the final outcome; a member stopped while its checkout is still being created has that checkout removed after the batch settles.
- A lead is any agent whose `subagents` grant is not none; overrides cannot change the role because they carry no `subagents`.
- A child's skills come from the main project's inventory as resolved files, and the child's own cwd is never scanned, so a `worktree: true` agent keeps uncommitted project skills.
- `general` may start only chores: a lead it started would run at the depth cap and could start no helpers of its own.
- `agent_skills_proposal` takes arrays rather than maps so strict tool schemas accept it.
- Letter hotkeys match `KeyPress.shortcut`, not `char`, so they work in Cyrillic layouts.
- `api/`, `core/` and `ui/` keep basenames unique within the extension; no test checks this. The layer import rules and that evals import only `tests/support/` are enforced by `biome.json`.

## Depends on

- Run folders and the manifest shape come from `pi-extensions/platform/shared/`, whose `runRules` is how prune reads a manifest: it keeps a run whose worktree cleanup is not `removed`. The folder for runs without a session file is subagents' own, and `agent-registry` announces it at load as a run root for prune to sweep; `tests/model/run-layout.test.ts` checks that the manifests the registry writes read back as intended.
- pi builds a fresh extension instance per session, so the registry is empty at each start and `agent-registry` restores it from the `manifest.json` files of the session's agents dir and, one hop, its parent's. An open state left by a crash reads as `failed (interrupted)`. A restored record's handoff path is built from the session that owns it, the parent's header id for the parent's agents, so its handoff document is found after a handoff, `/fork` or resume.
- A child's queue, run texts, steering and the `terminate` behaviour are the adapter's; see [pi-adapter architecture](../../platform/pi-adapter/ARCHITECTURE.md).
- Agents never compact, so the agent view reads each link's session file linearly instead of along a branch.
- Every in-process agent shares pi's process-wide codemode worker cap; each settings load reserves `maxConcurrent` workers through `runtime.reserveCodemodeWorkers` and reports a shortfall.
- Tool results are written without a registry event, so the agent view also re-reads session files on the ticker.
- pi clears statuses at each session start, so the `hint:subagents` status, otherwise written only when its value changes, is forced then.
- The panel's `belowEditor` widget is set when its first row appears, never during session start, so it lands under the footer block that is set at session start.
- Overlay lines skip pi's step that strips OSC 133 prompt marks, so the agent view strips them itself or the terminal keeps drawing marks.
- With MCP switched off in pi, agents and the main session still get the `knowledgeTool` text; nothing can see whether pi's MCP is loaded.

## Non-obvious files

- `core/model/agent-values.ts`: `checkModel` and `checkGrant`, the one value rule shared by agent files and settings overrides.
- `core/model/agent-override.ts`: `editableFields`, the one statement that a chore's skills are not editable.
- `core/model/handoff.ts`: builds the agents' handoff instruction from the shared template in `pi-extensions/platform/shared/handoff/`.
- `prompts/delegating.md`: the delegation guide shared by the main session and every lead, appended to the `run_agent` description.
- `prompts/main-session.md`: its `# After a change` section holds the one review round; no code counts reviews.
