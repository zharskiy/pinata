import { realpathSync } from "node:fs";
import { dirname, isAbsolute, join, sep } from "node:path";
import { pathKey } from "./path-key.ts";
import { subdirsIn } from "./real-dirs.ts";

const sessionsRoot = (agentDir: string) => join(agentDir, "sessions");

export const sessionFolders = async (agentDir: string, sessionDir: string | undefined) => {
  const root = sessionsRoot(agentDir);
  const folders = await subdirsIn(root);

  if (sessionDir === undefined) {
    return folders;
  }

  const key = pathKey(sessionDir);
  const inside = key === pathKey(root) || key.startsWith(pathKey(root) + sep);

  return inside ? folders : [...folders, sessionDir];
};

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

export const inSweptFolder = (file: string, agentDir: string, sessionDir: string | undefined) => {
  const folder = isAbsolute(file) ? real(dirname(file)) : undefined;

  if (folder === undefined) {
    return false;
  }

  const root = real(sessionsRoot(agentDir));
  const own = sessionDir === undefined ? undefined : real(sessionDir);

  return (root !== undefined && dirname(folder) === root) || (own !== undefined && folder === own);
};
