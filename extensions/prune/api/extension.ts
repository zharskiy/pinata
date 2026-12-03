import { isAbsolute, resolve } from "node:path";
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

const LAUNCH_ID = /^[\w-]+$/;

const usable = (value: string | undefined, valid: (text: string) => boolean) =>
  value && valid(value) ? value : undefined;

export const sandboxOf = (env: NodeJS.ProcessEnv): PruneDeps["sandbox"] =>
  env.PI_PRUNE_SIDE === "sandbox"
    ? {
        sessionDir: usable(env.PI_CODING_AGENT_SESSION_DIR, isAbsolute),
        launchId: usable(env.PI_PRUNE_LAUNCH, (id) => LAUNCH_ID.test(id)),
      }
    : undefined;

export default pruneExtension({
  handoffRoot: handoffRoot(),
  isAlive: pidAlive,
  sandbox: sandboxOf(process.env),
  process: globalRecord("prune", () => ({ swept: false })),
});
