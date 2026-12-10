import { dirname, resolve } from "node:path";
import { isWithin, pathsOverlap } from "../../shared/helpers/index.ts";
import type { SandboxConfig } from "../config/index.ts";
import {
  type ContainerSpec,
  type ImageInfo,
  LABELS,
  type MountSpec,
  type NetworkRef,
  SERVICES_ALIAS,
} from "../engine/index.ts";
import { CONTAINER_SETTINGS, fixedSettings, withReferences } from "../sandbox-contract/index.ts";
import {
  GUEST_HOME,
  GUEST_PATHS,
  guestReservedOver,
  isLauncherSetVariable,
  isSecretShapedValue,
  LauncherError,
  PI_SESSION_DIR_VARIABLE,
  realOrResolvedSync,
  repoHash,
} from "../shared/index.ts";
import { type HostSessions, hostSessionsRoot, type Workspace } from "../workspace/index.ts";
import { containerName } from "./names.ts";
import { mountedVolumes, type PlannedVolume, serviceVolumeNames, volumePlan } from "./volumes.ts";

export const HANDOVER_CAPABILITIES = ["CHOWN"];

export interface LauncherContainerSpec extends ContainerSpec {
  workdir: string;
  ownedPaths: string[];
  volumeIdentities?: Record<string, string>;
}

interface SpecProxy {
  url: string;
  network: NetworkRef;
}

export interface ContainerSpecInput {
  workspace: Workspace;
  config: SandboxConfig;
  image: ImageInfo;
  stateDir: string;
  launchId: string;
  workspaceRoot: string;
  proxy: SpecProxy;
  servicePorts: number[];
  renderDir: string;
  hostSessions: HostSessions;
  binds: GuestBind[];
  timeZone?: string;
}

interface GuestBind {
  source: string;
  target: string;
}

const GUEST_CA_BUNDLE = GUEST_PATHS.caBundle;

const SHARED_TMPFS = { mode: "1777", exec: true };

const bind = (source: string, target: string, readOnly: boolean): MountSpec => ({
  source,
  target,
  readOnly,
  kind: "bind",
});

export const volume = (source: string, target: string): MountSpec => ({
  source,
  target,
  readOnly: false,
  kind: "volume",
});

const parentsBelow = (root: string, path: string): string[] => {
  const parent = dirname(path);

  return parent === root || !isWithin(parent, root) ? [] : [...parentsBelow(root, parent), parent];
};

const AWAIT_HANDOVER_VARIABLE = "PINATA_AWAIT_HANDOVER";

const handoverEnv = (ownedPaths: string[]): Record<string, string> =>
  ownedPaths.length > 0 ? { [AWAIT_HANDOVER_VARIABLE]: "1" } : {};

const forwarderEnv = (ports: number[]): Record<string, string> =>
  ports.length === 0 ? {} : { PINATA_SERVICE_PORTS: ports.join(" "), PINATA_SERVICES_HOST: SERVICES_ALIAS };

const proxyEnv = (input: ContainerSpecInput): Record<string, string> => {
  const { url } = input.proxy;
  const directHosts = `localhost,127.0.0.1,::1,${new URL(url).hostname}`;

  return {
    HTTPS_PROXY: url,
    HTTP_PROXY: url,
    ALL_PROXY: url,
    NO_PROXY: directHosts,
    https_proxy: url,
    http_proxy: url,
    all_proxy: url,
    no_proxy: directHosts,
    NODE_USE_ENV_PROXY: "1",
  };
};

const hostSessionsDirOf = (input: Pick<ContainerSpecInput, "hostSessions">) =>
  "dir" in input.hostSessions ? input.hostSessions.dir : undefined;

const sessionsEnv = (input: ContainerSpecInput): Record<string, string> => {
  const dir = hostSessionsDirOf(input);

  return dir === undefined ? {} : { [PI_SESSION_DIR_VARIABLE]: dir };
};

const sessionsMounts = (input: MountTableInput) => {
  const root = hostSessionsRoot(input.hostSessions);

  return root === undefined ? [] : [bind(realOrResolvedSync(root), root, false)];
};

const sessionsLabel = (sessions: HostSessions) => ({
  [LABELS.sessionDir]: "dir" in sessions ? sessions.dir : sessions.off,
});

const UNKNOWN_ZONE = "Etc/Unknown";

const timeZoneEnv = (zone: string | undefined): Record<string, string> =>
  zone !== undefined && zone !== UNKNOWN_ZONE ? { TZ: zone } : {};

const sandboxEnv = (input: ContainerSpecInput) => ({
  ...proxyEnv(input),
  ...sessionsEnv(input),
  NODE_EXTRA_CA_CERTS: GUEST_CA_BUNDLE,
  SSL_CERT_FILE: GUEST_CA_BUNDLE,
  CURL_CA_BUNDLE: GUEST_CA_BUNDLE,
  REQUESTS_CA_BUNDLE: GUEST_CA_BUNDLE,
  PIP_CERT: GUEST_CA_BUNDLE,
  CARGO_HTTP_CAINFO: GUEST_CA_BUNDLE,
  GIT_SSL_CAINFO: GUEST_CA_BUNDLE,
  GIT_TERMINAL_PROMPT: "0",
  ...withReferences(input.config.env.set, CONTAINER_SETTINGS),
  PINATA_STATUS: GUEST_PATHS.statusFile,
  PI_SKIP_VERSION_CHECK: "1",
  PI_TELEMETRY: "0",
  PI_CLIPBOARD_OSC52: "1",
});

const TERMINAL_VARIABLES = [
  "TERM",
  "COLORTERM",
  "TERM_PROGRAM",
  "TERM_PROGRAM_VERSION",
  "LC_TERMINAL",
  "LC_TERMINAL_VERSION",
  "COLORFGBG",
  "TMUX",
];

export const forwardedNames = (env: SandboxConfig["env"]) =>
  [...new Set([...TERMINAL_VARIABLES, ...env.allow])].filter((name) => !Object.hasOwn(env.set, name));

export const forwardedEnv = (
  names: string[],
  hostEnv: Record<string, string | undefined>,
  report: (notice: string) => void = () => undefined,
) =>
  Object.fromEntries(
    names.flatMap((name) => {
      const value = hostEnv[name];

      if (value === undefined || isLauncherSetVariable(name)) {
        return [];
      }

      if (isSecretShapedValue(value)) {
        report(`env.allow: ${name} holds a credential, so it stays on the host`);

        return [];
      }

      return [[name, value]];
    }),
  );

const renderMounts = (renderDir: string) => [
  bind(realOrResolvedSync(renderDir), GUEST_PATHS.renderDir, true),
];

const baseLabels = (input: ContainerSpecInput) => ({
  [LABELS.role]: "agent",
  [LABELS.repoHash]: repoHash(input.workspace.repoRoot),
  [LABELS.launchId]: input.launchId,
  [LABELS.imageDigest]: input.image.digest,
  ...sessionsLabel(input.hostSessions),
});

const TABLE_HINT = "start pi in another folder";

const checkMountTable = (mounts: MountSpec[], own: MountSpec[]) => {
  mounts.forEach((mount, index) => {
    const target = resolve(mount.target);
    const reserved = own.includes(mount) ? undefined : guestReservedOver(target);

    if (reserved !== undefined) {
      throw new LauncherError(
        `workspace: the sandbox would mount ${mount.target} over ${reserved}, which the sandbox image needs, refusing`,
        TABLE_HINT,
      );
    }

    if (mounts.slice(0, index).some((other) => resolve(other.target) === target)) {
      throw new LauncherError(
        `workspace: the sandbox would mount ${mount.target} twice, refusing`,
        TABLE_HINT,
      );
    }
  });
};

const checkConfigMounts = (configured: MountSpec[], mounts: MountSpec[]) => {
  const clash = configured
    .flatMap((mount) =>
      mounts
        .filter((other) => other !== mount && pathsOverlap(mount.target, other.target))
        .map((other) => [mount, other]),
    )
    .at(0);

  if (clash !== undefined) {
    throw new LauncherError(
      `mounts: the sandbox would mount ${clash[0].target} and ${clash[1].target} inside one another, refusing`,
      "move that target in mounts.volumes or mounts.binds",
    );
  }
};

type MountTableInput = Pick<
  ContainerSpecInput,
  "config" | "stateDir" | "workspaceRoot" | "renderDir" | "hostSessions" | "binds"
>;

const mountTableOf = (input: MountTableInput) => {
  const volumes = volumePlan(input.config, input.stateDir);
  const binds = [bind(input.workspaceRoot, input.workspaceRoot, false), ...sessionsMounts(input)];
  const render = renderMounts(input.renderDir);
  const configBinds = input.binds.map((entry) => bind(entry.source, entry.target, true));
  const toMount = (entry: PlannedVolume) => volume(entry.name, entry.target);
  const configured = [
    ...configBinds,
    ...volumes.filter((entry) => entry.key === "mounts.volumes").map(toMount),
  ];
  const mounts = [
    ...binds,
    ...render,
    ...volumes.filter((entry) => entry.key !== "mounts.volumes").map(toMount),
    ...configured,
  ];

  checkMountTable(mounts, render);

  checkConfigMounts(configured, mounts);

  return { volumes, configured, mounts };
};

export const checkContainerMounts = (input: MountTableInput) => {
  mountTableOf(input);
};

export const buildContainerSpec = (input: ContainerSpecInput): LauncherContainerSpec => {
  const { workspace, config } = input;
  const { volumes, configured, mounts } = mountTableOf(input);
  const serviceVolumes = serviceVolumeNames(input.stateDir, config.services);
  const owned = volumes.filter((entry) => entry.key !== "agent" && !serviceVolumes.has(entry.name));

  const ownedPaths = [
    ...new Set([
      ...configured.flatMap((mount) => parentsBelow(GUEST_HOME, mount.target)),
      ...owned.map((entry) => entry.target),
    ]),
  ];

  return {
    name: containerName(workspace.repoRoot, input.launchId),
    image: input.image.id,
    labels: baseLabels(input),
    mounts,
    network: input.proxy.network,
    env: {
      GIT_OPTIONAL_LOCKS: "0",
      ...timeZoneEnv(input.timeZone),
      ...fixedSettings(config.env.set),
      ...sandboxEnv(input),
      ...handoverEnv(ownedPaths),
      ...forwarderEnv(input.servicePorts),
    },
    workdir: workspace.repoRoot,
    readOnlyRoot: true,
    tmpfs: [
      { path: "/tmp", ...SHARED_TMPFS },
      { path: GUEST_HOME, ...SHARED_TMPFS },
    ],
    init: true,
    resources: {
      pids: config.resources.pids,
      openFiles: config.resources.openFiles,
      shmMiB: config.resources.shmMiB,
    },
    capabilities: HANDOVER_CAPABILITIES,
    autoRemove: true,
    ownedPaths,
    volumeIdentities: Object.fromEntries(
      mountedVolumes(config, input.stateDir).map((volume) => [volume.name, volume.identity]),
    ),
  };
};
