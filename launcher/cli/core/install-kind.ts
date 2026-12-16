import { basename, dirname, join } from "node:path";
import { lstatOrUndefined, realOrResolved } from "../../shared/index.ts";

export const PACKAGE = "@zharskiy/pinata";

type InstallKind = "checkout" | "npm-global" | "project";

export interface Install {
  kind: InstallKind;
  dir: string;
}

export const hasGitDir = async (packageDir: string) =>
  (await lstatOrUndefined(join(packageDir, ".git"))) !== undefined;

const ancestorsOf = (dir: string): string[] => {
  const parent = dirname(dir);

  return parent === dir ? [] : [parent, ...ancestorsOf(parent)];
};

const projectRootOf = async (packageDir: string) => {
  const roots = ancestorsOf(await realOrResolved(packageDir))
    .filter((dir) => basename(dir) === "node_modules")
    .map(dirname);
  const manifests = await Promise.all(roots.map((root) => lstatOrUndefined(join(root, "package.json"))));

  return roots.find((_, index) => manifests[index] !== undefined);
};

const stableDirOf = async (packageDir: string, root: string) => {
  const stable = join(root, "node_modules", PACKAGE);

  return (await realOrResolved(stable)) === (await realOrResolved(packageDir)) ? stable : packageDir;
};

export const installOf = async (packageDir: string): Promise<Install> => {
  if (await hasGitDir(packageDir)) {
    return { kind: "checkout", dir: packageDir };
  }

  const root = await projectRootOf(packageDir);

  return root === undefined
    ? { kind: "npm-global", dir: packageDir }
    : { kind: "project", dir: await stableDirOf(packageDir, root) };
};
