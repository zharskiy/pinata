import { join } from "node:path";
import { LauncherError, launcherRoot, readJsonFile } from "../../shared/index.ts";

interface PackageManifest {
  version?: string;
}

export const PI_PACKAGE = "@earendil-works/pi-coding-agent";

export const launcherVersion = async () => {
  const file = join(launcherRoot(), "..", "package.json");
  const manifest = await readJsonFile<PackageManifest>(file);

  if (manifest?.version === undefined) {
    throw new LauncherError(`${file}: no package version`, "reinstall pinata");
  }

  return manifest.version;
};

const RELEASE_PARTS = 3;

const releaseParts = (version: string) =>
  Array.from(
    { length: RELEASE_PARTS },
    (_, index) => Number.parseInt(version.split(".")[index] ?? "0", 10) || 0,
  );

export const isOlderVersion = (version: string, than: string) => {
  const have = releaseParts(version);
  const want = releaseParts(than);
  const differing = have.findIndex((part, index) => part !== want[index]);

  return differing !== -1 && (have[differing] ?? 0) < (want[differing] ?? 0);
};
