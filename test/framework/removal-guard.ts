import { existsSync, lstatSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

type Removal = ((...args: unknown[]) => unknown) & { [GUARDED]?: string[] };

type Rule = { name: string; assert: (written: string, removed: string) => void };

const GUARDED = Symbol.for("pinata.removal-guard");

const tempRoots = [tmpdir(), realpathSync(tmpdir())];

const realOrSelf = (path: string) => (existsSync(path) ? realpathSync.native(path) : resolve(path));

const repoRootAbove = (dir: string): string => {
  if (existsSync(join(dir, ".git"))) {
    return dir;
  }

  const parent = dirname(dir);

  return parent === dir ? dir : repoRootAbove(parent);
};

const repoRoot = repoRootAbove(process.cwd());

const isStrictlyInside = (root: string, target: string) => {
  const path = relative(root, target);

  return path !== "" && path.split(sep)[0] !== ".." && !isAbsolute(path);
};

const holds = (target: string, path: string) => target === path || isStrictlyInside(target, path);

const followsLastLink = (path: string) => ["", ".", ".."].includes(path.split(sep).at(-1) ?? "");

const isPlainEntry = (path: string) => {
  const entry = lstatSync(path, { throwIfNoEntry: false });

  return entry !== undefined && !entry.isSymbolicLink();
};

const removedPath = (path: string) =>
  followsLastLink(path) || isPlainEntry(path)
    ? realOrSelf(path)
    : join(realOrSelf(dirname(path)), basename(path));

const refuse = (written: string, reason: string) => {
  throw new Error(`Refused a recursive removal of ${written}: ${reason}`);
};

const workingCopy: Rule = {
  name: "working-copy",
  assert: (written, removed) => {
    const protectedPaths = [process.cwd(), repoRoot].flatMap((path) => [path, realOrSelf(path)]);
    const hitsWorkingCopy = [written, removed].some((target) =>
      protectedPaths.some((path) => holds(target, path)),
    );

    if (hitsWorkingCopy) {
      refuse(written, `it holds the working copy ${repoRoot}`);
    }
  },
};

const insideTemp: Rule = {
  name: "inside-temp",
  assert: (written, removed) => {
    workingCopy.assert(written, removed);

    const isInsideTemp = [written, removed].every((target) =>
      tempRoots.some((root) => isStrictlyInside(root, target)),
    );

    if (!isInsideTemp) {
      refuse(written, `tests may remove recursively only inside ${tempRoots[0]}`);
    }
  },
};

const assertRemovable = (rule: Rule, target: unknown) => {
  const path = target instanceof URL ? fileURLToPath(target) : String(target);

  rule.assert(resolve(path), removedPath(path));
};

const isRecursive = (options: unknown) => Boolean(Object(options).recursive);

const guard = (module: Record<string, unknown>, name: string, rule: Rule, returnsPromise: boolean) => {
  const remove = module[name] as Removal;
  const rules = remove[GUARDED] ?? [];

  if (rules.includes(rule.name)) {
    return;
  }

  const guarded = (...args: unknown[]) => {
    if (isRecursive(args[1])) {
      assertRemovable(rule, args[0]);
    }

    return remove(...args);
  };
  const rejecting = async (...args: unknown[]) => guarded(...args);

  module[name] = Object.assign(returnsPromise ? rejecting : guarded, { [GUARDED]: [...rules, rule.name] });
};

const guardWith = (rule: Rule, sync: object, promises: object) => {
  ["rm", "rmSync", "rmdir", "rmdirSync"].forEach((name) => {
    guard(sync as Record<string, unknown>, name, rule, false);
  });

  ["rm", "rmdir"].forEach((name) => {
    guard(promises as Record<string, unknown>, name, rule, true);
  });
};

export const guardRecursiveRemovals = (sync: object, promises: object) => {
  guardWith(insideTemp, sync, promises);
};

export const guardWorkingCopy = (sync: object, promises: object) => {
  guardWith(workingCopy, sync, promises);
};
