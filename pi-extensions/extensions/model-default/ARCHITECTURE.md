# model-default architecture

Saves every model and thinking level the user picks in the main session as pi's default. Entry: `api/plugin.ts`. The write is the adapter's (`pi-extensions/platform/pi-adapter/runtime/default-model.ts`), through pi's own `SettingsManager`.

## Invariants

- A model switch never changes the saved thinking level. Pi resets the level on a switch from its in-memory settings, which never see this extension's writes, so the plugin re-applies `chosen` and records a clamped result as `landed`, which is never saved.
- The re-apply's own thinking event may arrive synchronously before `landed` is known, so every thinking event during the re-apply is skipped.
- Before the user chooses a level in the session, nothing is re-applied and a switch keeps pi's level unsaved.
- Starting, resuming or handing off a session saves nothing: pi emits no select event at startup or resume, and the adapter drops the model and level a handoff restores.
- No loop: pi emits nothing for a settings file write.
- Only the main session drives it: no extension boots inside a subagent session and children get their model at creation, so a subagent's model or level never reaches the default.

## Depends on

- Pi emits `model_select` only when the model actually changes. A `setModel` to the current model still resets the level but emits nothing, so that reset reaches the plugin as a choice and is saved; this is a known limit, since pi does not expose its settings manager to fix the in-memory settings.
- Changing a per-model thinking level in pi's settings calls `setThinkingLevel`, which is saved as the global default. Known limit.
- `SettingsManager` re-reads `settings.json` under its lock and writes only changed fields, so other keys and the running pi's later saves survive.
- Pi's in-memory settings, and the selector's `default` mark, see a saved default only from the next session.
