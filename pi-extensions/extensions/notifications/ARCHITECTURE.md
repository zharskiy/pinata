# notifications architecture

Sends a terminal notification when pi waits for the user: after a finished run, or while a dialog or another extension waits for an answer. `index.ts` re-exports `api/extension.ts`; the timers and rules live in `createNotifier` (`core/notifications.ts`).

## Invariants

- Each finished run notifies at most once, and each open wait at most once. A key press or a new run cancels a pending notification, so the user is never told about a wait they already ended.
- The idle timer waits until no source is busy on `pi:busy`. Subagents holds that channel while any agent is open, so pi is not reported waiting while agents still work. When agents finish while main is idle, the outbox wake starts a run at once and cancels the timer; that run's settle arms it again, so one notification follows the finished work.
- A dialog opening does not clear the idle timer; the idle notification checks at fire time that no wait is open, and a wait closing re-arms the idle timer with the full delay while the settle is still unannounced.
- Open waits are kept per owner (pi's dialog is one owner, each `pi:awaiting-input` source its own), so a dialog opening over a waiting source, or the reverse, closes only its own entry. The dialog notification names the most recently opened wait.
- `auto` sends OSC 9 (OSC 777 on rxvt) and never a bare bell: the idle notification follows ordinary replies too, and a bell each time is noise.
- Active only in pi's interactive terminal mode and when `channel` is not `off`; otherwise no key listener and no timer exist.

## Depends on

- pi's `agent_settled` (`Host.onIdle`) fires once per run, after retries, compaction and queued follow-ups; `agent_end` does not mean idle.
- pi's `ui_prompt_start`/`ui_prompt_end` (`Host.onDialog`) coalesce nested prompts into one outer span. Forms built with `ctx.ui.custom()` come only as kind `custom`, which is ignored because overlays are not questions; an extension whose custom form is a question, such as the questionnaire, publishes `pi:awaiting-input` instead.
- Key presses are observed through `HostUi.onKeyPress` without consuming them.
