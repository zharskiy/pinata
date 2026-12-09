import { isWithin } from "../../shared/helpers/index.ts";
import type { MountSpec } from "../engine/index.ts";

const deepestMount = (path: string, mounts: MountSpec[]) =>
  mounts
    .filter((mount) => isWithin(path, mount.target))
    .reduce<MountSpec | undefined>(
      (deepest, mount) =>
        deepest === undefined || mount.target.length > deepest.target.length ? mount : deepest,
      undefined,
    );

export const visibleInside = (path: string, mounts: MountSpec[]) => {
  const mount = deepestMount(path, mounts);

  return mount?.kind === "bind" && mount.source === mount.target;
};
