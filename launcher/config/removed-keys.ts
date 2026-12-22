import { getPath } from "./dotted.ts";

const REMOVED_KEYS: Array<[string, string]> = [
  ["credentials.derive", "delete it; pinata derives credentials for every host named in host pi's files"],
  ["resources.cpus", "delete it; vm.cpus sizes the VM the sandbox runs in"],
  ["resources.memoryGiB", "delete it; vm.memoryGiB sizes the VM the sandbox runs in"],
  [
    "vm.releaseFileCache",
    "delete it; the VM's file cache is now always released before your Mac runs out of open files",
  ],
  ["sessions.host", "delete it; sessions now always stay in host pi's session folder"],
];

/** @deprecated Remove after 2027-06-05: the messages for config keys removed in 2026-12. */
export const removedKeyProblem = (value: unknown) =>
  REMOVED_KEYS.filter(([key]) => getPath(value, key) !== undefined).map(
    ([key, replacement]) => `${key} was removed: ${replacement}`,
  )[0];
