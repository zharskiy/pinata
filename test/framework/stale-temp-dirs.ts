import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

export const TEMP_DIR_PREFIX = "pi-test-";

const SWEPT_PREFIXES = [TEMP_DIR_PREFIX, "pinata-test-"];

const STALE_AGE_MS = 24 * 60 * 60 * 1000;

const isStaleDir = async (path: string, now: number) => {
  const entry = await lstat(path);

  return entry.isDirectory() && now - entry.mtimeMs > STALE_AGE_MS;
};

const removeIfStale = async (path: string, now: number) => {
  if (await isStaleDir(path, now)) {
    await rm(path, { recursive: true, force: true });
  }
};

export const sweepStaleTempDirs = async (root: string, now = Date.now()) => {
  const names = await readdir(root).catch(() => []);

  const candidates = names
    .filter((name) => SWEPT_PREFIXES.some((prefix) => name.startsWith(prefix)))
    .map((name) => join(root, name));

  await Promise.all(candidates.map((path) => removeIfStale(path, now).catch(() => undefined)));
};
