import { tmpdir } from "node:os";
import { handoffRoot, type Removed, readDays, readLive, sweep } from "../../../common/session-prune/index.ts";
import { errorMessage, isProcessAlive } from "../../../helpers/index.ts";
import { listLauncherContainers } from "../../container/index.ts";
import { LABELS } from "../../engine/index.ts";
import { launchState } from "../../launches/index.ts";
import { repoRecordOf } from "../../shared/index.ts";
import { hostSessionsDir } from "../../workspace/index.ts";
import type { Backend } from "./backend.ts";
import { type CliDeps, hostAgentDirOf, pathsOf, writeNotices } from "./deps.ts";

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

const removedText = (removed: Removed, days: number, empties: number) => {
  const parts = [
    [removed.sessions, "session"],
    [removed.runs, "agent run"],
    [removed.handoffs, "handoff folder"],
    [empties, "empty handoff folder"],
  ] as const;
  const listed = parts.filter(([count]) => count > 0).map(([count, one]) => counted(count, one));

  return listed.length > 0
    ? [`sessions: removed ${listed.join(", ")} (prune after ${counted(days, "day")})`]
    : [];
};

const launchFolders = async (deps: CliDeps, agentDir: string) => {
  const stateDir = pathsOf(deps).stateDir;
  const hashes = new Set((await launchState(stateDir)).live.map((launch) => launch.repoHash));
  const records = await Promise.all([...hashes].map((hash) => repoRecordOf(stateDir, hash)));

  return records.map((record) => {
    if (record === undefined) {
      throw new Error("the folder of a running launch is unknown");
    }

    return hostSessionsDir(agentDir, record.root);
  });
};

const mountedFolders = async (engine: Backend) => {
  const containers = [
    ...(await listLauncherContainers(engine)),
    ...(await engine.listOtherInstallSessions()),
  ];

  return containers.flatMap((container) => container.labels[LABELS.sessionDir] ?? []);
};

const pruneAll = async (deps: CliDeps, engine: Backend) => {
  const agentDir = hostAgentDirOf(deps);
  const days = await readDays(agentDir);

  if (days === undefined || days === 0) {
    return [];
  }

  const mounted = await mountedFolders(engine);
  const live = async (folders: readonly string[]) => {
    const held = { folders: [...(await launchFolders(deps, agentDir)), ...mounted] };

    return readLive(agentDir, held, folders, { isAlive: isProcessAlive, side: {} });
  };
  const outcome = await sweep(
    {
      agentDir,
      handoffRoot: handoffRoot(deps.env.TMPDIR || tmpdir()),
      live,
    },
    days,
    deps.now(),
  );

  return typeof outcome === "string"
    ? [`warning: sessions: nothing pruned, ${outcome}`]
    : removedText(outcome.removed, days, outcome.empties);
};

export const pruneSessions = async (deps: CliDeps, engine: Backend) => {
  const notices = await pruneAll(deps, engine).catch((error: unknown) => [
    `warning: sessions: the daily prune failed: ${errorMessage(error)}`,
  ]);

  writeNotices(deps, notices);
};
