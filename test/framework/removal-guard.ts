import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

type Removal = (...args: unknown[]) => unknown;

const GUARDED = Symbol.for("pinata.removal-guard");

const tempRoots = [tmpdir(), realpathSync(tmpdir())];

const isStrictlyInside = (root: string, target: string) => {
  const path = relative(root, target);

  return path !== "" && path.split(sep)[0] !== ".." && !isAbsolute(path);
};

const withRealParent = (target: string) => {
  const parent = dirname(target);

  return existsSync(parent) ? join(realpathSync(parent), basename(target)) : target;
};

const assertRemovable = (path: unknown) => {
  const written = resolve(path instanceof URL ? fileURLToPath(path) : String(path));
  const insideTemp = [written, withRealParent(written)].every((target) =>
    tempRoots.some((root) => isStrictlyInside(root, target)),
  );

  if (!insideTemp) {
    throw new Error(
      `Refused a recursive removal of ${written}: tests may remove recursively only inside ${tempRoots[0]}`,
    );
  }
};

const isRecursive = (options: unknown) => Boolean(Object(options).recursive);

const guard = (module: Record<string, unknown>, name: string) => {
  const remove = module[name] as Removal & { [GUARDED]?: true };

  if (remove[GUARDED]) {
    return;
  }

  const guarded = (...args: unknown[]) => {
    if (isRecursive(args[1])) {
      assertRemovable(args[0]);
    }

    return remove(...args);
  };

  module[name] = Object.assign(guarded, { [GUARDED]: true });
};

export const guardRecursiveRemovals = (sync: object, promises: object) => {
  ["rm", "rmSync", "rmdir", "rmdirSync"].forEach((name) => {
    guard(sync as Record<string, unknown>, name);
  });

  ["rm", "rmdir"].forEach((name) => {
    guard(promises as Record<string, unknown>, name);
  });
};
