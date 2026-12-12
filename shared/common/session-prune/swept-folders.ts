import { join, sep } from "node:path";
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
