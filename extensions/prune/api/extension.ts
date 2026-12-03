import { resolve } from "node:path";
import { pinataSandbox } from "../../../common/sandbox-contract/index.ts";
import { handoffRoot, NAMESPACE, pidAlive } from "../../../common/session-prune/index.ts";
import { createManagedExtension } from "../../../platform/extension-manager/index.ts";
import { globalRecord } from "../../../platform/pi-adapter/index.ts";
import { settingsSpec } from "../core/settings.ts";
import { type PruneDeps, prunePlugin } from "./plugin.ts";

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
