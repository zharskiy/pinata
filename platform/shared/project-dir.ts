import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeFileAtomicSync } from "../../helpers/index.ts";

const PROJECT_DIR = ".pi";

const PROJECT_IGNORE = "*\n";

const isAlreadyThere = (error: unknown) => (error as NodeJS.ErrnoException).code === "EEXIST";

const ignoreFromGit = (dir: string) => {
  try {
    writeFileSync(join(dir, ".gitignore"), PROJECT_IGNORE, { flag: "wx" });
  } catch (error) {
    if (!isAlreadyThere(error)) {
      throw error;
    }
  }
};

const ensureProjectDir = (cwd: string) => {
  const dir = projectPath(cwd);
  const created = mkdirSync(dir, { recursive: true }) !== undefined;

  if (created) {
    ignoreFromGit(dir);
  }
};

const realPathOrSelf = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

export const writeThroughLink = (path: string, text: string) =>
  writeFileAtomicSync(realPathOrSelf(path), text);

export const projectPath = (cwd: string, relativePath = "") => join(cwd, PROJECT_DIR, relativePath);

export const ensureProjectSubdir = (cwd: string, relativePath: string, { ignored = false } = {}) => {
  const dir = projectPath(cwd, relativePath);

  ensureProjectDir(cwd);

  mkdirSync(dir, { recursive: true });

  if (ignored) {
    ignoreFromGit(dir);
  }

  return dir;
};

export const writeProjectFile = (cwd: string, relativePath: string, text: string) => {
  const path = projectPath(cwd, relativePath);

  ensureProjectSubdir(cwd, dirname(relativePath));

  writeThroughLink(path, text);

  return path;
};
