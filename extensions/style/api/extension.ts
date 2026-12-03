import { resolve } from "node:path";
import { createManagedExtension } from "../../../platform/extension-manager/index.ts";
import { NAMESPACE } from "../core/settings.ts";
import { stylePlugin } from "./plugin.ts";

export { SETTINGS_FILE, styleSchema } from "../core/settings.ts";

export default createManagedExtension({
  namespace: NAMESPACE,
  root: resolve(import.meta.dirname, ".."),
  plugins: [stylePlugin],
});
