import { join, resolve } from "node:path";
import { isPlainObject } from "../../../shared/helpers/index.ts";
import { LauncherError, lstatOrUndefined, readJsonObject, realOrResolved } from "../../shared/index.ts";
import { busyText, VM_TOOL, VM_TOOL_CLIENT } from "../../vm/index.ts";
import { vmSessions } from "../core/busy.ts";
import { type CliDeps, hostAgentDirOf, pathsOf } from "../core/deps.ts";
import { ChildFailure, quietDeps, runQuietly, type Steps } from "../core/steps.ts";
import { isOlderVersion, launcherVersion } from "../core/versions.ts";
import { intercept } from "../intercept.ts";

export const PACKAGE = "@zharskiy/pinata";

const output = async (deps: CliDeps, file: string, args: string[]) => {
  const result = await deps.runner.run(file, args, { cwd: deps.home }).catch(() => undefined);

  return result?.code === 0 ? result.stdout.trim() : undefined;
};

export const hostPiQuietly = async (deps: CliDeps, args: string[]) => {
  const quiet = quietDeps(deps);
  const code = await intercept(args, quiet.deps);

  if (code !== 0) {
    throw new ChildFailure(["pi", ...args], code ?? 1, quiet.output());
  }
};

export const refuseRoot = () => {
  if (process.getuid?.() === 0) {
    throw new LauncherError("run pinata as your own user, not as root or with sudo");
  }
};

const ensureVmToolClient = async (deps: CliDeps, steps: Steps) => {
  const { probe, install } = VM_TOOL_CLIENT;

  if ((await output(deps, probe.file, probe.args)) !== undefined) {
    return;
  }

  await steps.task(install.task, () => runQuietly(deps, install.command));
};

export const preflight = async (deps: CliDeps, steps: Steps) => {
  refuseRoot();

  if (isOlderVersion(process.versions.node, "22.19.0")) {
    throw new LauncherError(`node ${process.versions.node} is too old, install Node 22.19.0 or newer`);
  }

  const { name, install, version } = VM_TOOL;
  const versionText = () => output(deps, name, version.args);
  const found = await versionText();
  const text =
    found ?? (await steps.task(install.task, () => runQuietly(deps, install.command)).then(versionText));
  const installed = version.of(text ?? "") ?? "unknown";

  if (installed === "unknown" || isOlderVersion(installed, version.minimum)) {
    throw new LauncherError(version.tooOld(installed));
  }

  await ensureVmToolClient(deps, steps);
};

export const refuseBusy = async (deps: CliDeps) => {
  const sessions = await vmSessions(deps.backend(), pathsOf(deps).stateDir);

  if (sessions.count > 0) {
    throw new LauncherError(`${busyText(sessions)} in the sandbox VM`, "exit them, then run this again");
  }
};

export const hasGitDir = async (packageDir: string) =>
  (await lstatOrUndefined(join(packageDir, ".git"))) !== undefined;

export const isCheckout = async (deps: CliDeps, packageDir: string) => {
  if (await hasGitDir(packageDir)) {
    return true;
  }

  const installed = join(
    (await output(deps, "npm", ["prefix", "-g"])) ?? "/",
    "lib",
    "node_modules",
    PACKAGE,
  );

  if ((await realOrResolved(installed)) !== (await realOrResolved(packageDir))) {
    throw new LauncherError(
      `${packageDir} is neither a checkout nor the global npm install of ${PACKAGE}`,
      `npm install -g --legacy-peer-deps ${PACKAGE}@${await launcherVersion()}`,
    );
  }

  return false;
};

export const piSources = async (deps: CliDeps) => {
  const agentDir = hostAgentDirOf(deps);
  const packages = (await readJsonObject(join(agentDir, "settings.json")))?.packages;

  return (Array.isArray(packages) ? packages : [])
    .map((entry) => (isPlainObject(entry) ? entry.source : entry))
    .filter((source): source is string => typeof source === "string")
    .map((source) => (/^[a-z+]+:/.test(source) ? source : resolve(agentDir, source)));
};
