import { join } from "node:path";
import { egressAllowList } from "../config/index.ts";
import {
  type DerivedSandboxPi,
  deriveHostTools,
  deriveSandboxPi,
  type HostPi,
  type HostPiFiles,
  readProviderHosts,
} from "../hostpi/index.ts";
import type { TrustBundle } from "../proxy/index.ts";
import { ensureSalt, isWithin, realOrResolved, settleAll } from "../shared/index.ts";
import { sandboxWriteRoots } from "../workspace/index.ts";
import type { LaunchContext } from "./context.ts";
import { type CliDeps, hostAgentDirOf } from "./deps.ts";
import { checkHostMcp } from "./host-mcp-check.ts";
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

const writableMcpFile = async (deps: CliDeps, roots: string[], opted: string[]) => {
  const file = join(hostAgentDirOf(deps), "mcp.json");
  const paths = [file, await realOrResolved(file)];
  const writable = roots.some((root) => paths.some((path) => isWithin(path, root)));

  return opted.length > 0 && writable
    ? [
        `egress.hostMcp: ${tilde(deps, file)} lies in a folder a sandbox can write, so no MCP server on your Mac is routed; move the file out of it`,
      ]
    : [];
};

const deriveFor = async (deps: CliDeps, context: LaunchContext, files: HostPiFiles, pi: HostPi) => {
  const { config } = context.effective;
  const salting = ensureSalt(context.stateDir);
  const excludedRoots = [context.mountedRoot, ...(await sandboxWriteRoots(await sandboxReachOf(deps)))];
  const refused = await writableMcpFile(
    deps,
    [...excludedRoots, join(hostAgentDirOf(deps), "sessions")],
    config.egress.hostMcp,
  );
  const [providers, salt, tools] = await settleAll([
    providerHostsOf(deps, context, pi),
    salting,
    salting.then((salt) =>
      deriveHostTools({
        home: deps.home,
        env: deps.env,
        platform: deps.platform,
        runner: deps.runner,
        salt,
        enabled: config.credentials.derive.enabled,
        excludedRoots,
      }),
    ),
  ]);
  const derived = deriveSandboxPi({
    files,
    tools,
    providerHosts: providers.hosts,
    manual: config.credentials.rules,
    egress: egressAllowList(config.egress),
    hostMcp: refused.length > 0 ? [] : config.egress.hostMcp,
    salt,
    env: deps.env,
    derive: config.credentials.derive,
  });

  const reach = await checkHostMcp(derived.hostMcp, tilde(deps, join(hostAgentDirOf(deps), "mcp.json")));

  return { derived, notices: [...providers.notices, ...refused, ...derived.notices, ...reach] };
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
