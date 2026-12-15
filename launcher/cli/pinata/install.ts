import { join } from "node:path";
import { readJsonObject } from "../../shared/index.ts";
import { applyWithoutAsking, initCommand } from "../commands/init.ts";
import { type CliDeps, isTerminal, pathsOf } from "../core/deps.ts";
import { requireJobPi } from "../core/host-pi.ts";
import { installKindOf } from "../core/install-kind.ts";
import { type Steps, stepsOf, tilde } from "../core/steps.ts";
import { isSet } from "../prompt/index.ts";
import { stepsFrontEnd } from "../setup/apply.ts";
import { setGitBlock } from "./git-block.ts";
import { preflight, refuseBusy } from "./host.ts";
import { setPathBlock } from "./path-block.ts";
import {
  inspectPinataLink,
  inspectShim,
  installPinataLink,
  installShim,
  piLauncherOf,
  removePinataLink,
} from "./shim.ts";

const shouldAsk = (deps: CliDeps, configured: boolean) =>
  isTerminal(deps.terminal.stdin) && !isSet(deps.env.CI) && !configured && !isSet(deps.env.PINATA_ROOT);

const setup = async (deps: CliDeps, steps: Steps) => {
  const configured = (await readJsonObject(pathsOf(deps).userConfigFile))?.workspaceRoot !== undefined;

  if (configured && (await deps.backend().vm.inspect()).state !== "absent") {
    return { code: 0, asked: false };
  }

  if (shouldAsk(deps, configured)) {
    return { code: await initCommand(deps), asked: true };
  }

  return {
    code: await applyWithoutAsking(deps, (facts, timers) => stepsFrontEnd(steps, facts, timers)),
    asked: false,
  };
};

const linkPinata = (deps: CliDeps, steps: Steps, packageDir: string, checkout: boolean) =>
  checkout
    ? installPinataLink(deps, steps, join(packageDir, "launcher", "bin", "pinata-dev.js"))
    : removePinataLink(deps, steps);

const close = (deps: CliDeps, steps: Steps, asked: boolean) => {
  if (!steps.changed() && !asked) {
    return steps.close("Pinata is already installed. Nothing changed.");
  }

  steps.close("Pinata is installed.", [
    ["Start", "open a new terminal, then cd <your repo> && pi"],
    ["Settings", tilde(deps, pathsOf(deps).userConfigFile)],
    ["Check", "pinata doctor"],
  ]);
};

export const install = async (deps: CliDeps, packageDir: string) => {
  await requireJobPi(deps, "install", packageDir);

  const checkout = (await installKindOf(deps, packageDir)) === "checkout";
  const steps = stepsOf(deps);

  await preflight(deps, steps);

  await refuseBusy(deps);

  const shim = await inspectShim(deps);

  if (checkout) {
    await inspectPinataLink(deps);
  }

  await installShim(deps, steps, shim, await piLauncherOf(packageDir));

  await linkPinata(deps, steps, packageDir, checkout);

  await setPathBlock(deps, steps, true);

  await setGitBlock(deps, steps, packageDir, true);

  const { code, asked } = await setup(deps, steps);

  if (code === 0) {
    close(deps, steps, asked);
  }

  return code;
};
