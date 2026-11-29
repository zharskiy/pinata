import { join } from "node:path";
import { loadEffectiveConfig } from "../../config/index.ts";
import { LauncherError } from "../../shared/index.ts";
import type { CliDeps } from "../deps.ts";
import { refuseSandboxWritable, requireJobPi } from "../host-pi.ts";
import { runQuietly, stepsOf } from "../steps.ts";
import { isCheckout, PACKAGE, preflight, refuseBusy, refuseRoot } from "./host.ts";

export const update = async (deps: CliDeps, packageDir: string) => {
  if (await isCheckout(deps, packageDir)) {
    throw new LauncherError("this is a checkout: git pull, then pinata install");
  }

  const effective = await loadEffectiveConfig({ env: deps.env, home: deps.home });
  const argv = effective.config.update.command;

  if (argv !== undefined) {
    refuseRoot();

    await refuseBusy(deps);

    await refuseSandboxWritable(deps, effective.config, "update.command", argv);

    return deps.runner.spawnInteractive(argv[0] ?? "", argv.slice(1), { cwd: deps.home });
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
    [join(packageDir, "launcher", "bin", "pinata.js"), "install", "--yes", "--no-mcp-import"],
    { cwd: deps.cwd },
  );
};
