import { errorMessage, inSequence, pollUntil } from "../../shared/helpers/index.ts";
import { DEFAULT_PIDS, DEFAULT_READY_SECONDS, type ServiceEntry } from "../config/index.ts";
import {
  type ContainerSpec,
  type ContainerSummary,
  type Engine,
  installIdOf,
  LABELS,
  roleOf,
  SERVICES_ALIAS,
} from "../engine/index.ts";
import { LauncherError, stableHash } from "../shared/index.ts";
import { chownRoots, discard, discardContainer, SANDBOX_USER } from "./lifecycle.ts";
import { configVolumeName, podName, serviceContainerName } from "./names.ts";
import { HANDOVER_CAPABILITIES, volume } from "./spec.ts";
import { serviceVolumeNames } from "./volumes.ts";

export interface ServicesInput {
  backend: Engine;
  stateDir: string;
  services: ServiceEntry[];
  image: string;
  othersLive: () => Promise<boolean>;
  report: (line: string) => void;
  signal?: AbortSignal;
}

interface ResolvedService {
  index: number;
  name: string;
  command: string[];
  volumes: Array<{ name: string; target: string }>;
  ready?: { command: string[]; timeoutSeconds: number };
  memoryGiB?: number;
}

const SERVICE_STOP_SECONDS = 30;

const LOG_LINES = 40;

const READY_POLL_MS = 500;

const POD_USER = "65534:65534";

const POD_PIDS = 64;

const POD_VOLUMES = "/pinata/service-volumes";

const SERVICE_TMPFS = { mode: "1777" };

const CHANGED_NOTICE =
  "pinata: the services in the config changed; they restart once every pi session has ended";

const resolveService = (stateDir: string, service: ServiceEntry, index: number): ResolvedService => ({
  index,
  name: service.name,
  command: service.command,
  volumes: (service.volumes ?? []).map((entry) => ({
    name: configVolumeName(stateDir, entry.name),
    target: entry.target,
  })),
  memoryGiB: service.memoryGiB,
  ready:
    service.ready === undefined
      ? undefined
      : {
          command: service.ready.command,
          timeoutSeconds: service.ready.timeoutSeconds ?? DEFAULT_READY_SECONDS,
        },
});

const servicesHashOf = (image: string, services: ResolvedService[]) => stableHash({ image, services });

const distinctVolumeNames = (services: ResolvedService[]) => [
  ...new Set(services.flatMap((service) => service.volumes.map((entry) => entry.name))),
];

const podTarget = (name: string) => `${POD_VOLUMES}/${name}`;

const podSpec = (
  input: ServicesInput,
  services: ResolvedService[],
  hash: string,
  network: string,
): ContainerSpec => ({
  name: podName(installIdOf(input.stateDir)),
  image: input.image,
  labels: { [LABELS.role]: "pod", [LABELS.servicesHash]: hash },
  mounts: distinctVolumeNames(services).map((name) => volume(name, podTarget(name))),
  network: { kind: "internal", name: network, alias: SERVICES_ALIAS },
  env: {},
  readOnlyRoot: true,
  tmpfs: [{ path: "/tmp", ...SERVICE_TMPFS }],
  init: true,
  resources: { pids: POD_PIDS },
  user: POD_USER,
  entrypoint: ["sleep", "infinity"],
  command: [],
  capabilities: HANDOVER_CAPABILITIES,
  autoRemove: false,
});

const serviceSpec = (
  install: string,
  image: string,
  service: ResolvedService,
  pod: string,
): ContainerSpec => ({
  name: serviceContainerName(install, service.name),
  image,
  labels: { [LABELS.role]: "service", [LABELS.serviceName]: service.name },
  mounts: service.volumes.map((entry) => volume(entry.name, entry.target)),
  network: { kind: "container", id: pod },
  env: {},
  readOnlyRoot: true,
  tmpfs: [{ path: "/tmp", ...SERVICE_TMPFS }],
  init: true,
  resources: { pids: DEFAULT_PIDS, memoryGiB: service.memoryGiB },
  user: SANDBOX_USER,
  entrypoint: service.command,
  command: [],
  capabilities: [],
  autoRemove: false,
});

const handOver = async (input: ServicesInput, pod: string, services: ResolvedService[]) => {
  const paths = distinctVolumeNames(services).map(podTarget);

  if (paths.length === 0) {
    return;
  }

  const result = await chownRoots(input.backend, pod, paths);

  if (result.code !== 0) {
    throw new LauncherError(
      `the service volumes could not be handed to ${SANDBOX_USER}: ${result.stderr.trim()}`,
      "check the volumes in services",
    );
  }
};

const readyOnce = (input: ServicesInput, id: string, service: ResolvedService, deadline: number) => {
  const timeout = AbortSignal.timeout(Math.max(deadline - Date.now(), 1));
  const signal = input.signal === undefined ? timeout : AbortSignal.any([input.signal, timeout]);
  const command = service.ready?.command ?? [];

  return input.backend
    .exec(
      { containerId: id, command, env: {}, workdir: "/", user: SANDBOX_USER },
      { stdout: discard(), stderr: discard(), tty: false, signal },
    )
    .then(
      (code) => code === 0,
      () => false,
    );
};

const failure = async (input: ServicesInput, id: string, service: ResolvedService, problem: string) => {
  const logs = await input.backend
    .containerLogs(id, LOG_LINES)
    .catch((error: unknown) => errorMessage(error));
  const tail = logs.trim() === "" ? "" : `\n${logs.trimEnd()}`;

  return new LauncherError(
    `service ${service.name} ${problem}${tail}`,
    `check services[${service.index}] in the config`,
  );
};

const assertRunning = async (input: ServicesInput, id: string, service: ResolvedService) => {
  const state = await input.backend.inspectContainer(id);

  if (state?.state !== "running") {
    throw await failure(
      input,
      id,
      service,
      `exited with code ${state?.exitCode ?? "unknown"} before it was ready`,
    );
  }
};

const awaitReady = async (
  input: ServicesInput,
  id: string,
  service: ResolvedService,
  deadline: number,
): Promise<void> => {
  input.signal?.throwIfAborted();

  if (service.ready === undefined) {
    return assertRunning(input, id, service);
  }

  const ready = await pollUntil(
    async () => {
      input.signal?.throwIfAborted();

      if (await readyOnce(input, id, service, deadline)) {
        return true;
      }

      input.signal?.throwIfAborted();

      await assertRunning(input, id, service);

      return undefined;
    },
    READY_POLL_MS,
    () => Date.now() >= deadline,
    input.signal,
  );

  if (ready === undefined) {
    throw await failure(input, id, service, `was not ready within ${service.ready.timeoutSeconds} s`);
  }
};

const readyDeadline = (service: ResolvedService) => Date.now() + (service.ready?.timeoutSeconds ?? 0) * 1000;

const startService = async (input: ServicesInput, service: ResolvedService, pod: string) => {
  input.signal?.throwIfAborted();

  input.report(`pinata: starting service ${service.name}`);

  await Promise.all(service.volumes.map((entry) => input.backend.ensureVolume(entry.name)));

  const { id } = await input.backend.createContainer(
    serviceSpec(installIdOf(input.stateDir), input.image, service, pod),
  );

  await input.backend.startContainer(id);

  await awaitReady(input, id, service, readyDeadline(service));
};

const ofRole = (containers: ContainerSummary[], role: string) =>
  containers.filter((container) => roleOf(container.labels) === role);

const SERVICE_ROLES: Array<string | undefined> = ["pod", "service"];

export const installServices = async (backend: Engine) =>
  (await backend.findContainers({})).filter((container) => SERVICE_ROLES.includes(roleOf(container.labels)));

const freshPod = async (
  input: ServicesInput,
  services: ResolvedService[],
  hash: string,
  containers: ContainerSummary[],
) => {
  await stopServicesIn(input.backend, containers);

  const identities = new Set(
    input.services.flatMap((service) => (service.volumes ?? []).map((entry) => entry.name)),
  );

  await Promise.all(
    [...identities].map((identity) =>
      input.backend.ensureVolume(configVolumeName(input.stateDir, identity), identity),
    ),
  );

  const network = await input.backend.prepareNetwork();

  const { id } = await input.backend.createContainer(podSpec(input, services, hash, network));

  await input.backend.startContainer(id);

  await handOver(input, id, services);

  await inSequence(services, (service) => startService(input, service, id));

  return id;
};

const refreshServices = async (
  input: ServicesInput,
  services: ResolvedService[],
  pod: string,
  containers: ContainerSummary[],
) => {
  const existing = ofRole(containers, "service");

  await inSequence(services, async (service) => {
    const current = existing.find((container) => container.labels[LABELS.serviceName] === service.name);

    if (current?.state === "running") {
      return awaitReady(input, current.id, service, readyDeadline(service));
    }

    if (current !== undefined) {
      await input.backend.removeContainer(current.id);
    }

    await startService(input, service, pod);
  });
};

const restartOne = async (input: ServicesInput, container: ContainerSummary) => {
  const name = container.labels[LABELS.serviceName];

  input.report(`pinata: starting service ${name}`);

  const started = await input.backend.startContainer(container.id).then(
    async () => (await input.backend.inspectContainer(container.id))?.state === "running",
    () => false,
  );

  if (!started) {
    throw new LauncherError(
      `service ${name} is stopped and could not be started`,
      "end every pi session, so the services start afresh from the config",
    );
  }
};

const restartStopped = (input: ServicesInput, containers: ContainerSummary[]) =>
  inSequence(
    ofRole(containers, "service").filter((container) => container.state !== "running"),
    (container) => restartOne(input, container),
  );

type PodPlan = "fresh" | "refresh" | "keep";

const decide = (pod: ContainerSummary, hash: string, othersLive: boolean): PodPlan => {
  if (pod.labels[LABELS.servicesHash] === hash) {
    return "refresh";
  }

  return othersLive ? "keep" : "fresh";
};

const bringUp = async (input: ServicesInput, services: ResolvedService[]) => {
  const hash = servicesHashOf(input.image, services);
  const containers = await installServices(input.backend);
  const pod = ofRole(containers, "pod").find((container) => container.state === "running");

  if (pod === undefined) {
    return freshPod(input, services, hash, containers);
  }

  const plan = decide(pod, hash, await input.othersLive());

  if (plan === "fresh") {
    return freshPod(input, services, hash, containers);
  }

  if (plan === "refresh") {
    await refreshServices(input, services, pod.id, containers);
  }

  if (plan === "keep") {
    input.report(CHANGED_NOTICE);

    await restartStopped(input, containers);
  }

  return pod.id;
};

export const ensureServices = async (input: ServicesInput) => {
  const services = input.services.map((service, index) => resolveService(input.stateDir, service, index));

  try {
    await bringUp(input, services);
  } catch (error) {
    const shared = await input.othersLive().catch(() => true);

    if (!shared) {
      await stopServices(input.backend).catch(() => undefined);
    }

    throw error;
  }
};

const stopServicesIn = async (backend: Engine, containers: ContainerSummary[]) => {
  const services = ofRole(containers, "service");
  const pods = ofRole(containers, "pod");

  const stopped = await Promise.allSettled(
    services.map((service) => discardContainer(backend, service, SERVICE_STOP_SECONDS)),
  );
  const failed = stopped.find((outcome) => outcome.status === "rejected");

  if (failed !== undefined) {
    throw failed.reason;
  }

  await Promise.all(pods.map((pod) => discardContainer(backend, pod)));

  return [...services, ...pods];
};

export const stopServices = async (backend: Engine) =>
  stopServicesIn(backend, await installServices(backend));

export const serviceVolumes = async (backend: Engine, stateDir: string, services: ServiceEntry[]) => {
  const names = serviceVolumeNames(stateDir, services);

  return (await backend.listVolumes()).filter((entry) => names.has(entry.name));
};
