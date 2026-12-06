import { counted, GIB, MIB, noun } from "../../../helpers/index.ts";
import { serviceVolumeNames, volumePlan } from "../../container/index.ts";
import { type Engine, installIdOf, type VolumeUsage } from "../../engine/index.ts";
import { ENGINE_PROFILE, VM_TOOL } from "../../vm/index.ts";
import type { LaunchContext } from "../core/context.ts";
import { VERBOSE_FLAG } from "./doctor-checks.ts";

const UNUSED = "used by no container and not named by mounts.volumes or services in the config";

const sizeText = (bytes: number) => {
  if (bytes >= GIB) {
    return `${(bytes / GIB).toFixed(1)} GiB`;
  }

  return bytes >= MIB ? `${Math.round(bytes / MIB)} MiB` : "under 1 MiB";
};

const totalText = (volumes: VolumeUsage[]) => {
  const sizes = volumes.flatMap((volume) => (volume.sizeBytes === undefined ? [] : [volume.sizeBytes]));

  if (sizes.length === 0) {
    return "";
  }

  const total = sizeText(sizes.reduce((sum, size) => sum + size, 0));

  return sizes.length === volumes.length ? ` (${total})` : ` (at least ${total})`;
};

const volumeLine = (volume: VolumeUsage) => `volume ${volume.name}${totalText([volume])} is ${UNUSED}`;

const summaryLine = (volumes: VolumeUsage[]) =>
  `${counted(volumes.length, "volume")} of this install${totalText(volumes)} are ${UNUSED} (${VERBOSE_FLAG} lists them)`;

const removalLine = (volumes: VolumeUsage[]) => {
  const names = volumes.map((volume) => volume.name).join(" ");
  const them = noun(volumes.length, "it", "them");

  return `run ${VM_TOOL.name} ssh --profile ${ENGINE_PROFILE} -- docker volume rm ${names} to remove ${them}; pinata keeps ${them} so that a volume the config names again still holds its files`;
};

const namedVolumes = (context: LaunchContext) => {
  const { config } = context.effective;

  return new Set([
    ...volumePlan(config, context.stateDir).map((volume) => volume.name),
    ...serviceVolumeNames(context.stateDir, config.services),
  ]);
};

export const unusedVolumeNotices = async (
  backend: Pick<Engine, "volumeUsage">,
  context: LaunchContext,
  verbose: boolean,
) => {
  const install = installIdOf(context.stateDir);
  const named = namedVolumes(context);
  const unused = (await backend.volumeUsage()).filter(
    (volume) => volume.install === install && !volume.inUse && !named.has(volume.name),
  );

  if (unused.length === 0) {
    return [];
  }

  const listed = verbose || unused.length === 1 ? unused.map(volumeLine) : [summaryLine(unused)];

  return [...listed, removalLine(unused)];
};
