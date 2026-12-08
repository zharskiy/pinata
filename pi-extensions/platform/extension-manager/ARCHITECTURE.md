# extension-manager architecture

The plugin runtime every extension boots on. Each extension's `api/extension.ts` default-exports `createManagedExtension` (`managed-extension.ts`), which builds a boot function and hands it to the adapter's `createPiExtension`; `createExtensionManager` (`extension-manager.ts`) orders, enables and disables the plugins.

## Invariants

- Only an extension's `api/` folder, its composition root, imports the manager, and the manager imports only `pi-extensions/platform/pi-adapter/index.ts` and `pi-extensions/platform/shared/index.ts`. Biome's import rules enforce both. The plugin and bus types live in `pi-extensions/platform/shared/plugin/plugin-contract.ts` so an extension's `core/` can name them.
- The pi factory carries its `boot` and resolved options, so the test harnesses in `pi-extensions/test/framework/` run the same boot on fakes or a live runtime without going through pi.
- The settings reload is registered on session start before any plugin enables, so every plugin's own session-start handler sees the new values. It patches one settings object in place, and plugins read `ctx.settings` at use time rather than copying it.
- Settings are read at every session start, never live: pi builds a fresh extension instance for every session, `/reload` included. Boot overrides are applied after each reload, so tests keep their values.
- A settings key whose value is invalid is dropped and reported, and the file's other keys still apply (`parseSettings` in `pi-extensions/platform/shared`); keys the schema does not name are ignored. One typo never resets a user's whole file to the defaults.
- An extension that uses its `pi-<name>` namespace outside `api/extension.ts` (settings file, notices, entry types, message prefixes) exports it once as `NAMESPACE` and passes that constant to `createManagedExtension`, so the name cannot drift between uses.
- `reportSettingsErrors` keeps one de-duplication record per host and label, so the manager's load and a plugin that reports problems of the same extension later never repeat a message.
- A plugin whose required plugin is disabled or missing is skipped with one warning; a plugin in the disabled list is skipped silently; a `requires` cycle throws.
- `disableAll` runs at session shutdown in reverse enable order, one after another, and a failing callback does not stop the rest.
- Errors are rethrown unless the extension passes `onError`; a plugin that throws while enabling fails the boot.
