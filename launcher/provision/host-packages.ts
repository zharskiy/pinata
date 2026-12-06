import { readdir } from "node:fs/promises";
import { join, posix } from "node:path";
import { readTextOrUndefined } from "../../helpers/index.ts";
import { readJsonObject } from "../shared/index.ts";
import {
  checkoutOf,
  type GitSource,
  parsePackageSource,
  sourceOfEntry,
  withGitRef,
  withSource,
} from "./package-source.ts";

export interface PackagePin {
  identity: string;
  value: string;
  guestDir?: string;
}

export interface PinnedPackages {
  packages: unknown[];
  pins: PackagePin[];
}

const NPM_NAME = /^(?:@[a-z0-9~][\w.~-]*\/)?[a-z0-9~][\w.~-]*$/i;

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const EXACT_PIN = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const RANGE_OR_TAG = /^[0-9A-Za-z._^~<>=|* -]+$/;

const COMMIT = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

const SYMBOLIC_REF = /^ref: (refs\/\S+)$/;

const PACKED_REMOTE_REF = /^([0-9a-f]{40}(?:[0-9a-f]{24})?) refs\/(?:remotes\/origin|tags)\/\S+$/;

const PEELED_TAG = /^\^([0-9a-f]{40}(?:[0-9a-f]{24})?)$/;

const REMOTE_REF_DIRS = [
  ["refs", "remotes", "origin"],
  ["refs", "tags"],
];

const UNPINNED_PREFIX = "unpinned:";

const GIT_LOCATION_PART = /^[A-Za-z0-9._-]+$/;

const isSafePart = (part: string) =>
  part !== "" && part !== "." && part !== ".." && !part.includes("\0") && !part.includes("\\");

const isLocationPart = (part: string) => GIT_LOCATION_PART.test(part) && part !== "." && part !== "..";

export const isVolumeGitDir = (dir: string) => {
  const [root, host, ...path] = dir.split("/");

  return (
    root === "git" &&
    host !== undefined &&
    isLocationPart(host) &&
    path.length >= 2 &&
    path.every(isLocationPart)
  );
};

const hostVersion = async (hostAgentDir: string, name: string) => {
  const manifest = await readJsonObject(
    join(hostAgentDir, "npm", "node_modules", ...name.split("/"), "package.json"),
  );

  if (manifest?.name !== name) {
    return undefined;
  }

  const version = manifest.version;

  return typeof version === "string" && EXACT_VERSION.test(version) ? version : undefined;
};

const followsHost = (version: string | undefined) =>
  version === undefined || (!EXACT_PIN.test(version.trim()) && RANGE_OR_TAG.test(version));

const npmPin = async (name: string, written: string | undefined, hostAgentDir: string) => {
  if (!NPM_NAME.test(name) || !followsHost(written)) {
    return undefined;
  }

  const version = await hostVersion(hostAgentDir, name);

  return version === undefined
    ? undefined
    : { source: `npm:${name}@${version}`, pin: { identity: `npm:${name}`, value: version } };
};

const packedRef = (packed: string | undefined, ref: string) =>
  (packed ?? "")
    .split("\n")
    .map((line) => line.trim().split(" "))
    .find(([sha, name]) => name === ref && COMMIT.test(sha ?? ""))?.[0];

const checkoutHead = async (checkout: string) => {
  const head = (await readTextOrUndefined(join(checkout, ".git", "HEAD")))?.trim() ?? "";

  if (COMMIT.test(head)) {
    return head;
  }

  const ref = SYMBOLIC_REF.exec(head)?.[1];

  if (ref === undefined || !ref.split("/").every(isSafePart)) {
    return undefined;
  }

  const loose = (await readTextOrUndefined(join(checkout, ".git", ...ref.split("/"))))?.trim();

  return loose !== undefined && COMMIT.test(loose)
    ? loose
    : packedRef(await readTextOrUndefined(join(checkout, ".git", "packed-refs")), ref);
};

const looseCommits = async (dir: string) => {
  const names = await readdir(dir, { recursive: true }).catch(() => []);
  const texts = await Promise.all(names.map((name) => readTextOrUndefined(join(dir, name))));

  return texts.flatMap((text) => {
    const sha = text?.trim() ?? "";

    return COMMIT.test(sha) ? [sha] : [];
  });
};

const packedCommits = (packed: string | undefined) =>
  (packed ?? "").split("\n").flatMap((line) => {
    const sha = PACKED_REMOTE_REF.exec(line.trim())?.[1] ?? PEELED_TAG.exec(line.trim())?.[1];

    return sha === undefined ? [] : [sha];
  });

const isOnRemote = async (checkout: string, head: string) => {
  const loose = await Promise.all(REMOTE_REF_DIRS.map((dir) => looseCommits(join(checkout, ".git", ...dir))));
  const packed = packedCommits(await readTextOrUndefined(join(checkout, ".git", "packed-refs")));

  return [...loose.flat(), ...packed].includes(head);
};

const gitPin = async (source: string, git: GitSource, hostAgentDir: string) => {
  const location = checkoutOf(git);
  const guestDir = posix.join("git", location);

  if (!isVolumeGitDir(guestDir)) {
    return undefined;
  }

  const checkout = join(hostAgentDir, guestDir);
  const head = await checkoutHead(checkout);

  if (head === undefined) {
    return undefined;
  }

  const identity = `git:${location}`;
  const pinned = (await isOnRemote(checkout, head)) ? withGitRef(source, head) : undefined;

  return pinned === undefined
    ? { pin: { identity, value: `${UNPINNED_PREFIX}${head}`, guestDir } }
    : { source: pinned, pin: { identity, value: head, guestDir } };
};

const pinOf = (source: string, hostAgentDir: string) => {
  const parsed = parsePackageSource(source);

  if (parsed.type === "local") {
    return undefined;
  }

  return parsed.type === "npm"
    ? npmPin(parsed.name, parsed.version, hostAgentDir)
    : gitPin(source, parsed, hostAgentDir);
};

export const pinHostPackages = async (packages: unknown[], hostAgentDir: string): Promise<PinnedPackages> => {
  const outcomes = await Promise.all(
    packages.map(async (entry) => {
      const source = sourceOfEntry(entry);
      const pinned = source === undefined ? undefined : await pinOf(source, hostAgentDir);

      return pinned?.source === undefined
        ? { entry, pin: pinned?.pin }
        : { entry: withSource(entry, pinned.source), pin: pinned.pin };
    }),
  );

  return {
    packages: outcomes.map((outcome) => outcome.entry),
    pins: outcomes.flatMap((outcome) => (outcome.pin === undefined ? [] : [outcome.pin])),
  };
};
