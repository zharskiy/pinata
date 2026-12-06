import {
  discardContainer,
  ensureServices,
  listLauncherContainers,
  type ServicesInput,
  stopServices,
} from "../../container/index.ts";
import { installIdOf, networkName, roleOf } from "../../engine/index.ts";
import { collectImages } from "../../image/index.ts";
import { removeProxyToken } from "../../proxy/index.ts";
import { stateLayout, withFileLockUnless, withWaitingLock } from "../../shared/index.ts";
import { type Backend, reachableOrUndefined } from "./backend.ts";
import { busyLaunches } from "./busy.ts";
import { type CliDeps, pathsOf, writeLine } from "./deps.ts";

export const GROUND_WAITING =
  "pinata: waiting for another pi session to finish with the sandbox network, proxy or services";

export const CLEANUP_WAITING = "pinata: waiting for another pinata command to finish before cleaning up";

export const cleanupWaiting = (signal?: AbortSignal) =>
  signal === undefined ? CLEANUP_WAITING : `${CLEANUP_WAITING}; Ctrl-C leaves this cleanup to the next start`;

interface GroundLock {
  stateDir: string;
  signal?: AbortSignal;
  progress?: (line: string) => void;
}

export const withGroundLock = <T>(lock: GroundLock, action: () => Promise<T>) =>
  withWaitingLock(stateLayout(lock.stateDir).groundLock, action, {
    signal: lock.signal,
    onWait: () => lock.progress?.(GROUND_WAITING),
  });

type LaunchServicesInput = Omit<ServicesInput, "othersLive"> & { launchId: string };

export const startServices = (input: LaunchServicesInput) => {
  if (input.services.length === 0) {
    return Promise.resolve();
  }

  const lock = { stateDir: input.stateDir, signal: input.signal, progress: input.report };

  return withGroundLock(lock, () =>
    ensureServices({
      ...input,
      othersLive: async () => (await busyLaunches(input.stateDir, input.launchId)) > 0,
    }),
  );
};

const removedLines = (containers: Array<{ name: string; id: string }>) =>
  containers.map((container) => `removed container ${container.name} (${container.id})`);

const removeRelays = async (backend: Backend) => {
  const containers = await listLauncherContainers(backend);
  const relays = containers.filter((container) => roleOf(container.labels) === "relay");

  await Promise.all(relays.map((relay) => discardContainer(backend, relay)));

  return relays.map((relay) => `removed relay ${relay.name}`);
};

const removeNetwork = async (backend: Backend, stateDir: string) => {
  const removed = await backend.removeNetwork().catch(() => false);

  return removed ? [`removed network ${networkName(installIdOf(stateDir))}`] : [];
};

const removeEngineGround = async (backend: Backend | undefined, stateDir: string) => {
  const engine = await reachableOrUndefined(backend);

  if (engine === undefined) {
    return undefined;
  }

  const services = removedLines(await stopServices(engine));
  const relays = await removeRelays(engine);
  const network = await removeNetwork(engine, stateDir);

  return [...services, ...relays, ...network];
};

const stopInstallProxy = async (deps: CliDeps, stateDir: string) => {
  const stopped = await deps.proxy.stop(stateDir);

  await removeProxyToken(stateDir);

  return stopped ? ["stopped the proxy"] : [];
};

interface GroundRemoval {
  lines: string[];
  engineCleared: boolean;
}

const NOTHING_REMOVED: GroundRemoval = { lines: [], engineCleared: false };

const clearGround = async (deps: CliDeps, stateDir: string, backend: Backend | undefined) => {
  const engine = await removeEngineGround(backend, stateDir).then(
    (lines) => ({ lines }),
    (error: unknown) => ({ error }),
  );
  const proxy = await stopInstallProxy(deps, stateDir);

  if ("error" in engine) {
    throw engine.error;
  }

  return { lines: [...(engine.lines ?? []), ...proxy], engineCleared: engine.lines !== undefined };
};

export const removeGround = async (deps: CliDeps, stateDir: string, backend: Backend | undefined) =>
  (await clearGround(deps, stateDir, backend)).lines;

const removeIdleGround = async (deps: CliDeps, backend: Backend): Promise<GroundRemoval> => {
  const stateDir = pathsOf(deps).stateDir;

  if ((await busyLaunches(stateDir)) > 0) {
    return NOTHING_REMOVED;
  }

  return clearGround(deps, stateDir, backend);
};

const whenGroundIdle = async (deps: CliDeps, action: () => Promise<GroundRemoval>, signal?: AbortSignal) => {
  const stateDir = pathsOf(deps).stateDir;
  const outcome = await withFileLockUnless(stateLayout(stateDir).groundLock, action, {
    skip: async () => (await busyLaunches(stateDir)) > 0,
    signal,
    onWait: () => writeLine(deps.stderr, cleanupWaiting(signal)),
  });

  return outcome.busy ? NOTHING_REMOVED : outcome.value;
};

export const stopIdleGround = async (deps: CliDeps, backend: Backend, signal?: AbortSignal) => {
  const ground = await whenGroundIdle(deps, () => removeIdleGround(deps, backend), signal);

  if (!ground.engineCleared) {
    return ground.lines;
  }

  const images = await collectImages(backend, pathsOf(deps).stateDir).catch(() => []);

  return [...ground.lines, ...images.map((image) => `removed image ${image}`)];
};
