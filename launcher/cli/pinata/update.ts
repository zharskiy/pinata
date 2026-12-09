import { join } from "node:path";
import { isPlainObject } from "../../../shared/helpers/index.ts";
import { loadEffectiveConfig } from "../../config/index.ts";
import { LauncherError, readJsonObject } from "../../shared/index.ts";
import { YES_FLAG } from "../commands/init.ts";
import { type CliDeps, pathsOf } from "../core/deps.ts";
import { refuseSandboxWritable, requireJobPi } from "../core/host-pi.ts";
import { runQuietly, stepsOf } from "../core/steps.ts";
import { isCheckout, PACKAGE, preflight, refuseBusy, refuseRoot } from "./host.ts";
import { NO_MCP_IMPORT_FLAG, NO_MCP_IMPORT_VARIABLE } from "./install.ts";

export const update = async (deps: CliDeps, packageDir: string) => {
  if (await isCheckout(deps, packageDir)) {
    throw new LauncherError("this is a checkout: git pull, then pinata install");
  }

  const raw = (await readJsonObject(pathsOf(deps).userConfigFile))?.update;
  const config =
    isPlainObject(raw) && raw.command !== undefined
      ? (await loadEffectiveConfig({ env: deps.env, home: deps.home })).config
      : undefined;
  const argv = config?.update.command;

  if (config !== undefined && argv !== undefined) {
    refuseRoot();

    await refuseBusy(deps);

    await refuseSandboxWritable(deps, config, "update.command", argv);

    return deps.runner.spawnInteractive(argv[0] ?? "", argv.slice(1), {
      cwd: deps.home,
      env: { [NO_MCP_IMPORT_VARIABLE]: "1" },
    });
  }

  await requireJobPi(deps, "update");

  const steps = stepsOf(deps);

  await preflight(deps, steps);

  await refuseBusy(deps);

  await steps.task(
    { pending: "Updating pinata", done: "Updated pinata", failed: "Could not update pinata" },
    () => runQuietly(deps, ["npm", "install", "-g", "--legacy-peer-deps", `${PACKAGE}@latest`]),
  );

  return deps.runner.spawnInteractive(
    process.execPath,
    [join(packageDir, "launcher", "bin", "pinata.js"), "install", YES_FLAG, NO_MCP_IMPORT_FLAG],
    { cwd: deps.cwd },
  );
};
