import { resolve } from "node:path";
import { loadEffectiveConfig, type SandboxConfig } from "../../config/index.ts";
import { type HostPi, locateManagedPi, locateNpmPi } from "../../hostpi/index.ts";
import { LauncherError } from "../../shared/index.ts";
import { sandboxWriteRootOf, sandboxWriteRoots } from "../../workspace/index.ts";
import type { LaunchContext } from "./context.ts";
import { type CliDeps, hostAgentDirOf, pathsOf, writeLine } from "./deps.ts";
import { sweepForHostPi } from "./host-sessions.ts";
import { PI_PACKAGE } from "./versions.ts";

export const NO_SANDBOX = "--no-sandbox";

const outsideRoots = (roots: string[]) => async (path: string) =>
  sandboxWriteRootOf(path, roots) === undefined;

const reachOf = (deps: CliDeps, config: SandboxConfig | undefined) => ({
  home: deps.home,
  env: deps.env,
  stateDir: pathsOf(deps).stateDir,
  workspaceRoot: config?.workspaceRoot,
});

export const sandboxReachOf = async (deps: CliDeps) => {
  const effective = await loadEffectiveConfig({ env: deps.env, home: deps.home }).catch(() => undefined);

  return reachOf(deps, effective?.config);
};

export const refuseSandboxWritable = async (
  deps: CliDeps,
  config: SandboxConfig,
  key: string,
  argv: string[],
  mountedRoot?: string,
) => {
  const roots = await sandboxWriteRoots({ ...reachOf(deps, config), mountedRoot });
  const hit = argv
    .filter((item) => item.includes("/"))
    .map((item) => resolve(deps.home, item))
    .map((item) => ({ item, root: sandboxWriteRootOf(item, roots) }))
    .find((each) => each.root !== undefined);

  if (hit !== undefined) {
    throw new LauncherError(`${key}: ${hit.item} is inside ${hit.root}, which a sandbox can write`);
  }
};

export const resolveJobPi = async (deps: CliDeps): Promise<HostPi | undefined> => {
  const managed = await locateManagedPi(hostAgentDirOf(deps));

  if (managed !== undefined) {
    return managed;
  }

  const roots = await sandboxWriteRoots(await sandboxReachOf(deps));

  return locateNpmPi({ runner: deps.runner, env: deps.env, home: deps.home, accept: outsideRoots(roots) });
};

export const missingPi = (deps: CliDeps, command = "install") =>
  new LauncherError(
    `pi is not installed on the host (no managed pi in ${hostAgentDirOf(deps)} and no pi in the global packages of the active Node's npm), and pinata does not install it`,
    `install pi with pi's own installer (curl -fsSL https://pi.dev/install.sh | sh) or with npm install -g ${PI_PACKAGE} under the Node version you use now, then run pinata ${command} again`,
  );

export const requireJobPi = async (deps: CliDeps, command?: string) => {
  const pi = await resolveJobPi(deps);

  if (pi === undefined) {
    throw missingPi(deps, command);
  }

  return pi;
};

export const spawnHostJob = (
  deps: CliDeps,
  pi: HostPi,
  args: string[],
  options: { cwd: string; env?: Record<string, string> },
) => {
  const [file = "", ...prefix] = pi.hostJob;

  return deps.runner.spawnInteractive(file, [...prefix, ...args], options);
};

export const runHostPi = async (
  deps: CliDeps,
  context: LaunchContext,
  pi: HostPi,
  piArgs: string[],
  env: Record<string, string>,
) => {
  writeLine(deps.stderr, `pinata: warning: running ${pi.location} on the host, outside the sandbox`);

  await sweepForHostPi(deps, context);

  return spawnHostJob(deps, pi, piArgs, { cwd: deps.cwd, env });
};
