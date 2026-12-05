import { join } from "node:path";
import {
  type DerivedSandboxPi,
  deriveGitIdentity,
  deriveSandboxPi,
  type HostPi,
  type HostPiFiles,
  readProviderHosts,
} from "../../hostpi/index.ts";
import type { TrustBundle } from "../../proxy/index.ts";
import { ensureSalt, settleAll } from "../../shared/index.ts";
import { sandboxWriteRootOf, sandboxWriteRoots } from "../../workspace/index.ts";
import type { LaunchContext } from "./context.ts";
import { type CliDeps, hostAgentDirOf } from "./deps.ts";
import { sandboxReachOf } from "./host-pi.ts";
import { tilde } from "./steps.ts";

export interface HostSide {
  hostAgentDir: string;
  files: HostPiFiles;
  pi: HostPi;
  derived: DerivedSandboxPi;
  trust: TrustBundle;
}

export interface PreparedHost {
  host: HostSide;
  notices: string[];
}

export const providerHostsOf = (deps: CliDeps, context: LaunchContext, pi: HostPi) =>
  readProviderHosts({ stateDir: context.stateDir, runner: deps.runner, pi });

const writableMcpFile = (deps: CliDeps, roots: string[], opted: string[]) => {
  const file = join(hostAgentDirOf(deps), "mcp.json");

  return opted.length > 0 && sandboxWriteRootOf(file, roots) !== undefined
    ? [
        `egress.hostMcp: ${tilde(deps, file)} lies in a folder a sandbox can write, so no MCP server on your Mac is routed; move the file out of it`,
      ]
    : [];
};

const deriveFor = async (deps: CliDeps, context: LaunchContext, files: HostPiFiles, pi: HostPi) => {
  const { config } = context.effective;
  const excludedRoots = await sandboxWriteRoots({
    ...(await sandboxReachOf(deps)),
    mountedRoot: context.mountedRoot,
  });
  const refused = writableMcpFile(deps, excludedRoots, config.egress.hostMcp);
  const [providers, salt, gitIdentity] = await settleAll([
    providerHostsOf(deps, context, pi),
    ensureSalt(context.stateDir),
    deriveGitIdentity({ env: deps.env, runner: deps.runner, excludedRoots }),
  ]);
  const derived = deriveSandboxPi({
    files,
    gitIdentity,
    providerHosts: providers.hosts,
    manual: config.credentials.rules,
    hostMcp: refused.length > 0 ? [] : config.egress.hostMcp,
    salt,
    env: deps.env,
    derive: config.credentials.derive,
  });

  return { derived, notices: [...providers.notices, ...refused, ...derived.notices] };
};

export const prepareHostSide = async (
  deps: CliDeps,
  context: LaunchContext,
  files: HostPiFiles,
  pi: HostPi,
): Promise<PreparedHost> => {
  const [{ derived, notices }, trust] = await settleAll([
    deriveFor(deps, context, files, pi),
    deps.proxy.trust(context.stateDir, context.effective.config.tls.extraCa),
  ]);

  return {
    host: { hostAgentDir: hostAgentDirOf(deps), files, pi, derived, trust },
    notices,
  };
};
