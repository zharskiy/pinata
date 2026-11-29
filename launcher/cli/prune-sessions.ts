import {
  handoffRoot,
  pidAlive,
  type Removed,
  readDays,
  readLive,
  sweep,
} from "../../common/session-prune/index.ts";
import { type Backend, LABELS } from "../backend/index.ts";
import { listLauncherContainers } from "../container/index.ts";
import { launchState } from "../grants/index.ts";
import { errorMessage, repoRecordOf } from "../shared/index.ts";
import { hostSessionsDir } from "../workspace/index.ts";
import { type CliDeps, hostAgentDirOf, pathsOf, writeNotices } from "./deps.ts";

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

const listed = (parts: string[]) =>
  parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");

const removedText = (removed: Removed, days: number, empties: number) => {
  const aged = [
    [removed.sessions, "session"],
    [removed.runs, "agent run"],
    [removed.handoffs, "handoff folder"],
  ] as const;
  const old = aged.filter(([count]) => count > 0).map(([count, one]) => counted(count, one));
  const parts = [
    ...(old.length > 0 ? [`${listed(old)} older than ${counted(days, "day")}`] : []),
    ...(empties > 0 ? [counted(empties, "empty handoff folder")] : []),
  ];

  return parts.length > 0 ? [`sessions: removed ${parts.join(", ")}`] : [];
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

    return readLive(agentDir, held, folders, { isAlive: pidAlive, side: {} });
  };
  const outcome = await sweep(
    {
      agentDir,
      handoffRoot: handoffRoot(),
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
