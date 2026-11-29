import { stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { type Backend, type ContainerSummary, isSession, LABELS, roleOf } from "../backend/index.ts";
import { discardContainer, listLauncherContainers } from "../container/index.ts";
import { type Launch, launchState, pruneLaunches, withLaunchLock } from "../grants/index.ts";
import { collectImages, removeBuildLeftovers } from "../image/index.ts";
import { clearLaunchMarkers } from "../provision/index.ts";
import {
  errorMessage,
  forgetRepo,
  isMounted,
  knownRepos,
  type RepoRecord,
  readJsonObject,
  repoRecordOf,
  shortHash,
  stateLayout,
  writeJsonFile,
} from "../shared/index.ts";
import { type CliDeps, hostAgentDirOf, pathsOf, writeLine } from "./deps.ts";
import { stopIdleGround } from "./ground.ts";
import { sweepRepoSessions } from "./host-sessions.ts";
import { whenNotPreparing } from "./prepare.ts";
import { pruneSessions } from "./prune-sessions.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

type Presence = "present" | "missing" | "unknown";

const presenceOf = (path: string): Promise<Presence> =>
  stat(path).then(
    () => "present",
    (error: unknown) => ((error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unknown"),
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

const warn = (deps: CliDeps, what: string, error: unknown) => {
  writeLine(deps.stderr, `pinata: warning: ${what}: ${errorMessage(error)}`);
};

const reachable = async (backend: Backend | undefined) =>
  backend !== undefined && (await backend.detect()).available ? backend : undefined;

const MARKER_LAUNCH_ID = /^[\w-]+$/;

const markersOf = (deps: CliDeps, container: ContainerSummary) => {
  const dir = container.labels[LABELS.sessionDir] ?? "";
  const launchId = container.labels[LABELS.launchId] ?? "";
  const sessions = join(resolve(hostAgentDirOf(deps)), "sessions");
  const usable = isAbsolute(dir) && join(sessions, basename(dir)) === dir && MARKER_LAUNCH_ID.test(launchId);

  return usable ? [{ dir, launchId }] : [];
};

const clearMarkersOf = async (deps: CliDeps, containers: ContainerSummary[]) => {
  const targets = new Map(
    containers
      .flatMap((container) => markersOf(deps, container))
      .map((target) => [JSON.stringify(target), target]),
  );
  const notices = await Promise.all(
    [...targets.values()].map((target) => clearLaunchMarkers(target.dir, target.launchId)),
  );

  return notices.flat();
};

const clearEngine = async (deps: CliDeps, repoHash: string, backend?: Backend) => {
  if (backend === undefined) {
    return [];
  }

  try {
    const found = await backend.findContainers({ [LABELS.repoHash]: repoHash });
    const containers = found.filter((container) => roleOf(container.labels) === "agent");

    await Promise.all(containers.map((container) => discardContainer(backend, container)));

    const removed = containers.map((container) => `removed container ${container.name} (${container.id})`);

    return [...removed, ...(await clearMarkersOf(deps, containers))];
  } catch (error) {
    warn(deps, "the sandbox containers were not removed", error);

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

const removeDeadLaunch = async (deps: CliDeps, backend: Backend, agents: ContainerSummary[]) => {
  const results = await Promise.allSettled(agents.map((agent) => discardContainer(backend, agent)));
  const lines = agents.map((agent, index) => {
    const result = results[index];
    const named = `container ${agent.name} (${agent.id}) of an ended launch`;

    return result?.status === "rejected"
      ? `${named} was not removed, its session markers stay: ${errorMessage(result.reason)}`
      : `removed ${named}`;
  });

  if (results.some((result) => result.status === "rejected")) {
    return lines;
  }

  return [...lines, ...(await clearMarkersOf(deps, agents))];
};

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
  const dead = agents.filter((agent) => !liveIds.has(agent.labels[LABELS.launchId] ?? ""));
  const launchIds = [...new Set(dead.map((agent) => agent.labels[LABELS.launchId] ?? ""))];
  const lines = await Promise.all(
    launchIds.map((launchId) =>
      removeDeadLaunch(
        deps,
        backend,
        dead.filter((agent) => (agent.labels[LABELS.launchId] ?? "") === launchId),
      ),
    ),
  );

  return lines.flat();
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
  ofRepo(await withLaunchLock(stateDir, () => pruneLaunches(stateDir)), repoHash).length > 0;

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
  const engine = await reachable(backend);

  if (engine === undefined) {
    return [];
  }

  const images = await collectImages(engine, stateDir);

  await writeJsonFile(stateLayout(stateDir).gcRecord, { lastRun: deps.now() });

  await pruneSessions(deps, engine);

  return images.map((image) => `removed image ${image}`);
};

const sweepGround = async (deps: CliDeps, backend: Backend | undefined, signal?: AbortSignal) => {
  if (backend === undefined) {
    return [];
  }

  return stopIdleGround(deps, backend, signal).catch((error: unknown) => {
    warn(deps, "the sandbox network, proxy and services were not all stopped", error);

    return [];
  });
};

const sweepRepos = async (deps: CliDeps, backend: Backend | undefined) => {
  const stateDir = pathsOf(deps).stateDir;
  const engine = await reachable(backend);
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
        warn(deps, `the sandbox of ${shortHash(hash)} was not swept`, error);

        return [];
      }),
    ),
  );

  return lines.flat();
};

const sweepAll = async (deps: CliDeps, backend: Backend | undefined, signal?: AbortSignal) => {
  const repos = await sweepRepos(deps, backend).catch((error: unknown) => {
    warn(deps, "the sweep of the folders' leftover sandboxes failed", error);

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

    return [...swept, ...collected];
  } catch (error) {
    warn(deps, "the sweep of leftover sandboxes failed", error);

    return [];
  }
};
