import { LauncherError } from "../shared/index.ts";
import { labelFilters } from "./container-body.ts";
import { type EngineClient, segment } from "./engine-client.ts";
import { LABELS, ownedLabels } from "./labels.ts";
import type { VolumeSummary, VolumeUsage } from "./types.ts";

interface EngineVolume {
  Name: string;
  Labels?: Record<string, string> | null;
}

interface VolumeDiskUsage {
  Name: string;
  UsageData?: { Size?: number } | null;
}

interface DiskUsage {
  Volumes?: VolumeDiskUsage[] | null;
  VolumeUsage?: { Items?: VolumeDiskUsage[] | null } | null;
}

interface MountingContainer {
  Mounts?: Array<{ Type?: string; Name?: string }> | null;
}

const DISK_USAGE_TIMEOUT_MS = 10_000;

const sizeEntry = (entry: VolumeDiskUsage): Array<[string, number]> => {
  const size = entry.UsageData?.Size;

  return size === undefined || size < 0 ? [] : [[entry.Name, size]];
};

export const createVolumeOperations = (client: EngineClient, install: string) => {
  const owned = ownedLabels(install);

  const ensureVolume = async (name: string, identity?: string) => {
    const labels = identity === undefined ? owned : { ...owned, [LABELS.volumeIdentity]: identity };

    await client.call({
      method: "POST",
      path: "/volumes/create",
      json: { Name: name, Labels: labels },
    });
  };

  const listVolumes = async (): Promise<VolumeSummary[]> => {
    const listed = await client.json<{ Volumes?: EngineVolume[] | null }>({
      method: "GET",
      path: "/volumes",
      query: { filters: labelFilters(owned) },
    });

    return (listed.Volumes ?? []).map((volume) => ({ name: volume.Name }));
  };

  const removeVolume = async (name: string) => {
    const response = await client.call({ method: "DELETE", path: `/volumes/${segment(name)}` }, [404, 409]);

    if (response.status === 409) {
      throw new LauncherError(
        `volume ${name} is in use by a sandbox container`,
        "end the pi sessions that use it, then run the command again",
      );
    }
  };

  const mountedVolumes = async () => {
    const containers = await client.json<MountingContainer[]>({
      method: "GET",
      path: "/containers/json",
      query: { all: true },
    });

    return new Set(
      containers.flatMap((container) =>
        (container.Mounts ?? []).flatMap((mount) =>
          mount.Type === "volume" && mount.Name !== undefined ? [mount.Name] : [],
        ),
      ),
    );
  };

  const volumeSizes = async () => {
    try {
      const usage = await client.json<DiskUsage>({
        method: "GET",
        path: "/system/df",
        query: { type: "volume" },
        timeoutMs: DISK_USAGE_TIMEOUT_MS,
      });
      const entries = usage?.VolumeUsage?.Items ?? usage?.Volumes ?? [];

      return new Map(entries.flatMap(sizeEntry));
    } catch {
      return new Map<string, number>();
    }
  };

  const volumeUsage = async (): Promise<VolumeUsage[]> => {
    const [listed, mounted, sizes] = await Promise.all([
      client.json<{ Volumes?: EngineVolume[] | null }>({
        method: "GET",
        path: "/volumes",
        query: { filters: labelFilters({ [LABELS.managed]: "true" }) },
      }),
      mountedVolumes(),
      volumeSizes(),
    ]);

    return (listed.Volumes ?? []).map((volume) => {
      const owner = volume.Labels?.[LABELS.install];
      const identity = volume.Labels?.[LABELS.volumeIdentity];
      const size = sizes.get(volume.Name);

      return {
        name: volume.Name,
        ...(owner === undefined ? {} : { install: owner }),
        ...(identity === undefined ? {} : { identity }),
        inUse: mounted.has(volume.Name),
        ...(size === undefined ? {} : { sizeBytes: size }),
      };
    });
  };

  return { ensureVolume, listVolumes, removeVolume, volumeUsage };
};
