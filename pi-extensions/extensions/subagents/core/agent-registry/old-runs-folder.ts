import { lstatSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { sessionlessStemsRoot } from "../../../../platform/shared/index.ts";
import { NAMESPACE } from "../model/paths.ts";

const entryAt = (path: string) => lstatSync(path, { throwIfNoEntry: false });

const tryRename = (from: string, to: string) => {
  try {
    renameSync(from, to);
  } catch {}
};

/** @deprecated Remove after 2027-12-12: moves the runs without a session file that older releases kept in `<agentDir>/pi-subagents/` to the folder prune sweeps. */
export const moveOldSessionlessRuns = (agentDir: string) => {
  const oldRoot = join(agentDir, NAMESPACE);
  const newRoot = sessionlessStemsRoot(agentDir);

  try {
    if (entryAt(oldRoot)?.isDirectory() !== true) {
      return;
    }

    const target = entryAt(newRoot);

    if (!target) {
      tryRename(oldRoot, newRoot);
      return;
    }

    if (target.isDirectory()) {
      readdirSync(oldRoot)
        .filter((name) => !entryAt(join(newRoot, name)))
        .forEach((name) => {
          tryRename(join(oldRoot, name), join(newRoot, name));
        });
    }
  } catch {}
};
