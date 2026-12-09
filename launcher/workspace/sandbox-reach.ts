import { resolve } from "node:path";
import { isWithin } from "../../shared/helpers/index.ts";
import {
  hostAgentDir,
  knownRepos,
  realOrResolved,
  realOrResolvedSync,
  repoRecordOf,
} from "../shared/index.ts";
import { protectedRealPathGuard } from "./mounts.ts";
import { checkRoot } from "./roots.ts";

interface SandboxReachContext {
  home: string;
  env: NodeJS.ProcessEnv;
  stateDir: string;
  workspaceRoot?: string;
  mountedRoot?: string;
}

const recordedRoots = async (stateDir: string) => {
  const records = await Promise.all((await knownRepos(stateDir)).map((hash) => repoRecordOf(stateDir, hash)));

  return records.flatMap((record) =>
    record === undefined
      ? []
      : [record.root, ...(record.workspaceRoot === undefined ? [] : [record.workspaceRoot])],
  );
};

const configuredRoots = (context: SandboxReachContext) => {
  if (context.workspaceRoot === undefined) {
    return [];
  }

  const verdict = checkRoot(context.workspaceRoot, context);

  return verdict.ok ? [verdict.resolved] : [];
};

const launchRoots = (context: SandboxReachContext) =>
  context.mountedRoot === undefined ? [] : [resolve(context.mountedRoot)];

const sessionsRoot = (context: SandboxReachContext) =>
  resolve(hostAgentDir(context.home, context.env), "sessions");

export const sandboxWriteRoots = async (context: SandboxReachContext) => {
  const named = [
    ...launchRoots(context),
    ...configuredRoots(context),
    ...(await recordedRoots(context.stateDir)),
    sessionsRoot(context),
  ];
  const reals = await Promise.all(named.map(realOrResolved));

  return [...new Set([...reals, ...named.map((root) => resolve(root))])];
};

export const sandboxWriteRootOf = (path: string, roots: string[]) => {
  const absolute = resolve(path);
  const real = realOrResolvedSync(absolute);

  return roots.find((root) => isWithin(absolute, root) || isWithin(real, root));
};

export const hostLinkGuard = async (context: SandboxReachContext, mountedRoot: string) => {
  const roots = await sandboxWriteRoots({ ...context, mountedRoot });
  const realRoots = roots.filter((root) => realOrResolvedSync(root) === root);
  const protectedReason = protectedRealPathGuard(context);

  const writable = (real: string) => {
    const within = sandboxWriteRootOf(real, realRoots);

    if (within !== undefined) {
      return `it lies in ${within}, which a sandbox can write`;
    }

    const held = realRoots.find((root) => isWithin(root, real));

    return held === undefined ? undefined : `it holds ${held}, which a sandbox can write`;
  };

  return { writable, link: (real: string) => protectedReason(real) ?? writable(real) };
};
