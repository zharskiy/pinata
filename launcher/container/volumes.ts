import { guestPathOf, type SandboxConfig, type ServiceEntry } from "../config/index.ts";
import { installIdOf } from "../engine/index.ts";
import { GUEST_PATHS } from "../shared/index.ts";
import { agentVolumeName, configVolumeName } from "./names.ts";

export const configVolumes = (config: SandboxConfig) =>
  config.mounts.volumes.map((entry) => {
    const identity = typeof entry === "string" ? entry : entry.target;

    return { identity, target: guestPathOf(identity) };
  });

export const mountedVolumes = (config: SandboxConfig, stateDir: string) =>
  configVolumes(config).map((volume) => ({ ...volume, name: configVolumeName(stateDir, volume.identity) }));

export const serviceVolumeNames = (stateDir: string, services: ServiceEntry[]) =>
  new Set(
    services.flatMap((service) =>
      (service.volumes ?? []).map((entry) => configVolumeName(stateDir, entry.name)),
    ),
  );

export const agentVolumeOf = (stateDir: string) => ({
  name: agentVolumeName(installIdOf(stateDir)),
  target: GUEST_PATHS.agentDir,
});

export const volumePlan = (config: SandboxConfig, stateDir: string) => [
  agentVolumeOf(stateDir),
  ...mountedVolumes(config, stateDir),
];
