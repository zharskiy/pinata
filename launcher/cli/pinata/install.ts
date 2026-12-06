import { join } from "node:path";
import { readJsonObject } from "../../shared/index.ts";
import { acceptAll, initCommand, inTerminal, terminalOf } from "../commands/init.ts";
import { type CliDeps, hostAgentDirOf, isTerminal, pathsOf } from "../core/deps.ts";
import { requireJobPi } from "../core/host-pi.ts";
import { raiseMaxFiles } from "../core/open-files.ts";
import { type Steps, stepsOf, tilde } from "../core/steps.ts";
import { launcherVersion } from "../core/versions.ts";
import { BACK, Cancelled, isSet, promptsFor, type Ui } from "../prompt/index.ts";
import { stepsFrontEnd } from "../setup/apply.ts";
import { setGitBlock } from "./git-block.ts";
import { hostPiQuietly, isCheckout, PACKAGE, piSources, preflight, refuseBusy } from "./host.ts";
import { importMcpServers, type PickSources } from "./import-mcp.ts";
import { setPathBlock } from "./path-block.ts";
import {
  inspectPinataLink,
  inspectShim,
  installPinataLink,
  installShim,
  piLauncherOf,
  removePinataLink,
} from "./shim.ts";

export const NO_MCP_IMPORT_FLAG = "--no-mcp-import";

export const NO_MCP_IMPORT_VARIABLE = "PINATA_NO_MCP_IMPORT";

export interface InstallFlags {
  yes: boolean;
  noMcpImport: boolean;
}

const EXTENSIONS = {
  pending: "Registering pinata's extensions with pi",
  done: "Registered pinata's extensions with pi",
  failed: "Could not register pinata's extensions with pi",
};

const ensureExtensions = async (deps: CliDeps, steps: Steps, own: string) => {
  if ((await piSources(deps)).includes(own)) {
    return;
  }

  await steps.task(EXTENSIONS, () => hostPiQuietly(deps, ["install", own]));
};

const NOTHING = "";

const SOURCES_TITLE = "Import MCP servers into pi from";

const SOURCES_CANCELLED = "Cancelled. No MCP servers were imported; run pinata install again to finish.";

const CANCELLED_CODE = 130;

const canAsk = (deps: CliDeps, flags: InstallFlags) =>
  isTerminal(deps.terminal.stdin) && !flags.yes && !isSet(deps.env.CI);

const sourcesSpec = (deps: CliDeps, names: string[]) => ({
  title: SOURCES_TITLE,
  detail: [
    `Their user-scope servers are copied into ${tilde(deps, join(hostAgentDirOf(deps), "mcp.json"))}.`,
  ],
  choices: [...names.map((name) => ({ value: name, label: name })), { value: NOTHING, label: "Nothing" }],
  initial: names,
  alone: NOTHING,
  escape: "cancel",
  collapsed: (values: string[]) => ({
    title: SOURCES_TITLE,
    text: values.filter((value) => value !== NOTHING).join(", ") || "Nothing",
  }),
});

const askSources = async (deps: CliDeps, ui: Ui, names: string[]) => {
  const prompts = promptsFor(ui);

  try {
    const reply = await prompts.checklist(sourcesSpec(deps, names));

    if (reply !== BACK) {
      return reply.filter((value) => value !== NOTHING);
    }
  } catch (error) {
    if (!(error instanceof Cancelled)) {
      throw error;
    }
  }

  prompts.note([SOURCES_CANCELLED], "end");

  return CANCELLED_CODE;
};

const sourcePicker =
  (deps: CliDeps, flags: InstallFlags): PickSources =>
  async (names) => {
    const ui = canAsk(deps, flags) ? terminalOf(deps) : undefined;

    return ui === undefined ? names : inTerminal(deps, ui, () => askSources(deps, ui, names));
  };

const setup = async (deps: CliDeps, steps: Steps, flags: InstallFlags) => {
  const configured = (await readJsonObject(pathsOf(deps).userConfigFile))?.workspaceRoot !== undefined;

  if (configured && (await deps.backend().vm.inspect()).state !== "absent") {
    return { code: 0, asked: false };
  }

  if (canAsk(deps, flags) && !configured) {
    return { code: await initCommand(deps, []), asked: true };
  }

  return {
    code: await acceptAll(deps, (facts, timers) => stepsFrontEnd(steps, facts, timers)),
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

export const install = async (deps: CliDeps, packageDir: string, flags: InstallFlags) => {
  await requireJobPi(deps, "install");

  const checkout = await isCheckout(deps, packageDir);
  const steps = stepsOf(deps);

  await preflight(deps, steps);

  await refuseBusy(deps);

  const shim = await inspectShim(deps);

  if (checkout) {
    await inspectPinataLink(deps);
  }

  await ensureExtensions(deps, steps, checkout ? packageDir : `npm:${PACKAGE}@${await launcherVersion()}`);

  const stopped = flags.noMcpImport
    ? undefined
    : await importMcpServers(deps, steps, sourcePicker(deps, flags));

  if (stopped !== undefined) {
    return stopped;
  }

  await installShim(deps, steps, shim, await piLauncherOf(packageDir));

  await linkPinata(deps, steps, packageDir, checkout);

  await setPathBlock(deps, steps, true);

  await setGitBlock(deps, steps, packageDir, true);

  await raiseMaxFiles(deps, steps, flags.yes);

  const { code, asked } = await setup(deps, steps, flags);

  if (code === 0) {
    close(deps, steps, asked);
  }

  return code;
};
