import { isPlainObject } from "../../shared/helpers/index.ts";
import { getPath } from "./dotted.ts";

const REMOVED_KEYS: Array<[string, string]> = [
  [
    "credentials.derive.enabled",
    "delete it; credentials.derive.hosts lists the hosts to derive credentials for, and [] derives none",
  ],
  ["resources.cpus", "delete it; vm.cpus sizes the VM the sandbox runs in"],
  ["resources.memoryGiB", "delete it; vm.memoryGiB sizes the VM the sandbox runs in"],
  [
    "vm.releaseFileCache",
    "delete it; the VM's file cache is now always released before your Mac runs out of open files",
  ],
  ["sessions.host", "delete it; sessions now always stay in host pi's session folder"],
];

const REMOVED_SECRET_KEYS: Array<[string, string]> = [
  ["pointer", 'use "key" with the same JSON pointer; "format" defaults to "json"'],
  ["urlPassword", 'use "url": "password"'],
  ["urlUsername", 'use "url": "username"'],
];

const removedTopKey = (value: unknown) =>
  REMOVED_KEYS.filter(([key]) => getPath(value, key) !== undefined).map(
    ([key, replacement]) => `${key} was removed: ${replacement}`,
  )[0];

const removedSecretKey = (rule: unknown, index: number) => {
  const secret = isPlainObject(rule) ? rule.secret : undefined;

  return REMOVED_SECRET_KEYS.filter(([key]) => isPlainObject(secret) && Object.hasOwn(secret, key)).map(
    ([key, replacement]) => `credentials.rules[${index}].secret.${key} was removed: ${replacement}`,
  )[0];
};

/** @deprecated Remove after 2027-06-05: the messages for config keys removed in 2026-12. */
export const removedKeyProblem = (value: unknown) => {
  const rules = getPath(value, "credentials.rules");
  const secretProblems = (Array.isArray(rules) ? rules : []).map(removedSecretKey);

  return removedTopKey(value) ?? secretProblems.find((problem) => problem !== undefined);
};
