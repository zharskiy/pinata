import { resolve } from "node:path";
import { errorMessage } from "../../../../shared/helpers/index.ts";
import { createManagedExtension } from "../../../platform/extension-manager/index.ts";
import { NAMESPACE } from "../core/model/paths.ts";
import { defaultSettings, disabledPlugins, reloadSettings } from "../core/model/settings.ts";
import { plugins } from "./plugins.ts";

export { fallbackStemsRoot, userAgentsDir } from "../core/model/paths.ts";
export { KNOWLEDGE_FILE, SETTINGS_FILE } from "../core/model/settings.ts";

const root = resolve(import.meta.dirname, "..");

export default createManagedExtension({
  namespace: NAMESPACE,
  root,
  plugins,
  settings: {
    defaults: ({ agentDir }) => ({ ...defaultSettings(), disabledPlugins: disabledPlugins(agentDir) }),
    reload: reloadSettings,
  },
  childExclude: [root],
  skillInventory: true,
  disabled: (settings) => settings.disabledPlugins,
  onError: (error, host) => host.ui.notify(`${NAMESPACE}: ${errorMessage(error)}`, "error"),
});
