import { join } from "node:path";
import { lstatOrUndefined, realOrResolved } from "../../shared/index.ts";
import type { CliDeps } from "./deps.ts";

export const PACKAGE = "@zharskiy/pinata";

export type InstallKind = "checkout" | "npm-global" | "other";

export const hasGitDir = async (packageDir: string) =>
  (await lstatOrUndefined(join(packageDir, ".git"))) !== undefined;

const npmGlobalPrefix = async (deps: CliDeps) => {
  const result = await deps.runner.run("npm", ["prefix", "-g"], { cwd: deps.home }).catch(() => undefined);

  return result?.code === 0 ? result.stdout.trim() : "/";
};

export const installKindOf = async (deps: CliDeps, packageDir: string): Promise<InstallKind> => {
  if (await hasGitDir(packageDir)) {
    return "checkout";
  }

  const installed = join(await npmGlobalPrefix(deps), "lib", "node_modules", PACKAGE);

  return (await realOrResolved(installed)) === (await realOrResolved(packageDir)) ? "npm-global" : "other";
};
