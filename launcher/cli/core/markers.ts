import { clearLaunchMarkers } from "../../../shared/common/session-prune/index.ts";
import { listLauncherContainers } from "../../container/index.ts";
import { LABELS } from "../../engine/index.ts";
import { dropDeadLaunch, type Launch } from "../../launches/index.ts";
import { repoRecordOf } from "../../shared/index.ts";
import { hostSessionsDir } from "../../workspace/index.ts";
import type { Backend } from "./backend.ts";
import { type CliDeps, hostAgentDirOf, pathsOf, warnFailure, writeNotices } from "./deps.ts";

export const clearMarkers = async (dir: string, launchId: string) =>
  (await clearLaunchMarkers(dir, launchId))
    ? []
    : [`sessions: the markers of launch ${launchId} in ${dir} were not removed`];

const settleLaunch = async (deps: CliDeps, launch: Launch) => {
  const stateDir = pathsOf(deps).stateDir;
  const root = (await repoRecordOf(stateDir, launch.repoHash))?.root;
  const notices =
    root === undefined
      ? []
      : await clearMarkers(hostSessionsDir(hostAgentDirOf(deps), root), launch.launchId);

  writeNotices(deps, notices);

  if (notices.length === 0) {
    await dropDeadLaunch(stateDir, launch.launchId);
  }
};

const settleAll = async (deps: CliDeps, engine: Backend, dead: Launch[]) => {
  if (dead.length === 0) {
    return;
  }

  const containers = await listLauncherContainers(engine);
  const carried = new Set(containers.map((container) => container.labels[LABELS.launchId]));
  const gone = dead.filter((launch) => !carried.has(launch.launchId));

  await Promise.all(gone.map((launch) => settleLaunch(deps, launch)));
};

export const settleDeadLaunches = (deps: CliDeps, engine: Backend, dead: Launch[]) =>
  settleAll(deps, engine, dead).catch((error: unknown) => {
    warnFailure(deps, "sessions: the markers of ended launches were not removed", error);
  });
