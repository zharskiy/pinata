import type { Dirent, Stats } from "node:fs";
import { lstat, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isProcessAlive, temporaryWriterOf } from "../../../helpers/index.ts";
import { lockSiblingOwnerOf, stateLayout } from "../../shared/index.ts";

const HOUR_MS = 60 * 60 * 1000;

const DAY_MS = 24 * HOUR_MS;

interface LeftoverFolder {
  prefix: string;
  keptMs: number;
}

const isOlder = (info: Stats, keptMs: number, now: number) => now - info.mtimeMs > keptMs;

const isAbandonedFile = (name: string, info: Stats, now: number) => {
  const owner = temporaryWriterOf(name) ?? lockSiblingOwnerOf(name);

  return owner !== undefined && (!isProcessAlive(owner) || isOlder(info, HOUR_MS, now));
};

const isAbandonedFolder = (path: string, info: Stats, folders: LeftoverFolder[], now: number) =>
  folders.some((folder) => path.startsWith(folder.prefix) && isOlder(info, folder.keptMs, now));

const sweepEntry = async (dir: string, entry: Dirent, folders: LeftoverFolder[], now: number) => {
  const path = join(dir, entry.name);
  const info = await lstat(path);

  if (info.isDirectory() && isAbandonedFolder(path, info, folders, now)) {
    await rm(path, { recursive: true, force: true });
  }

  if (info.isFile() && isAbandonedFile(entry.name, info, now)) {
    await rm(path, { force: true });
  }
};

const sweepFolder = async (dir: string, folders: LeftoverFolder[], now: number) => {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);

  await Promise.all(entries.map((entry) => sweepEntry(dir, entry, folders, now).catch(() => undefined)));
};

const repoFolders = async (stateDir: string) => {
  const entries = await readdir(stateLayout(stateDir).repos, { withFileTypes: true }).catch(() => []);

  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => stateLayout(stateDir).repo(entry.name).directory);
};

const writtenFolders = async (stateDir: string) => {
  const layout = stateLayout(stateDir);

  return [
    stateDir,
    layout.launches,
    layout.locks,
    layout.proxy.directory,
    layout.ca,
    layout.sync.directory,
    layout.providerHostsDir,
    dirname(layout.update),
    ...(await repoFolders(stateDir)),
  ];
};

export const removeStateLeftovers = async (stateDir: string, now: number) => {
  const layout = stateLayout(stateDir);
  const folders = [
    { prefix: layout.mcpLoginDirPrefix, keptMs: DAY_MS },
    { prefix: layout.caNewPrefix, keptMs: HOUR_MS },
    { prefix: layout.caWorkPrefix, keptMs: HOUR_MS },
  ];
  const written = await writtenFolders(stateDir);

  await Promise.all(written.map((dir) => sweepFolder(dir, folders, now)));
};
