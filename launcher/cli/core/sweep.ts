import { stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { counted, hasErrorCode } from "../../../shared/helpers/index.ts";
import { discardContainer, listLauncherContainers } from "../../container/index.ts";
import { type ContainerSummary, isSession, LABELS } from "../../engine/index.ts";
import { collectDanglingImages, collectImages, removeBuildLeftovers } from "../../image/index.ts";
import { type Launch, launchState, liveLaunches, withLaunchLock } from "../../launches/index.ts";
import {
  forgetRepo,
  isMounted,
  knownRepos,
  type RepoRecord,
  readJsonObject,
  repoRecordOf,
  shortHash,
  stateLayout,
  writeJsonFile,
} from "../../shared/index.ts";
import { type Backend, reachableOrUndefined, repoSessions } from "./backend.ts";
import { reportDaily, startDaily } from "./daily.ts";
import { type CliDeps, hostAgentDirOf, pathsOf, warnFailure, writeNotices } from "./deps.ts";
import { stopIdleGround } from "./ground.ts";
import { sweepRepoSessions } from "./host-sessions.ts";
import { clearMarkers, settleDeadLaunches } from "./markers.ts";
import { whenNotPreparing } from "./prepare.ts";
import { pruneSessions } from "./prune-sessions.ts";
import { removeStateLeftovers } from "./state-leftovers.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

type Presence = "present" | "missing" | "unknown";

const presenceOf = (path: string): Promise<Presence> =>
  stat(path).then(
    () => "present",
    (error: unknown) => (hasErrorCode(error, "ENOENT") ? "missing" : "unknown"),
  );

const rootState = async (record: RepoRecord | undefined) => {
  if (record === undefined) {
    return "present";
  }

  const own = await presenceOf(record.root);

  if (own !== "missing") {
    return own === "present" ? "present" : "unreachable";
  }

  if (record.mountRoot !== undefined && !(await isMounted(record.mountRoot))) {
    return "unreachable";
  }

  return (await presenceOf(dirname(record.root))) === "present" ? "gone" : "unreachable";
};

const launchIdOf = (container: ContainerSummary) => container.labels[LABELS.launchId] ?? "";

const markersOf = (deps: CliDeps, container: ContainerSummary) => {
  const dir = container.labels[LABELS.sessionDir] ?? "";
  const sessions = join(resolve(hostAgentDirOf(deps)), "sessions");

  return isAbsolute(dir) && join(sessions, basename(dir)) === dir
    ? [{ dir, launchId: launchIdOf(container) }]
    : [];
};

const clearMarkersOf = async (deps: CliDeps, containers: ContainerSummary[]) => {
  const targets = containers.flatMap((container) => markersOf(deps, container));
  const notices = await Promise.all(targets.map((target) => clearMarkers(target.dir, target.launchId)));

  writeNotices(deps, notices.flat());
};

const clearEngine = async (deps: CliDeps, repoHash: string, backend?: Backend) => {
  if (backend === undefined) {
    return [];
  }

  try {
    const containers = await repoSessions(backend, repoHash);

    await Promise.all(containers.map((container) => discardContainer(backend, container)));

    await clearMarkersOf(deps, containers);

    return containers.map((container) => `removed container ${container.name} (${container.id})`);
  } catch (error) {
    warnFailure(deps, "the sandbox containers were not removed", error);

    return [];
  }
};

export const removeRepoSandbox = async (deps: CliDeps, repoHash: string, backend?: Backend) => {
  const stateDir = pathsOf(deps).stateDir;
  const cleared = await clearEngine(deps, repoHash, backend);
  const root = (await repoRecordOf(stateDir, repoHash))?.root;

  if (root !== undefined) {
    await sweepRepoSessions(deps, root, true);
  }

  return cleared;
};

const endedOf = (agent: ContainerSummary) => `container ${agent.name} (${agent.id}) of an ended launch`;

const removeDeadLaunches = async (
  deps: CliDeps,
  agents: ContainerSummary[],
  live: Launch[],
  backend?: Backend,
) => {
  if (backend === undefined) {
    return [];
  }

  const liveIds = new Set(live.map((launch) => launch.launchId));
  const dead = agents.filter((agent) => !liveIds.has(launchIdOf(agent)));
  const removed = await Promise.all(
    dead.map((agent) =>
      discardContainer(backend, agent).then(
        () => true,
        (error: unknown) => {
          warnFailure(deps, `${endedOf(agent)} was not removed, its session markers stay`, error);

          return false;
        },
      ),
    ),
  );
  const kept = new Set(dead.filter((_, index) => !removed[index]).map(launchIdOf));

  await clearMarkersOf(
    deps,
    dead.filter((agent) => !kept.has(launchIdOf(agent))),
  );

  return dead.filter((_, index) => removed[index]).map((agent) => `removed ${endedOf(agent)}`);
};

interface RepoSweep {
  repoHash: string;
  agents: ContainerSummary[];
  inEngine: boolean;
  launches: { live: Launch[]; dead: Launch[] };
}

const ofRepo = (launches: Launch[], repoHash: string) =>
  launches.filter((launch) => launch.repoHash === repoHash);

const liveInRepo = async (stateDir: string, repoHash: string) =>
  ofRepo(await withLaunchLock(stateDir, () => liveLaunches(stateDir)), repoHash).length > 0;

const sweepRepo = async (deps: CliDeps, sweep: RepoSweep, backend?: Backend) => {
  const stateDir = pathsOf(deps).stateDir;
  const { repoHash, agents, inEngine, launches } = sweep;

  if (launches.live.length > 0) {
    return removeDeadLaunches(deps, agents, launches.live, backend);
  }

  const record = await repoRecordOf(stateDir, repoHash);
  const state = await rootState(record);
  const gone = state === "gone";

  if (state === "unreachable" || (!inEngine && !gone && launches.dead.length === 0)) {
    return [];
  }

  const outcome = await whenNotPreparing(stateDir, repoHash, async () => {
    if (await liveInRepo(stateDir, repoHash)) {
      return [];
    }

    const lines = inEngine ? await removeRepoSandbox(deps, repoHash, backend) : [];

    const forget =
      record === undefined ? inEngine && (await repoRecordOf(stateDir, repoHash)) === undefined : gone;

    if (!forget) {
      return lines;
    }

    await forgetRepo(stateDir, repoHash);

    return record === undefined ? lines : [...lines, `forgot ${record.root}, which no longer exists`];
  });

  return outcome.busy ? [] : outcome.value;
};

const repoHashOf = (summary: { labels: Record<string, string> }) => {
  const hash = summary.labels[LABELS.repoHash];

  return hash === undefined ? [] : [hash];
};

const engineObjects = async (engine: Backend | undefined) => {
  if (engine === undefined) {
    return { agents: [], hashes: [] };
  }

  const containers = await listLauncherContainers(engine);
  const agents = containers.filter((container) => isSession(container.labels));

  return { agents, hashes: containers.flatMap(repoHashOf) };
};

const gcDue = async (deps: CliDeps) => {
  const record = await readJsonObject(stateLayout(pathsOf(deps).stateDir).gcRecord);
  const lastRun = typeof record?.lastRun === "number" ? record.lastRun : 0;

  return deps.now() - lastRun >= DAY_MS;
};

const collectGarbage = async (deps: CliDeps, backend: Backend | undefined) => {
  const stateDir = pathsOf(deps).stateDir;
  const engine = await reachableOrUndefined(backend);

  if (engine === undefined) {
    return [];
  }

  const notRemoved = (error: unknown) => {
    warnFailure(deps, "unused images were not all removed", error);

    return [];
  };
  const images = await collectImages(engine, stateDir).catch(notRemoved);
  const dangling = await collectDanglingImages(engine, stateDir).catch(notRemoved);

  await writeJsonFile(stateLayout(stateDir).gcRecord, { lastRun: deps.now() });

  await startDaily(deps).catch((error: unknown) => {
    warnFailure(deps, "the daily commands did not start", error);
  });

  await removeStateLeftovers(stateDir, deps.now());

  await pruneSessions(deps, engine);

  return [
    ...images.map((image) => `removed image ${image}`),
    ...(dangling.length === 0 ? [] : [`removed ${counted(dangling.length, "untagged build image")}`]),
  ];
};

const sweepGround = async (deps: CliDeps, backend: Backend | undefined, signal?: AbortSignal) => {
  if (backend === undefined) {
    return [];
  }

  return stopIdleGround(deps, backend, signal).catch((error: unknown) => {
    warnFailure(deps, "the sandbox network, proxy and services were not all stopped", error);

    return [];
  });
};

const sweepRepos = async (deps: CliDeps, backend: Backend | undefined) => {
  const stateDir = pathsOf(deps).stateDir;
  const engine = await reachableOrUndefined(backend);
  const listed = await engineObjects(engine);
  const fromEngine = new Set(listed.hashes);
  const hashes = [...new Set([...fromEngine, ...(await knownRepos(stateDir))])];
  const launches = await launchState(stateDir);
  const sweepOf = (hash: string): RepoSweep => ({
    repoHash: hash,
    agents: listed.agents.filter((agent) => agent.labels[LABELS.repoHash] === hash),
    inEngine: fromEngine.has(hash),
    launches: { live: ofRepo(launches.live, hash), dead: ofRepo(launches.dead, hash) },
  });
  const lines = await Promise.all(
    hashes.map((hash) =>
      sweepRepo(deps, sweepOf(hash), engine).catch((error: unknown) => {
        warnFailure(deps, `the sandbox of ${shortHash(hash)} was not swept`, error);

        return [];
      }),
    ),
  );

  if (engine !== undefined) {
    await settleDeadLaunches(deps, engine, launches.dead);
  }

  return lines.flat();
};

const sweepAll = async (deps: CliDeps, backend: Backend | undefined, signal?: AbortSignal) => {
  const repos = await sweepRepos(deps, backend).catch((error: unknown) => {
    warnFailure(deps, "the sweep of the folders' leftover sandboxes failed", error);

    return [];
  });

  return [...repos, ...(await sweepGround(deps, backend, signal))];
};

export const sweepOrphans = async (
  deps: CliDeps,
  backend: Backend | undefined,
  signal?: AbortSignal,
): Promise<string[]> => {
  try {
    const swept = await sweepAll(deps, backend, signal);

    await removeBuildLeftovers(pathsOf(deps).stateDir);

    const collected = (await gcDue(deps)) ? await collectGarbage(deps, backend) : [];

    await reportDaily(deps);

    return [...swept, ...collected];
  } catch (error) {
    warnFailure(deps, "the sweep of leftover sandboxes failed", error);

    return [];
  }
};
