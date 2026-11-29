import { resolve } from "node:path";
import { createManagedExtension } from "../../../platform/extension-manager/index.ts";
import { globalRecord } from "../../../platform/pi-adapter/index.ts";
import { handoffRoot, pinataSandbox } from "../../../platform/shared/index.ts";
import { pidAlive } from "../core/live-markers.ts";
import { NAMESPACE, settingsSpec } from "../core/settings.ts";
import { type PruneDeps, prunePlugin } from "./plugin.ts";

export { SANDBOX_MARKERS } from "../core/folder-markers.ts";

export const pruneExtension = (deps: PruneDeps) =>
  createManagedExtension({
    namespace: NAMESPACE,
    root: resolve(import.meta.dirname, ".."),
    plugins: [prunePlugin(deps)],
    settings: settingsSpec,
  });

export default pruneExtension({
  handoffRoot: handoffRoot(),
  isAlive: pidAlive,
  sandbox: pinataSandbox(),
  process: globalRecord("prune", () => ({ swept: false })),
});
