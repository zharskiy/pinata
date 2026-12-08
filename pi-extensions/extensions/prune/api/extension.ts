import { isAbsolute, resolve } from "node:path";
import { handoffRoot, NAMESPACE } from "../../../../shared/common/session-prune/index.ts";
import { isProcessAlive } from "../../../../shared/helpers/index.ts";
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

const LAUNCH_ID = /^[\w-]+$/;

export const sandboxOf = (env: NodeJS.ProcessEnv): PruneDeps["sandbox"] =>
  env.PI_PRUNE_SIDE === "sandbox"
    ? {
        sessionDir:
          env.PI_CODING_AGENT_SESSION_DIR && isAbsolute(env.PI_CODING_AGENT_SESSION_DIR)
            ? env.PI_CODING_AGENT_SESSION_DIR
            : undefined,
        launchId:
          env.PI_PRUNE_LAUNCH && LAUNCH_ID.test(env.PI_PRUNE_LAUNCH) ? env.PI_PRUNE_LAUNCH : undefined,
      }
    : undefined;

export default pruneExtension({
  handoffRoot: handoffRoot(),
  isAlive: isProcessAlive,
  sandbox: sandboxOf(process.env),
  process: globalRecord("prune", () => ({ swept: false })),
});
