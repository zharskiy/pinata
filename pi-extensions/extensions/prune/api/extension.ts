import { isAbsolute, resolve } from "node:path";
import { handoffRoot, NAMESPACE } from "../../../../shared/common/session-prune/index.ts";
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

export const sessionDirOf = (env: NodeJS.ProcessEnv) => {
  const dir = env.PI_CODING_AGENT_SESSION_DIR;

  return dir && isAbsolute(dir) ? dir : undefined;
};

export default pruneExtension({
  handoffRoot: handoffRoot(),
  sessionDir: sessionDirOf(process.env),
  print: (line) => {
    process.stderr.write(`${line}\n`);
  },
  process: globalRecord("prune", () => ({ warned: false })),
});
